# Node 状态日志复用调用后准入

## 现有证据

**实测。** cfdca 和 e47f 的正式 DLL 只有 `v8_typed_object_arena.cpp` 的原生销毁通知提前撤槽分支不同。两批使用原负载、同一 b6c6 Host 和 V8 `13.6.233.17`，JsBradge 均走 weak。原 `scene_churn` 每周期构造、挂接、读父节点、脱离、销毁各 512 次，普通 `Object.connect` 与 `tree_exited` 回调各 64 次。每个计时窗口含 40 个周期和 256 次常驻 Node 的父节点检查。

| 批次 | JsBradge ms/周期 | GodotJS ms/周期 | 比值 / 95% 上界 |
| --- | ---: | ---: | ---: |
| cfdca | 1.721115 | 1.517701 | 1.134028 / 1.151976 |
| e47f | 1.836459 | 1.607688 | 1.142298 / 1.179132 |

e47f 五对均值比为 1.0862、1.1321、1.1046、1.1721、1.2215，逐进程中位数比的几何均值为 1.1477。最后一对的 GodotJS 绝对耗时最低，而 JsBradge 中位数仍为 1.758 ms。用原统计公式只做敏感性核对，去掉最后一对仍为 1.1233 / 1.1519。正式结果保留五对。

**由实测推导。** 五对的中心差距都超过 1.05，采样波动进一步抬高上界。相同 GodotJS 二进制跨批由 1.518 变为 1.608 ms，说明机器与批次状态足以改变绝对耗时。差距从 203.414 增至 228.771 µs，其增量缺少同环境的独立分段归因。旧阶段诊断把 10,000 个节点同时挂在一个父节点下，拓扑和代码版本不同。它的阶段耗时不能代入当前逐节点周转。

## 完整调用链与可删步骤

| 阶段 | cfdca / e47f 的公开 GDExtension 路径 | GodotJS 同 Host 路径 |
| --- | --- | --- |
| 构造 | 普通 V8 构造回调 → 保留带世代的 arena record → 公开 `classdb_construct_object` → instance binding → runtime identity map 和 wrapper。weak 的新生 Node 入 bounded journal，保持强根待观察。 | `ClassDB::instantiate` → `ObjectDB` → instance binding。非 Ref wrapper 持有强 `Global`。 |
| 挂接与脱离 | 普通 V8 单 Object 参数入口 → receiver 与 Object 参数的 owner、epoch、世代及原生指针验证 → 公开 raw `ptrcall` → 调用后日志准入。 | 普通 V8 回调 → `js_to_gd_obj` 和 `ObjectDB` → Variant 参数 → `MethodBind::call`。双方进入同一个 Godot Node 实现。 |
| 父节点返回 | 公开 `get_parent` 的 raw 对象结果 → 原 runtime pointer map 命中 → 同一 wrapper。 | `MethodBind` 返回 → `gd_obj_to_js` → `ObjectDB` 命中。 |
| 信号 | 普通 `Object.connect` 的原生签名 14，已有 `Callable` 直接取值 → Godot signal slot；`removeChild` 使 Godot 触发 `tree_exited` 和原 Callable。 | 普通 `Object.connect` 的 Variant/MethodBind 输入 → 相同 signal slot 与 Godot 树退出通知。 |
| 销毁 | `free` 复核接收者 → 标记失效 → 公开 `object_destroy` → 原生实例绑定回调撤销 identity → 删除弱模式日志项并回收 record。 | 校验接收者 → `Object::callp("free")` → 原生实例绑定回调清理 `ObjectDB` 与 wrapper。 |

**实测。** 现有 cfdca probes `1794828919708-43784` 与 e47f probes `1794882140742-31016` 的全部 40 轮，计时体对应窗口每轮都有 20,480 个新生入队、20,480 个销毁取消、40,960 次公开 Node 状态投影准入，立即投影、Host 查询、日志压力扫描及外部原生销毁入队均为 0。`callbackAddressReuseCount` 每轮增量均为 271,617。由调用图可知，`dispatch_v8_method_post_call_strategy` 在活动日志中直接执行普通回调体，未建立 fused 上下文。显式销毁的确认分支提前返回，所以工作负载里的销毁不会经过 `e47f` 新增的外部级联撤槽。

**由实测推导。** `project_js_owned_node_state_from_native_after_validated_call` 已验证 owner、runtime、地址、generation、record、Node 类型、JS ownership 和 Host 生存状态。该函数检查 receiver 的日志状态后，调用 `mark_js_owned_node_state_dirty_after_validated_call`，后者使用原 token 再跑一次完整参数准入。在两次验证之间只读取原生回调范围内的证明和记录字段。目标已有同世代日志项时，第二次准入没有改变日志或 root。可以删除整次重新准入，允许两个入口共用随后唯一的日志队列处理。

## 实施与成本模型

- 将现有日志处理与它之前的独立准入分开。Windows V8 speed 公共路径的 post-call 投影已经完成准入，直接复用日志处理。独立调用者仍经原有 validator。已有同世代条目只核对日志 tuple，待入队记录保留容量、压力处理及 pin。未观察的 receiver、匹配失败等继续走已有投影或 fallback。该规则适用于进入此路径的任意已验证 Node 记录。
- 原生调用可能重入并销毁或复用参数，第一次 post-call proof 因此保留。只在第一次 proof 和队列处理之间复用 owner 稳定字段。在交接点按原次序再读 `native_destroyed`、`engine_object_host_binding_active` 两个可异步变动的原子量，保留 `host_object_key` 条件。日志仍验证捕获的 epoch/generation，复用队列 pin、作用域和安全点。没有新跨线程读写、分配、回收通道或身份索引。
- 性能验收先验证结构计数。预期 `scene_churn` 每轮少 40,960 次重复 callback 地址证明命中，由 271,617 至 230,657；这是复核现有 proof 的命中，页表首次查找次数预期相同。原生日志、销毁、identity、业务校验与 teardown 继续用原合同。保存旧基线和原回归的失败记录。
- 包体无新 ABI、导出、字段和依赖，测 release 文件字节数。改用已准入入口仅在 Windows speed 公共 GDExtension 模式，compact 的同步状态处理保持原路径。Android、微信、抖音冻结，本轮没有这些平台上的性能结论。
- 维护成本为一个共享日志提交和原有两条准入边界，原 Host 查询源与错误顺序保留。回归覆盖父节点本身待观察、native-free、重入、ABA、日志容量及脱树 GC。若 GodotJS 将来增加同等的脱树 GC，仍可复用相同减法。JsBradge 的 TS 绑定、公开 GDExtension 安装和可选 speed 包体与该减法独立。
- 胜算上限取决于整段重复准入在当前实际耗时中的比例 `f`，Amdahl 理想上限为 `1/(1-f)`。按 e47f GodotJS 几何均值和 1.05 预算，JsBradge 尚需降低约 148.4 µs/周期。若由本步骤单独承担，1024 次/周期平均需省约 145 ns/次。现存计数证明执行次数，缺少对本步骤的时间占比证据，不能保证单次改动闭合。

## 实现和验证

**实测。** speed release 为 `a027c4b81b3b536b6bc041010d8c0e90ca2c38e18617827a4969c8d9c977d9d1`，70,024,704 字节。probes 为 `4ef9de7daf343d4ae80fdfcf344b8e30aaf53fc354ada77f771ae3b756c7e17b`，70,537,728 字节。两份 DLL 大小各自与 e47f 的对应产物一致，source fingerprint 为 `691d5d69f4303a2c02c135a59fc56ba437900dce8e00b537bf3709718ac8c31c`。对比 provenance，Runtime 源码改动只在 `v8_typed_object_arena.cpp/.h`。

**实测。** 在同 b6c6 Host 的 25 场景×40 轮 weak probes 中，每轮场景 `callbackAddressReuseCount` 增量均由 271,617 变为 230,657，恰好少 40,960 次。首次地址查找 20,480 次，日志入队和取消各 20,480，销毁 20,480，identity 命中 20,736，即时投影、查询、压力扫描均为零，与旧版等量。父子级联原即时投影 10,000 次、原压力为零，独立 bounded 计数对照通过。strong bounded 的两项计数也与该模式下旧版一致。

**实测。** 默认 weak release 与 probes 各完成 25×40 原负载，1,000 个结果及两个 checksum 与 e47f 一致。退出时活跃记录、Node 日志、待销毁/GC 及绑定归零。证据为 `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794885622429-49344/release-full-nontiming-v2/report.json` 和 `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794885866593-296/test-probes-full-nontiming-v2/report.json`。

两份 DLL 的调用安全、会话、Node 日志语义以及官方 Godot Object Host/typed return carrier 回归通过。日志测试的现有夹具更新到共享提交入口，保留 13 个原压力变异拒绝，对不同 epoch/generation 的已有条目增加断言。release/probes 两个编译夹具各完成 3,443 个检查。`binding-plan` 两个原 Runtime 进程为 0 且 `report.ok=true`，其外层仍被既有 `v8_typed_bindings.cpp` 历史源码哈希拒绝，该校验结果保留。

**未验证。** 新版正式耗时、每个阶段在 228.771 µs 差距中的独立占比及商业门槛。待单次授权后再执行原 Windows V8 speed 合同，显式 weak，b6c6 Host／V8 `13.6.233.17`，原五对进程和 25 场景。
