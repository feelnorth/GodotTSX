# Windows V8 脚本实例运输减法

2026-11-20。实施基线是封存的 a680bf95。Windows speed 使用官方 Godot 4.6.2 的公开 GDExtension。比较使用现有 b6c6 Host 和 V8 13.6.233.17。

## 删除的工作

**源码核验。** 实际篮球对照的热切场到可投篮 P95 为 3.356 ms，GodotJS 为 1.037 ms。常态帧间隔 P95 为 17.858 ms 和 16.933 ms。每次新脚本 READY 都执行配置打开、解析和加载参数组装，随后才检查 bundle 是否已经加载。原生脚本实例的登记、分发和注销向 V8 发送文本 JSON，并将返回值往返转换。分发前为设置调试状态另编译一次脚本。GodotJS 从模块和方法缓存取得对象与函数后直接调用。裸 Node 周转及正式逻辑帧的计时体未覆盖这一链路。

- 已加载相同 bundle 时，跳过文件访问和整份加载参数构造。首次装载或切换 bundle 沿用原读取顺序、诊断和事务。
- 在 Windows V8 speed 的三个 ScriptInstance 消费点，把兼容原形状的数据构造为本地 JS 值。原本需要特殊 JSON 语义的形状继续用既有转换，包括特殊 Variant、非常规键、循环数据和带访问器或 toJSON 的返回值。选择旧转换发生在可观察的用户调用前，返回转换只检查数据属性，观测到不支持的形状后只执行一次原有序列化。已转换的对象引用仍走原物化和 identity。
- 调试状态的赋值函数在当前 V8 context 编译一次。每次调用提交当次的状态数据，保留对全局赋值的语义、调试记录和重入时序。特殊形状交给原语义。保留原函数前后的 job checkpoint、VariantCell 释放和 Promise 返回协议。保留当前通知分布，因空更新也会推进会话定时器。

## 安全与成本

- **由源码推导。** 减法应用在所有使用同一 ScriptInstance 登记和生命周期入口的脚本，收益随脚本实例数和实际回调数变化。保留沿用的脚本记录、日志、错误对象以及数据访问。大小为 n 的直接纯数据仍需遍历 n 个成员，去掉完整 JSON 字符串分配与解析。对象引用的类型、owner thread、运行 epoch、generation 和回收仍由既有 registry 与 arena 校验。新持久句柄只有每个 V8 context 的一个赋值函数，在 dispose 时和该 context 一起撤销。不额外持久化业务对象或建立指针索引，地址复用及同步销毁的准入不变。
- **由源码推导。** 只有 Windows V8 speed 启用结构化和预编译运输。加载判断的顺序调整不依赖平台 API，其它编译目标沿用原运输。Android、微信和抖音冻结，适用性和成绩未验证。无新增生成桩、构建依赖和包资源。真实 DLL 与 section 差值在构建后核对。维护边界是一个窄的纯数据运输和既有兼容路径，不复制 SDK 生命周期。
- **未验证。** 找到的步骤在原 P95 的独占比例 `f` 尚未测量。理想加速上限用 `1 / (1 − f)` 表达，不能从 2.319 ms 的整场差额取得 `f`，也不把逻辑帧或裸 Node 的结果当成此链收益。对手采用同样的运输后，项目仍能在官方 Godot 部署，并保有 TS 构建、源码诊断、跨场会话和事务热重载能力。

先核对非计时创建、入树、清场、真实待补球、Promise 顺序、异常及热重载回滚，复用原完整非计时验证。验证通过后，通过同批篮球回放比较封存 a680、修复和 GodotJS。正式 25 项和原门槛仍走单次授权。

## 首次脚本登记的对象物化

**实测。** 7dab 的首球 `addChild` 中位耗时是 294 和 263 µs，GodotJS 两次都是 23 µs。逐窗扣除球脚本的嵌套 READY 派发后，7dab 剩余区间的中位数为 176 和 156 µs。剩余区间覆盖原生入树、登记与返回，当前仍缺这些步骤各自的独占耗时。

**源码核验。** READY 先登记原生对象，再登记 TS 实例。`payload_store` 的记录供热重载复接对象使用，类型化 registry 的句柄在脚本记录撤销时释放。当前 V8 接收 `object` 引用字典，递归扫过整个参数树，再按标记和句柄物化 wrapper。控制台收集另行编译读取函数并解析 JSON，位置在 READY 派发内。观察应把实际 wrapper 物化从递归扫描中扣出，并单列控制台收集。

**待验证的方案。** 仅在 Runtime 自己生成的、形状受控的脚本登记入口，将已验证的类型和句柄交给现有 V8 wrapper 物化路径，直接填入参数的 `object`，删除该对象引用字典在 JS 中的构造、反解及完整参数树的第二次遍历。任意扩展参数、用户可观察的属性访问及公开字典入口仍走原合同。新入口适用于所有使用同一原生 ScriptInstance 登记的脚本。成功后提交原登记记录，失败沿用原清理和回滚顺序。

**由源码推导。** 这条路径需要复用原句柄 retain、类型约束、owner thread、Runtime epoch 和回收检查，绑定被撤销时仍同步失效。wrapper 继续通过原 identity map 发布，weak 策略和地址复用语义沿用现有实现。脚本记录及 Variant 对象引用仍为热重载持久保存，地址或 wrapper 都不跨 context 缓存。维护成本是一条窄的内部入口和现有通用入口的回归验证。初始目标范围为 Windows V8 speed，包体成本预期是少量路由与实参构造代码，须以链接产物验证。Android V8、微信和抖音继续保留原分派，这三个冻结平台无本轮性能结论。即使参照实现补齐同样的登记减法，产品仍可在官方 Godot 上部署并保有源码诊断、回滚和跨场景会话。

先在 7dab 同源探针上用一份隔离篮球工程测量。使用单线程嵌套区间，把相同切场内的对象登记、参数构造、完整扫描、真正的 wrapper 物化、JS 调用及控制台收集分别记账。通过 `f = 可删区间 / 同一切场耗时` 计算逐窗 Amdahl 上限 `1 / (1 − f)`。本次先获得可删区间的保守上界，确认有收益再进入实现。完成真实篮球正确性和原完整非计时验证后，正式对照仍单次授权。

**实测。** Windows 测试探针 `8b0efc4d` 复用 7dab 同源文件与构建输入。隔离项目在共同 b6c6 Host、V8 13.6.233.17 及显式 weak 下完成一进程、24 次热切场。投篮、补球、卸载与定时器取消通过。球脚本中位耗时为原生对象登记 12.2 µs、TS 登记 92.8 µs、实际 wrapper 物化 1.2 µs。球和管理脚本两次登记的“引用字段转换加上扫描除去物化”逐窗相加，中位上界为 32.9 µs。四次生命周期控制台收集逐窗相加，中位为 142.2 µs，覆盖作业检查、脚本求值和 JSON 读取。

**由实测推导。** 在同一切场逐窗计算，引用往返典型可删占比上界为 1.73%，理想加速上界约 1.018 倍。其中仍包含要保留的属性写入，所以实际收益低于这个上界。暂缓改造登记路径，现有对象登记、identity 和热重载复接合同继续作为基线。

**未验证。** 第 3 次切场有 7.319 ms 落在管理脚本 `object` 字段转换内。探针记录的是墙钟时间，无法判定这次停顿来自字段处理、GC 还是线程调度。原始样本完整保留。控制台环节的总时间可支持进一步定位，尚无法作为删除编译与序列化的净收益。探针报告位于 `.generated-checks/script-instance-transport-20261120/registration-probe-eeyVpb/replay-CBC9EF/report.json`。

## 控制台收集的执行与结果读取

**源码核验。** 每次收集沿用同一个固定脚本。`evaluate` 进入当前 context 并执行前置作业检查，调用 V8 编译入口，运行脚本取走队列并 `JSON.stringify`，随后执行后置作业检查和 Godot JSON 解析。重入可以发生于日志参数格式化、队列属性及 `JSON.stringify` 的访问中。日志在原时间入队，脚本先替换队列，再对取走的内容序列化。原队列存在普通日志之外的合法 JSON 表现及 JS 可观察访问。

**设计。** Windows V8 speed 的控制台读取首次编译后，将固定脚本句柄保留到当前 context 关闭。普通收集直接执行该脚本，前后作业检查、ScopedV8JsTurn、取队列和替换的顺序、JS 异常诊断与求值计数沿用原代码。开启调试钩子时沿用编译入口和原脚本发布事件。对返回文本精确等于 `[]` 的情况，直接返回空 Godot Array，删除原生 JSON 解析。其余文本沿用原转换和解析，保留非空日志、Unicode、getter 和 `toJSON` 的实际语义。

**由源码推导。** 删除的是热路径的重复编译步骤与空结果的解析步骤，适用于所有共用这一控制台读取的生命周期、信号和消费方。缓存归当前 V8 isolate/context 所有，销毁顺序先撤销脚本句柄，再销毁 context 和 isolate。它只引用固定脚本，没有新的 Godot 对象绑定、引用保活、跨线程访问或地址查找，identity、ABA 和回收保持原协议。只在 Windows V8 speed 增加一个句柄及少量分支，包体以链接后的 release 差值为准。compact、Android V8、微信和抖音保留现有执行及解析。维护成本是固定脚本的 context 生命周期与少量兼容检查。即使 GodotJS 补齐同样的日志功能，官方 Godot 部署、TS 构建、源码诊断和热重载事务仍是产品能力。

**由实测推导。** 在原 24 次篮球切场逐窗计算，完整控制台收集占总耗时的中位比例为 6.48%，对应理想 Amdahl 上限约 1.069 倍。改动只删除其中部分工作，性能验收以同批实际输出为准。先在官方 Godot 上对照正常、空队列、getter、异常及 Promise 的日志和顺序，检查每个 context 的编译次数。再跑篮球对照与原正确性和完整非计时验证，正式测试仍单次授权。

**实测。** 发布 DLL `67e854a7` 为 70,347,264 字节，比 7dab 增加 512 字节。探针 DLL `75c1acfc` 在同一产物中切换旧实现与缓存实现，保持原篮球动作，按旧、新、新、旧交错。每次控制台收集中位数从 26.25 和 23.98 µs 降至 13.47 和 14.50 µs。两个新路径进程的切场窗口分别命中 144 和 142 次缓存，均无重复编译。发布 DLL 的独立四进程对照中，原 7dab 与 67e8 的切场中位数为 1.438 和 1.489 ms，P95 为 1.887 和 1.900 ms。收集减法有实测收益，整场改进仍待验证。

**验收。** 官方 Godot 的日志顺序、空结果、getter、`toJSON`、Promise、异常栈与热重载历史和 7dab 一致。切换 context 前后累计编译次数为 1 和 2。真实待补球卸载、重载回滚、载荷与返回值对照通过。原 14 项中 11 条命令直接通过，两份绑定计划以当前来源凭证和原报告断言复核，一项复现既有静态范围断言。两份 DLL 的原 25 场景 × 40 轮非计时回放均通过，退出 arena 与 Host 绑定均归零。17:00 前 7dab 的超时证据继续保留。正式性能资格沿用原合同。

证据位于 `.generated-checks/script-instance-transport-20261120/candidate-ZTBZ7t` 的 `console-check-28N0gk`、`console-ab-probe-oe5CFI` 和 `console-ab-release-CSElGJ`，完整正确性和回放回执位于 `candidate-QiMGKI/validation.json`。

## 会话定时器与脚本处理通知

**实测。** 67e8 在同一 b6c6 Host 上跑原篮球玩法。六球窗口包含 8 个普通帧和 7 个物理帧，记录 105 次脚本通知。90 次来自六个没有处理钩子的球节点，7 次来自管理脚本没有实现的物理处理。GodotJS 的球节点两个处理开关均关闭，管理脚本只开启普通处理。JsBradge 保留空球回调时会触发零延时定时器。关闭全部脚本处理后，Runtime 自己仍开启 `_process`，定时器保持待处理，直到恢复一个球节点的普通处理。

**源码核验。** `JsBradgeScriptInstance` 构造时按 `autoProcess` 设置开关，随后 Godot READY 依据 `has_method_func` 的肯定回答启用两个处理方法。每次通知进入 Runtime，安装调试状态、转运完整事件、推进会话计时、分派业务方法并记录结果。`JsBradgeRuntime::_process` 目前只处理 Variant 安全点。GodotJS 在 `GodotJSScriptLanguage::frame` 调用环境的定时器驱动，脚本对象的 `has_method` 依据实际方法。JsBradge 已有公开 `ScriptLanguageExtension::_frame` 入口，Runtime 本身也有公开 Node 处理回调。

**实测原型。** 隔离工程由单一会话入口驱动原 JS 定时器，并在 READY 后恢复显式关闭的自动处理。相同 8 个普通帧与 7 个物理帧内，脚本通知从 105 次变为 15 次。会话驱动开启时，全场脚本处理均关闭仍可触发定时器。验证了原投篮、补球、待补球卸载、热重载保留同一球、重载后首投与补球及最终清理。原型借用公开 SceneTree 帧信号和 67e8 运行路径。数据是调用计数。

**设计边界。** 将计时驱动归会话，自动处理服从已有脚本声明，保留业务在 READY 或后续显式开启处理的能力。继承原绝对截止时间和任务队列，场景离树仍先撤销 `BehaviourTimers` 所有权，重附和热重载使用原 context 生命周期。真实实现需要验证暂停与不同 ProcessMode 的策略、回调内销毁和重入、多个会话的隔离及旧队列同步撤销。候选在 Runtime 自有节点或公开 `_frame` 驱动，不增加 Godot 对象 identity 表或跨线程缓存。发布包仅增加一次会话推进和声明处理逻辑，实际包体由构建确认。首轮限定 Windows V8 speed，compact、Android V8、微信和抖音沿用现有路径。维护成本主要在约定一个会话帧点和复用已有撤销测试。GodotJS 已有相似的独立推进，官方 Godot 部署及 TS 工具链仍为 JsBradge 产品能力。

**由源码推导。** 原路径允许前一个 Node 回调创建的到期定时器在同帧后续 Node 回调之前执行。集中帧推进会改变这个相对顺序。实施前须明确是否将会话帧点作为调度合同。计数下降 85.7% 只描述脚本通知，Amdahl 上限须用同一帧内实际可删 CPU 时间比例 `f`，并计入新增推进成本。67e8 是本路线的对照 DLL，正式验收继续按原 `scene_churn` 合同执行。

计数凭证位于 `.generated-checks/script-instance-transport-20261120/lifecycle-counts-jvcifz/report.json`，会话驱动原型位于 `lifecycle-scheduler-vEHuIj/report.json`。

### Windows V8 speed 实施

采用 Runtime 节点现有的公开 `_process` 回调作为自动定时器帧点。定时器到期时间继续由现有 JS 队列和 `Date.now()` 决定。原 `setTimeout` 入队后唤醒当前 V8 会话，Native 仅保留一个待处理提示，空队列的帧直接返回。每个会话的自动推进在每个普通帧最多进入一次 V8，沿用 owner-thread、JS turn、前后 job 检查和 VariantCell 排空。会话节点的 ProcessMode 决定是否推进。ScriptInstance 的离树、重附、失败回滚和旧 context 撤销继续由原事务负责。公开 `dispatch_behaviour_event` 的显式手动更新保留兼容行为。

**删除范围。** 自动 PROCESS/PHYSICS 通知不再逐节点反复遍历同一计时器队列。Godot 在 READY 时覆盖 `autoProcess false` 的两个开关，ScriptInstance 在构造 TS 实例和调用 READY 前恢复声明状态，业务仍可按原 Node API 显式开启。保留现有的自动开启脚本和其动态钩子。这个范围覆盖所有遵守同一声明的脚本，导出项目与编辑器运行工程使用相同路径。

**线程、ABA 和回收。** 新增状态归当前 V8Runtime 和 context，唤醒函数仅存在于该 isolate 且只设置待处理提示。关闭或重载时按原 teardown 次序停止 Runtime 处理并清除提示和帧序号。JS 执行期间沿用现有进入检测和 PREDELETE 取消；队列继续由 SDK 的实例 timer scope 同步撤销，提示可以保守多唤醒一次。无新的 Godot 对象记录、地址缓存或 Host 接口。零延时任务属于下一次合法会话帧点，在同一推进中新增的任务沿用原队列快照顺序。

**成本与限制。** 新增 Windows speed 的帧点、一次本地唤醒和错误记录代码。只是单一会话调度和已有生命周期开关，维护验证重点为 ProcessMode、同步重入、多个会话、重载回滚与卸载。其余三个冻结平台和 Windows compact 继续使用原路径。实际 DLL 差值、帧性能与局部独占比例由验证记录。即使引擎内置模块补齐同样结构，项目仍保留官方 Godot 部署与跨场会话/诊断。对照计数无法给出百分比提速。以同一帧的真实可删 CPU 比例 `f` 计算 `1/(1-f)` 上限，计入会话唤醒和推进的成本。正式 25 项继续按原授权与门槛。

### 9abe9f87 验收

**实测。** 发布 DLL 为 `9abe9f8771b5623962360c6d056cc41e3a53839dd13c5db6943c1eb46f22e7e1`，70,349,824 字节，比 67e8 多 2,560 字节。探针版为 `12a6ea996fca26b54fb1123fce9cb1492291684cb5ac93b1c01064aae361db64`。与 67e8 的构建输入指纹一致，112 个来源条目中只有这次实施的五个 Runtime 文件变更。使用公开 GDExtension 和显式 weak。

**实测。** 官方 Godot 4.6.2 的六球场景在 8 个普通帧和 7 个物理帧内记录 15 次脚本派发。对照 67e8 的 105 次，省去被动球上的 90 次空派发，管理脚本的 7 次空物理派发仍计入。所有脚本处理都关闭时，Runtime 的会话帧点仍可推进定时器。暂停、`PROCESS_MODE_ALWAYS`、后置微任务排入的零延时任务、异常记录及后续任务恢复、手动开启处理、隔离会话及清空旧队列均通过。回调重入 `dispose_runtime` 和 native `free` 均触发现有 `runtime_session_busy` 保护，原 epoch 存活。卸载后的旧节点、孤儿、脚本实例与记录均为 0。原球热重载后首投及补球通过，失败重载恢复后同一球仍可投篮。初次重入夹具未触达原生 `free`，保留失败目录 `native-scheduler-AeWSNu`，修正夹具后完成上述验证。

**实测。** 发布与探针两版各通过原 25 场景 × 40 轮非计时回放及退出清理。原 14 条正确性命令中 11 条直接通过，两份绑定计划使用原报告断言复核通过，一条复现历史源码范围断言。原退出码及日志保留。构建和验证用到的活动槽位已经按原哈希恢复。

**实测。** 带渲染的篮球回放使用共同 b6c6 Host 和 V8 13.6.233.17，按 GodotJS、67e8、9abe、9abe、67e8、GodotJS 运行。每版合计 720 个常态帧、48 次切场。同输入下投篮和补球次数一致，绘制调用均为 46。两个 JsBradge 版本的待补球取消和最终卸载通过。GodotJS 两次复现退出资源泄漏诊断，保留全部样本和日志。

| 篮球回放指标，ms | 67e8 | 9abe | GodotJS |
| --- | ---: | ---: | ---: |
| 普通帧间隔 P95 | 17.510 | 17.032 | 16.811 |
| 进入渲染前的帧窗口 P95 | 0.912 | 0.359 | 0.084 |
| 切场到可投篮 P50 | 1.570 | 1.508 | 0.609 |
| 切场到可投篮 P95 | 2.106 | 2.164 | 0.862 |
| 切场窗口内最长帧 P95 | 17.072 | 16.755 | 16.711 |
| 切场窗口内最长帧最大值 | 17.089 | 28.695 | 16.728 |

**由实测推导。** 两对交错回放的渲染前窗口 P95 分别从 0.908 降到 0.355 ms、从 0.916 降到 0.367 ms，支持常态帧减法。该窗口从 `SceneTree.process_frame` 到 `RenderingServer.frame_pre_draw`，覆盖进渲染前的引擎工作和等待。GodotJS 的语言定时器在绘制后推进，因此以整帧间隔对比用户侧表现。切场到可投篮的 P95 在两对中一升一降，仍落后 GodotJS。单个 28.695 ms 长帧保留。原 `scene_churn` 负载直接周转原生 Node3D，须按原合同独立验收。本轮正式计时批次为 0。

验证记录位于 `.generated-checks/script-instance-transport-20261120/candidate-d1kVJf` 的 `validation.json`、`native-scheduler-hxw4Wk/report.json`、`field-correctness-iZ2otr/report.json` 与 `scheduler-court-jn5yp2/report.json`。

## 将调试探针准备移出未调试的自动生命周期

2026-11-21，Windows V8 speed，实施基线 `9abe9f87`。

**实测。** 同一批篮球回放中，`change_scene_to_packed` 返回前的中位窗口为 JsBradge 493 µs、GodotJS 265 µs。这个窗口包含新场景实例化和旧场景同步退出。提交后到 `scene_changed` 的中位窗口为 995 µs 和 332 µs。`scene_changed` 到可投篮检查的中位窗口为 13 µs 和 12 µs。更早的 `7dab` 阶段记录直接观测到管理器和首球的 READY 与退出派发。四次派发从进入 `call_typed_lifecycle` 到开始 V8 业务调用运输的逐窗总和 P50 为 192.1 µs，包含 payload、历史和调试准备。该区间不能单独给调试准备定价，也不能用作 9abe 的独占耗时。

**源码核验。** GodotJS 的 `GodotJSScriptInstance::callp` 进入已绑定对象和已加载类的方法分派。JsBradge 在实际 typed lifecycle 调用前重建 source-line breakpoint 状态，转换为本地 JS 数据，额外进入一次 V8 运行内部赋值函数，执行前后 job 检查并返回诊断信封。`__jsbradgeNativeDebugProbe` 是内部状态的消费者，已加载的篮球 bundle 未声明调试插桩。IDE 断点、调试 VM hook、手动分派和插桩 bundle 有独立的启用入口。

**设计。** 公开 `call_typed_lifecycle` 与 `dispatch_behaviour_event` 继续交付完整调试状态。Windows speed 自动 ScriptInstance 通知在普通会话中省去整次专用调试状态准备和 V8 调用。会话一旦配置过断点、声明插桩或启用调试 hook，就使用原准备路径直到普通关闭。在调试暂停或单步状态也使用原路径。这个保守边界使移除最后一个断点的下一条通知沿用原赋值和清理顺序。隐含的 `__jsbradgeNativeDebugState` 属于内部调试协议。需要该状态的插桩 bundle 通过当前 manifest 能力声明接入，不改 SDK 和用户生命周期签名。

**由源码推导。** 删除整次与业务分派分离的调试状态构造、转换、V8 入口及返回值包装。业务调用自己的检查点、对象存活与 identity 契约、同步撤销和诊断事件仍走原路径。布尔状态随 Runtime 所有者线程和会话销毁，既无对象地址也无 JS 句柄，无 ABA 与新回收协议。调试期间保留原实现，重新加载仍按原事务处理断点和调试设置。只对 Windows V8 speed 自动通知启用，Windows compact、Android V8、微信和抖音保留现有路线。维护成本是一处自动通知入口标记和已有调试启用点的一位状态，预计无生成桩与 SDK 包体增量，DLL 实际大小由链接产物核对。

**成本上限。** 在历史记录的同一切场窗，以四次完整准备区间累计值作为可删占比的上界 `f`，逐窗中位数为 9.03%，对应理想加速上限约 1.099 倍。其中记录构造和事件历史继续执行，实际收益须用当前 DLL 的篮球对照验证。裸 Node3D 周转不包含该脚本通知，仍需独立按原合同签核。即使 GodotJS 提供同等诊断，JsBradge 仍可通过公开 GDExtension 在官方 Godot 交付编译诊断与事务热重载。

### 7fc8eba6 对照及处置

**实测。** `7fc8eba63bb8457655b3912c57d2d2c017c960adfc60a60489d73f95fc59fc34` 为 70,350,336 字节，比 `9abe` 大 512 字节。构建输入相同，来源变化限于 `core/jsbradge_runtime.cpp` 和 `core/jsbradge_runtime.h`。采用官方 Godot 4.6.2、公开 GDExtension 和显式 weak 验证。普通场景的专用调试状态安装和编译均为 0。动态添加 source-line 断点后的 4 个普通帧全部命中，清除断点后命中保持 4 次。声明插桩的工程安装 19 次、编译 1 次。回调内销毁保护、卸载和在途热重载、首投与回滚通过。

**实测。** 两份 DLL 均通过原 25 场景 × 40 轮非计时回放。原正确性 14 条命令中 11 条直接通过，两条绑定计划通过原报告断言复核，一条复现历史源码范围断言。六个带渲染的比较进程按 GodotJS、9abe、7fc8、7fc8、9abe、GodotJS 运行，固定共同 b6c6 Host、V8 13.6.233.17 和 60 FPS。两个业务模块只在 GodotJS 一侧替换 SDK 导入，11 个资产文件逐字节相同。两份 JsBradge 产物通过投篮、补球和清场，GodotJS 两轮记录退出资源泄漏诊断。

| 篮球回放指标，ms | 9abe | 7fc8 | GodotJS |
| --- | ---: | ---: | ---: |
| 常态帧间隔 P95 | 17.005 | 16.978 | 16.784 |
| 进入渲染前的帧窗口 P95 | 0.350 | 0.321 | 0.085 |
| 切场到可投篮 P50 | 1.458 | 1.454 | 0.719 |
| 切场到可投篮 P95 | 1.654 | 2.067 | 1.011 |
| 切场提交至 `scene_changed` P95 | 1.143 | 1.455 | 0.657 |

**由实测推导。** 两对的渲染前窗口均缩短，切场到可投篮 P95 分别从 1.683 升至 2.067 ms、从 1.615 升至 2.006 ms。7fc8 的 48 次切场中有 6 次超过 9abe 的最大值 1.827 ms。其中两次最大样本分别落在提交后与同步提交窗。两对的提交后 P95 都升高。现有阶段记录无法把长尾进一步归因于某个回调、GC 或调度。保留用于验收的 `9abe`，将 `7fc8` 的源码与 DLL 封存。本轮两个活动源码文件已按 `9abe` 构建记录恢复原 SHA。正式计时批次为零。

**源码核验。** Godot 的提交后窗口先释放旧场景，再把新场景挂树并发出 `scene_changed`。项目的 GodotJS 适配在 `_exit_tree` 中调用退出和销毁业务逻辑，随后由引擎删除脚本实例。JsBradge 允许同一脚本对象离树后重附，因此在真正销毁时独立撤销脚本登记。历史 `7dab` 的切场窗内，两个注销区间合计 P50 为 142.2 µs，管理器 READY 含嵌套首球 READY 的区间 P50 为 1093.6 µs。后续可以核对已登记实例是否能直接接收句柄和实参，避免重复运输类信息与 owner，同时保留完整登记和最终注销语义。这些历史区间是包含实际工作在内的窗口，不能当成新版本可删除的开销。

产物、两份实际源码、完整非计时验证与六进程原始样本位于 `.generated-checks/script-instance-transport-20261120/candidate-zRIry6`，报告在 `scheduler-court-Attd3r/report.json` 与 `field-correctness-8tRPNg/report.json`。

## 已登记脚本的生命周期实参

2026-11-21，实施基线为 `9abe9f87`，公开 GDExtension 和 Windows V8 speed。

**源码核验。** 默认 SDK 在 `registerTypedInstance` 消费 owner、类名等登记资料。`dispatchNativeTypedLifecycle` 对已登记的 READY，以及 PROCESS、PHYSICS 和 EXIT_TREE 只用句柄、方法和实参。只有 READY 找不到脚本时会用元数据启动兼容登记。JsBradge 每条通知仍转换整个 `script_records` 条目并递归寻找 typed object。GodotJS 则把已登记的对象和脚本方法直接传给 V8 调用。

**设计。** 默认 SDK 在能识别新 Windows Runtime 时提供内部的已登记调用入口。只用于引擎自动通知中无参数的 READY／EXIT_TREE 和单标量 PROCESS／PHYSICS。完整登记、调试状态、事件历史、Promise、错误和最终注销仍经原合同。V8 先执行原前置检查点，核对当前 dispatcher 仍是 bootstrap 函数，以及当前对象上有匹配的 SDK 能力。SDK 核对其方法未被替换，由当前已有的实例表判断句柄。无记录或自定义分派时，在执行业务前返回旧路径，READY 的兼容登记继续收到全部元数据。输入信号、公开字典入口、旧 SDK 也走原运输。

**线程、ABA 与回收。** 缩短数据之前，仍按原 registry 的 generation、类、ObjectDB 和临时 retain／release 做接收者准入，只接受原 arena 的 owner-thread identity 命中，并保持已发布 wrapper 的 V8 Local 到本次调用结束。没有命中或 wrapper 已回收时由原路径完成物化。完整包的额外资料须为已知纯数据，原型上的 typed-object 标记变化进入原递归载荷，以保留访问器。SDK 拒绝后才进入原运输，业务抛错或 Promise 返回绝不回退重放。新持久句柄只保存 bootstrap 函数，按现有 context 生命周期释放。对象和 SDK 实例表继续由原协议拥有，无额外 identity 索引。保留原调试轮次，避免把上次实验的变更混入同一产物。

**成本模型。** 历史 `7dab` 四个生命周期同窗的输入转换和递归解析累计 P50 为 145.5 µs，逐窗占比中位 6.27%，Amdahl 理想上限约 1.067 倍。这个区间还含须保留的工作，只用于判定整个优化所能覆盖的范围。它适用于任意采用默认 SDK 的同类脚本，收益随通知数增长。维护成本集中在一个内部能力版本及旧输入合同，发布体积增量由构建确认。Windows compact 不选这条入口，Android V8、微信和抖音使用现有运输。冻结平台不做构建、同步或验收。即使参照实现补齐同等能力，官方 Godot 部署、TS 诊断和事务热重载仍是产品价值。

先做非计时入口、等价和回收验证，再用同一 SDK 交错比较 `9abe`、候选和 GodotJS 的实际篮球切场。原 25 场景非计时与正式性能资格保持独立。

### faf175f1 篮球验收结果

**实测。** 发布 DLL `faf175f1fdec86b0ca3772373f06e3498867b743702915aa274f4da9125f0cfa` 为 70,355,456 字节，比 `9abe` 增加 5,632 字节。相同构建输入下，来源变化限于 Runtime 核心与 V8 后端的四个文件。篮球工程的 `behaviour-runtime.js` 由 TypeScript 5.6.3 编译，SHA256 为 `a95885f96c2d29572baa7db411bc308d7e58042bf04c496751a7d2e3ddf6b63b`，比原工程模块多 2,795 字节。两份 JsBradge 对照和官方 Godot 发布版验收工程均使用这份 SDK。

**实测。** 最终探针工程的常规窗口记录 990 次精简派发，同期保留 990 次原调试状态安装。改写全局分派和 SDK 分派方法时，兼容入口收到完整 owner 和源码资料，getter 次数与原调用规则相符。原型上的 typed-object 标记以及实例表 getter 均触发回退，未调用继承的描述符 `value` getter。模拟漏登记的 READY 恢复了经理与首球，故意抛错只执行一次，热重载后继续命中精简入口。旧 SDK、异步行为、定时器取消、首投、重入保护、完整回滚和卸载零残留通过。发布版与探针版各通过原 25 场景 × 40 轮非计时验证。原 14 条正确性命令中 11 条直接通过，两条经原报告断言复核，一条复现历史源码范围断言。

**实测。** 带渲染的六进程按 GodotJS、9abe、faf175f1、faf175f1、9abe、GodotJS 交错。使用共同 b6c6 Host、V8 13.6.233.17、60 FPS 和显式 weak。每版 720 个常态帧和 48 次切场。两份 JsBradge 的 SDK 字节、业务、输入与绘制调用一致，投篮、补球和卸载通过。GodotJS 两轮保留退出资源泄漏诊断。

| 篮球回放指标，ms | 9abe | faf175f1 | GodotJS |
| --- | ---: | ---: | ---: |
| 切场到可投篮 P50 | 1.677 | 1.490 | 0.654 |
| 切场到可投篮 P95 | 3.330 | 2.130 | 1.136 |
| 提交到 `scene_changed` P50 | 1.072 | 0.996 | 0.363 |
| 切场窗口内最长帧 P95 | 16.958 | 16.689 | 16.695 |
| 常态帧间隔 P95 | 17.162 | 17.160 | 16.988 |

**由实测推导。** 两对切场中位数分别从 1.658 降至 1.490 ms、从 1.697 降至 1.477 ms。两对 P95 分别从 2.700 降至 2.046 ms、从 3.820 降至 2.213 ms。9abe 本批有 11.235 ms 的长样本，分布和上一次用旧 SDK 的批次不同。合并 P95 有 1.200 ms 的下降，差值是本批端到端结果，缺少独占 CPU 证据将其全部归于删掉的运输。候选仍比 GodotJS 多 0.994 ms 切场 P95，提交后的窗口仍有明显差距。保留 `faf175f1` 与同一 SDK 作为篮球项目验收候选，同时封存 `9abe`。正式计时批次为零，原裸 Node `scene_churn` 门槛独立。

## 自动生命周期的诊断快照

**源码核验。** 共同 Godot 源码在提交后释放旧场景、挂入新场景并完成 READY，随后发出 `scene_changed`。GodotJS 的 `GodotJSScriptInstance::callp` 经已绑定的对象和缓存方法调用脚本，随调用返回业务值。JsBradge 在同一条 ScriptInstance 生命周期上还要提供事件历史、返回历史和内存报告。`JsBradgeScriptInstance::dispatch_typed_lifecycle` 丢弃 C++ 重载的返回值。Runtime 仍为自动通知创建事件字典、再次深复制已经隔离的 payload、将业务结果深复制到两个回执字段，并把一次 V8 堆采样组为字典后再次深复制。历史只由 `get_runtime_snapshot()` 展开，稳定性报告对历史只读条数。注册、注销、业务回调、控制台与错误发布均有独立消费者。

**设计。** Windows V8 speed 区分内部通知和需要立即回执的公开调用。自动通知进入原作业和业务链之前按序记录原 payload，结束后保留一份结果和当时的错误快照、耗时及句柄。在读取快照时再生成原事件字典和两个相互独立的结果字段。两条历史分别仍保留最近 200 条，公开分派与信号混排，重入时的进入顺序和完成顺序各自保持。V8 在原位置取同一份 `HeapStatistics`，用数值更新峰值，并在读取报告时生成原 `lastMemorySample` 字典。删除自动路径上整层诊断输出组装、重复复制及数组头部搬移。公开回执仍在调用返回时生成。注册、销毁回调、日志、同步错误发布、调试状态、作业检查点及采样次数保持原位置。

**安全与成本。** 按共用生命周期入口生效。事件引用的是本次通知已隔离且后续只读的原生 payload，记录无需在回放时重找对象、读取 JS 或解释 typed handle。本次通知后的字典快照、JS 结果与错误每次读出独立复制。记录不持有额外 registry lease、wrapper 或原生裸指针。对象释放、epoch、owner thread、ABA、重入及回收沿用原调用链，关闭与重载时在原清理点清空历史。内存采样记录只含数值。包体增量主要来自两种历史记录和快照物化代码，由 release 链接结果核对。维护成本是内部记录与现有快照字段的一次映射，补充混排、重入、容量、结果隔离、错误和采样回归。能力限定 Windows V8 speed。Windows compact、Android V8、微信和抖音延续原字典输出，冻结平台无本轮构建。即使 GodotJS 补齐同等诊断，官方 Godot 部署、TS 构建诊断和事务热重载仍具有独立价值。

**由实测推导。** 已保存的 24 个 `7dab` 窗口中，逐窗扣除 `instance.lifecycle` 内已单列的 V8 运输和控制台等子区间后，剩余区间中位数为 356.1 µs，中位占比 16.43%，该宽区间的理想 Amdahl 上限为 1.197 倍。剩余还含调试准备、调用控制、错误判断及采样，实际可省份额更小。这是历史同窗的上界，不能用来宣称 `faf175f1` 的独占耗时或填补全部 GodotJS 差距。先核对原快照合同和正确性，再用同 SDK 的带渲染篮球交错回放判断实际收益。正式 `scene_churn` 沿用原门槛和单次授权。

### fdd0ca5d 篮球验收结果

**实测。** `fdd0ca5d01a3ee881cfcc1f0e4e02140ccc4f3aeaa01a0c1e036722b79429dac` 为 70,367,744 字节，较 `faf175f1` 增加 12 KiB。构建输入和 SDK 字节一致，产物来源只变更 Runtime 核心与 V8 后端四个文件。测试使用官方 Godot 4.6.2、公开 GDExtension 和显式 weak。两版专项回执一致。212 次混合调用各保持原采样，两条历史分别保留最近 200 条，嵌套 READY 顺序、异常发布、结果隔离、卸载和关闭后的清理通过。专项夹具先纠正了未绑定的 C++ 入口和深层数值比较，两个先前失败均保留。已登记调用的 getter 与回退验证、投篮补球、首投、热重载和事务回滚通过。发布版和探针版各完成原 25 场景 × 40 轮非计时回放。原 14 条正确性命令 11 条直接通过，两条按实际产物报告执行原绑定断言，一条复现历史源码范围断言。

**实测。** 同一 b6c6 Host 和 V8 13.6.233.17 按 GodotJS、faf175f1、fdd0ca5d、fdd0ca5d、faf175f1、GodotJS 运行带渲染的篮球回放。每版 48 次热切场和 720 个常态帧。两个 JsBradge 版本使用同一 SDK，三方玩法、资源和输入一致，均观测到 46 个绘制调用。两份 JsBradge 各自通过待补球卸载并零退出诊断。GodotJS 两轮各保留 11 条退出资源诊断。

| 篮球回放指标，ms | faf175f1 | fdd0ca5d | GodotJS |
| --- | ---: | ---: | ---: |
| 切场到可投篮 P50 | 1.565 | 1.472 | 0.665 |
| 切场到可投篮 P95 | 3.199 | 2.075 | 1.070 |
| 提交至 `scene_changed` P50 | 1.091 | 1.021 | 0.383 |
| 切场窗口最长帧 P95 | 17.076 | 16.694 | 16.720 |
| 常态帧间隔 P95 | 19.694 | 17.052 | 16.943 |
| 进入渲染前的帧窗口 P95 | 0.358 | 0.361 | 0.088 |

**由实测推导。** 两对切场到可投篮的中位数分别从 1.485 降到 1.355 ms、从 2.045 降到 1.514 ms，同期提交后中位数分别少 83 和 248 µs。两对 P95 分别从 1.964 升到 2.153 ms、从 3.298 降到 2.062 ms，长尾改善尚未在进程间复现。`faf175f1` 第一轮的常态帧最长为 926.066 ms，原因未验证，保留该轮全量样本。合并 P95 下降是本批端到端结果，不能当作诊断组装的独占收益。采用 `fdd0ca5d` 作为 Windows 篮球验收候选，保留 `faf175f1` 对照。候选到可投篮仍比 GodotJS 多 0.807 ms P50 和 1.005 ms P95。原裸 Node `scene_churn` 门槛仍待正式资格，本轮正式计时批次为零。

产物、精确来源、正确性与完整回放记录位于 `.generated-checks/script-instance-transport-20261120/candidate-3aU7mb`，专项对照在 `diagnostic-history-2Gu4CK/report.json`，渲染对照在 `scheduler-court-42IC2N/report.json`，官方 Godot 验收工程在 `field-correctness-Zu7xjt/candidate-release`。

## 原生脚本登记与注销的成功回执

**实测。** 回读并验证六个进程各 24 个原始样本。提交至 `scene_changed` 的逐进程中位数按原顺序为 353、1026、943、1087、1335、455 µs。两对 `fdd0ca5d` 比 `faf175f1` 分别少 83 和 248 µs，分组内 `fdd0ca5d` 比 GodotJS 分别多 590 和 632 µs。两次控制进程也相差 102 µs。`fdd0ca5d` 的最短窗是 833 µs，GodotJS 48 次中有 47 次不超过 750 µs，余下一次为 1763 µs。数量与分布说明这批实现仍有稳定的窗口差距，批次和进程波动影响差值大小。现有样本只有窗口起止，未采集当前窗口内的独占 CPU、调度或 GC 证据。

**源码核验。** 两版 JsBradge 与 GodotJS 在共同 Godot 中都同步实例化主场景、移除旧场景，随后由 `_flush_scene_change` 删除旧场景、挂新场景、更新光标并发送 `scene_changed`。GodotJS 的脚本在实例构造时 `crossbind`，管理脚本在 `_exit_tree` 完成业务销毁，真正析构时从脚本集合撤销。JsBradge 在 READY 才完成脚本登记，在真正析构时运行 JS 注销和 `OnDestroy`。经理 READY 中的首球实例化、`addChild`、球脚本 READY 和首球状态都在提交后。旧场景切换前解绑、可重挂实例和最终销毁的时序属于业务合同。两份 JsBradge 在登记和注销链的额外工作相同。V8 在返回后执行原作业检查点，将扁平成功回执递归转换为 Godot 字典，经过运输信封和核心深复制。自动登记最终只读成功状态，自动注销的完整成功回执从未使用。公开调用仍消费完整回执。

**由源码推导。** 同一项目把部分工作放在窗口的不同一侧。GodotJS 的新主场景脚本 `crossbind` 和旧经理的 `OnDestroy` 发生在提交调用返回之前。新球则在新经理的 READY 内实例化，因此它的绑定仍落在提交后。GodotJS 适配保留 `Start` 的异步错误回调，JsBradge 还要在原检查点读取生命周期是否完成。完整切场结果必须同时看提交和可投篮端到端记录。现有数据无法给这些合同差异、Godot 原生工作和线程停顿逐项定价。

**设计。** Windows V8 speed 的内部 ScriptInstance 登记和最终注销使用状态。只在原调用、Promise 处理和 V8 检查点完成后，承认原 SDK 的纯数据同步成功形状。验证普通对象和原型、无 `toJSON`、全部参与序列化的字段和属性顺序。只读 own data descriptor，访问器、额外字段、Promise 信封、异常、特殊对象及其他形状一律使用原解码。成功只保留状态和可还原的句柄，移去 V8 至 Godot 的递归成功结果组装、运输信封、核心深复制与析构端成功报告。V8 之后的 VariantCell 排空仍在原位置，若该步骤失败，按原字段和值还原运输回执用于诊断。登记成功的发布顺序、原生解绑和销毁通知不变，公开返回和失败详情完整保留。不重放业务函数或 JS 结果访问。

**安全与成本。** 只在现有 V8 owner turn 内读普通数据，不增加 persistent handle、identity 索引、重复 pin 或跨线程共享。缓存不保存对象地址，原 ObjectID、epoch、ABA 检查及弱 wrapper 回收链原样执行。SDK、引擎和公开 GDExtension 协议均沿用现有版本。代码适用于共用脚本登记和销毁的任意类。Windows compact、Android V8、微信、抖音沿用原回执路径，冻结平台仅作源码判断。包体增量来自 C++ 状态、判别和诊断回填，链接后核对。维护成本是两种同步回执形状及同一套兼容回归。GodotJS 即使补齐等价回执，官方 Godot 可部署性、源定位与事务重载仍有独立价值。

**由实测推导。** `7dab` 的 24 个现有分段各有两次登记、两次注销。按原 nearest-rank 同窗扣除已单列的输入、调用和子区间后，覆盖回执的 V8 与核心剩余区间中位数为 140 µs，占提交后窗口的中位上界为 10.64%，理想 Amdahl 上界为 1.119 倍。该范围仍包含保留的检查点、原生登记/释放和错误判断。这既不是当前版的独占成本，也不能解释全部 638 µs。先验证公开回执、访问器、Promise、重入和销毁，再用同 SDK 的篮球回放判断完成后的净收益。

### 810c2ce9 验证及处置

**实测。** 发布 DLL `810c2ce9217ce6fae9805c0842c5079a94849d85379c0c2ebec3184e802ff284` 为 70,371,328 字节，较 `fdd0ca5d` 增加 3.5 KiB。构建指纹及 SDK 字节相同，来源变化限于五个扩展源码文件。官方 Godot 4.6.2、公开 GDExtension、显式 weak 上的专项对照确认，每次正常切场各省两份登记和注销成功回执。原 getter 与 `toJSON` 顺序和次数逐项匹配，Promise 管理器走完整回执，故意失败的登记和注销保留原错误详情及清理结果，公开回执一致。投篮、待补球卸载、热重载和回滚通过。发布版与探针版各通过原 25 场景 × 40 轮非计时验证。14 条原正确性命令中，11 条直接通过、两条通过实际产物报告的原绑定断言、一条复现历史源码范围断言失败。

**实测。** 同一 b6c6 Host、V8 13.6.233.17 上，按 GodotJS、fdd0ca5d、810c2ce9、810c2ce9、fdd0ca5d、GodotJS 交错。每版 48 次切场、720 个常态帧，均观测 46 个绘制调用。两个 JsBradge 版本使用同一 SDK，均通过待补球卸载，退出诊断为零。GodotJS 两轮各保留 11 条退出资源诊断。

| 同批回放指标，ms | fdd0ca5d | 810c2ce9 | GodotJS |
| --- | ---: | ---: | ---: |
| 提交至 `scene_changed` P50 | 1.106 | 0.977 | 0.469 |
| 提交至 `scene_changed` P95 | 1.637 | 1.699 | 2.321 |
| 切场到可投篮 P50 | 1.619 | 1.479 | 0.854 |
| 切场到可投篮 P95 | 2.224 | 2.358 | 2.749 |
| 常态帧间隔 P95 | 17.317 | 17.061 | 16.920 |

**由实测推导。** `810c2ce9` 的提交后 P50 同批少 129 µs，剩余差距 508 µs。两对 P50 分别 1.193→0.981 ms 和 1.012→0.927 ms，两对 P95 分别 1.750→2.055 ms 和 1.349→1.414 ms。两对端到端 P95 分别 2.491→3.044 ms 和 1.881→1.997 ms。GodotJS 两进程提交后中位数为 0.961 和 0.377 ms，且第一进程有 4.052 ms 的提交后样本。所有原始窗口完整保留。删除回执是已验证的代码差异，进程波动同样可见。剩余 508 µs、这次中位数净收益中可独占归于删除回执的份额，以及长尾上升中的代码份额均未验证。

本轮以两对长尾结果为依据保留 `fdd0ca5d` 验收工程。`810c2ce9`、探针、源文件与原始报告封存，五个活动源码文件逐个恢复并核对 `fdd0ca5d` 的 SHA256。正式基准执行次数为零。

证据位于 `.generated-checks/script-instance-transport-20261120/candidate-Gal0co`。专项为 `membership-receipts-Uq3lBl/report.json`，篮球对照为 `scheduler-court-EqSLbx/report.json`，恢复回执为 `disposition.json`。

## 提交后析构与两层 READY 的分段对照

**实测，历史版本。** 对 `basketball-first-ball-pFr4em` 的四份原始游戏记录和 `registration-probe-eeyVpb/replay-CBC9EF` 的嵌套区间复核 SHA256。历史带渲染对照使用 `7dab` 与同一 b6c6 Host 上的 GodotJS，每进程 24 次热切场。以下每格是两个进程各自的 P50，按与同一侧 GodotJS 相邻的组配对。

| 历史区间，µs | 7dab | GodotJS |
| --- | ---: | ---: |
| 提交返回到新根进入，含旧场析构与原生挂接前缀 | 344 / 259 | 123 / 122 |
| 新根进入到新根 READY | 1035 / 793 | 202 / 215 |
| 首球 `addChild` 整个调用 | 294 / 263 | 23 / 23 |
| 首球同步 JS READY 区间 | 5 / 4 | 7 / 7 |

**实测，历史版本。** 另一个同源 `7dab` 探针的 24 个窗口都有两次注销和两个嵌套 READY。逐窗剔除首球的完整通知后，经理剩余 READY 区间 P50 为 696.2 µs。首球完整 READY 通知的 P50 为 301.9 µs，两次注销合计区间 P50 为 142.2 µs。经理剩余区间仍包括首球加载、实例化、挂接入口和返回之后的工作。注销区间只覆盖 TS 撤销及其回调，旧根和全部子对象的原生析构另有成本。

**源码核验。** `change_scene_to_packed` 先同步实例化新主场景并让旧场离树。提交之后，`_flush_scene_change` 删除旧子树，再将新根挂树并发出 `scene_changed`。旧经理和球的 GodotJS 业务退出在提交内完成，真正销毁时析构会撤销脚本实例并由实例绑定回调同步删掉对象 identity。`fdd0ca5d` 将 `EXIT_TREE` 与最终注销分开，离树后再次挂接仍可恢复定时器。真正析构时先调用 TS 注销和销毁钩子，再由 Godot 的公开实例绑定回调同步撤销 identity。迁移或推迟这些阶段会改变离树重挂或对象释放合同。

**源码核验。** GodotJS 主场经理在同步实例化时已完成 `crossbind`，`_ready` 走已绑定对象与缓存方法。`fdd0ca5d` 在通知 READY 内解析已有 Runtime、绑定 owner 并登记 TS 实例，之后才进入 READY 派发。两份项目的经理和球业务模块只差绑定导入。经理 `Start` 同步进入首球创建，球的 `PackedScene.instantiate`、首次挂接和返回后设置位置、冻结状态均嵌在经理链内。GodotJS 在首球 `instantiate` 时进行球的 `crossbind`，JsBradge 在 `addChild` 引起的球 READY 内登记再派发。因此两边的 `addChild` 区间承载的工作有别，判断嵌套成本需要同时看首球创建与 READY。旧探针用全局包装记录 READY，而 `fdd0ca5d` 的精简分派要求该函数仍与 bootstrap 原函数相同。将同一包装挂到 `fdd0ca5d` 会改变被测路径。

**由实测推导。** 历史两组的最大窗口差异在新根挂接到 READY，首球业务钩子自身没有表现出同量级差异。当前 `fdd0ca5d` 的两批回放保留的是 `submitUs`、`attachedUs`、`readyUs` 和完整性数据。两批提交后合并 P50 差值分别为 638 和 637 µs，第二批 GodotJS 两进程的同一窗口中位数相差 584 µs。现有材料支持优先定位新场 READY，但无法给当前旧场析构、经理 READY、首球 READY 各自定价。登记、对象绑定和真正销毁均已有独立正确性义务，目前没有足够证据选择应删除的下一整层。

**待授权的最小对照。** 同一 b6c6 Host 与 V8 13.6.233.17，固定 `fdd0ca5d` 的 release DLL、同批 SDK、显式 weak 和公开 GDExtension。GodotJS → fdd0ca5d → fdd0ca5d → GodotJS，最多四个业务进程。每进程复用原篮球渲染、资产、输入、预热与 24 次热切场，沿用 60 秒和原日志上限。只在两个工作副本记录时间戳，Runtime、Host、引擎与 SDK 使用封存版本。开跑前离线核对来源、标记位置和项目差异。首对的标记覆盖、顺序、对象身份或玩法校验失败即保留记录并停。无重试、补样、旧栈重采或正式基准。

1. 旧根先用公开 `NOTIFICATION_PREDELETE` 记录开始。在旧根的诊断用隐藏 metadata 内持有一个只引用记录器的 `RefCounted`，由元数据销毁时同步记录晚期标记。Godot 源码显示该元数据的成员析构发生在旧根 ObjectID 撤销和原绑定回调返回后。标记器只保存数字 ID，校验旧根已失效。提交返回到第一个标记单列为排队及帧内工作，晚期标记到新根进入单列为根析构尾部和挂接前缀。这样不把整个提交到挂接窗口算成析构，也不依赖未绑定到脚本的内部 cleanup 通知。
2. 用新根和场景末端既有节点的公开入树信号、经理 `ready` 信号确定经理 READY 外窗。首球 `createBall` 与其中原 `addChild` 的前后各增加轻量时钟标记，在球末位子节点和球根的公开 `ready` 信号之间记录嵌套 READY。外窗含少量原生前缀，据实保留。时钟统一使用 Godot 单调微秒，计时窗口内写固定大小的内存记录，结束后导出。维持原分派函数、原 READY 回调和 Promise 返回。
3. 首对必须能用 ID 与轮次核对旧根释放、新经理和新球各一次完整标记，且按真实嵌套顺序串联。逐窗从经理外窗扣掉整个 `createBall`，再从 `addChild` 扣掉球 READY，分别报告旧场析构、经理自身窗口、球 READY、首球其余工作及残差的 P50/P95。保留每轮和每进程数据，核对未改用兼容分派、投篮补球、绘制调用、卸载和回收。两对进程同一阶段差距方向与主次一致，而且标记开销和对照进程波动支持该判断时，才沿该阶段证明是否有整步冗余。阶段交换、残差主导或采样波动覆盖差值时，把定位留作未验证。

### fdd0ca5d 四进程实测

**实测。** 按 GodotJS、`fdd0ca5d`、`fdd0ca5d`、GodotJS 完成四个业务进程和 96 次热切场。首对 48 个窗口通过验收后继续反向对照。每个窗口校验了六个不同的对象 ID、旧根在晚期标记处失效、三对象最终释放、首球的创建与 READY 嵌套，以及各独占时间段之和等于提交至 `scene_changed`。两个版本每进程均通过原投篮、补球与待补球卸载，绘制调用为 46。JsBradge 卸载后旧场节点、脚本记录和活动实例均为零，退出诊断为零。GodotJS 两次各保留一条引用警告和十条退出诊断。

| 区间，µs | GodotJS P50 / P95 | fdd0ca5d P50 / P95 | 两对 P50 差，各为 JsBradge 减 GodotJS |
| --- | ---: | ---: | ---: |
| 提交至 `scene_changed` | 404 / 843 | 1045 / 1773 | +580 / +676 |
| 旧场析构主体，至旧根晚期标记 | 109 / 216 | 235 / 340 | +119 / +132 |
| 经理 READY 外窗，含首球创建 | 185 / 382 | 673 / 1004 | +474 / +496 |
| 经理 READY 外窗，扣除整个 `createBall` | 46 / 88 | 264 / 397 | +214 / +224 |
| 首球 READY，末位子节点 `ready` 到球根 `ready` | 14 / 32 | 198 / 301 | +172 / +191 |
| 首球 `addChild` 中扣除球 READY 的区间 | 26 / 61 | 41 / 63 | +13 / +16 |
| 首球创建中 `addChild` 以外的区间 | 99 / 212 | 174 / 246 | +64 / +74 |

**实测。** 提交后等到旧根 PREDELETE 的 P50 两边均为 22 µs，旧根晚期标记到新根进入为 8 和 10 µs。新根进入到末位原生子节点入树为 41 和 46 µs。观察器的根挂接设置 P50 为 14 和 15 µs，球挂接设置均为 11 µs。四个进程的 GDScript 连续取时 P95 为 0 到 1 µs，JS 为 1 到 3 µs。上述耗时按原始数据报告。引擎内部的信号开销和线程停顿没有单独扣除。

**由实测推导。** 两对提交后差距均以新经理 READY 外窗最大。扣除整个首球创建后，经理剩余窗口仍多 214 和 224 µs。首球挂接的主要差距集中在嵌套 READY，而 `addChild` 其余区间的差距为 13 和 16 µs。旧场析构是另一处可重复差距，主次在两对一致。本批合并提交后 P50 差为 641 µs。父窗口包含子窗口，以上 P50 均由同窗的原始时间段直接统计。两套绑定何时执行脚本绑定的调用顺序已有源码佐证，经理与首球各自的 Runtime 登记、回调及安全点开销仍需独占证据才能分别定价。

完整结果位于 `.generated-checks/script-instance-transport-20261120/fdd-court-phase-GNYcXi/report.json`，报告 SHA256 为 `3f7b633bc55ab5e9a9651d2ae9f20d8dc9e94f25f892829940028a392c775e24`。四个试验目录保存 `phase-results.json` 和原始 `game.json`。Runtime 与引擎使用封存输入，正式基准运行次数为零。

## 经理和首球共用的 READY 内链

**实测。** 当前四进程的 96 个窗口校验了每轮对象 ID、`createBall`、`addChild` 和首球 READY 的嵌套。经理扣除首球创建后的差距为 214 和 224 µs，首球 READY 的差距为 172 和 191 µs。原始数据只记录这些边界和实例数，没有 owner 绑定、工厂执行、业务回调和各个安全点的独占耗时。

**源码核验。** `fdd0ca5d` 的已编译 `v8_typed_bindings.cpp` 和 `v8_native_method_entry.h` 与活动工作树的对应文件 SHA256 有别，按封存构建输入读物化路径。共用的 `notification_func` 先解析 Runtime，再登记 payload store 的 owner ObjectID 并建立 typed handle。登记的 JS 输入物化走现有 identity map，JS 工厂成功后才提交原生 `script_records`。首球的 `PackedScene.instantiate` 返回已进入 JS 的球对象，随后的 `addChild` 又触发 READY 内的 owner 登记。这里存在一次登记引用往返。是否命中或重建 weak wrapper，以物化路径实际分支为准。owner 引用协议还用于登记失败后的清理及正常记录的热重载复接与同步注销，不能从“JS 已有 wrapper”推导这张记录可删。

**源码核验。** GodotJS `instance_construct` 调用 `crossbind` 先绑定脚本对象。READY 经过 `callp`、类的方法缓存、已有接收者和 `_call`，并保留 READY prelude 和返回转换。对主场经理，这次绑定落在同步提交之前。对首球，它落在经理回调内的 `instantiate` 里。GodotJS 的显式微任务检查还可由 `GodotJSScriptLanguage::frame` 的环境更新触发。JsBradge 则在当前注册和 READY 入口验证同步完成、Promise 结果及后续对象生命周期。这个调用边界差异不能用移动业务回调或去掉检查点来抹平。

**由源码推导的调用计数。** 在正常热场、无异常且登记成功的链上，每个脚本的 READY 依次进入 V8 登记、写入调试状态、业务派发和日志收集。这四个入口各有前、后 `drain_pending_jobs`，共八次显式检查。登记、调试设置和业务派发返回到核心后还各有一次 VariantCell 排空。`drain_pending_jobs` 覆盖 Node journal、待销毁和弱回收队列、Callable、原生 Variant 和微任务。顶层 JS turn 退出还可能释放 receiver pins。析构或用户回调可在其中重新进入或产生新工作，空队列观察和原生计时都无法单独证明检查点可省。短回执和跳过调试设置的既有试验均有独立的长尾证据，本轮不把它们作为删减项。

**实测，历史探针。** 对旧 `7dab` 同源逐窗复核，经理／球的 native owner 登记 P50 为 11.9／12.2 µs，JS 登记的完整区间为 124.8／92.8 µs。其中实际 wrapper 物化区间为 9.6／1.2 µs，登记的 JS 调用区间为 42.8／26.2 µs。登记 V8 运输中扣除显式输入、扫描和调用后，剩余区间是 18.0／17.7 µs，包含前后检查、返回值转换和其它入口工作。旧图未单独标记这些步骤。后续已更改 READY 参数运输、日志和诊断实现，因此这些数字不能给 `fdd0ca5d` 分项定价。

**待授权的最小对照。** 只构建一份隔离的 Windows V8 speed probe。全部原输入按 `fdd0ca5d` 同批 probe 的来源核对，源码变化限观察点，原发布 DLL、SDK、b6c6 Host 和引擎按封存件使用。复用公开 GDExtension、显式 weak、同一款篮球工程与输入。只启动一个业务进程，沿用原预热和 24 次热切场，以及每进程 60 秒和 4 MiB 日志上限。只在同一进程的 12 个窗口启用记录，顺序为关 6、开 6、开 6、关 6，另外 12 个窗口给出探针扰动参照。开关在切场计时前，只写探针状态。这里的参照比较记录本身的影响，不用于重新认证发布版的绝对性能。GodotJS 使用已保存的同批外窗和源码，新增 GodotJS 进程数为零。

1. 复用固定容量、带父子号的 QPC 记录，按切场轮次、owner ObjectID 关联经理和球。每条 READY 记录 native owner 登记、V8 wrapper 命中／分配以及实际物化，再拆 JS 登记的输入转换、递归扫描、JS 登记函数执行、原生提交和结果解码。JS 登记函数区间包含 SDK 工厂和实例表写入。READY 分开记录参数准入、V8 回调执行、调试准备和日志收集。回调执行区间含 V8 自身调度与重入。各个入口的前后 `drain_pending_jobs`、VariantCell 排空、turn 释放以及微任务检查单列，保留当前快慢路线标记。只在既有消费点计数已处理的队列项。对 V8 微任务仅记录检查次数和区间，不从时长推断队列是否为空。按父子区间逐窗扣除整段嵌套首球及各已归类子区间，剩余时间保留原名并给出计时开销。
2. 在第一个启用记录的窗口验收两份 READY、ID、路由与时钟父子闭合，校验每份通知的完整调用顺序及玩法。记录器只读原执行路径，不替换分派函数、getter、日志消费者或 Promise。首窗失败、标记溢出或现有预算超限即保留记录并停。无重试、补样、旧栈重采或正式基准。时钟对齐和取时校准在热窗外完成，全部记录于测量结束后输出。
3. 对两个角色分别报告各区间独占耗时、耗时分布和实际命中次数，连同探针开关的外窗比较。若主成本是纯数据重复运输，再用实际可删区间在同窗计算 Amdahl 上界，并逐项证明对 getter 顺序、重入后存活、同步 identity 撤销、回收和诊断的等价。若耗时主要来自业务、原生工作或实际需要的检查点，按实测保留这些阶段。现有证据不足时不合并安全点或改动 Runtime。

### 2026-11-21 READY 内链实测

**实测。** 从 `fdd0ca5d` 发布件的来源清单核对 112 个源文件和 1,273 个构建输入，在 `.generated-checks/rd-MfrC0D` 构建 `a7411c95`。保持发布配置的原有 test-probes 开关关闭，单独加入控制入口、计时和消费计数。首轮隔离编译的 `Span` 命名冲突保留在 `previous-prepare-aQjg55/build.log`，改名后构建及离线预检通过。一个篮球进程使用同一 `b6c6` Host、V8 13.6.233.17、公开 GDExtension 和显式 weak。第 7 次热切场通过进程内校验，原 24 次切场全部完成，第 7 至 18 次各记录经理和首球两份 READY。投篮 5 次、生成 6 次、绘制调用 46，待补球被取消。卸载后存活旧节点、孤儿节点、脚本记录和活动实例均为零，退出诊断为零。发布 DLL 和 SDK SHA256 复核一致。GodotJS 新进程数、业务重试、补样和正式基准运行次数均为零。

以下为每角色 12 个样本的 P50 / P95，单位 µs。上下级区间使用逐窗明细闭合。

| 区间 | 经理 | 首球 |
| --- | ---: | ---: |
| 原生 READY，经理扣除整个 `createBall` | 257.6 / 288.3 | 183.3 / 198.8 |
| 原生 owner 登记 | 12.4 / 16.4 | 9.8 / 10.5 |
| 脚本登记全程 | 97.9 / 109.7 | 68.2 / 72.2 |
| 登记输入数据转换 | 22.7 / 29.3 | 19.0 / 20.8 |
| 登记输入扫描，扣除 wrapper 物化 | 7.0 / 7.6 | 6.0 / 6.2 |
| wrapper 物化 | 7.2 / 9.1 | 1.4 / 1.7 |
| 登记的 JS 执行，含工厂和 SDK 实例表 | 27.0 / 40.4 | 10.4 / 11.7 |
| 原生脚本记录发布 | 0.3 / 0.4 | 0.3 / 0.4 |
| READY 参数准入 | 7.0 / 9.9 | 6.2 / 6.6 |
| READY 的 JS 执行，经理扣除整个 `createBall` | 27.6 / 31.1 | 4.0 / 4.3 |
| 调试状态准备和设置，扣除安全点 | 16.0 / 26.0 | 14.9 / 16.6 |
| 日志收集，扣除安全点 | 21.3 / 22.8 | 22.7 / 24.8 |

**实测。** 经理 12 次均新建 V8 wrapper，首球 12 次均命中现存 wrapper，两个角色的 READY 均使用已登记实例适配器。每个 READY 的四次 V8 入口合计八次显式 job drain、三次 VariantCell 排空。每轮经理的登记检查点消费一条 native-destroy 队列记录，首球的登记检查点消费一条引用变化队列记录。每次日志收集均取得一条记录。微任务只记录检查的次数和区间。时钟对齐包络为 1 µs，连续两次 QPC 取时差的 P95 为 100 ns。

**实测。** 关闭前六次、开启十二次、关闭末六次的提交至 `scene_changed` P50 分别为 987、999、994 µs。开启时经理和首球外窗 P50 为 265 和 191 µs，封存 `fdd0ca5d` 原外窗为 264 和 198 µs，原 GodotJS 外窗为 46 和 14 µs。探针第 9 和第 14 轮的提交后长尾为 1,598 和 1,541 µs。两轮从根 `ready` 标记到收到 `scene_changed` 为 633 和 571 µs，经理和首球内链分别为 259.4／189.4 和 257.6／184.5 µs。源码在该外窗仍有 `Node::_add_child_nocheck` 的挂接通知、窗口光标更新及 `scene_changed` 信号交付。当前记录只定位区间，尚未归因到其中一项或线程调度。该探针的同进程开关用于核对代表性，GodotJS 对比沿用封存外窗。

**由实测推导。** 按同轮合计，脚本登记 P50 为 167.0 µs，整个 owner 原生登记为 22.2 µs，wrapper 物化为 8.6 µs。GodotJS 已在 `instance_construct` 通过 `crossbind` 建好脚本接收者，READY 使用方法缓存与该接收者。JsBradge 的工厂登记、调试状态和日志消费分别在 READY 内发生，开销跨越多次 V8 入口。首球的缓存命中仅替代 wrapper 创建，仍会执行完整的脚本登记。两个角色的调试加日志区间合计 P50 为 85.8 µs，扣掉安全点为 76.4 µs。登记与生命周期的全部已标记安全点合计 P50 为 25.2 µs。日志和真实队列消费都已发生，删掉入口需要给出等价交付和释放语义。

**由实测推导。** 两次登记的递归扫描本身合计 P50 为 12.9 µs，逐窗计算占提交后全链 P50 的 1.27%。连登记输入数据转换一起全部归零的理想上限为 54.5 µs、5.43% 的切场时间，约 1.057 倍。工厂、对象绑定、返回、调试和诊断日志均计费，源数据转换仍须完成，因此实际收益小于这个上限。本轮确定了重复运输的成本和范围，尚未证明兼容现有可观察语义的整层删除能闭合差距。保留 `fdd0ca5d`。继续研究应围绕脚本实例登记与诊断穿过 V8 的整条边界，明确删除哪次完整的遍历、编码或入口，并证明重入、异常、日志时序、对象生命周期与热重载；额外的局部减法缺乏收益依据。

报告 `.generated-checks/rd-MfrC0D/report.json` SHA256 `23b91ab1e7eeb756a8289aafb5c126f5d20417e8dae2e6aa0fcf0d505d10894a`。`source-receipt.json` 记录实际来源，`court-inputs.json` 记录封存输入和轮序，`trial-1-JsBradge-B/game.json` 保存原始对象 ID、时钟和嵌套记录。

## 原生 ScriptInstance 登记直接组装 V8 参数

**实测。** 每轮两个脚本的登记耗时 P50 为 167.0 µs。其中同轮合计 JS 登记执行为 37.8 µs，owner wrapper 物化为 8.6 µs，原生脚本记录发布为 0.6 µs。已标记的输入转换和扣除物化的扫描合计为 54.5 µs。SDK 的 `registerBehaviourInstance` 用对象创建行为接收者和实例计时器，执行可重入的工厂，再写入实例表。原生记录用于快照、调试、退出回收和重载恢复。这些都参与当前行为。GodotJS 更早在 `instance_construct` 完成 `crossbind`，READY 直接使用绑定后的接收者。迁移登记时机只会移动这部分工作，还会改变工厂和退出通知顺序。

**设计。** Windows V8 speed 的原生 `NOTIFICATION_READY` 明确传入自动登记类型。V8 从本次原生登记数据按原键序直接创建相同的普通 JS 参数，`object` 先占原来的属性位置，再经同一 typed handle 保留和 arena 物化入口填入现有或新建 wrapper。整个通用顶层 Dictionary 转换、临时 JS ObjectRef 字典、顶层和普通元数据的递归标记扫描不再执行。源码行表仍通过原有值转换，保留精确的序列化顺序、数据形状和上限。公开登记、重载重建和无法证明的输入形状沿用完整运输。实际 JS 登记函数及 SDK 代码、工厂、结果转换、错误上报、原生提交、检查点和调试日志位置沿用原执行顺序。

**语义与回收。** 新参数来自私有 `make_payload`，源码行来自 `get_source_member_lines` 的深复制，成员为整数。提前解析原生键和值时没有 JS 调用。只有新生成的普通对象原型链能证明不存在继承标记，才跳过整层搜索；否则在读取任何 getter 或 retain 之前选原路径。owner 物化使用原 registry、代数校验、Weak Global 和同步 identity 撤销。物化后重新核对源码行对象的原型标记，若可见则在保存了同一 owner 映射的原扫描状态下继续这一子树，即使期间发生重入也保留 getter、物化和错误顺序。retain 或物化失败直接走原错误协议，原生恢复、撤销和 JS 函数都没有第二次调用。每个对象的检查仍在同一 owner thread，无新 persistent handle、指针索引或 ABA 协议。

**成本模型。** 54.5 µs 是输入转换与扫描全归零的上限，按同窗 P50 约 5.43%，理想加速约 1.057 倍。字符串和源码行转换仍有成本，这条改动只兑现能删除的运输。所有走原生 ScriptInstance READY 的脚本共用同一路径，和类名、方法或场景无关。Windows speed 只增加原生代码，生成绑定数量、SDK 字节、Host ABI 和资源包沿用原版本。实际 DLL 增量由构建确认。维护主要涉及一个原生 payload 合同和回退回归。Windows compact、Android V8、微信和抖音继续原运输，后三者冻结期间只作源码边界判断。竞品补齐同样能力后，官方 Godot 部署、TS 源定位和事务热重载仍是产品价值。

验证使用封存 `fdd0ca5d` 和同一 SDK，检查实际路径、可覆写全局 getter、重入时序、identity、错误和 Promise 回执，以及卸载与热重载。原正确性和 25 场景 × 40 轮非计时验证通过后，用原篮球回放做交错对照。正式基准单独授权。

### dfa59ce9 验证与取舍

**实测。** 发布候选 `dfa59ce95fa2223b481ba43d7afa60e0c063f15ca8b33a18670cf6ceb3379638` 为 70,375,936 字节，较 `fdd0ca5d` 增加 8,192 字节。探针版为 `24cbe0b354dc28a68f8f0d4f40ec432ce442390d0e644b58839735446e7ac2e4`。同一来源指纹的七个改动文件按封存输入构建，SDK 字节、公开 GDExtension 与 Host 一致。同一官方 Godot 4.6.2 实跑，正常切场的经理和首球均走直接登记，继承标记 getter 存在时两次均走原运输。注册入参结构、属性和源行顺序、对象 `===`、可覆写全局 getter 的顺序、结果 getter、`toJSON`、Promise、故意登记失败后的原生清理、公开登记和注销回执逐项匹配。原热重载、失败回滚和清理验收通过。

**实测。** 两份 DLL 各通过原 25 场景 × 40 轮非计时验证。原 14 条正确性命令中 11 条直接通过。一条复现历史源码范围断言。两条绑定诊断完成实际产物夹具后，在历史范围断言中读到活动树头文件的 SHA，隔离编译实际使用封存头文件 SHA。原失败输出、隔离来源和夹具报告全部保存，复用原报告行为断言离线通过，未重复执行诊断进程。

**实测。** 同一 `b6c6` Host、V8 13.6.233.17、显式 weak、同一篮球工程和 SDK，依次回放 `fdd0ca5d → dfa59ce9 → dfa59ce9 → fdd0ca5d`。每进程原 24 个热切场，两个版本各 48 个窗口。绘制调用均为 46，投篮 5 次、生成 6 次，待补球取消和最终卸载全部通过。表中为本批合并 P50 / P95，单位 µs。

| 篮球回放区间 | fdd0ca5d | dfa59ce9 |
| --- | ---: | ---: |
| 提交至 `scene_changed` | 1065 / 2267 | 1268 / 2644 |
| 切场到可投篮 | 1523 / 3146 | 1688 / 3747 |
| 经理 READY 外窗，扣除整个首球创建 | 277 / 487 | 287 / 679 |
| 首球 READY 外窗 | 207 / 345 | 204 / 531 |
| 同窗两个 READY 的上述区间合计 | 480 / 873 | 501 / 1210 |

**由实测推导。** 两对提交后 P50 分别增加 124、142 µs，P95 分别增加 180、687 µs。两对的经理和首球 READY 同窗合计 P50 分别减少 50、增加 33 µs，局部收益未复现。两对旧场析构 P95 分别增加 370、271 µs，根 READY 后到 `scene_changed` 的 P95 分别增加 303、484 µs，两个区间均在本次登记运输之外。封存基线也保留了一次 11.042 ms 到可投篮样本，其中首球创建的 `addChild` 以外区间为 8.517 ms。当前四进程结果支持保留原版，尚不能分配批次波动、执行布局和间接分配影响的份额。输入运输删减已由代码和实际路径计数核实，篮球端到端收益未通过对照。

**处置。** 发布版继续使用 `fdd0ca5d`。七个活动源码恢复为本轮开始时的准确字节，封存候选、源差异和全部原始样本。GodotJS 沿用已封存的外窗证据，新增比较进程和正式基准批次均为零。证据根为 `.generated-checks/sr-u2BlYe`。篮球 `court-ab-6CqK7z/report.json` SHA256 `6d2302fe88b6279013a5b22e39b96843427df531dee5ad16bdafb63dbed6b563`，专项 `registration-EGHNwF/report.json` SHA256 `2cec63b874cce0ef248c9b54ae2338f477da18e7ac4dfa0c28a471947499e05c`，原正确性及非计时记录为 `validation.json`，源码恢复记录为 `disposition.json`。

### 场景长尾因果审计

**实测。** 对上述四进程的 96 个窗口逐轮对齐。相同 `fdd0ca5d` 的两次回放中，旧场析构 P50/P95 为 259/441 µs 和 240/355 µs，根 READY 到 `scene_changed` P50/P95 为 29/345 µs 和 24/347 µs。相同候选的两次回放中，旧场析构为 258/811 µs 和 255/626 µs，根 READY 后为 33/648 µs 和 33/831 µs。根 READY 长尾轮次在同一 DLL 两次运行之间不重合，逐轮相关系数为 -0.149 和 0.242。旧场析构逐轮相关系数为 0.389 和 0.304。候选与旧版的两对 P50/P95 差分别为：旧场析构 -1/+370 µs、+15/+271 µs；根 READY 后 +4/+303 µs、+9/+484 µs。审计输出位于 `court-ab-6CqK7z/scene-tail-causality-audit.json`，SHA256 `0fe35ba8318d10f7d33ff2a145b36189824c2342ff099360cd5137d341961b6b`。

**源码核验。** Godot 的 `SceneTree::_flush_scene_change` 先 `memdelete(prev_scene)`，再挂入新根。`Node::_propagate_ready` 在根 READY 信号完成后返回，随后同一个 `_flush_scene_change` 执行 `root->update_mouse_cursor_state()` 并发出 `scene_changed`。因此根 READY 到 `scene_changed` 的窗口已经越过 JsBradge 和 GodotJS 的脚本 READY 回调。光标状态更新会构造内部鼠标事件并经过公共 Viewport 输入路径，Godot 对内部设备事件跳过脚本 `_input`，窗口和 GUI 状态仍会参与这段工作。该段没有可由 Runtime 安全删除的整层步骤。

**源码核验。** 旧场析构从 Godot 的递归 `NOTIFICATION_PREDELETE` 开始。JsBradge 的 `free_func` 释放 `JsBradgeScriptInstance`，其析构在 `runtime_record_registered` 时调用 `unregister_ts_instance`，这会进入 JS 注销、暂停 BehaviourTimers、执行 `OnDestroy`、释放 backend payload handle 和脚本记录。GodotJS 的脚本实例析构只从语言实例集合移除，反向 PREDELETE 通知直接跳过，Object binding 的 `free_object` 对非 RefCounted 原生对象也使用 `FinalizationType::None`。这解释了 JsBradge 相对 GodotJS 约 100 µs 的稳定中位差异。删除注销、OnDestroy 或定时器暂停会破坏生命周期合同，不能作为当前安全减法。

**由实测推导。** 根 READY 长尾主要来自共同引擎输入／光标路径和进程调度。旧场析构包含一项真实的 JsBradge 生命周期成本，同时叠加批次波动。`dfa59ce9` 的改动集中在登记输入物化，未改变注销入口，四进程样本也没有显示登记减法稳定改善旧场析构或根 READY 长尾。当前没有证据支持继续修改 Runtime。保留 `fdd0ca5d`，不重复采集、不改引擎、不启动正式 benchmark。

## 自动销毁的句柄直传设计

**源码核验。** `810c2ce9` 已把自动注销的成功回执收敛为 `ScriptInstanceReceipt`，但仍沿用 `Dictionary(handle)` 的 ScriptInstance 输入运输。它保留了同一个 JS 注销函数、OnDestroy、BehaviourTimers.suspend、Promise 检查、前后 job checkpoint、VariantCell 排空以及 native handle 和脚本记录释放。该候选的四进程回放 P95 回退，因此本节不复用其完整候选。

**设计。** 仅对 C++ `JsBradgeScriptInstance` 析构调用增加 `NativeDestroy` 来源。V8 在这个来源上直接用一个 `String(handle)` 调用 Runtime bootstrap 中新增的内部适配器。适配器把字符串恢复为原来的 `{ handle }` 参数，再调用当前的 `__jsbradgeNativeUnregisterInstance`。因此 SDK 的注销函数、host 的 `unregisterNativeTypedInstance`、定时器暂停、OnDestroy、同步 Promise 和错误路径保持原顺序。公开 `unregister_ts_instance` 继续使用原完整 Dictionary 和回执。

适配器只作为内部入口使用。适配器缺失、不是 own data function、Runtime 处于非 V8 speed，或内部调用失败时回到原 Dictionary 路径。用户或诊断替换 `__jsbradgeNativeUnregisterInstance` 时，适配器动态读取当前函数，包装和 getter 仍可观察。自动销毁成功只读取既有 `ScriptInstanceReceipt`，失败、Promise pending、异常、额外字段、accessor 和 `toJSON` 仍回到完整结果解码。该范围删除的是 C++ 侧参数组装和递归输入物化整层，保留 JS 侧业务销毁和所有错误可见性。

**安全性。** 新路径只传 handle 字符串，不保存 Object 地址，不增加 identity map、persistent handle 或跨线程状态。现有 owner-thread、runtime epoch、typed handle generation、PREDELETE 回滚、backend payload release、payload store release 和热重载记录恢复保持原调用点。适配器不直接访问对象或实例表，所有对象生命周期仍由现有 JS host 和 registry 管理。若 bootstrap 能力不存在，原路径继续工作，旧 bundle 和公开调用兼容。

**成本模型。** 可删除范围是一个自动销毁输入运输层。当前没有独占计时，因此收益标记为未验证，理论上限小于已经验证的 810 回执减法。实现只增加一个 bootstrap 函数、一个 NativeDestroy 分支和回退判断。Windows V8 speed 的 DLL 差值、原 14 项正确性、完整非计时负载和篮球对照用于验收。公开 GDExtension、官方 Godot、Android／小游戏冻结边界和 `fdd0ca5d` 基线不改变。正式 benchmark 单独授权。

证据位于 `.generated-checks/script-instance-transport-20261120/candidate-7hTWCm`，四份回执为 `validation.json`、`registered-lifecycle-klXVhE/report.json`、`field-correctness-xhAmg6/report.json` 和 `scheduler-court-av0gTJ/report.json`。源码封存在 `registered-lifecycle-source/final-inputs.json`。

### 句柄直传专用销毁路径验收（当前轮）

**源码核验。** Godot 的旧场景释放顺序仍是 `SceneTree::_flush_scene_change` 调用 `memdelete`，递归 `NOTIFICATION_PREDELETE`，随后才挂入新根并发送 `scene_changed`。GodotJS 的脚本析构只移除语言实例集合，原生对象没有独立的 TS 注销回调。JsBradge 保留原有 `JsBradgeScriptInstance` 析构、`OnDestroy`、`BehaviourTimers.suspend`、同步 Promise／job checkpoint、PREDELETE 清理、identity 撤销、backend payload 释放和热重载记录撤销。本轮只删除自动析构时 C++ `Dictionary(handle)` 的构造、V8 脚本实例参数递归物化和成功回执的 Godot Variant 组装。公开注销入口、失败回执和非 V8／非 speed 回退保持原路径。

**实测。** 活动 Runtime 已应用这五个文件的差分并构建。release DLL 为 70,416,384 字节，SHA256 `8d6f57d0bda40eee0e71dc5108dcf0005f156eee8eae6f69ba88729c842f0386`。test-probes DLL 为 70,930,944 字节，SHA256 `98d9a5b8dba387a5993ba9e776369279ee0ff0513003044f311871ca62ad0f65`。原语义夹具中，成功模式的 `scriptInstanceDataInputs` 从基线每次销毁也构造输入，变为只在登记输入时增长。失败模式的 `cleanup already ran`、`nativeCleanupCommitted`、`scriptRecordRemoved` 和 `backendPayloadHandleReleased` 与基线投影完全一致。getter、`toJSON`、Promise、原型标记、公开注销和故意失败登记均保持观察顺序。

**实测。** 活动 release 与 test-probes 均通过官方 Godot 4.6.2、公开 GDExtension、显式 weak 的 25 场景 × 40 轮完整非计时回放，退出码均为 0。活动篮球四进程交错回放 `fdd0ca5d → 当前 DLL → 当前 DLL → fdd0ca5d`，每进程 24 次热切场，四进程均为 46 个绘制调用、5 次投篮、6 次生成，`cleanLifecycle=true`，待补球定时器取消、场景卸载、OnDestroy 日志和最终 `instances=0` 均通过。活动报告为 `.generated-checks/sr-wy7gEF/court-ab-zuEIov/report.json`，SHA256 `aea0001acbbcec9fecced34112b03fe734a6562d4624fb63d10d08edd45d02fe`。

| 活动篮球交错窗口，µs | fdd0ca5d 对照一 | 当前 DLL | fdd0ca5d 对照二 | 当前 DLL |
| --- | ---: | ---: | ---: | ---: |
| 旧场析构 P50 | 215 | 186 | 227 | 183 |
| 旧场析构 P95 | 300 | 211 | 282 | 227 |
| 提交至 `scene_changed` P50 | 976 | 937 | 981 | 960 |
| 提交至 `scene_changed` P95 | 1256 | 1062 | 1296 | 1328 |
| 根 READY 至 `scene_changed` P50 | 25 | 24 | 25 | 24 |

**由实测推导。** 当前活动 DLL 在两对中把旧场析构 P50 分别降低 29 µs 和 44 µs，P95 分别降低 89 µs 和 55 µs。提交至 `scene_changed` 的 P50 分别降低 39 µs 和 21 µs，第二对 P95 上升 32 µs，说明整体长尾仍受批次和调度影响。根 READY 至 `scene_changed` 的 P50 没有实质变化，符合该窗口已经进入共同 Godot 光标／输入链的源码判断。旧场析构的中位收益与句柄直传的删除范围一致，但不能把整个端到端差值归因于 Runtime，不能继承旧 benchmark，也没有启动正式 benchmark。

**验收边界。** 本轮已完成 Runtime 修复、正确性、语义回归、25 场景完整非计时和活动篮球对照。历史迁移源码守门仍有一项独立失败，因为工作树原有 `v8_native_method_entry.h` SHA 与合格 c88a 来源不同，本轮未回退该文件，也未把该失败归因于句柄直传。正式 Windows V8 speed 资格尚未执行，需单独授权后再测。

### 正式 Windows V8 speed 结果（2026-11-23）

**实测。** 按原合同执行一次正式对照，五对独立进程、原 25 项场景、同一 b6c6 Host、V8 13.6.233.17、speed profile、公开 GDExtension、显式 weak。当前 Runtime SHA256 为 `8d6f57d0bda40eee0e71dc5108dcf0005f156eee8eae6f69ba88729c842f0386`。原子 22 项全部通过，生命周期机制族通过，`frame_mixed` 与 `data_pipeline` 通过。只有 commercial workload `scene_churn` 未过相对预算。

正式报告位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261123T012707Z-15668/canonical-mechanism-report.json`，SHA256 `c8f250766085465d2cdf96d4b35eccf4c9c19df136058203fe207943241b5bee`。输入 SHA256 为 `a4285915...c06d`。五对进程和两套 V8 版本均通过准入，报告的 `canonicalMechanismMatrixClosed` 为 true。

| 项目 | JsBradge/GodotJS 几何均值 | bootstrap 上界 | 状态 |
| --- | ---: | ---: | --- |
| `object_create_free` | 0.992286 | 1.013747 | 通过 |
| `object_return_first_materialization` | 1.038077 | 1.061574 | 通过 |
| `object_identity_cache_hit` | 0.958361 | 0.976250 | 通过 |
| `object_explicit_free` | 0.907355 | 0.951084 | 通过 |
| `node_parent_destroy` | 0.947804 | 0.979317 | 通过 |
| `method_call` | 0.844356 | 0.868815 | 通过 |
| `property_get_set` | 0.880827 | 0.903983 | 通过 |
| `vector3_write` | 0.933552 | 0.973600 | 通过 |
| `builtin_vector_method` | 0.014604 | 0.015110 | 通过 |
| `signal_callback` | 1.030595 | 1.053475 | 通过 |
| `array_create_push_get_mutate` | 0.576534 | 0.596576 | 通过 |
| `dictionary_create_set_get_mutate` | 0.514581 | 0.528537 | 通过 |
| `packed_byte_array` | 0.631400 | 0.650817 | 通过 |
| `packed_int32_array` | 0.561747 | 0.567637 | 通过 |
| `packed_int64_array` | 0.600126 | 0.604661 | 通过 |
| `packed_float32_array` | 0.573303 | 0.578797 | 通过 |
| `packed_float64_array` | 0.591236 | 0.595686 | 通过 |
| `packed_string_array` | 0.830460 | 0.849996 | 通过 |
| `packed_vector2_array` | 0.629184 | 0.641714 | 通过 |
| `packed_vector3_array` | 0.719796 | 0.735224 | 通过 |
| `packed_vector4_array` | 0.771024 | 0.804278 | 通过 |
| `packed_color_array` | 0.771618 | 0.787897 | 通过 |
| `frame_mixed` | 0.718733 | 0.734898 | 通过 |
| `scene_churn` | 1.110681 | 1.136879 | 未通过 |
| `data_pipeline` | 0.944009 | 0.967239 | 通过 |

**由实测推导。** 当前销毁路径已把对象生命周期相关 core 项稳定压到 GodotJS 以内，但 `scene_churn` 的五进程几何均值仍慢 11.068%，bootstrap 上界超出 1.10 门槛。该正式结果不能把篮球 A/B 的局部改善外推为场景周转已解决。剩余 blocker 为 `workload:scene_churn:relative-budget-exceeded` 和 `long-session:evidence-missing`。本轮没有重试、补样或修改引擎。
