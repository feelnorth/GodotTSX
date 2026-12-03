# scene_churn 分阶段调用链对照

日期：2026-11-12  
诊断证据：

- 初始分阶段对照：`.generated-checks/windows-v8-scene-phases-controlled-ab/1794480476378-39032/report.json`
- 信号改动后的同环境复核：`.generated-checks/windows-v8-scene-phases-controlled-ab/1794488121398-287780/report.json`

## 诊断边界

本轮是同一 b6c6 Host、同一 V8 13.6.233.17、同一 Windows 调度策略下的非正式分阶段诊断。三方各运行五个独立进程，共 15 个进程。亲和性为 `0xfff`，优先级为 High。每阶段执行 10,000 次，先做一次整段预热，再采集 20 个计时样本。计时只覆盖阶段循环，准备和清理在计时外。

资源快照仍按进程顺序变化，不能把旧版与当前版的差值全部归因于 DLL。该诊断用于识别调用链的完整步骤，不继承正式 benchmark 的闭合标志。

## 分阶段结果

| 阶段 | 51a3 ns/op | 3d42 ns/op | GodotJS ns/op | 3d42 / GodotJS | 3d42 相对 51a3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 构造 | 1,283.140 | 1,252.965 | 1,087.585 | 1.152 | -2.35% |
| 挂接 | 1,079.600 | 1,096.340 | 910.040 | 1.205 | +1.55% |
| 脱离 | 722.685 | 721.125 | 562.460 | 1.282 | -0.22% |
| 信号连接 | 1,943.590 | 1,853.760 | 1,216.235 | 1.524 | -4.62% |
| 销毁 | 673.635 | 675.480 | 589.365 | 1.146 | +0.27% |

以上数字是实测。当前版与 GodotJS 的差距分布在全部五段，信号连接最大。单独删除对象生命周期收敛步骤不能解释全部差距。

本批次的 JsBradge Runtime 计数也说明五段不是同一条简化路径。构造、销毁各有约 10,002 次 typed record allocation 和 210,000 次显式 dispose/native destroy。挂接、脱离各有约 420,041 次 generated method dispatch。信号连接有额外 Callable 记录，typed record allocation 为 10,066。计数是实测。

## 完整调用链对照

### 构造

GodotJS 的 `new Node3D()` 进入 `ObjectTemplate::constructor`，直接调用 `ClassDB::instantiate`，然后 `Environment::bind_godot_object` 发布脚本对象。

JsBradge 的 `new Node3D()` 进入生成的 `v8_construct_typed_godot_object`，再进入 `V8TypedObjectArena::construct_typed_object`。当前公开 GDExtension 路线会依次完成构造预留、`construct_attached`、公开 binding 关联、对象状态写入、RefCounted/Node 所有权处理、identity 发布和 V8 token/watch。

这两条链的差异是源码核验。预留、binding 关联、identity 发布和回滚是 JsBradge 的稳定 identity 与生命周期协议，不能在兼容 API 中删除。当前构造的 15.2% 差距不能归因于一个可安全移除的单步。

### 挂接与脱离

GodotJS 的 `add_child` 和 `remove_child` 进入 `jsb_object_bindings.cpp::_godot_object_method`。它会验证 receiver，构造 Variant 参数数组，调用 `MethodBind::call`，销毁参数 Variant 并转换返回值。

JsBradge 的 `addChild` 和 `removeChild` 进入生成的 required-Object thunk，解析 receiver 和 Node argument 的 token，经过公开 typed Host 的 raw ptrcall，再完成对象 token 的回调后校验。Node argument 在 JS turn journal 中会进入状态变更记录，既有 safepoint 负责把 authoritative Node attached 状态投影到 wrapper。

这两条链是源码核验。JsBradge 的 Host raw ptrcall、对象 argument ABA 校验、Node 状态投影和回收保护都承担正确性职责。由于 `add_child` 与 `remove_child` 没有可用于判断成功的返回值，不能只凭“父子关系通常成立”删除 authoritative 状态观察。当前挂接和脱离差距分别为 20.5% 和 28.2%，尚未证明存在可通用删除的整层。

### 信号连接

GodotJS 的 `connect` 经过 `_godot_object_method` 的 Variant 参数转换和 `MethodBind::call`。

JsBradge 的兼容 `node.connect(signalName, CallableVariant)` 进入生成的 `jsb_typed_signal_connect`。原路径先调用 `target->is_connected`，再调用 `target->connect`。Godot `Object::connect` 本身会对重复连接返回 `ERR_INVALID_PARAMETER`，因此成功连接的常见路径不需要先查询。

本轮已把这一完整冗余步骤从热路径移出。新路径先调用 `target->connect`。返回 `OK` 直接成功，只有返回 `ERR_INVALID_PARAMETER` 时才调用 `is_connected`，若确认是重复连接则继续保留旧的幂等行为，其它错误仍按原错误路径返回。该安全性来自 Godot 4.6.2 `Object::connect` 的源码检查，连接操作在 owner thread 上执行，不存在并发修改窗口。

这项修改涉及生成器和当前 generated shard，未改变 callback identity、signal disconnect、target 销毁清理、ABA 或 GC 协议。它是已确认可删除的完整步骤。

改动后的复核仍是非正式分阶段诊断。当前 DLL 为 `1eb067c3bb3fab5b6a651fa4a78c1185d8a8f300638e18f253d93d409d3c6d82`，旧 DLL 为 `51a3514ca7af9c5c50a1cf78238d02ad710e876cf24c8099360acd4e8596758c`。复核结果如下。

| 阶段 | 51a3 ns/op | 信号改动后 ns/op | GodotJS ns/op |
| --- | ---: | ---: | ---: |
| 构造 | 1,330.145 | 1,334.030 | 1,197.580 |
| 挂接 | 1,119.700 | 1,077.400 | 943.660 |
| 脱离 | 734.240 | 740.560 | 556.205 |
| 信号连接 | 1,809.630 | 1,910.220 | 1,254.750 |
| 销毁 | 677.590 | 658.040 | 584.025 |

这些新数字是实测，但三方仍按独立进程顺序执行，系统资源快照随顺序变化。它们没有证明信号减法带来计时收益，信号改动后的该阶段反而比同批次旧 DLL 高 5.56%。这只能说明本批次存在环境或批次波动，不能据此撤销已由 Godot `Object::connect` 返回语义证明的安全改动，也不能把改动宣布为性能收益。正式 speed 测试必须使用新 DLL 独立取样。

### 销毁

GodotJS 的 `free()` 进入 `_godot_object_free`，把 `this` 转成 Godot Object 后调用 `gd_object->callp("free")`。

JsBradge 的 `free()` 进入 destructive dispatch。它先准备 disposal ticket，校验稳定 callback metadata，提交 deferred disposal 事务，执行 Host destroy/identity 撤销，关闭 signal connection cache，清除 V8 token，并把记录交给 owner-thread 回收。

这两条链是源码核验。disposal ticket、identity 撤销、signal cache 清理和 owner-thread 回收不能删除。当前销毁差距为 14.6%，没有证据支持移除整个 destructive transaction。

## 维度结论

- 性能：实测差距分布在五段，信号连接最大。新信号修改的性能收益未验证。
- 包体：只改一个生成器分支和一个 generated shard，不增加平台库。构造和生命周期协议保持现状。
- 平台矩阵：修改位于通用 generated signal thunk，Windows V8 公开 GDExtension 可用。冻结平台未构建、未验收，不能把本轮结果外推到冻结平台。
- 维护成本：生成器和 generated output 必须保持一致，重复连接负向语义由源回归锁定。
- 正确性：构造、挂接、脱离、销毁的 Host/identity/lifecycle 步骤仍保留。信号连接只改变成功路径的查询顺序，重复连接和其它错误保留原分支。

## 非计时验证结果

当前公开 GDExtension 路线已经用新 DLL 完成两份完整非计时验证。

- release DLL `1eb067c3bb3fab5b6a651fa4a78c1185d8a8f300638e18f253d93d409d3c6d82`：25 场景 × 40 轮通过，退出码 0，峰值工作集 591,958,016 字节，最终 active record、pending native destroy、pending GC release、engine object host live binding 和 journal 深度均为 0。证据在 `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794489249672-149172/release-full-nontiming-v2/`。
- test-probes DLL `c8cb858107bae016be80ad4cdbcd76787228bd1fb777670b4b4f614c15e81b09`：25 场景 × 40 轮通过，退出码 0，峰值工作集 727,400,448 字节，最终 teardown 计数闭合。公开 GDExtension 的 scene journal fallback 和 query 计数按公开路线的实际语义单调增加，逐轮 destroy 增量为 20,480。证据在 `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794490432586-288140/test-probes-full-nontiming-v2/`。
- `tests/godot-typed-property-signal-regression.cjs` 通过，生成器和 generated shard 的“成功先 connect、失败后查询”结构一致。

此前 test-probes 首次运行只失败在旧 engine-typed-host producer 的 `scene fallback == 0` 断言，业务循环本身已完成且最终 teardown 闭合。该断言不适用于公开 GDExtension 路线，已在本地诊断适配器中替换为公开路线的单调性和 destroy 增量检查，未修改 Runtime。

## 当前决定

已确认的 Runtime 修改只有信号连接的“失败后查询”减法。构造、挂接、脱离、销毁仍保留完整生命周期步骤。原正确性中的旧 source gate 和 engine-object-host 专用命令仍会因当前公开 GDExtension 合同而失败，不能把这些旧门结果当成 Runtime 回归。当前公开路线的非计时语义已闭合，下一步只剩一次新 DLL 的正式 Windows V8 speed 测试，用于测量这项改动和 scene_churn 的真实收益。该正式测试尚未启动。

## 2026-11-14 再删除 CONNECT 成功路径的重复 has_signal

### 源码事实

Godot 4.6.2 `Object::connect` 在 `signal_map` 未命中时会执行 `ClassDB::has_signal`，
并检查脚本信号，随后对无效信号返回 `ERR_INVALID_PARAMETER`。JsBradge 的
`jsb_typed_signal_connect` 原先在所有操作进入前都调用 `target->has_signal`，native
Callable 的 CONNECT 成功路径因此做了两次信号存在性查询。GodotJS 直接进入
`_godot_object_method`、`TypeConvert` 和 `MethodBind::call`，没有这次外层查询。

生成器现在只对 `IS_CONNECTED` 和 `DISCONNECT` 保留前置 `has_signal` 检查。CONNECT
直接调用 `target->connect`，重复连接仍在 `ERR_INVALID_PARAMETER` 后调用
`target->is_connected` 保持兼容行为。这个边界只删除成功路径的重复步骤，保留无效信号、
无效 Callable、重复连接、断开和查询的错误语义。

### 非计时证据

当前 speed release DLL 为 `738ab048d0a556d3af8f70177b2feb7ca1048d0a77916521e0445416b4950eec`，
test-probes DLL 为 `18c86cb9a5189d590cf858ba629eb1300eea93aef5e6f7b4af9938c8a32de652`。
两份 DLL 都在同一公开 GDExtension Host、V8 13.6.233.17 下完成原25场景×40轮完整
非计时验证，进程状态为 0，teardown 闭合。对应报告为

- `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794607683592-17640/release-full-nontiming-v2/report.json`
- `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794607896832-27904/test-probes-full-nontiming-v2/report.json`

`tests/godot-typed-property-signal-regression.cjs`、生成器回归、signal native cache
回归和 typed binding source 回归均通过。尚未执行新的计时样本，因此这项减法的
`scene_churn` ns/op 收益仍待正式授权后的独立 speed run 证明。

## 2026-11-14 静态 required-Object 入口删除重复形状门

### 调用链核验

`scene_churn` 的计时体每轮创建 512 个 Node3D，执行 512 次 `addChild`、512 次
`removeChild`、512 次 `getParent`，前 64 个对象各执行一次 `connect`，最后显式
`free`。40 轮的公开 GDExtension test-probes 增量是 64,256 次 generated method
dispatch、40,960 次 required-Object dispatch、23,296 次完整原生回调和 20,480 次
销毁。以上是新 DLL 的实测计数。

GodotJS 的 `Node.add_child` 和 `Node.remove_child` 直接进入
`ObjectReflectBindingUtil::_godot_object_method`，做 receiver 转换、Variant 参数
转换、`MethodBind::call` 和结果转换。它没有生成签名表之后再次确认“是否存在
required-Object thunk”和“required 参数数量”的静态门。

JsBradge 的公开路线先由生成的 immutable entry table 选择
`v8_required_object_native_method_call`。`Node.add_child` 的 entry 是
`OBJECT, BOOL, INT`，其中只有第一个参数是 required Object，后两个是引擎默认值。
`Node.remove_child` 的 entry 是单个 `OBJECT`。选择完成后，原 dispatcher 又在每次调用
检查 `direct_required_object_thunk`、`required_argument_count` 和实际参数数量。前两项
在这条静态 entry 上已经由发布期的 generated spec、签名匹配和 callback identity 证明，
属于重复的形状确认。

### 本次减法

只对 `StaticRawEncoder` 非空且实际参数数量为 1 的生成静态入口删除了两项重复检查。
该入口保留 `native_plan` 非空和 `argument_count == 1` 的运行时保护。参数数量不是 1
时仍进入原 required-Object 检查，普通动态入口也完全保留原检查。没有改动生成 entry
表、callback epoch、identity map、Host、ptrcall 或销毁协议。

安全性可以按调用阶段闭合。callback data 的 epoch、slot 和 active 状态仍在 dispatcher
进入前验证。静态 entry 的 callback 和 signature 是同一份生成数据，发布时已经匹配
class、method、return ownership 和参数形状。receiver 与 Object 参数仍经过同一份
arena、runtime epoch、generation、record address、active、native-destroyed 和 class
compatibility 检查。公开 GDExtension ptrcall 返回后仍保留 strong non-Ref liveness
确认或原 refresh 路径。所有记录仍由 owner thread 回收，未改变线程、ABA 或 weak
wrapper 协议。

### 维度评估

- **性能。实测计数。** 40 轮删除了 40,960 次 exact static required-Object 调用中的
  两个静态形状门。分支的纳秒收益尚未计时，不能把计数变化换算为比例。
- **包体。实测产物。** 新 speed DLL 为 69,967,360 字节，未增加导出接口或第三方库。
  代码只改变 Windows V8 speed 编译路径，compact 和冻结平台未构建。
- **平台矩阵。实测范围。** 当前验证只覆盖 Windows V8、公开 GDExtension、V8
  13.6.233.17 和 b6c6 Host。其它平台没有同步或验收结论。
- **维护成本。由源码推导。** 生成 entry table 和 `StaticRawEncoder` 的对应关系仍是
  唯一来源，动态 fallback 仍由同一 dispatcher 维护。新增的回归只锁定静态入口删除的
  两个门和保留的安全步骤。
- **正确性。实测加源码核验。** release 与 test-probes 两份 DLL 均完成原25场景×40
  轮非计时验证，业务退出码为 0，teardown 闭合。完整计时收益仍未验证。

### 新证据

- speed DLL SHA256 为
  `44cf30cced91fef21b6d273ebf4f3aa8d5fcc93cb997bb23dce6fa9f518dcc6c`，source
  fingerprint 为 `46d7388ff9536e0ab6566d3c2959103c09c995402dfe19f2f31abe028e47404c`。
- test-probes DLL SHA256 为
  `519e5e195e76609e14366077089fa33d491884ceaa34ea351ee8676b2b173b1d`。
- release 非计时报告在
  `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794648637147-13752/release-full-nontiming-v2/report.json`，SHA256 为
  `9048b1fe57d7213af01374bf0e5eb0db1d3ce9c2034d91b6e4fbce41de2fa41d`。
- test-probes 非计时报告在
  `.generated-checks/windows-v8-public-gdextension-full-nontiming/1794648850612-30952/test-probes-full-nontiming-v2/report.json`，SHA256 为
  `1fa5fb30bc401ba008d95796c00aa1c185fa94667298987bb52a71267ae27a5e`。
- `tests/v8-required-object-static-gate-regression.cjs`、四项 typed signal/binding 回归、
  native method entry fixture 均通过。历史 source-gate 回归仍绑定更早的完整源码快照，
  会在加载阶段因既有公开 GDExtension 改动而拒绝当前源，不能把它们当作本次 Runtime
  行为失败。

本次删除是已证明安全的完整“静态形状重复确认”层，规模小于 Node 状态投影和 Host
绑定层。它可能改善 scene_churn，但当前没有计时证据证明能闭合剩余 10.65% 差距。正式
Windows V8 speed 需要在本轮验证完成后单独授权，不能继承 93.258 或其它旧 DLL 的成绩。

## 2026-11-14 静态形状门减法后的正式结果

新 DLL 的唯一完整正式 run 为
`windows-v8-canonical-mechanisms-20261114T-formal-static-gate-738a-public`。公开
GDExtension、b6c6 Host、V8 13.6.233.17 和五对进程准入通过。`scene_churn` 几何均值比
为 `1.145660`，bootstrap upper 为 `1.156275`，仍未达到 1.05/1.10 门限。

上一份 strong 基线的 `scene_churn` 为 `1.106505`。本批 JsBradge 的绝对几何均值约为
`1,661,106 ns`，GodotJS 约为 `1,449,912 ns`。上一批约为 `1,636,405 ns` 和
`1,478,895 ns`。未改动的 GodotJS 本批更快，JsBradge 本批更慢。该事实证明批次和
环境变化存在，但不能唯一说明静态形状门减法造成回退，也不能从汇总比值推回某个
调用步骤的纳秒成本。

正式报告的全部 25 项和 SHA256 已写入 `windows-v8-runtime-status.md` 的 93.260。
本次只执行一批正式采样，没有重试或补样。静态形状门减法的独立计时收益仍未被该批
结果证明，下一轮若继续必须先解决 strong 策略激活证据和场景批次可比性，不能把本批
的 3.54% 变化当作代码因果。

## 2026-11-16 strong 构造状态读取减法

源码对照确认，strong policy 下的新 Node 构造仍会经过公开 provider 的完整
`write_binding_state`。这一步调用 `get_parent` 和 `is_inside_tree`，而 strong wrapper
不会使用 detached Node 的 weak journal 根，显式 `free()` 也不依赖初始 attached 位。
因此新增 fresh-state provider 入口，只在 strong、非 Ref、Node-compatible 的生成构造
路径跳过这两次读取，所有 association、ObjectID、回滚、identity 和 native-free 逻辑
保持不变。

新 strong probes 的 scene round 计数证明每轮 20,480 个构造都命中 fresh 入口，Node
状态查询、projection attempt 和 newborn ancestry 均为 0。weak probes 的 fresh 入口
为 0，projection attempt 为 40,960，deferred ancestry 为 20,480。四份 release/probes
双策略完整非计时均通过。该结果证明步骤删除已经进入真实调用链，但没有把计数换算成
纳秒收益。

下一步是在单独授权后，用带有子进程环境记录的正式 speed 测试测量这一项。上一批正式
结果的 strong 环境变量没有进入 provenance，新的启动证据已记录该变量，避免把策略
激活状态再次留作未验证项。

## 2026-11-16 fresh 构造入口正式结果

新入口的正式 run 已完成，五个 JsBradge 子进程都记录了 strong wrapper 环境变量。
`scene_churn` 几何均值比为 `1.146024`，上一批为 `1.145660`，两者差异约 `0.03%`，
当前批次没有显示可测收益。

本批可用物理内存为 `6.4–7.7 GiB`，上一批为 `18.8–19.8 GiB`。committed 也由约
`30–31 GiB` 变为 `41.7–43.0 GiB`。绝对耗时变化不能归因于 fresh provider，且本批
不能作为该步骤无效的证据。下一步应在内存条件重新可比后做受控 A/B，保持 strong
环境和 Host/V8 不变，再判断这两次构造状态 ptrcall 的实际时间占比。

