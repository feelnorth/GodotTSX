# Windows V8 Runtime 当前状态

状态日期：2026-09-03。

本文只记录当前可验证事实、唯一实施顺序和完成边界。架构理由由 `windows-v8-object-lifecycle-architecture.md` 维护，性能口径由 `windows-v8-performance-acceptance.md` 维护。

当前结论：**工程仍保持唯一 Windows V8 路线，raw Engine Object/wrapperless 主链与全量 generated method/property thunk 不变。显式 `Object.free()` 的通用 intent 分离已通过 Object Host、arena 双会话、真实 generated `duplicate().free()` 与前五生命周期场景的非正式正确性重放；主工作树已经基于当前输入重新通过完整 Windows development-stage 与统一五产物非计时准入，r3 clean-checkout 可重建与统一 admission 也已闭合。最新一次用户授权的正式 run `windows-v8-canonical-mechanisms-20260903T081206Z-39948` 已在启动任何 GodotJS/JsBradge 正式进程前因调度证据采集超时失败：零正式进程、零 raw sample、零 provenance，没有性能结论且本轮不得重试。正常调度证据链现已从 WMI/CIM 改为 Windows 原生 Toolhelp32/PSAPI，并通过非计时回归；这不恢复已经消耗的授权，正式性能准入尚未闭合，Windows 未冻结，框架未达到完整商业级。**

## 一、目标与仓库边界

- 长期目标是把 JsBradge Runtime 做成可正式用于大型商业项目的完整框架。
- `main@c17d2846` 是稳定交付版本，不接收当前研发代码。
- 当前研发分支为 `codex/full-commercial-framework@c43b5967`，工作树包含大量未提交成果，禁止破坏性 Git 操作和整树覆盖。
- 当前只构建和验证 Windows V8。Windows API、语义、生命周期和性能冻结后，再一次性同步 Android、微信和抖音。
- iOS、macOS、JavaScriptCore、Node.js 不在本阶段；Puerts 与 GodotJS 只作为源码和性能参照，不是迁移目标。
- 当前工作树不是发布树，不能宣称 Windows 已冻结或框架已达到完整商业级。

## 二、唯一活动架构

Godot API 调用主路径：

```text
generated typed facade
  -> V8 callback / Fast API
  -> Runtime stable record
  -> Engine Typed Host descriptor cache
  -> MethodBind::ptrcall
```

对象生命周期主路径：

```text
Godot Object
  -> Engine-resident Object Host
  -> session-token instance binding
  -> Runtime stable record
  -> owner-thread safepoint
```

Windows V8 只允许 `engine-object-host-v1` 和 `engine-typed-host-required`。Runtime 不再支持 `stock-gdextension` 可选模式。release 与 test-probes 使用同一实现，差异只限测试探针。

## 三、保留成果

- Full API Registry、稳定 ID、generated typed facade、MethodBind 签名生成与 ptrcall metadata。
- Engine Typed Host ABI、descriptor cache、required 模式、V8 Fast API 和 typed value/object/container 路径。
- NativeVariantArena、VariantCellStore、Array、Dictionary、TypedArray、PackedArray 与容器事务。
- V8 分页 stable record、epoch/generation、防 ABA、weak callback 队列、owner-thread 回收和 stable callback slot。
- Engine Object Host session、construct/attach/lookup/detach、native free、RefCounted、Node 状态、callback barrier 和多 Runtime 隔离。
- Windows 共同宿主、canonical 组合负载、独立进程调度、原始样本和 provenance 工具。
- Android、微信和抖音的现有代码只作为冻结输入保留，不进入当前默认构建、测试或验收闭包。

## 四、清场事实

- `docs/` 只保留当前状态、对象生命周期架构和性能准入三份项目事实，历史计划、阶段报告、旧验收快照和 Superpowers 文档已删除。
- ABI 4 `InstanceBindingLifetimeInterest`、listener/observer/pin、direct-link、ObjectDB sidecar、PAPI/JSON/GDScript fallback、GodotJS 迁移、独立 preflight/import 分支、旧双批/追加采样和逐接口 benchmark 均已退出活动源码、工具和入口；旧路线名称只允许保留在本决策记录与负向防回归断言中。
- 根目录重复的 Puerts/Unity 工程已删除；源码参照只保留在 `.tools/puerts/`，GodotJS 参照只保留在 `.tools/godotjs-source/`。
- benchmark core 只负责固定五对进程的原始样本、等价性和 provenance，不作正式准入判断；正式性能判定只允许 canonical 报告的 `windowsCanonicalPerformanceClosed`。
- `test:windows-v8-active-route` 同时校验正向实现闭包、唯一 package 入口和全工程否决路线残留。负向防回归断言可以提及旧路线名称，但不能包含旧实现。

## 五、正式失败与根因

2026-08-28 只通过唯一入口启动过一次正式 run，且没有重试。GodotJS 的 slot 1 已发布有效 raw sample；JsBradge 在计时和 raw publication 前以 `windows_v8_benchmark_handle_missing` 退出，随后整个 run 立即终止。

失败清单必须保留且不得覆盖：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/
windows-v8-canonical-mechanisms-20260828T062008Z-26212/failure-manifest.json
```

SHA-256：

```text
aaf5edde23c9e6d99eb96cd859250c9360e5e445248cdf612a6bcc7918d2464f
```

后续非计时隔离已经得到四项确定结论：

1. 第一个根因已修复：共同宿主 provenance 曾漏记 `engine_object_host.cpp`、`engine_object_host.h` 和 Object Host ABI，导致旧宿主被误判为新鲜并返回 `object_host_abi_invalid`。当前构建与校验同时绑定 Typed Host 和 Object Host 两份 ABI 及其输入。
2. 安装失败后的二次 teardown 矛盾已修复：fresh arena 可幂等回滚，Object Host 在 V8 安装前 fail-closed，registration failure 不再被上层重复 cleanup，原始安装错误得到保留。最新失败快照已经满足 `allBackendsDisposed=true`、`teardownCompleted=true` 和 `slotStorageDestroyedAfterIsolateDispose=true`。
3. 随后定位出的初始化阻断是 generated constructor 注册把 extension API 的静态 `constructible=true` 等同于当前模板宿主可构造。template-release 中 `LightmapperRD` 不存在或不可实例化时，旧实现让 `own_constructor_data` 返回空并终止整个 typed namespace 注册；随后记录的 `define_typed_global` 只是失真的阶段标签。
4. 该类模型修复已在源码中实现，把“类型可暴露”与“当前宿主可构造”拆成两个维度：Engine Object Host 依次检查 `ClassDB::class_exists` 与 `ClassDB::can_instantiate`；宿主不可构造时仍保留 constructor data 并注册类型，只有实际构造才抛出 `JSB_CLASS_NOT_CONSTRUCTIBLE`；constructor registry 缺失继续使用 `JSB_METHOD_NOT_BOUND`。静态回归同时禁止任何具体类名特调。当前 editor 与 template-release 初始化均已通过，typed namespace 注册结果为 `constructorDataCount=809`、`lifetimeBackend=engine-object-host-v1`，因此原初始化阻断已经闭合。

因此 `handle_missing` 是初始化失败的表象，backend teardown 是已关闭的二次症状；当前不能再把问题描述为“backend session 初始化/销毁次序未知”。

本次失败没有产生 JsBradge 正式样本，没有性能结论，也不能补样、续跑或覆盖已有失败证据。

2026-09-03，用户授权的下一次单次正式 run `windows-v8-canonical-mechanisms-20260903T004010Z-44284` 已执行。GodotJS slot 1 发布了有效正式样本；JsBradge slot 1 在 raw publication 前以 `JSB_TYPE_MISMATCH: Engine-owned typed Godot objects cannot be freed by JavaScript` 退出，后续 slot 未启动。失败清单为：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/
windows-v8-canonical-mechanisms-20260903T004010Z-44284/failure-manifest.json
```

manifest SHA-256 为 `603da7c1e0422092e250737318c663514be1420b8f83a8598135e9ac9f518636`，JsBradge 日志 SHA-256 为 `d826846d2f2b4a165db9944eb85121b8e68d83e5a182940d35a2677fa2f6546b`。非计时同 DLL 隔离证明 `object_create_free` 的正式次数和轮次完整通过，失败精确发生在第二项 `object_return_first_materialization` 第一次预热的 `duplicate().free()`。源码审计确认返回值保持 Engine-owned 是安全的自动 GC 策略；错误在于显式 free 复用了自动 GC 的所有权拒绝。中文方案已写入 `windows-v8-object-lifecycle-architecture.md` 第十三节。本轮不得重试，也没有性能结论。

同日，显式销毁修复已经完成并重建当前四份 Windows 产物。Object Host Runtime 动态验证通过；arena 在两个独立 Runtime session 中都得到 `generatedReturnExplicitFreeCommitted=true`、`nodeAttachedExplicitFreeCommitted=true`、`refcountedExplicitFreeRejected=true`、`directNativeReleaseConfirmationMissCount=0`，最终 Host live binding 和三类 pending queue 均为 0。隔离诊断工程使用当前 release DLL `9a356b28...d9a8`，按原顺序和原次数完成前五生命周期场景的 20 轮预热与 20 轮正确性重放：generated method dispatch 为 5,600,210 次，显式销毁与 native destroy 均为 1,600,005，Engine Typed Host reject 为 0，释放队列最终归零。该结果只证明正式失败链已经消失，不是正式样本，不恢复本次授权，也不形成性能结论。

2026-09-02，在四个 Windows Runtime/宿主产物与 clean-checkout 闭合后，只通过唯一入口启动了一次新的 canonical 正式命令。入口在创建 runId、进入计时和启动双方正式进程之前，被共同宿主新鲜度门禁拒绝：provenance 保存的输入指纹为 `3430d0ddd1f8193d3d888c166ab0ce98f6737fc469d27561cc2de59df8dace96`，当前输入指纹为 `e7f27f538ed545179d7ab0117130de678520c8788d6725abbe8872870e674588`。

只读比对 1,598 个 provenance 输入后，精确差异只有两项：`native/jsbradge_engine_typed_host/engine_object_host.cpp` 从 `61e14579...a929d` 变为 `622f6c46...07a54b`，Object Host ABI 从 `bee3abe7...42ce8` 变为 `a1955590...2609ef`。这证明问题是此前准入清单漏掉了第 5 个 canonical 共同宿主，不是性能结果，也不是 Runtime 生命周期语义回归。

旧 runner 在共同宿主检查之后才创建 run 目录，因此本次没有自动 manifest。已把原始失败输出、旧共同宿主、console 宿主和旧 provenance 定向固化，并透明标记为事后只读重建证据：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/
windows-v8-canonical-mechanisms-20260902T1249Z-pre-admission-failure/failure-manifest.json
```

该 manifest SHA-256 为 `71d47eb62d4c1615550e5aa3637d5a8b98e93bf861788513649dd1ef6ba0a584`。本次 `timingStarted=false`、GodotJS/JsBradge 正式进程均为 0、raw sample 为 0，故没有性能结论且本轮不得重试。runner 已改为在正式 CLI 入口预先分配 runId，并对计时前失败自动保留 manifest；`validate:windows-v8-canonical-admission` 已把四个 Windows 产物与第 5 个共同宿主合并为统一非计时准入门禁。

2026-09-03，第 5 个 canonical 共同宿主已经在两份工作树按各自完整输入重新构建，Python `__pycache__` 与 `.pyc` 已排除出源码 provenance。主工作树共同宿主 SHA-256 为 `21c7224ede214edf8291a327432ce80d03b0b16c75a2e77772d96376912a7d90`，输入指纹为 `bc20f62ed43eb4b23a7a4b3ed00995a92b1da8108911effb3924156487d6cc82`，provenance SHA-256 为 `01db6e12bdecb6b0ff48aa847ef1471eaa3c7e4fd0aeb1a3a1ebc973aa458967`；隔离 clean checkout 对应值依次为 `94abddda0ebf52df625f4612ad7eba6191d1e200d0d2a522e3d3965d21e198bb`、`199d2c61a494bfe32c0e1610889b41d33140c1b49807a9fe0ebd3ce7d13ccf72` 和 `f399b8c3ed0659027c2c5af499dcae3f759fa835f9b6ec79c33cdf2f62381a94`；两边输入项数均为 1,597。`validate:windows-v8-canonical-admission` 已在主工作树与隔离 clean checkout 分别以退出码 0 闭合，因此统一五产物非计时准入已完成，但这不产生任何正式性能样本，也不改变“正式性能准入尚未闭合”的结论。

隔离 clean checkout 首次从长路径全量构建共同宿主时，对象文件绝对路径达到 Windows 传统 260 字符边界，MSVC 以 `C1083: Invalid argument` 失败。失败现场保留在 `.generated-checks/windows-v8-canonical-commercial/common-host-build-failures/20260902T133359492Z-18020/failure.json`，manifest SHA-256 为 `70493dfe07fb44b9726df9b341d9e7fa0c0826ed3c675f1e5e16c8c541fff21f`。没有移动或迁移 checkout；只使用指向原目录的 `J:` 短路径别名完成增量编译，再回到原始绝对路径执行标准构建并写入上述 provenance。

## 六、当前源码、产物与动态状态

- 当前 release Runtime：`godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll`，SHA-256 `8c969f5eaa9d2642238caa92e8be0b2b8f09a0183218d514a3889db45716776e`；provenance SHA-256 `214671660b993eacc2cefb70cf849656b7d165c716779d71e44c403014c8af42`。
- 当前 test-probes Runtime：`.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/jsbradge_runtime.dll`，SHA-256 `91ffa3fbdd740dea6b9b59d60df92cbbbc66ce5163e180fa7ba1dd39dd4a46d0`；provenance SHA-256 `fcfd4322f34526c9bb5d3bfaead6e7766a227e25d8e42fecba32730a8a519088`。
- 当前 editor 宿主：`.tools/godot-4.6.2-src/bin/godot.windows.editor.x86_64.exe`，SHA-256 `8544909a1aa457fcb57490b8cfa36c2b255c34d422210838b65b184d4a5f5e0b`；provenance SHA-256 `d86b78f61d0cc8c7f882c17e113af91ff292e2e3d4c1b16e357f84b8d12b3d44`。
- 主工作树当前 Object Host ABI 源文件 SHA-256 为 `57005b0c86d06648f2ee9a4089fcbe7cce76b7249ef494b9f31ff3c3712e1ee1`，已经包含显式非 Ref 销毁 capability、显式 intent 与新 Host fingerprint。该输入已固化到 detached r3 快照并完成独立重建与动态验证。
- 当前 template-release 宿主已按工作树重建，SHA-256 `80b8851da8d9bf47c1e52ec1812b84c9e4f349c028d54d39795265855cbd9523`，provenance SHA-256 `0a17157007161d6e00401c899e0f850887ce21d124ff9672a41c87e1b11428a5`，并已与 staging 产物核对一致。
- 当前 canonical 共同宿主已按 1,597 项输入重建，SHA-256 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，输入指纹 `5a1d796493ce3f161fb0be23e84be1c74b53d4e3f8f76428de8243b2c4541b7c`，provenance SHA-256 `2a039154afa9b12a9a08060f31059fee7edaef64b82f6c14e4dad69bd82d080f`。主工作树 `validate:windows-v8-canonical-admission` 已以退出码 0 证明四份 Windows 产物与第 5 个共同宿主同时新鲜。
- 当前 Object Host arena 两轮整链证据位于 `.generated-checks/engine-object-host-arena/latest.json`，SHA-256 `bde022ae3afb8973d3a67b73ef03098b3dbf7a0bab5a5ab0ee43ef1705658119`。fixture 现已真实调用 generated Node `duplicate()`、确认 Engine-owned 返回物化并从返回 wrapper 调用 `free()`；同时继续覆盖 RefCounted 最终释放/显式拒绝、Node 挂树 GC 保留、attached Node 显式销毁、离树 GC 销毁、父节点原生销毁、跨 session identity 隔离，以及 pending queue/Host live binding 全部归零。
- 当前源码已从头到尾通过完整 Windows development-stage，包括 Object Host Runtime、Engine Typed Host required-mode Runtime、全量属性族 Runtime（`dispatchCount=13, ptrcallCount=0, hostCallCount=12`）、godot-cpp verifier/patch-chain 正负向矩阵、MethodBind/ptrcall 22 项签名族、高性能路径、artifact freshness、唯一活动路线、生成源码幂等、reload、CommonJS ScriptInstance、长会话、stability 与 soak 门禁。
- 20 个 generated shard 已重新生成；当前幂等门禁覆盖 72 个生成文件，重复生成后内容 SHA 全部不变。全量 Host 顺序门禁扫描 34,680 个 generated thunk，其中 1,035 个含 Object 参数；所有 Host 分支前的 wrapper 物化和 wrapper 解码均为 0，Object 参数统一先解码为 raw Engine owner；这些静态结论已由完整 Windows development-stage 的动态 Runtime、对象生命周期和稳定性验证共同佐证。
- full-property runner 已修正为只在成功后清理临时目录；失败时必须保留 stdout、stderr、退出状态、完整命令、Runtime/editor SHA-256、两份 provenance 和 `full-property-failure-manifest.json`。该静态防回归已经进入 Windows 默认正确性阶段，后续失败不得再因 `finally` 无条件清理而丢失现场。
- reload transaction 已通过 5 次成功 reload、11 次预期失败和 8 次 rollback；CommonJS ScriptInstance 生命周期已验证 exit-tree/reentry/reload 身份保持，并以 Payload Store 初始 5、释放 2、最终 3 及 record/active 归零闭合。
- 三个独立长会话进程均完成 12 次 reload、3000 次 dispatch、零失败和最终 teardown；每进程真实观测不少于 5500 ms，最大 Working Set 中位增量为 17641472 bytes，最大 Private Bytes 中位增量为 17653760 bytes，均低于 32 MiB 门槛。
- 2026-09-02，隔离 clean checkout 的 `npm run test:windows-v8-development-stage` 已从头到尾以退出码 0 完成；Object Host 两轮 arena 为 `failures=[]`，CommonJS ScriptInstance 最终 record/active 归零，三个长会话进程各完成 12 次 reload 与 3000 次 dispatch，stability 和 50000 次 dispatch soak 均通过。
- clean checkout 的 release/test-probes/editor/template-release SHA-256 依次为 `42291b5c41a64b997cc98df06f8983c81e5b1db60618237e2493d35cca327aef`、`640e4476b69e1472e7f4984d67775507d5e823b11ef297516d3e759c6b3bdc6e`、`07f0b9555e236465cae9550c1bacbd3f150e95c412ee5effbe3a9e3d9df33928`、`84daaea1c8f181b5bfdf15ddb64183a9c50d9780d158321e8e0a0f7248e43733`。与主工作树比较的 99 个 Runtime/本轮修复输入在 CRLF 归一化后差异为 0；主工作树四产物也已按各自本地输入重新核对 provenance。
- 当前输入已固化为 detached clean-checkout r3 快照提交 `137e1b2d6e86bb0d2fb2b6e20f1e213a8d7c6c98`，父提交为 `c43b5967e65cb32c45783a2856d71a16107129e1`。r3 从源码重建的 release Runtime、test-probes Runtime、editor Host、template-release Host 与第 5 个 canonical 共同宿主 SHA-256 依次为 `3a776a54b44deca5f88130dc3e052ff76090ad2a56c57adb5baae22c3f0483d0`、`5d59bfe6c94533d3fcf05202ed769eaa6a4a8ba92fba87a8a15ae377fd23b31d`、`0c58ca0d1b79c85b4abf6ca3d4f53a494f0113dc823752517b708ca54e325a0c`、`12516fec13688edd37c2c6bcbadb6318852bedc1ae521e4a7beac7e2184ab61b` 和 `b4f09c8cbde0532006dff09760039f00cea60904724abe7f5c9a4f15eefd6cb4`；共同宿主输入指纹为 `5bb5a56afa6e6f49c372d4d9fb129a44e6d654d1f4e24906a1af8d5ac00d55bc`，provenance SHA-256 为 `76dc80647df2d9a3da1c7a76ea622282fbd6a07197ca022913970f0ee0c5cc9e`，输入项数为 1,597。r3 完整 `test:windows-v8-development-stage` 与 `validate:windows-v8-canonical-admission` 均以退出码 0 通过；当前输入的 clean-checkout 可重建已闭合，主工作树与隔离 clean checkout 分别以退出码 0 闭合统一五产物准入。正式性能仍无 JsBradge 样本、无结论。

2026-09-03，用户明确授权的一次新正式 run 已通过唯一入口执行，runId 为 `windows-v8-canonical-mechanisms-20260903T081206Z-39948`。第一个计划项为 GodotJS slot 1，但 runner 在 `runWindowsJobContainedProcessSync` 之前的 controller pre 调度/资源证据采集处收到 `spawnSync powershell.exe ETIMEDOUT`。失败清单为：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/
windows-v8-canonical-mechanisms-20260903T081206Z-39948/failure-manifest.json
```

manifest SHA-256 为 `2aa0ffdcbe09694d7c35dc3c68610309a55f2f0e5a2974e4745301d015c2317c`。`processIndex=1`、`engine=godotjs`、`stage=runner`、`partialArtifacts=[]`；五个 slot 的双方 process lineage 全为 `null`。因此没有任何 GodotJS 或 JsBradge 正式进程、raw sample、sample 或 provenance，本轮没有性能结论且不得重试。

只读源码边界确认旧失败发生在 `captureWindowsProcessScheduling(process.pid, policy, { includeAncestry:false, includeResources:true })`：旧实现把两个 CIM provider 与调度应用放入同一个固定 10 秒 PowerShell `spawnSync`，正式进程只会在该调用成功后启动。非计时重放中，轻量采集约 0.36 秒、旧 CIM 资源采集约 1.56 秒、应用策略后的热采集约 0.75 秒，未再次触发超时；因此不能把无法复现的瞬态直接写成某一个 CIM 类的确定故障，但可以确定旧架构把服务型 WMI 冷启动放进了正式进程前的硬超时单点。

修复没有放宽 10 秒上限，也没有吞掉失败：正常证据链的系统内存改由 `Psapi.dll!GetPerformanceInfo` 获取，进程祖先链改由 `CreateToolhelp32Snapshot/Process32FirstW/Process32NextW` 获取；轻量 controller 采集不加载 native provider。资源证据升级为 `jsbradge-windows-benchmark-resource-snapshot-v2`，调度证据升级为 schema 5；报告验证器继续按原来源严格接受历史 schema 4/v1，禁止把旧 WMI 数据冒充为新原生数据。后续 PowerShell 启动或超时会在 failure manifest 中保留 timeout、policy mode、ancestry/resources 开关和 provider 列表。原生祖先与资源联合采集的非计时实测约 0.62 秒；process scheduling、engine affinity、benchmark core、编排、双方 runner、拓扑、证据扩展、canonical contract/runner/report 回归均已以退出码 0 通过。修复后的项目文档、唯一活动路线、中文可读性门禁和 `validate:windows-v8-canonical-admission` 也均以退出码 0 通过。以上只是正式采样基础设施修复，不是性能样本；下一次正式 run 仍须新的单次明确授权。

## 七、固定执行顺序

1. 已完成否决路线清场、唯一活动入口收敛，以及 constructor/materialization/identity/free/direct method signature family 的 raw Engine Object 主链。
2. 收口通用 generated method/property thunk：Host 分支必须在 wrapper 物化之前，Object 参数同样使用 raw Engine owner；禁止具体 API 特调。
3. 已重新生成全部 shard 并验证幂等，重建 release Runtime、test-probes、editor 与 template-release，并完成 Object Host、full-property、reload、长会话、stability、soak 和完整 Windows development-stage。
4. 已核对主工作树与 clean checkout 的四份产物 provenance，并完成 clean-checkout 可重建验证。
5. 2026-09-02 的唯一正式入口已在计时前因第 5 个 canonical 共同宿主陈旧而失败；失败证据必须保留，本轮不得重试，也不得把零样本解释为性能结果。
6. 已完成非计时修复：排除共同宿主 provenance 中的 Python 缓存输出，在主工作树与隔离 clean checkout 重建第 5 个共同宿主，并让 `validate:windows-v8-canonical-admission` 同时校验四个 Windows 产物与该共同宿主；两边统一门禁均已闭合。
7. 2026-09-03 的新单次正式授权已经消耗；通用显式销毁 intent、Host capability/fingerprint、attached Node 与 generated 返回物动态回归已经完成，前五生命周期场景的非正式正确性重放已通过。
8. 当前源码的主工作树完整 Windows development-stage、canonical 共同宿主构建和统一五产物非计时准入已重新通过；r3 clean-checkout 的五产物重建、完整 development-stage 与统一 admission 也已闭合。
9. 最新单次授权已由 `windows-v8-canonical-mechanisms-20260903T081206Z-39948` 消耗；该 run 在双方正式进程启动前失败，零样本且无性能结论，本轮不得重试。调度证据基础设施已按通用 Windows 原生方案修复并完成非计时回归。
10. 修复后的文档、活动路线、中文可读性与统一五产物非计时准入门禁均已通过；这不能自动启动正式入口，下一次正式 run 必须重新取得用户单次明确授权。
11. Windows API、语义、生命周期、性能和人工验收全部冻结后，再一次性同步 Android、微信和抖音。

## 八、性能和完成边界

- 约 5% 以内只视为正常误差。
- 对象域（生命周期 family）只要求不劣于 GodotJS：几何均值 ≤ `1.05` 且 bootstrap 上界 ≤ `1.10`。该 family 的五个场景里有三个由引擎自身工作主导（`ClassDB::instantiate`、`memnew/memdelete`、SceneTree 挂摘、`Node::duplicate`），两个 Runtime 都删不掉，因此它在结构上无法表达 Runtime 侧的领先；此前要求该 family 领先 20% 的门禁对任何实现都不可满足，已按 contract v2 撤销。
- 结构性领先的要求改由 direct 族承担：`builtin_utility` 与 `packed_array` 的单侧 95% bootstrap 速度比下界需达到 `1.20`，`variant_container` 需达到 `1.05`；同时 canonical 组合负载不得恶化超过约 5%。
- 结论必须来自同机、等价语义、独立进程、正式 DLL、固定调度和完整 provenance。
- `object_create_free` 只是生命周期 family 的一个观测项，不能单独决定架构。
- 未达到门槛只能回到源码成本模型寻找通用减法，禁止逐接口调参或恢复并行候选路线。
- 只有 clean checkout 可重建、Windows 全量正确性和正式性能门禁闭合，并完成三端一次性同步及人工验收后，才允许宣称完整商业级。

## 九、2026-09-03 路线裁决后的第一批改动

正式 benchmark 的最新 run 是 `windows-v8-canonical-mechanisms-20260903T091857Z-17784`。它是目前唯一产出完整样本的正式 run：5/5 对独立进程、22 个场景全部有样本，而 `canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`finalCommercialClaimAllowed` 全部为 `false`，`longSession` 为 `null`。用户随后裁决采用"工程化增强 GodotJS"路线，本节记录据此完成的第一批改动。

1. **验收契约改为 v2。** `workload-contract.json` 的 `contractVersion` 升为 2；`lifecycleSpeedup` 预算被删除并由 `objectDomainParity` 取代；新增 `structuralAdvantage`（下界 1.20，用于 `builtin_utility` 与 `packed_array`）与 `containerAdvantage`（下界 1.05，用于 `variant_container`）。报告生成器的 family 判定改为按预算是否含 `bootstrapLowerMinimum` 选择下界门禁，不再按预算名硬编码。契约、报告、活动路线、workload 源码与两侧 runner 回归均以退出码 0 通过。
2. **receiver token 失效不变量 I3 落地。** 新增 `V8TypedObjectArena::clear_published_receiver_token`，在 7 条失效路径上把 wrapper 的 internal field 0 置空：`teardown`、`rollback_failed_allocation_on_owner_thread`、`destroy_validated_raw_engine_record_on_owner_thread`、`retire_validated_deferred_record_on_owner_thread`、`finalize_record_release_on_owner_thread`、`tombstone_host_binding_before_release`、`recycle_record_on_owner_thread`。显式 `free()` 路径此前已由 `tombstone_v8_typed_object_token` 满足。诊断新增 `receiverTokenClearCount`。
3. **receiver 校验从按调用计费降级为 test-probes 守卫。** release 构建的 receiver 解析只保留"读 internal field 0 + 非空测试 + namespace/引擎对象形状测试"；arena 归属、runtime epoch、generation、`active`、`native_destroyed` 的按调用复核，以及地址区间二分查找与取模除法，全部移入 `JSBRADGE_ENABLE_TEST_PROBES` 构建，作为 I3 的守卫继续运行。release 与 test-probes 仍编译同一实现，差异只限探针。理由与证明见对象生命周期架构文档第十五节。

以上改动只重建了 release 与 test-probes 两份 Runtime 产物；editor 与 template-release 宿主、第 5 个 canonical 共同宿主的输入未变。这批改动没有产生任何正式性能样本，`windowsCanonicalPerformanceClosed` 仍为 `false`，Windows 未冻结，框架未达到完整商业级；下一次正式 run 仍须用户新的单次明确授权。

### 9.1 本批改动的非计时验证结果

主工作树基于上述输入重新执行，全部以退出码 0 通过：

- 完整 `test:windows-v8-development-stage`，含生成源码幂等（72 个文件）、全量 Host 顺序门禁（34,680 个 thunk、1,035 个 Object 参数）、godot-cpp patch 链、arena 静态门禁、Engine Typed Host Windows 阶段、reload 事务、CommonJS ScriptInstance、长会话、stability 与 soak。
- 长会话：3 个独立进程各完成 12 次 reload 与 3,000 次 dispatch，零失败，teardown 归零；最大 Working Set 增量 16,068,608 bytes，最大 Private Bytes 增量 17,100,800 bytes，均低于 32 MiB 门槛。
- soak：50,000 次 dispatch，平均 0.374 ms，内存增量 5,464 bytes。
- Object Host arena 双 Runtime session：`failures=[]`，`generatedReturnExplicitFreeCommitted=true`、`nodeAttachedExplicitFreeCommitted=true`、`refcountedExplicitFreeRejected=true`、`directNativeReleaseConfirmationMissCount=0`。新增诊断 `receiverTokenClearCount` 在两个 session 中分别由 0 增至 12、由 1 增至 13，覆盖显式销毁、attached Node 销毁、external native destroy、weak GC 与 teardown，证明 I3 在全部失效路径上真实生效。
- `validate:windows-v8-canonical-admission`：五产物统一非计时准入通过。
- I3 静态门禁自身经过变异验证：从 `tombstone_host_binding_before_release` 删除置空调用后，`tests/v8-typed-object-arena-regression.cjs` 会失败并指明缺失的失效路径；验证后源码已还原。

这些都是非计时证据，只证明正确性、生命周期语义与内存收敛没有因本批改动退化，不构成任何性能结论。

### 9.2 已裁决路线的剩余批次

按裁决时确定的顺序，剩余四项尚未开始，且都不需要新的路线决定：

1. **I3 动态防回归。** 现有证据已经证明 `receiverTokenClearCount` 在全部失效路径上真实增长，但尚未断言"从已置空的旧 wrapper 再次调用方法会稳定抛出"。这一侧需要扩展 native 测试探针 `run_v8_typed_object_arena_probe`，对每条失效路径各补一次旧 receiver 再调用断言。release 现在正依赖这条行为，优先级最高。
2. **JS 字符串到 `StringName` 的通用缓存。** `signal_callback` 慢约 2 倍的原因不是 callback 派发路径（`V8JsFunctionCallable::call` 的快路径已经精简），而是 `emitSignal("tree_exited")` 这类变参 API 在每次调用上做 `v8::String` → `String::utf8` → `StringName` 转换，而当前 Runtime 内没有任何 JS 字符串到 `StringName` 的缓存。参照实现是 `.tools/godotjs-source/bridge/jsb_string_name_cache.h`：以 `v8::String` 对象身份为键、双向索引、LRU 有界。该缓存对所有以字符串为键的 Godot API 生效，不是单 API 特调。
3. **对象 identity 换成与 GodotJS 同算法的 Runtime pointer map。** 验收目标写"持平"，不写"领先"；不得引入无锁并发结构、hazard pointer、RCU 或 epoch reclamation。
4. **补一个"对象属性返回容器往返"微观场景。** `data_pipeline` 每轮约 388,000 ns 的超额无法由任何已测微观 family 解释（容器族与 packed 族在微观上都是领先的），说明 canonical 矩阵漏掉了一个真实机制。必须先做只读源码成本模型定位，再补场景，禁止用重跑 benchmark 猜方向。

第 1、2 项都在调用域，是局部减法或补一个通用缓存，可由现有非计时门禁验证；第 3 项结构性最大。四项全部闭合并重新通过非计时门禁后，才允许向用户申请下一次单次正式 benchmark 授权。
