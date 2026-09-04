# Windows V8 性能准入

性能测试只验证已经通过源码审计和正确性总门禁的通用架构，不承担架构探索职责。

## 一、进入条件

1. Puerts、GodotJS 与 JsBradge 的对象调用图和公共成本已经在 `windows-v8-object-lifecycle-architecture.md` 中闭合。
2. identity、native free、weak callback、RefCounted、Node、reload 和 owner-thread 语义全部通过。
3. Windows editor、template-release、release Runtime、test-probes 与 canonical 共同宿主都必须绑定当前源码、ABI 和各自完整输入指纹；前四项闭合不能代替第 5 个共同宿主新鲜度。
4. 拟议优化必须减少通用分配、查表、跨 ABI、锁、GC 或销毁步骤；只改善单个 API 的改动不进入性能路线。

## 二、证据规则

- 同一机器、同一 Godot/V8 版本、共同宿主、等价场景和等价可观察结果。
- 每个 Runtime 使用独立进程，记录进程顺序、CPU affinity、优先级和物理核拓扑。
- 固定五个计划 slot，每个 slot 的每个 Runtime 只启动一个正式进程；整个入口只产生这一批五对进程，不允许追加批次或读取旧报告补样本。
- 不重试正式进程，不提供 `batch-count`、`prior-input`、采样轮次或迭代倍率调节，不用 native 控制微基准修正正式结果，也不按波动筛选样本。
- 只使用正式 release DLL；test-probes 只做正确性 fixture。
- 保存 Runtime、宿主与工具 SHA-256、源码指纹、输入指纹、命令行、环境、日志、原始样本和 provenance。
- 已完成的正式样本全部进入原始统计；任一进程失败立即终止本次 run，并保存 failure manifest 与已产生的局部产物证据。
- 约 5% 以内视为正常误差，不据此推动或否决架构。

## 三、唯一执行入口

`tools/windows-v8-benchmark-core/` 只负责产生和校验固定五对进程的基础样本、等价性、调度与 provenance。`coreEvidenceValid` 只表示证据可信；`coreComparisonClosed` 和 `coreComparisonNoSlowerObserved` 只是输入诊断，不是准入结论，也不能触发架构冻结。可信但不利的样本必须进入 canonical 原始统计，不能在基础层删除或拒绝。

正式入口之前必须在完全相同的工作树和产物状态下先通过统一的非计时准入门禁；该命令只校验四个 Windows 产物与第 5 个 canonical 共同宿主，不创建正式 run 或样本：

```powershell
npm run validate:windows-v8-canonical-admission
```

准入门禁失败必须先保留证据并修复，不能消耗或伪装成性能样本。正式 runner 自身仍重复执行新鲜度检查，并在创建双方进程前为任何失败自动保留 manifest。

```powershell
npm run benchmark:windows-v8-canonical-mechanisms
```

该入口直接产生并验证本次固定五对独立进程证据。报告只使用正式样本的原始 `avgNs/p50Ns/p95Ns`，不读取历史报告决定本次资格，也不能通过命令行追加采样。

该入口只负责性能准入，报告中的 `windowsCanonicalPerformanceClosed` 只由生命周期 family、canonical 组合负载、固定进程和 provenance 决定。长会话绝对内存与收敛证据是独立商业门禁；当前入口不采集也不伪造该证据，因此 `longSession` 缺失时 `windowsCanonicalCommercialClosed` 必须保持 `false`。性能闭合与完整商业闭合不得再混写为同一个结论。

## 四、负载与门槛

生命周期相对性能 family 只纳入双方能以相同同步边界和可观察结果计时的五项：

- `object_create_free`：create、attach、detach、explicit free 完整事务；
- `object_return_first_materialization`：Engine 创建返回对象后的首次 wrapper materialization；
- `object_identity_cache_hit`：Engine 返回既有对象时的 identity cache hit；
- `object_explicit_free`：未入树对象的同步显式销毁；
- `node_parent_destroy`：父 Node 销毁并级联释放子 Node。

external native destroy、RefCounted strong/weak/final release、weak callback、reload 和长会话回收仍是必须闭合的生命周期语义，但它们包含异步 safepoint、GC 或仅 JsBradge 存在的 reload 边界，不能伪装成与 GodotJS 等价的同步微计时项。它们只进入正确性门禁与 long-session 绝对内存/收敛门禁，不参与 20% 相对性能聚合。

`object_create_free` 只是其中一个观测项，不能单独决定架构。

性能冻结需要同时满足：

1. 上述五项等权聚合后，以 `GodotJS avgNs / JsBradge avgNs` 表示的单侧 95% bootstrap 速度比下置信界达到 `1.20`；不是只看点估计，也不是只看 `object_create_free`。
2. canonical 组合负载不恶化超过约 5%。
3. provenance、共同宿主、正式产物、调度和源码身份全部有效。

未达到门槛只表示当前 Windows 架构不能冻结。后续只能回到源码成本模型寻找新的通用减法，不能按接口逐项调参。

2026-09-02，wrapperless 源码已在隔离 clean checkout 完成 release/test-probes/editor/template-release 四产物重建、四份 provenance 核对，以及从头到尾退出码为 0 的完整 Windows development-stage；主工作树四产物也已按各自本地输入通过新鲜度校验。随后唯一正式入口在计时前发现第 5 个 canonical 共同宿主仍绑定旧 `engine_object_host.cpp` 与旧 Object Host ABI，故以零正式进程、零样本失败。本次没有性能结论且本轮不得重试。

2026-09-03，第 5 个 canonical 共同宿主已在主工作树与隔离 clean checkout 按各自 1,597 项输入重新构建，`__pycache__` 与 `.pyc` 不再进入 provenance；`validate:windows-v8-canonical-admission` 已在两边分别以退出码 0 通过。至此完整 Windows development-stage 与 clean-checkout 可重建已闭合，统一五产物非计时准入均已闭合；这只证明正确性、生命周期、可重建性与五产物新鲜度，当时尚未由真实正式 run 证明调度证据基础设施无阻断。正式性能仍为零样本、无结论，`windowsCanonicalPerformanceClosed` 仍不得置为 `true`。

同日，用户授权的下一次单次正式 run 已执行，runId 为 `windows-v8-canonical-mechanisms-20260903T004010Z-44284`。GodotJS slot 1 已发布正式样本；JsBradge slot 1 在 raw publication 前因 `Engine-owned typed Godot objects cannot be freed by JavaScript` 失败，后续 slot 未启动。failure manifest SHA-256 为 `603da7c1e0422092e250737318c663514be1420b8f83a8598135e9ac9f518636`，JsBradge 日志 SHA-256 为 `d826846d2f2b4a165db9944eb85121b8e68d83e5a182940d35a2677fa2f6546b`。由于没有 JsBradge 正式样本，本轮不能形成性能结论，也不得重试。非计时隔离已把错误定位为 `object_return_first_materialization` 中 `Node::duplicate()` 返回对象的显式 `free()` 被错误套用自动 GC ownership 限制；修复方案见生命周期架构第十三节。

同日，当前源码已按该设计完成通用显式销毁 intent，并重建 release/test-probes/editor/template-release。Object Host arena 的两个独立 Runtime session 都真实调用 generated `Node.duplicate()`，确认 Engine-owned 返回物化后通过返回 wrapper 的 `free()` 完成同步销毁，`generatedReturnExplicitFreeCommitted=true`、`directNativeReleaseConfirmationMissCount=0`，Host live binding 与 pending queue 最终归零；RefCounted 显式 free 仍稳定拒绝。隔离工程随后使用当前 release DLL `9a356b2899eda689edf866415fc8b3deb36f3eaac5a0f977134b1fc16c72d9a8`，按原顺序、原迭代数、20 轮预热与 20 轮完整执行五个生命周期场景，Engine Typed Host reject 为 0。该重放只用于证明失败链消失，未通过正式 runner 发布 raw/provenance，不属于正式性能样本；性能结论仍为空，本次授权仍已消耗且不得重试。

由于本次修复改变了 Runtime、Object Host ABI 与宿主输入，此前通过的 development-stage、clean-checkout 和统一五产物准入只能作为历史证据。因此本轮先基于当前源码重新执行这些非计时门禁；即使全部通过，也仍需用户新的单次授权才能再次进入正式性能边界。

同日，主工作树已基于当前输入重新通过完整 `test:windows-v8-development-stage`，随后重建第 5 个 canonical 共同宿主并通过 `validate:windows-v8-canonical-admission`。当前共同宿主 SHA-256 为 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，输入指纹为 `5a1d796493ce3f161fb0be23e84be1c74b53d4e3f8f76428de8243b2c4541b7c`，provenance SHA-256 为 `2a039154afa9b12a9a08060f31059fee7edaef64b82d080f`，输入项数为 1,597。当前输入随后固化为 detached r3 快照 `137e1b2d6e86bb0d2fb2b6e20f1e213a8d7c6c98`；r3 从源码重建五个 Windows 产物，完整 `test:windows-v8-development-stage` 与 `validate:windows-v8-canonical-admission` 均以退出码 0 通过。r3 共同宿主 SHA-256 为 `b4f09c8cbde0532006dff09760039f00cea60904724abe7f5c9a4f15eefd6cb4`，输入指纹为 `5bb5a56afa6e6f49c372d4d9fb129a44e6d654d1f4e24906a1af8d5ac00d55bc`，provenance SHA-256 为 `76dc80647df2d9a3da1c7a76ea622282fbd6a07197ca022913970f0ee0c5cc9e`，输入项数为 1,597。至此当前输入的 clean-checkout 可重建已重新闭合；已有正式失败保持原样且不得重试，性能结论仍为空。用户随后给出的新单次授权已由下述 run 消耗。

最新正式 runId 为 `windows-v8-canonical-mechanisms-20260903T081206Z-39948`。它在 GodotJS slot 1 的 controller pre 调度/资源证据采集处以 `spawnSync powershell.exe ETIMEDOUT` 失败，且失败发生在 Job-contained 正式进程启动之前。failure manifest SHA-256 为 `2aa0ffdcbe09694d7c35dc3c68610309a55f2f0e5a2974e4745301d015c2317c`；`partialArtifacts=[]`，五个 slot 的 GodotJS/JsBradge process lineage 全为 `null`，因此本轮为零正式进程、零 raw sample、零 sample、零 provenance，没有性能结论且本轮不得重试。

旧实现把调度应用与 WMI/CIM 系统资源查询放在同一个固定 10 秒 PowerShell 调用中。非计时重放未在热状态复现超时，所以不把某个 CIM 类武断认定为唯一根因；确定的架构缺陷是正式进程前的硬超时链依赖服务型 WMI 冷启动。修复保持 10 秒上限不变：系统资源改用 `Psapi.dll!GetPerformanceInfo`，祖先链改用 Toolhelp32，资源 schema 升级为 v2、调度 schema 升级为 5，同时严格保留历史 schema 4/v1 验证与结构化超时 diagnostics。相关非计时回归、项目文档/活动路线/中文可读性门禁与 `validate:windows-v8-canonical-admission` 全部以退出码 0 通过；这只恢复下一次正式采样的基础设施资格，不产生性能数据，也不恢复本次授权。下一次正式入口必须重新取得用户单次明确授权。
