# Windows V8 性能准入

性能测试只验证已经通过源码审计和正确性总门禁的通用架构，不承担架构探索职责。

## 一、进入条件

1. Puerts、GodotJS 与 GodotTSX 的对象调用图和公共成本已经在 `windows-v8-object-lifecycle-architecture.md` 中闭合。
2. identity、native free、weak callback、RefCounted、Node、reload 和 owner-thread 语义全部通过。
3. Windows editor、template-release、release Runtime、test-probes 与 canonical 共同宿主都必须绑定当前源码、ABI 和各自完整输入指纹；前四项闭合不能代替第 5 个共同宿主新鲜度。
4. 拟议优化必须减少通用分配、查表、跨 ABI、锁、GC 或销毁步骤；只改善单个 API 的改动不进入性能路线。

## 二、证据规则

**2026-09-08 核验补正（历史报告）：** 旧固定参照实际记录 V8 12.4.254.21，GodotTSX 记录 13.6.233.17；原流程的 schema／来源／数值检查没有证明版本一致。因此旧报告只描述两套配置的产品对比，不满足“同 V8 版本的纯绑定层归因”前提。保留原始数据与判定，不追溯改写或补样。该历史限制见 Windows 状态第二十四节。

**2026-09-09 当前资格：** 固定 GodotJS 源码已在隔离共同宿主使用与四份当前 GodotTSX DLL 完全相同的 V8 13.6.233.17 SDK／库；精确输入核对、实际版本与基础语义、compact／speed 非计时前置资格均通过，见 Windows 状态第二十七节。这些资格检查不产生正式样本，不反向改变旧报告的版本资格，也不证明新候选性能或所有商业门已闭合。

用户随后授权的正式尝试在首个 GodotJS 进程的启动日志目录处失败，见 Windows 状态第二十八节。没有发布样本；构建／版本资格不能代替正式启动环境预检。本次诊断不修改原性能预算，也不允许将失败 run 丢弃后重试。

- 同一机器、同一 Godot/V8 版本、共同宿主、等价场景和等价可观察结果。
- 每个 Runtime 使用独立进程，记录进程顺序、CPU affinity、优先级和物理核拓扑。
- 固定五个计划 slot，每个 slot 的每个 Runtime 只启动一个正式进程；整个入口只产生这一批五对进程，不允许追加批次或读取旧报告补样本。
- 不重试正式进程，不提供 `batch-count`、`prior-input`、采样轮次或迭代倍率调节，不用 native 控制微基准修正正式结果，也不按波动筛选样本。
- 只使用正式 release DLL；test-probes 只做正确性 fixture。
- 保存 Runtime、宿主与工具 SHA-256、源码指纹、输入指纹、命令行、环境、日志、原始样本和 provenance。
- 已完成的正式样本全部进入原始统计；任一进程失败立即终止本次 run，并保存 failure manifest 与已产生的局部产物证据。
- 约 5% 以内视为正常误差，不据此推动或否决架构。

### 2026-09-09：profile 与同版本资格的机器检查

现在的准入入口先验证选定 compact／speed 的 release/test-probes 和原 editor/template/common 五产物，再核对构建 provenance 中已记录 SHA 的 V8 版本头。compact 默认不变；speed 必须显式选择。两者均只能用 release 进入正式采样，模式不匹配或拿探针版充当 release 会被拒绝。

构建版本不一致时，非计时准入返回退出码 2，分别记录 artifactsValid=true 与 preSamplingVersionQualified=false；来源／参数检查失败返回 1。版本资格通过后，还必须通过 startupPreflightQualified 启动检查，二者均满足才返回 0；启动失败返回 2，保留已通过的产物／版本状态，不伪报为 DLL 失效。这里不能代替实际 Runtime 标签、完整工作负载或其他正确性／商业门。报告写入 admission 子目录，不创建正式 run 或样本，不消耗单次采样授权。

启动检查使用已核对 SHA 的同一共同宿主，对五对计划进程分别启动最小 GDScript；不加载 benchmark、JS bundle 或 GodotTSX DLL，不计时。双方 runner 与预检共用按完整输出身份和 engine 生成的工作树内 APPDATA／LOCALAPPDATA，覆盖大小写别名，不修改父进程环境或个人目录权限。目录及已有日志／探针写入目标必须可写、无链接跳转；保留默认文件日志。预检保存每次命令、隔离目录、PID、退出码、stdout／stderr、Godot 日志快照、报告及工具 SHA；任一失败立即停止，不进入正式 orchestrator。

独立 admission 使用自己的目录身份；获授权的正式入口会针对本次 run/slot/engine 重新预检，不能复用旧 admission 的启动结果。启动证据位于独立 startup-preflight 目录，计数为 startupProcessCount，不混入五对正式进程或原始耗时样本。具体修复与实测见 Windows 状态第二十九节。

2026-10-12 启动资格补正：最小模板项目须生成有效的空全局脚本类缓存，避免跳过 editor import 时产生缺缓存 ERROR。预检保存原日志后，必须同时拒绝 stdout、stderr 和文件日志中的 ERROR／SCRIPT ERROR／FATAL／leak；退出码 0 和成功 marker 不足以覆盖日志错误。保留原失败即停、不重试及目录／来源证明。此变更只完善非计时准备和资格，不改样本、性能预算或历史报告，不构成新的正式授权；当轮实测与限度只见 Windows 状态 93.50。

2026-10-12 后续明确单次授权已执行固定新 DLL 的原合同正式批次，完整原始值与报告重建通过，但尚未闭合全部严格预算及正式长会话。当前精确结果只维护于 Windows 状态 93.51。该次授权已经耗用；不重试、补样、拼接、按通过的子集重新定义整体目标或放宽门槛，后续另一正式入口仍需新的单次明确授权。

**控制器准备条件补充：** 最小 Godot 启动检查不加载 TypeScript SDK bundle，不能代表完整 Node 控制器的准备链内存资格。第三十节记录了一次人为 256 MiB Node 旧生代上限导致的正式控制器失败；第三十一节记录新授权下显式 1024 MiB 配置先通过完整准备链，再完成固定五对正式采样，但性能仍未整体达标。后续正式命令仍必须显式核对控制器内存配置，并先验证该准备链；不得沿用只适合前置检查的低堆上限，也不把准备成功当成性能预算通过。此要求不改变 Runtime、负载、样本量或统计预算。

正式入口也在启动采样前执行相同检查，并将所选 DLL 路径和 profile 传给实际暂存／执行器。未来获准启动后，还要逐进程检查实际 V8 标签与已准入版本；新输入／报告记录 profile、实际 Runtime SHA 和版本对，模式混淆拒绝，版本不一致保留为资格 blocker，不能因耗时预算通过而闭合。旧无标签输入只用于历史读取／复核，不追认为 compact，也不继承到 speed。

## 三、唯一执行入口

`tools/windows-v8-benchmark-core/` 只负责产生和校验固定五对进程的基础样本、等价性、调度与 provenance。`coreEvidenceValid` 只表示证据可信；`coreComparisonClosed` 和 `coreComparisonNoSlowerObserved` 只是输入诊断，不是准入结论，也不能触发架构冻结。可信但不利的样本必须进入 canonical 原始统计，不能在基础层删除或拒绝。

正式入口之前必须在完全相同的工作树和产物状态下先通过统一的非计时准入门禁；该命令校验选定模式的四个 Windows 产物、第 5 个 canonical 共同宿主、上述版本资格与隔离目录启动条件，不创建正式 run 或样本：

```powershell
npm run validate:windows-v8-canonical-admission
```

speed 使用同一个入口：

```powershell
npm run validate:windows-v8-canonical-admission -- --binding-profile=speed
```

准入门禁失败必须先保留证据并修复，不能消耗或伪装成性能样本。正式 runner 自身仍重复执行新鲜度检查，并在创建双方进程前为任何失败自动保留 manifest。

```powershell
npm run benchmark:windows-v8-canonical-mechanisms
```

只有选定模式的前置资格通过并取得新的单次明确授权后，才可在同一正式入口追加 --binding-profile=speed；不追加时为compact。一批五对进程中不能切换模式或增加采样批次。最新单次授权已由完整run 20260914T031930Z-54876消耗，实际测量0cdadc85 speed release；旧20260911T140528Z-9508及此前完整／局部样本均保留，未拼入本次输入。当前精确结果只见Windows状态第五十一节。后续正式采样仍需新的单次明确授权，不能把命令说明或非计时准入当成授权；实际进程版本与所选DLL仍须逐个核对。

该入口直接产生并验证本次固定五对独立进程证据。报告只使用正式样本的原始 `avgNs/p50Ns/p95Ns`，不读取历史报告决定本次资格，也不能通过命令行追加采样。

该入口只负责性能准入，报告中的 `windowsCanonicalPerformanceClosed` 只由生命周期 family、canonical 组合负载、固定进程和 provenance 决定。长会话绝对内存与收敛证据是独立商业门禁；当前入口不采集也不伪造该证据，因此 `longSession` 缺失时 `windowsCanonicalCommercialClosed` 必须保持 `false`。性能闭合与完整商业闭合不得再混写为同一个结论。

## 四、负载与门槛

生命周期相对性能 family 只纳入双方能以相同同步边界和可观察结果计时的五项：

- `object_create_free`：create、attach、detach、explicit free 完整事务；
- `object_return_first_materialization`：Engine 创建返回对象后的首次 wrapper materialization；
- `object_identity_cache_hit`：Engine 返回既有对象时的 identity cache hit；
- `object_explicit_free`：未入树对象的同步显式销毁；
- `node_parent_destroy`：父 Node 销毁并级联释放子 Node。

external native destroy、RefCounted strong/weak/final release、weak callback、reload 和长会话回收仍是必须闭合的生命周期语义，但它们包含异步 safepoint、GC 或仅 GodotTSX 存在的 reload 边界，不能伪装成与 GodotJS 等价的同步微计时项。它们只进入正确性门禁与 long-session 绝对内存/收敛门禁，不参与 20% 相对性能聚合。

`object_create_free` 只是其中一个观测项，不能单独决定架构。

性能冻结按当前 contract v2 需要同时满足：

1. 对象生命周期五项等权聚合后，以 `GodotTSX / GodotJS` 表示的几何均值 ≤ `1.05`，单侧 bootstrap 上界 ≤ `1.10`；不是只看点估计，也不是只看 `object_create_free`。
2. 结构性 direct family 中，`builtin_utility` 与 `packed_array` 以 `GodotJS / GodotTSX` 表示的单侧 95% bootstrap 速度比下置信界达到 `1.20`，`variant_container` 达到 `1.05`。
3. canonical 组合负载相对预算不恶化超过约 5%，并满足已定义的绝对预算。
4. provenance、共同宿主、正式产物、调度和源码身份全部有效。

未达到门槛只表示当前 Windows 架构不能冻结。后续只能回到源码成本模型寻找新的通用减法，不能按接口逐项调参。

2026-09-02，wrapperless 源码已在隔离 clean checkout 完成 release/test-probes/editor/template-release 四产物重建、四份 provenance 核对，以及从头到尾退出码为 0 的完整 Windows development-stage；主工作树四产物也已按各自本地输入通过新鲜度校验。随后唯一正式入口在计时前发现第 5 个 canonical 共同宿主仍绑定旧 `engine_object_host.cpp` 与旧 Object Host ABI，故以零正式进程、零样本失败。本次没有性能结论且本轮不得重试。

2026-09-03，第 5 个 canonical 共同宿主已在主工作树与隔离 clean checkout 按各自 1,597 项输入重新构建，`__pycache__` 与 `.pyc` 不再进入 provenance；`validate:windows-v8-canonical-admission` 已在两边分别以退出码 0 通过。至此完整 Windows development-stage 与 clean-checkout 可重建已闭合，统一五产物非计时准入均已闭合；这只证明正确性、生命周期、可重建性与五产物新鲜度，当时尚未由真实正式 run 证明调度证据基础设施无阻断。正式性能仍为零样本、无结论，`windowsCanonicalPerformanceClosed` 仍不得置为 `true`。

同日，用户授权的下一次单次正式 run 已执行，runId 为 `windows-v8-canonical-mechanisms-20260903T004010Z-44284`。GodotJS slot 1 已发布正式样本；GodotTSX slot 1 在 raw publication 前因 `Engine-owned typed Godot objects cannot be freed by JavaScript` 失败，后续 slot 未启动。failure manifest SHA-256 为 `603da7c1e0422092e250737318c663514be1420b8f83a8598135e9ac9f518636`，GodotTSX 日志 SHA-256 为 `d826846d2f2b4a165db9944eb85121b8e68d83e5a182940d35a2677fa2f6546b`。由于没有 GodotTSX 正式样本，本轮不能形成性能结论，也不得重试。非计时隔离已把错误定位为 `object_return_first_materialization` 中 `Node::duplicate()` 返回对象的显式 `free()` 被错误套用自动 GC ownership 限制；修复方案见生命周期架构第十三节。

同日，当前源码已按该设计完成通用显式销毁 intent，并重建 release/test-probes/editor/template-release。Object Host arena 的两个独立 Runtime session 都真实调用 generated `Node.duplicate()`，确认 Engine-owned 返回物化后通过返回 wrapper 的 `free()` 完成同步销毁，`generatedReturnExplicitFreeCommitted=true`、`directNativeReleaseConfirmationMissCount=0`，Host live binding 与 pending queue 最终归零；RefCounted 显式 free 仍稳定拒绝。隔离工程随后使用当前 release DLL `9a356b2899eda689edf866415fc8b3deb36f3eaac5a0f977134b1fc16c72d9a8`，按原顺序、原迭代数、20 轮预热与 20 轮完整执行五个生命周期场景，Engine Typed Host reject 为 0。该重放只用于证明失败链消失，未通过正式 runner 发布 raw/provenance，不属于正式性能样本；性能结论仍为空，本次授权仍已消耗且不得重试。

由于本次修复改变了 Runtime、Object Host ABI 与宿主输入，此前通过的 development-stage、clean-checkout 和统一五产物准入只能作为历史证据。因此本轮先基于当前源码重新执行这些非计时门禁；即使全部通过，也仍需用户新的单次授权才能再次进入正式性能边界。

同日，主工作树已基于当前输入重新通过完整 `test:windows-v8-development-stage`，随后重建第 5 个 canonical 共同宿主并通过 `validate:windows-v8-canonical-admission`。当前共同宿主 SHA-256 为 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，输入指纹为 `5a1d796493ce3f161fb0be23e84be1c74b53d4e3f8f76428de8243b2c4541b7c`，provenance SHA-256 为 `2a039154afa9b12a9a08060f31059fee7edaef64b82d080f`，输入项数为 1,597。当前输入随后固化为 detached r3 快照 `137e1b2d6e86bb0d2fb2b6e20f1e213a8d7c6c98`；r3 从源码重建五个 Windows 产物，完整 `test:windows-v8-development-stage` 与 `validate:windows-v8-canonical-admission` 均以退出码 0 通过。r3 共同宿主 SHA-256 为 `b4f09c8cbde0532006dff09760039f00cea60904724abe7f5c9a4f15eefd6cb4`，输入指纹为 `5bb5a56afa6e6f49c372d4d9fb129a44e6d654d1f4e24906a1af8d5ac00d55bc`，provenance SHA-256 为 `76dc80647df2d9a3da1c7a76ea622282fbd6a07197ca022913970f0ee0c5cc9e`，输入项数为 1,597。至此当前输入的 clean-checkout 可重建已重新闭合；已有正式失败保持原样且不得重试，性能结论仍为空。用户随后给出的新单次授权已由下述 run 消耗。

最新正式 runId 为 `windows-v8-canonical-mechanisms-20260903T081206Z-39948`。它在 GodotJS slot 1 的 controller pre 调度/资源证据采集处以 `spawnSync powershell.exe ETIMEDOUT` 失败，且失败发生在 Job-contained 正式进程启动之前。failure manifest SHA-256 为 `2aa0ffdcbe09694d7c35dc3c68610309a55f2f0e5a2974e4745301d015c2317c`；`partialArtifacts=[]`，五个 slot 的 GodotJS/GodotTSX process lineage 全为 `null`，因此本轮为零正式进程、零 raw sample、零 sample、零 provenance，没有性能结论且本轮不得重试。

旧实现把调度应用与 WMI/CIM 系统资源查询放在同一个固定 10 秒 PowerShell 调用中。非计时重放未在热状态复现超时，所以不把某个 CIM 类武断认定为唯一根因；确定的架构缺陷是正式进程前的硬超时链依赖服务型 WMI 冷启动。修复保持 10 秒上限不变：系统资源改用 `Psapi.dll!GetPerformanceInfo`，祖先链改用 Toolhelp32，资源 schema 升级为 v2、调度 schema 升级为 5，同时严格保留历史 schema 4/v1 验证与结构化超时 diagnostics。相关非计时回归、项目文档/活动路线/中文可读性门禁与 `validate:windows-v8-canonical-admission` 全部以退出码 0 通过；这只恢复下一次正式采样的基础设施资格，不产生性能数据，也不恢复本次授权。下一次正式入口必须重新取得用户单次明确授权。

## 2026-09-07 历史正式准入结果

**实测：** 用户新批准的唯一一次正式入口已执行，runId 为 `windows-v8-canonical-mechanisms-20260907T002139Z-11832`；5/5 对进程和 22 个场景均发布样本，runner 退出码为 0，没有重试或补样。三条 Layer 1 预测 `method_call=0.761720`、`signal_callback=0.947378`、`frame_mixed=0.701845` 全部通过。

**实测：** 当前 blocker 为 `object_identity_cache_hit=8.965893`、`object_lifecycle=1.601605`、`scene_churn=1.906431`、`data_pipeline=1.262613` 与 `longSession=null`。因此 `windowsCanonicalPerformanceClosed=false`、`longSessionAbsoluteMemoryClosed=false`、`finalCommercialClaimAllowed=false`，Windows 仍不能冻结。该次授权已经消耗；若未来需要新的正式 run，仍须用户再次明确单次授权。

## 2026-09-08 完整正式结果与 2026-09-09 失败历史

旧 d23ecd7e DLL 的单次完整验收 runId 为 windows-v8-canonical-mechanisms-20260908T085220Z-15476；产物身份、原始样本复核和指标只维护于 [Windows 状态第二十三节](windows-v8-runtime-status.md)。该版本性能未达标，结果不继承给后续 DLL。2026-09-09 的 075956Z-33584 尝试没有发布样本，启动目录失败／修复见状态第二十八至二十九节；随后另获单次授权的 092312Z-36584 仅完成 GodotJS slot 1，Node 控制器在 GodotTSX bundle 准备时因堆上限失败，见第三十节。该次失败没有形成完整 speed 性能对比。本文件的 contract v2、五对进程、原始证据和禁止补样规则没有更改；上述授权均已消耗，不重试、不补样，不因此改变产品目标、删除必要 GC／安全语义或同步冻结平台。

## 2026-09-10 a322 正式结果与后续修复历史

最近正式测量的 a322ac1b speed release 已在单次授权下完成 run windows-v8-canonical-mechanisms-20260910T035530Z-17676；固定五对进程、同 Godot／V8 SDK／共同宿主及原始证据复核通过，性能仍未整体达标，八个闭合／允许标志为 false。精确产物、指标、审计与完成边界只维护于 [Windows 状态第三十三节](windows-v8-runtime-status.md)。旧 ce03a7a6 的正式结果保留于第三十一节，不继承、不拼接。此后经用户限定授权的 supplied frame 修复已产生新 e2a 候选，其非计时正确性与机器码证据见第三十四节，没有新正式成绩，不能继承 a322 数据。上述正式授权已消耗，没有重试或补样；本文件的全部门槛保持不变。

## 2026-09-10 0cbf6776 历史正式结果

**实测：** 用户新授权的一次正式测试已完成 run windows-v8-canonical-mechanisms-20260910T102832Z-40268，实际测量第三十八节 Ref 修复后的 0cbf6776 speed release。固定五对／十个正式进程、同 Godot 4.6.2／V8 13.6.233.17／共同宿主及 40 份证据、5,000 个原始值复算均通过；性能仍未整体达标，八个闭合／允许标志为 false，longSession=null。当前精确结果只维护于 [Windows 状态第三十九节](windows-v8-runtime-status.md)，不继承旧 DLL 数字，也不拿局部预算通过关闭商业门。本次授权已消耗，未重试或补样，全部负载、样本量和门槛保持不变。

## 2026-09-10 8bb5ad92 历史正式结果

**实测：** 限定独立审查之后，用户明确授权的一次固定五对正式测试已完成 run windows-v8-canonical-mechanisms-20260910T133120Z-43308。同 Godot／V8／共同宿主的版本与产物资格通过，十个进程和正式入口退出 0，40 份证据／5,000 个原始值及报告重建通过；整体性能仍未达标，八个闭合／允许标志为 false，longSession=null。改善与回退、精确身份、原始证据和边界只维护于 [Windows 状态第四十一节](windows-v8-runtime-status.md)。本次授权已消耗，不重试、不补样，不因结果不利放宽门槛或删改旧报告。

## 2026-09-11 315549f1 历史正式结果

**实测：** 用户单次授权后完成 run windows-v8-canonical-mechanisms-20260911T092442Z-19552，原 25 场景／20 轮／五对进程、release/profile、版本和预算均未改变。十个正式进程与入口退出 0，40 份证据和 5,000 个原始值复算、报告重建通过。容器／数据管线改善，混合帧通过相对和绝对预算；普通调用、对象往返、场景周转和数据管线相对门仍未全部通过，八个闭合／允许标志仍为 false，longSession=null。精确结果只维护于 [Windows 状态第四十四节](windows-v8-runtime-status.md)。本次授权已消耗，无重试、补样或拼接；不把改善归结为未经测量的单组件成本，也不把本轮所有权／资源正确性报告自动当成 canonical longSession。

## 2026-09-11 997219a7 历史正式结果

**实测：** 用户新单次授权后完成 run windows-v8-canonical-mechanisms-20260911T114031Z-19524，仍为原 25 场景／20 轮／固定五对和原预算。十个正式进程与入口均退出 0，40 份证据、5,000 个原始值复算和报告重建通过；普通调用／identity 比值改善，但整体仍未达标，其他不利变化完整保留。八个闭合／允许标志仍为 false，longSession=null。精确结果仅见 [Windows 状态第四十六节](windows-v8-runtime-status.md)。授权已消耗，无重试、补样、拼接或 Runtime 修改，不能因局部改善重新定义预算或把有限资源报告自动并入 canonical longSession。

## 2026-09-11 88067ec8历史正式结果

**实测：** 用户新单次授权后完成run windows-v8-canonical-mechanisms-20260911T140528Z-9508，原25场景／20轮／固定五对和预算不变。十个正式进程与入口均退出0；40份证据、5,000个原始值及两类报告重建通过。普通调用／identity／混合帧比值有利，但普通调用、对象生命周期、场景周转和数据管线仍未全部达标，八项闭合／允许标志仍false，longSession=null。精确结果只维护于 [Windows状态第四十八节](windows-v8-runtime-status.md)。授权已消耗，无重试、补样、拼接、构建或Runtime修改；本轮结果不授权删除必要生命周期语义、同步冻结平台或放宽预算。

## 2026-09-14 当前0cdadc85正式结果

**实测：** 单次授权后完成run windows-v8-canonical-mechanisms-20260914T031930Z-54876，原25场景／20轮／固定五对和全部预算不变。十个正式进程及入口均退出0；40份证据、5,000原始值及两类报告重建通过。普通调用／identity的小幅变化在约5%容差内，创建销毁和数据管线有不利变化，整体仍未达标；八项闭合／允许标志false，longSession=null。精确结果仅见 [Windows状态第五十一节](windows-v8-runtime-status.md)。授权已消耗，没有重试、补样、拼接、构建或Runtime修改；不据不利结果放宽预算，也不以源码减法代替性能准入。
