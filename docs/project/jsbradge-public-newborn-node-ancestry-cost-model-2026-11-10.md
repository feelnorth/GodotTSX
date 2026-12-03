# 新建 Node 的归属状态在原安全点收敛

2026-11-10，实现前设计。范围为 Windows V8 speed 和公开 GDExtension，基线为 a00b。

## 完整调用链与差距边界

**实测（来源和源码核验）。** a00b 与 5f22 的四份 Runtime 源码差异只接通了显式销毁的第二次准入减法。共同 Host、V8、双方业务入口和合同一致。GodotJS 的全部生成输入相同。JsBradge 的生成输入差异限于 Runtime、来源清单和 Windows 工程中资源清单的生成时间与临时源目录。

| 场景中的阶段 | 5f22 | a00b | GodotJS |
| --- | --- | --- | --- |
| 构造与发布 | 生成的 V8 构造回调、arena 预留、公开 ClassDB 创建及 postinitialize、PublicBinding 关联、ObjectID／实际类型／Node 归属快照、pointer map／wrapper／journal | 同 5f22 | `ClassDB::instantiate`、`bind_godot_object`、ObjectDB／Global 及实例 binding，不读取新对象的 parent/tree 以决定 JsBradge 的孤儿回收 |
| 挂接与脱离 | required-Object 生成入口校验 receiver 与参数、公开 ptrcall、存活与 journal 完成 | 同 5f22 | `_godot_object_method` 的 ObjectDB 接收者验证、Variant 转换、`MethodBind::call` |
| 读父节点 | 零实参签名、公开 ptrcall、原生返回及 pointer map 已有 wrapper | 同 5f22 | `MethodBind::call` 的 Variant 返回、ObjectDB 已有 wrapper |
| 普通连接及回调 | 64/512 个节点用预建 Callable 经普通 `Object.connect`，原生 `tree_exited` 触发回调 | 同 5f22 | 普通 `Object.connect` 及相同原生信号语义 |
| 显式销毁 | arena 准入／tombstone、provider 重查 association 和 Ref 类型、公开 `object_destroy`、原生确认／回收 | 符合条件的 JS 自建 Node 从已准入 arena 直接进同一个公开 `object_destroy`，回调及取消恢复照旧 | 环境验证后进 `Object::callp`，析构回调同步撤销 ObjectDB |

**实测（已有非计时）。** 两库的场景执行段每轮 20,480 个构造／释放事务，另有 256 次持久节点的父节点 identity 检查。两版各 40 轮都记录了 819,200 次新生 journal 入队和取消、829,440 次 identity 命中、零 arena 状态查询和零压力扫描。普通连接没有新增受管 Signal 缓存。零 arena 状态查询并未覆盖 provider 构造时在 `write_binding_state` 内调用的 `get_parent`／`is_inside_tree`。a00b 的 819,200 次新销毁入口都与原生确认对齐。[a00b 前置验收](../../artifacts/windows-v8-public-gdextension/20261110-01/验收结果.md)

**由实测推导。** 正式两批中，本方场景增加 127.17 µs，对侧增加 126.44 µs，绝对差距由 0.310223 ms 变为 0.310949 ms。不同槽位的绝对差距有增有减，场景上界由 1.2164 升至 1.2311。未改代码的 GodotJS 及本方 25 项绝对耗时都上升，业务进程可用物理内存范围由 7.59–9.22 GiB 变为 4.92–7.22 GiB。可以确认跨批机器状态不同，且删步确实进入生产链。两批缺少同环境交叉版本及按场景的 GC 停顿、核心周期和缺页记录，无法把净变化在代码、GC、调度和内存之间分账。这里没有可继承的组件耗时。[正式原值与复核](../../artifacts/windows-v8-public-gdextension/20261110-01/formal-20261110/result-audit.json)

## 只删除构造时的归属采集

**设计（待验证）。** 仅当公开 provider 构造出实际非 Ref 的原生 Node、当前是主线程的活跃 JS 回合、已有 V8 receiver 的直接构造路径可以把同一代记录交给原有 newborn journal 时，省略构造 attach 后的 `get_parent`／`is_inside_tree` 两阶段读取。真实 Node 类型、ObjectID、构造及 postinitialize、绑定关联发布、原 pointer map 与 wrapper publication 都保留。只接受 provider 内部的显式省略结果，普通 attach、外部物化、Ref、测试替身、无 journal 和 compact 继续交付完整快照。

省略状态的记录在发布 receiver 前以原 epoch/generation 加入现有有界 journal，预约保持强根。`bind_wrapper` 创建 Global 后沿用已有的「已入队则保强」分支。查询未完成的 `node_attached` 初值只决定进入保强分支。它不用于判断可自动销毁，也不当作对 Godot 父节点的断言。活过本回合的记录照原逻辑在安全点查询真正的 parent/tree。像场景周转中回合内显式销毁的 Node 直接取消 journal，所以省略的快照没有延后补做。此规则依据构造来源、所有权和现有 journal 状态，适用于满足条件的任意原生 Node 子类。

### 线程、失败和回收

- 公开 ClassDB 可执行 native postinitialize，也可重入，因此容量在构造返回后再确认。若已有队列满或无法完成准入，先取得完整归属状态再发布 wrapper。非 Ref 分类来自返回对象的真实 cast，而不是类名白名单或「新对象必定未挂接」假设。
- 入队、根的投影、退队均在现有 owner 线程。保留记录所有权、同 arena、generation/epoch、binding active 和 native death 的验证。没有新增身份表、对象地址缓存、锁、线程或跨 ABI 的状态位。
- 挂接、脱离、同步重入、外部 native-free 通知继续走原协议。压力扫描只用确认的 attached 状态解除保根，失败或 detached 仍保留队列。安全点必须在成功查询或确认失效后才移除记录。查询失败保留该记录及强根，下一次已有安全点或 teardown 可重新收敛。关闭顺序仍是先收敛 journal，再关 provider session。
- 自动回收在消费活记录的归属状态前必须查询真实状态。若已提前入队而构造发布失败，先撤回队列资格，再走原 abort、identity 清理和回收。显式释放继续以原生回调确认，`PREDELETE` 取消后走原 ObjectID 和状态恢复。确认死亡后无须采集其 parent/tree。

## 五维成本和验证门

| 维度 | 判断 |
| --- | --- |
| 性能 | 删除构造时完整的动态归属读取，复用原来每个短命 Node 已有的一次入队与取消。新增构造分流及容量判断，冷回退可能多一次 association 检查。真实份额待测 |
| 包体 | 可选 speed，少数共享函数与一个 probes 计数。无每类生成、record 新字段或长期分配。以两份 DLL 的实际字节数验证 |
| 平台 | 仅 Windows V8，产品运行于官方 Godot。Android V8 需独立验证其公开接口和 owner 条件。微信和抖音不继承 DLL 路径，均继续冻结 |
| 维护 | 复用当前 attach、journal 和回收门。只新增内部状态采集选择及失败保根顺序，维护边界为直接构造与 journal 的封闭交接 |
| 正确性 | 保留 public ABI 与 Node 真实状态查询能力。验证回合内创建销毁、活过安全点、队列压力、查询失败、取消销毁、外部销毁、Ref、GC 和退出归零 |

令 `f` 为可删归属读取的实际占比，`h` 为新准入和回退的摊销开销，上限为 `1/(1-f+h)`。以 a00b 当前对侧作固定预算算术，场景点估计从 1.1872 到 1.05 需要本方整体约 11.56% 的下降。一次构造可删的步骤数不提供 `f` 或 `h`。即使 GodotJS 补齐该生命周期能力，官方 Godot 插件部署、类型化 SDK、构建诊断和脚本热重载仍有独立价值。

先验证安全点失败保根和构造退回完整快照，再执行原 57 项所有权、官方模板与编辑器各 13 项原正确性、release 与 probes 各 25 场景 × 40 轮完整非计时。逐轮核对新入口及释放/回收，保持原负载、300／420 秒和内存上限。正式测试单次授权。

## 实施结果

**实测。** `2874` 的目标文件证实 provider 在实际 Node 类型验证后绕过 `node_attached`。release 增加 1,536 字节，单个对象 record 无新字段。真实宿主的压力用例确认 65 个脱离节点中 64 个延迟，队满的下一例执行完整快照。安全点查询失败保留强根与同代队列项，后续读取成功才恢复实际根策略。该失败处理使用原共享 speed journal，省读入口限于 Windows 公共 provider。[机器码](../../artifacts/windows-v8-public-gdextension/20261110-02/compiled-ancestry-route.json)

**实测。** 两种官方宿主各 13 项原正确性、57 项所有权与两库各 25 × 40 完整非计时通过。`scene_churn` 的 819,200 个短命节点全部省略构造归属读取，原生确认、identity 撤销和 journal 取消逐轮一致。执行段没有补做归属查询。对象创建与释放的 400,000 个节点同样通过。新 DLL 的耗时份额和是否满足场景预算仍待正式对照。[前置验收](../../artifacts/windows-v8-public-gdextension/20261110-02/验收结果.md)
