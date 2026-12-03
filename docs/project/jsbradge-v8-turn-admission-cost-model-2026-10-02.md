# JsBradge Windows V8：对象参数 JS-turn admission pin 设计与成本模型（2026-10-02）

## 结论边界

本文件是对已完成源码调用图与非计时 probe 的实现设计，不是正式 benchmark 报告。正式 canonical run 不重跑，任何 ns/op 或相对 GodotJS 的改善都必须在后续获得单次明确授权后，以新 DLL 单独测量；旧 run 不能继承到本候选。

## 已证实的热路径事实（实测 + 源码核验）

`lifecycle` 的 1024 次循环为：`new Node3D()`、`parent.addChild(node)`、`parent.removeChild(node)`、`node.free()`。当前 test-probes 记录每轮有 2048 次完整 Object argument admission、2048 次 Host call；Node state query 只有 setup 级别的 8 次，不是每轮后查询。`GodotJS` 的对应路径直接从 wrapper/ObjectDB 得到 native pointer；JsBradge 还要经过 arena record 的地址归属、epoch/generation、active/native-destroyed 和 registry/record 形状证明。

这说明目前已定位的可删除重复步骤是“同一 JS turn 内同一对象 token 的第二次及后续完整 record admission”，而不是删除生命周期协议、Node 状态投影、ABA 检查或 Host 操作。

## 方案

复用现有、上限 64、只在 owner thread 的 `receiver_turn_pin` 链表，把它从“receiver-only 的实现命名”扩展为“本 turn 已完整 admission 的 object record”。第一次遇到某个对象参数仍执行现有完整 resolver；成功后把 record 加入 bounded pin。后续同一 turn、同一 arena/epoch/generation 的 token 先保留地址归属与 pin liveness proof，再复用已 admission 的 record，失败时无条件退回现有完整 resolver。容量满时只退化为旧路径，不改变语义。

保留现有 receiver API 作为兼容封装，新增/内部使用 generic record 语义；不引入 identity cache、stable record、跨线程锁或新的生命周期协议。

## 删除与保留的完整步骤

每个已 admission 的重复对象参数删除：重复的完整 `record_context_valid` 与 `resolve_record_pointer_fields` probe/形状遍历。**地址归属证明没有删除**：pinned resolver 仍先调用 `owns_record_address`，再读取 record。保留：V8 internal-field token 快照、epoch/generation 比较、pin 所在 record 的 arena/registry/owner/active/finalization/native-destroyed 检查、类兼容性检查、实际 Host/ptrcall、Node journal/fused state、GC/weak callback、free/recycle gate。

## 安全证明要点

* 线程：pin 只在当前 V8 owner thread 建立、读取和释放；不向其他线程暴露 record 指针。
* ABA：pin 建立时记录 runtime epoch 与 generation；`try_recycle_record_on_owner_thread` 已拒绝 `receiver_turn_pin_queued` 的 record，因此 pin 存活期间不会回收并复用该槽。native-free 可以先置 `native_destroyed`，pin validity 随即失败，不能继续使用 native pointer。
* 回收：最外层 JS turn 结束统一摘链并调用既有 recycle gate；嵌套 turn 不提前释放。容量耗尽不分配新结构，直接走旧 resolver。
* 重入：pin 只在 token 快照和完整 admission 之间无 JS re-entry 的区间建立；任何 conversion/回调重入仍重新快照并重新验证。

## 五个约束维度

* 性能：probe 已证明重复完整 Object admission 的次数；具体 ns 尚未验证。
* 包体：仅新增少量分支/封装和复用现有 record 字段，不新增生成表或运行库依赖；Windows speed profile 才启用。
* 平台矩阵：本轮只编译/诊断 Windows V8。compact profile、Android、微信/抖音/WASM 不同步、不构建、不验收；未来平台须独立实现或退回旧路径。
* 维护：generic helper 覆盖所有 object-bearing direct routes，容量和安全规则集中在 arena；不会为单一 Node API 写特调。
* 正确性：不改变 identity、weak lifetime、Host state、generation、native destroy 或 dispose 协议；失败路径保留旧 resolver。

## Amdahl 边界

probe 只给出可删除步骤的计数，无法从 aggregate ratio 推 ns。上限取决于对象参数 admission 在各 workload 中的占比；`method_call`、无对象参数 builtin 等路径不会因本方案自动改善。正式收益必须由新的 DLL 独立 benchmark 证明。

## 实现与验收顺序

1. 先加静态源码回归，确认 object argument 使用 generic pin、receiver 路径仍保持原语义，容量/回收断言存在。
2. 构建 Windows V8 test-probes 与 speed DLL。
3. 用同一 host 做非计时 `lifecycle`、`explicit-free`、`parent-destroy` 诊断：确认 object argument full resolve 在重复调用中下降、pin acquire/reuse/release 配对、native destroy 与 active record 无泄漏、错误 token 仍被拒绝。
4. 只有用户另行授权正式 benchmark 后，才测新 DLL；不把本文件或非计时 probe 当成性能验收。

## 当前非计时验收证据（实测）

候选 test-probes DLL SHA256：`e457841a4284042b3d9dbd936f68cbbbe31bd5b8359e69f3a994f2c351814c65`；宿主仍为固定 Windows V8 shared host（SHA256 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`）。固定 1024-loop lifecycle 诊断显示：`objectArgumentResolveCount` 增量为 1024（每个新 Node 一次，而不是 add/remove 两次），`recordContextValidationCount` 增量为 1024，pin fallback 增量为 0，pin acquire/release 配对，`nativeDestroyCount` 增量为 1024，active record 数前后一致。explicit-free 与 parent-destroy 诊断均 status 0、pending native destroy 为 0、state query failure 为 0、active record/identity 约束闭合。

原始证据分别保存在：

* `.generated-checks/windows-v8-native-cost/1790950501480-9068/lifecycle/evidence.json`
* `.generated-checks/windows-v8-native-cost/1790951332650-11844/explicit-free/evidence.json`
* `.generated-checks/windows-v8-native-cost/1790951332656-2204/parent-destroy/evidence.json`

`tests/audit-v8-turn-admission-pin-evidence.cjs` 对上述三份证据的非计时安全与计数合同已通过。以上只能证明调用步骤收敛与回收安全，不能继承旧 benchmark，也不能宣称 ns/op 改善。

## 若参照实现补齐后的产品价值

GodotJS 可以采用类似的同 turn admission reuse；这不是永久性能壁垒。JsBradge 的剩余价值是可生成/可审计的 TS API、严格的 ABA/weak lifetime 与热重载诊断、兼容层加显式批量标量层，以及可选 Windows speed/compact 包体配置。

## 2026-10-09：饱和分支的设计补正（Runtime 修改之前）

**实测（源码核验）：** 当前 `pin_record_for_js_turn` 在满 64 项时，不区分是否发生 pinned
record 的失效，每次新 token 尝试都会扫描整条 pin 链。若 64 项都活着，扫描不能释放任何
槽，之后仍走原 full admission。`frame_mixed` 固定保留 512 个 Node；`scene_churn` 先读取
256 个持久 Node，再创建/释放其他 Node。早先只保留两个活对象的 lifecycle 诊断不能覆盖
这种饱和状态。GodotJS 参照没有这条 JsBradge arena turn-pin 扫描链。

**由源码推导，非耗时归因：** 对全活满链，M 次未命中至少增加 `64 × M` 次 record 遍历；
无 pinned 失效时这些遍历全部无效。这是明确的重复步骤，不等于已经解释正式差距的所有
纳秒。新的 `pin-saturation` 与 `pin-saturated-churn` 只计数和验证结果，不计时、不补样。

拟议减法：arena 保存一个 owner-thread 的 `receiver_turn_pin_cleanup_needed` 工作位，初始
为 false。只有**现有回收 gate 收到已经完成 finalization 且仍 pinned 的 record**才置 true；
满链且工作位为 false 时直接保留原 fallback，不扫描。true 时执行原 invalid predicate、
摘链和 recycle gate；若仅清掉一项就因容量下降退出，保留 true 让下一次容量需求继续清理；
完整扫描无可清对象后置 false。最外层 turn release/reset 归零。非 pinned 的销毁不置位。

不采用“任何 nativeDestroyCount 变化都允许再扫描”：scene 中 transient Node 在 pin 外销毁，
仍会让该方案每次重新扫描同一批活的 persistent pins，不能消除这里的完整重复步骤。

- 线程：工作位只由已有 owner-thread 回收和 admission 代码读写，不在外部 native/GC
  callback 写；迟到的其他线程失效至多造成暂时不扫描、走旧 resolver，不改变安全结论。
- ABA/回收：工作位不是 liveness proof；所有 token、地址归属、generation、native invalidation、
  invocation lease、pin/recycle gate 保留。false 只推迟清理，不增加任何可解引用权限。
- 正确性：满容量仍是合法 full-admission fallback；不把 full list 当成 dispatch 错误，也不
  提前 unpin 活记录。既有释放、重入、reload、Ref/GC 与 teardown 夹具重新验收。
- 包体：production 新增一个 arena 工作位和分支，无生成表/record 字段/分配；实际 DLL 字节
  差要重建测量。三个遍历/跳过计数仅在 test-probes 编译，不进入正式计时产物。
- 平台：只在 Windows V8 speed 编译分支；compact 不启用该 pin，Android/微信/抖音冻结不
  同步、不构建、不验收，不能宣称其 JIT、包体或性能自动成立。
- 维护：集中在 arena 的 admission 与已有 recycle gate；没有 listener、observer、新 identity
  cache、stable-record 变体或 Host/GC 协议。工作位的置位和复位由静态控制流回归覆盖。
- Amdahl：删除的是无效扫描。未独立计时其占比，不承诺 overall ratio 或对象创建/容器成本
  被全部解决；GodotJS 补齐该能力后，产品价值仍是前述可审计构建、类型 API 和热重载安全。

实施顺序：当前 DLL 的两个饱和非计时夹具 → Runtime 最小减法与 probe → 同夹具逐值/计数
复核 → 当前 speed 完整安全门禁。10-09 正式 run 已封存；修复 DLL 不继承其性能，不能重跑
或补样该 run。只有另一次明确正式授权才产生修复版性能结论。
