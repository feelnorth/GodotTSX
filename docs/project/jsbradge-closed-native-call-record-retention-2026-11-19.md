# 固定签名调用按参数和返回存储决定记录保活

本方案已从工作树撤回。Windows V8 speed 的正式基线仍为封存的 `a680bf95`。

## 从调用栈到源码

**实测。** 六进程交错诊断绑定了 `a680bf95`、`f049b7ba` 和同一 `b6c6` Host。将 `getParent` 和 `connect` 已识别的桥接耗时合计，首尾两组中 `a680bf95` 分别比 GodotJS 多 65.00 和 113.75 µs／周转周期。这是两条调用路径的差额，包含必要工作。它不能作为某个步骤的收益预测。[交错诊断](../../.generated-checks/scene-construct-mirror-20261119-v2/verified-attribution.json)

**实测（源码、栈和探针）。** 零实参借用 Object 返回与闭合纯值返回都进入固定签名回调。方法数据、getter 执行后的重读和接收者准入完成后，两条路径都会运行回合访问标记、已访问记录的 pin 尝试、未取得 pin 时的临时 lease。普通 `getParent` 标记新记录为本回合已访问。随后 `connect` 访问其中 64 个记录，触发 pin。显式销毁同步撤销 identity，pin 使记录槽留待后续 pin 扫描回收。`a680bf95` 每个 40 周期窗口均有 2,560 次 pin 新增、扫描、访问和释放。两次 `getParent` 桥接栈都命中了临时 lease 的获取与释放。连接栈还见到记录回收。原生 `ptrcall` 本身只接收复制的引擎指针、调用局部参数槽和局部返回槽。

GodotJS 通过 `js_to_gd_obj` 和 ObjectDB 校验并取得对象，经 `MethodBind::call` 传入 Variant，再转换返回值。它同样维护实例绑定和同步 identity 撤销。其非 Ref wrapper 采用强 Global，同时没有此处 JsBradge 的接收者记录 pin、临时 lease 和失效 pin 扫描事务。

## 限定设计

在 Windows V8 speed 的公开 GDExtension 固定签名回调，以下两种已经准入的调用可以用原 token 检查生命周期，无需保留接收者记录槽。

- 声明和实际均为零实参，输出为 `BORROWED_OBJECT` 的 native 对象指针。返回存储独立于接收者记录。保持物化前对 owner、会话 epoch、捕获 generation、active、finalization 和 native death 的判定。同址复用时，先拒绝旧 token，再决定是否进入原 pointer map 查找。已有 turn pin 的完成仍执行原 pin 校验。
- 已被现有闭合值形状判定接纳、实际无 Object 参数槽、转换未重入，输出由现有 `VALUE` 标量或 void 完成规则管理。所有实际入参和默认值都位于回调局部的 native 槽。原标量完成合同继续验证会话并允许引擎操作同步销毁接收者。任何带 Object 参数、借用或转移 Ref 的返回、兼容转换、有 getter 重入或失败的形状走原保活事务。临时 lease 计数进入饱和值时，交还原 pin／lease 路线作原有拒绝判断。

两种路径都省去本次调用的访问标记、pin 尝试及链维护、临时 lease 获取与释放、及由它们引发的失效 pin 扫描。记录的实际销毁、拆绑和必要回收照常执行。移出的是额外的接收者记录保活事务。所有形状规则来自参数存储和返回所有权，适用于满足同一条件的生成签名。

### 线程、ABA 和关闭

首次判断在原 canonical 准入及完成所有 getter 之后。该准入已经核对地址成员资格和原记录字段，读 native 指针之前的最终存活判定保留。回调 JS Local 仍由 V8 承载，旧 lease 只阻挡 record 槽回收。引擎接收者指针、默认值及结果均由公开 ABI 传递。无 Object 参数账本时，局部存储的构造、使用和析构都没有接收者 record 成员引用。借用指针返回仅在原 token 存活校验通过后进入原 identity 与物化逻辑。

槽页到进入的 isolate 退出为止保持分配，释放页前的两个 V8 dispose 入口均以 `IsInUse` 拒绝重入关闭。record 的回收权在 owner，generation 不回绕。native-free 先发布死亡并同步撤销同一 tuple 的指针映射，才允许原回收。使用捕获 generation 核对同址槽，禁止用新记录替代旧接收者。独立标量的后处理继续只用会话和独立值。已有的 pin、其他调用的 lease、日志、GC/ref/native-free 队列和信号事务的阻挡条件继续决定槽能否回收。

## 成本、适用平台和验证

- **性能。** 删除一个额外的保活事务，并把符合原回收门的已销毁记录归还自由槽。省掉扫描及跨调用保留的排队工作，不把正常析构或回收本身计入删除预算。新增成本是资格判定、原计数的饱和回退以及借用输出的捕获 token 检查。`f` 为本版负载上被移除步骤的独占占比，`h` 为替代检查摊销，Amdahl 上限为 `1/(1-f+h)`。现有栈只证实调用和局部耗时，无法保证填平正式预算约 70.343 µs／周期的余量。
- **包体。** 没有新记录字段、缓存、原生接口或生成方法表。共用回调的指令和栈变化按真实 release 和探针 DLL 核验。
- **平台。** 仅在 Windows 公开 GDExtension speed 实施。Windows compact 保留原投影。Android V8、微信和抖音仍处于冻结阶段。
- **维护。** 按同一规则检查结果是否依赖接收者记录及实参是否借用 record，每条路线继续共用原有准入、参数生成和物化。将来新增借用结果或输入载体时按默认保活处理。参照实现补齐同类减法后，TS 绑定、官方 Godot 扩展部署、诊断、热重载和生命周期保障仍是产品能力。
- **正确性。** 使用独立的非计时夹具核对同一代、销毁、同址复用、会话失效、实际参数形状和饱和回退。构建以封存 `a680bf95` 为唯一基线，保持独立 Callable 实验的工作树成果。核对真实链接控制流和原 14 项正确性，两份 DLL 各运行原 25 场景×40 轮完整非计时，对照可观察业务结果、identity、journal、回收和关闭，并核对场景 pin／扫描减量。正式测量单独授权。

## 非计时验收结果

**实测。** Windows speed release 为 `c5f04c5f125ab61979d31505a93b569d744f41b58991a550a94335b33332b129`，比 `a680bf95` 增加 70,656 字节。真实链接指令确认两类调用绕过保活事务，借用对象的返回物化前仍核对原 token。Release 与探针 DLL 各完成原 25 场景 × 40 轮，1,000 项业务结果与基线一致，关闭后的活动记录、identity 和待处理队列归零。每个场景周转窗口仍有 20,736 次 identity 命中、零 miss、20,480 次原生销毁，pin 新增、扫描、访问和释放各从 2,560 次降为零。

原 14 条命令中 11 条通过，3 条复现基线的源码快照断言。两份 `binding-plan` 保留原始运行报告，离线复验通过原业务断言。探针 identity 阶段的 pin 新增和释放均从 1 次降到 0 次，1,024 次借用对象返回各新增一次会话校验。正式耗时和 scene_churn 上界待测。[非计时验收记录](../../.generated-checks/v8-closed-call-retention-20261119/candidate-HVvlIU/acceptance-audit.json)

## 性能复审和撤回

**实测（计时）。** 新轮有十份原始计时和九份完整来源记录。最后一个业务进程退出为零，控制器在来源记录写出前中断。原始数据按原核复算得到 `scene_churn` 从 1,771.364 增至 1,927.119 µs／周期。只使用来源完整的前四对，按旧批对应四槽对比也增加 146.931 µs。两轮 GodotJS 的 Host、V8、runner 与负载源码相同，第二槽的 25 项耗时全增，第四槽全降。新批控制器开跑前的系统提交量为 56.17–61.06 GiB，旧批为 49.02–50.60 GiB。两轮均为分批运行，各槽未共享测量瞬间的环境。计时数据可证实波动，缺少同期的 CPU 周期、硬缺页和候选版阶段栈，无法把差值按代码与环境拆成两笔固定耗时。[中断批次原始计时复算](../../.generated-checks/v8-closed-call-retention-20261119/formal-c5f04c5f-nY8TSx/interrupted-25-scenario-observations.json)

**实测（源码、探针、链接指令）。** 正式 identity 命中体只做 `getChild(0)`。两份实际 DLL 的 primitive 主体和 identity 查表主体在重定位以外相同。候选版在进入 primitive 前增加了 `mov byte ptr [rsp+10h],dl`，保存该签名用不到的形状标志。两版总栈指针下移量同为 4,088 字节。`object_create_free` 的计时体是构造、挂接、脱离和销毁，探针中这几段计数一致；两版生成的挂接和脱离回调，以及核对的构造、销毁、同步撤销和槽回收主体在重定位以外相同。[链接证据](../../.generated-checks/v8-closed-call-regression-20261119/linked-comparison.json)

| 场景阶段 | JsBradge 公开 GDExtension 路径 | GodotJS 对照路径 |
|---|---|---|
| 构造 | 公开 ClassDB 构造、实例绑定、pointer map 发布、V8 weak wrapper 和 Node journal | 创建原生对象，登记 ObjectDB 和实例绑定。该 Node 的 wrapper 由强 Global 持有 |
| 挂接、脱离 | 原 MethodBind 的类型化 `ptrcall`，校验 Object 实参，更新 journal。脱离回调重入 JS | 校验 ObjectDB 指针，把实参转为 Variant，经 `MethodBind::call` 进入对应引擎方法，脱离同样触发 JS 回调 |
| `getParent` | 固定签名 `ptrcall`，按捕获的 receiver 判定完成，再从 pointer map 拿原 wrapper | `MethodBind::call` 返回 Variant，`gd_obj_to_js` 从 ObjectDB 拿原 wrapper |
| `connect` | StringName 和预建 Callable 进入 native 槽，错误码按独立值返回 | StringName、Callable 与默认值走通用 Variant 调用边界 |
| 销毁 | tombstone、原生销毁、binding free 回调同步撤销 identity，随后重置 weak Global 和回收记录槽 | 通过 `callp` 销毁，binding free 回调同步删 ObjectDB 地址并重置 Global |

`a680bf95` 的两份现有栈在 `getParent` 捕捉到 lease 相关指令。第二份栈在 pin 扫描中捕捉到 `recycle_record_on_owner_thread`。初始交错两组的 `getParent` 与 `connect` 桥接差额合计为 65.00 和 113.75 µs／周期，涵盖校验、参数桥接和返回物化等工作。该栈证据可以标定真实调用位置。[原六进程阶段栈归因](../../.generated-checks/scene-construct-mirror-20261119-v2/verified-attribution.json)

**由实测推导。** 原先无保活资格的调用也受共享模板改动波及。场景旧版在后续 `connect` 的扫描里释放已经销毁的记录 pin，候选版允许在 `free` 内执行相同的槽回收。两版每个 40 周期窗口均有 20,480 次销毁、同步撤销与槽复用，无新 arena 页。候选版删掉 pin 链事务和临时 lease，同时对 20,736 次借用返回各增加一次回调会话校验。上述证据描述了执行位置和检查的变化。净耗时与微架构代价仍未验证。

按原范围撤回这次共享保活事务改造，恢复 `a680bf95` 的默认 pin／lease 及返回判定。继续使用公开 GDExtension、原代码中的 getter 顺序、重入校验和同步 identity 撤销。撤回恢复封存 speed 的指令布局与包体，并继续使用该版的 compact 投影和平台范围。直接复用原 release 和 test-probes DLL 重验原正确性和 25 场景 × 40 轮非计时负载，独立 Callable 实验保留在工作树。

**实测（撤回复验）。** 工作树绑定文件 SHA-256 恢复为改动前的 `26bf70794c6bf5f8d510b14b6eda1561f0c4e4d91a3421efae5a691c21f2296b`。原 14 条命令有 11 条通过，3 条复现同一基线源码快照断言，两个原 `binding-plan` 业务断言离线通过。两份封存 DLL 的完整非计时回放各核对 1,000 个原业务结果，关闭后的活动记录、identity、journal 和待处理队列归零。40 个探针窗口均复现原 pin、销毁和 identity 计数。[撤回复验](../../.generated-checks/v8-closed-call-regression-20261119/correctness-a680-4Z3bsd/acceptance-audit.json)
