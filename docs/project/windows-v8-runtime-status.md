# Windows V8 Runtime 当前状态

状态日期：2026-09-21。

本文只记录当前可验证事实、唯一实施顺序和完成边界。架构理由由 `windows-v8-object-lifecycle-architecture.md` 维护，性能口径由 `windows-v8-performance-acceptance.md` 维护。

当前正式结论：**实测：最新正式 run 为 `windows-v8-canonical-mechanisms-20260921T044133Z-23772`，对应 speed release `b31bf46d…` DLL、shared-V8 common Host `fc365b61…`。五对／十进程、22 个核心场景 + 3 个商业负载、25 场景、5,000 个原始值完整，provenance、canonical 报告和 GodotJS core 证据均有效。`frame_mixed=0.818976`、`signal_callback=1.040859`、属性、builtin、Variant 容器和 PackedArray 族通过；但 `method_call=1.146198`、`object_identity_cache_hit=1.490643`、`scene_churn=1.546868`、`data_pipeline=1.236778` 仍未达到既定预算。GodotJS core 对比为 22/22 可比，15 项没有观察到更慢、7 项观察到更慢；八项闭合／允许标志均为 false，longSession=null。精确结果及输入限制见第九十三节；旧成绩不继承、不拼接。**

当前产物：**实测：本次正式性能消费 speed release `b31bf46de1cade1c0894781a3f2c8719bf76c6c39882c2c2fae813103a8eff43`（70,003,712 bytes）、speed test-probes `1bea73ee549505e07c3638c8eb978422ee8e436010fc1118ab566f44a01ecab6`（70,445,056 bytes），sourceFingerprint `197accb4295ed1765faf4a6140c2615ec5233ed5d0aa1dea2c53402fe3984084`；shared-V8 common Host 为 `fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`。speed-only fused Host 已完成构建，但本轮正式结果没有达到对象生命周期／场景周转／数据管线预算；完整 Windows 正确性／性能门禁仍未闭合，当前不是可发布性能验收版。**

该单次正式授权已消耗，不重试、不补样、不拼接历史成绩。下文较早批次的“当前／最新”均为当时历史快照，以本页顶部及最后一节为准。Windows V8 仍为唯一活动平台；main、Host／引擎协议和冻结平台不在本轮修改范围。

补充结论：**实测（18.21 speed零Object参数后处理减法及非计时验证完成）：当前脏工作树的speed release为19c1765b、compact release为66a291e9。四产物绑定新sourceFingerprint `f689efed39958cae3fa8fc2d37dd19e6e8c97a0dbcc8112b5442a2d10ec0aa1b`；speed safety／session／binding-plan／arena、完整 Windows development-stage 与统一五产物非计时准入均以退出码 0 通过。88067ec8的正式结果仍只属于它：普通调用1.519723、identity 1.386230、混合帧0.905991，整体未追平，八项闭合／允许标志仍false。上一批 r3 clean-checkout 可重建不能冒充当前未提交增量的独立重建，有限用例不扩大为全部并发或商业长期会话证明。Node查询、identity map／锁、Ref GC、Host和引擎本批不改，冻结平台未构建；本批没有新正式授权。**

**实测（诊断与实现来源）：** 第四十二节的双边 CPU 栈归因针对旧 8bb5ad92：普通调用可定位到 Node 后处理与入口／receiver 校验，数据管线的已解析热点包含容器和 String 输入转换。18.18 的可选 speed 短字符串输入减法及非计时验证见第四十三节；当前 315549f1 的正式结果见第四十四节，不把旧调用栈计数当作新 DLL 的组件耗时。

上一完成批次（第三十七节）：**实测（18.15）：speed release 为 3abce329；同线程与真实 worker × compact／speed × release／probes × 有／无额外 JS 引用，共 16 个固定进程全部退出 0，原 first-pass fatal 与属性保留失败已由原用例覆盖。compact 完整 Windows development-stage、两模式非计时准入及既有语义验证通过。真实 GC 后迟到 Ref、退役／关闭前发布和一次 Host 前失败重试通过。上述成绩不转移到当前 18.16 DLL；其当时未覆盖的活动通知乱序正在本批修复。没有修改 Godot 核心或 Host；追平与商业目标仍未完成。**

**实测（最新正式结果，对应0cdadc85）：** 最新正式run为windows-v8-canonical-mechanisms-20260914T031930Z-54876。原25场景／20轮／五对进程完整结束，40份证据及5,000原始值复算通过。普通调用1.467183、identity 1.340108、混合帧0.912960、场景周转1.491451、数据管线1.271403；整体未通过，longSession=null。无重试、补样或历史拼接。旧88067ec8结果在第四十八节保留，新结果不能拆成18.21或18.22各自的性能收益。

**实测（安全范围补正）：** 第三十五、三十六节保留旧 DLL 的失败，不能继续冒充当前结果。第三十八节当前候选通过原同线程／真实 worker 夹具及有限活动通知乱序交错，未改变原分配量、expando 或回收断言。GC 前已完成的保活须保留原 wrapper；已真正回收 wrapper 后允许按原 4.2／12.2 合同冷重建唯一对象，迟到通知不得复活句柄。修改 Godot 核心引用计数的建议已撤回，不是当前前置条件。GC 中途取得 Ref、任意第三方 hook 与完整并发边界不能据有限用例报全部通过。

完整普通调用内核见第二十节，调用期存储修复见第二十二节，旧 d23ecd7e 正式数字见第二十三节；profile 内核见第二十五节，同库宿主见第二十七节，启动目录与控制器失败见第二十八至三十节。旧 ce03a7a6 正式结果保留在第三十一节；完整 callback 工作包见第三十二节，a322ac1b 单次正式结果与诊断见第三十三节，supplied frame 限定修复见第三十四节；原 Ref 发布窗口诊断见第三十五节，owner-thread 部分修复与旧跨线程失败见第三十六节，18.15 根同步见第三十七节，当前 Ref 状态核对及四产物验证见第三十八节，当前 0cbf6776 的单次正式性能见第三十九节。

## 一、目标与仓库边界

- 长期目标是把 JsBradge Runtime 做成可正式用于大型商业项目的完整框架。
- `main@c17d2846` 是稳定交付版本，不接收当前研发代码。
- 当前研发分支为 `codex/full-commercial-framework@040349fd`，工作树包含大量未提交成果，禁止破坏性 Git 操作和整树覆盖。
- 当前只构建和验证 Windows V8。Windows API、语义、生命周期和性能冻结后，再一次性同步 Android、微信和抖音。
- iOS、macOS、JavaScriptCore、Node.js 不在本阶段；Puerts 与 GodotJS 只作为源码和性能参照，不是迁移目标。
- 当前工作树不是发布树，不能宣称 Windows 已冻结或框架已达到完整商业级。

## 二、唯一活动架构

Windows V8 direct-native Engine Object API 调用主路径（真实路径更正见第七十三节）：

```text
native object prototype 上的 generated method
  -> V8 callback（不经过 TS facade；Fast API 注册暂时隔离）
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

2026-09-04 用户批准恢复动态 `MethodBind + Variant` 基线，范围只限未来的**构建期**静态子集/包体调节设计；同一发行包不得运行时双路切换。这项裁决不恢复旧 `stock-gdextension` 可选模式，也不改变当前 Windows V8 的上述唯一活动架构。用户同时承诺“兼容节点 API + 显式批量标量 API”，其中 flush/read barrier 属于公开语义；Layer 3 当前进入产品提案阶段，尚未实现。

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

- 当前 release Runtime：`godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll`，compact，SHA-256 `2dec1d22b067744686858ce7400552ded9a4329d1e49562b82f1839d570a395b`（65,441,792 bytes）；input fingerprint `d3511e675ea48ed7a7e1284600a13461f4dcb319bd7abcf4e8c5ff508f7fde3a`；provenance SHA-256 `d50f90d4809eed793400994fc6d3527d3aa25251c1b5a47e210ac93285087eba`。本批状态见第九十二节，不沿用历史动态条目的通过结论。
- 当前 test-probes Runtime：`.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/jsbradge_runtime.dll`，compact，SHA-256 `52f923c672bd9772fc373cdd8e989cb23e182e98cec852ee6740453d3ad7405b`（65,848,320 bytes）；input fingerprint `75e4da4b2e211be0cc1ef02f6b8164c3761431a5db4435ee3ca4d84acf6df882`；provenance SHA-256 `38f9194132c9d45abcf703f45d309e7d77be85c7cd23855ecf9a8496953f34b1`。本批状态见第九十二节。
- 当前 editor 宿主：`.tools/godot-4.6.2-src/bin/godot.windows.editor.x86_64.exe`，SHA-256 `8544909a1aa457fcb57490b8cfa36c2b255c34d422210838b65b184d4a5f5e0b`；provenance SHA-256 `d86b78f61d0cc8c7f882c17e113af91ff292e2e3d4c1b16e357f84b8d12b3d44`。
- 主工作树当前 Object Host ABI 源文件 SHA-256 为 `57005b0c86d06648f2ee9a4089fcbe7cce76b7249ef494b9f31ff3c3712e1ee1`，已经包含显式非 Ref 销毁 capability、显式 intent 与新 Host fingerprint。该输入已固化到 detached r3 快照并完成独立重建与动态验证。
- 当前 template-release 宿主已按工作树重建，SHA-256 `80b8851da8d9bf47c1e52ec1812b84c9e4f349c028d54d39795265855cbd9523`，provenance SHA-256 `0a17157007161d6e00401c899e0f850887ce21d124ff9672a41c87e1b11428a5`，并已与 staging 产物核对一致。
- 当前 canonical 共同宿主已按 1,597 项输入重建，SHA-256 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，输入指纹 `5a1d796493ce3f161fb0be23e84be1c74b53d4e3f8f76428de8243b2c4541b7c`，provenance SHA-256 `2a039154afa9b12a9a08060f31059fee7edaef64b82f6c14e4dad69bd82d080f`。主工作树 `validate:windows-v8-canonical-admission` 已以退出码 0 证明四份 Windows 产物与第 5 个共同宿主同时新鲜。
- 当前 Object Host arena 两轮整链证据位于 `.generated-checks/engine-object-host-arena/latest.json`，SHA-256 `8b57311a03f715ef563707ebc52be59a60d5cd351db82789efb62edeae9207e3`。fixture 现已真实调用 generated Node `duplicate()`、确认 Engine-owned 返回物化并从返回 wrapper 调用 `free()`；同时继续覆盖 RefCounted 最终释放/显式拒绝、Node 挂树 GC 保留、attached Node 显式销毁、离树 GC 销毁、父节点原生销毁、跨 session identity 隔离，以及 pending queue/Host live binding 全部归零。本轮还加入同 V8 handle 命中、强制 identity-hash 冲突后二次相等、512 项 LRU 淘汰和 clear 零残留探针，两个 session 均为 `failures=[]`。
- 当前 StringName 非计时证据位于 `.generated-checks/v8-string-name-cache/latest.json`，SHA-256 `47a4304fffe7529a032ba2c76d3000ac922e6d6d6599219f405887c0df1f5304`。任意用户 signal 名共 513 个，JS 调用 516 次，实测 hit=2、miss=514、eviction=2、entry/live global 峰值=512，teardown 与 restart 后 entry/live global 均为 0；该诊断只数不计时，没有覆盖 builtin 锚点。
- 当前源码已从头到尾通过完整 Windows development-stage，包括 Object Host Runtime、Engine Typed Host required-mode Runtime、全量属性族 Runtime（`dispatchCount=13, ptrcallCount=0, hostCallCount=12`）、godot-cpp verifier/patch-chain 正负向矩阵、MethodBind/ptrcall 22 项签名族、高性能路径、artifact freshness、唯一活动路线、生成源码幂等、reload、CommonJS ScriptInstance、长会话、stability 与 soak 门禁。
- 20 个 generated shard 已重新生成；当前幂等门禁覆盖 72 个生成文件，重复生成后内容 SHA 全部不变。全量 Host 顺序门禁扫描 34,680 个 generated thunk，其中 1,035 个含 Object 参数；所有 Host 分支前的 wrapper 物化和 wrapper 解码均为 0，Object 参数统一先解码为 raw Engine owner；这些静态结论已由完整 Windows development-stage 的动态 Runtime、对象生命周期和稳定性验证共同佐证。
- full-property runner 已修正为只在成功后清理临时目录；失败时必须保留 stdout、stderr、退出状态、完整命令、Runtime/editor SHA-256、两份 provenance 和 `full-property-failure-manifest.json`。该静态防回归已经进入 Windows 默认正确性阶段，后续失败不得再因 `finally` 无条件清理而丢失现场。
- reload transaction 已通过 5 次成功 reload、11 次预期失败和 8 次 rollback；CommonJS ScriptInstance 生命周期已验证 exit-tree/reentry/reload 身份保持，并以 Payload Store 初始 5、释放 2、最终 3 及 record/active 归零闭合。
- 本轮三个独立长会话进程均完成 12 次 reload、3000 次 dispatch、零失败和最终 teardown；每进程真实观测不少于 5500 ms，最大 Working Set 增量为 14,487,552 bytes，最大 Private Bytes 增量为 15,224,832 bytes，均低于 32 MiB 门槛。stability 通过；soak 完成 50,000 次 dispatch，最终 memory delta 为 5,464 bytes。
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
8. `040349fd` 基线的主工作树与 r3 clean-checkout 五产物重建、完整 development-stage 和统一 admission 已闭合；当前未提交增量不能沿用 r3 的独立重建结论。
9. `windows-v8-canonical-mechanisms-20260903T091857Z-17784` 保留为 Layer 1 之前的完整历史基线；不得重跑或补样。
10. 最新正式 run 为 `windows-v8-canonical-mechanisms-20260908T085220Z-15476`；当前 d23ecd7e 候选的五对进程完成，性能仍未满足门槛，全部 canonical 商业闭合标志为 `false`。此单次授权已消耗，不重跑或补样；后续继续既定目标与源码／安全成本纪律，不重新要求用户选择产品目标。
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

### 9.2 已裁决路线的当前状态

1. **I3 receiver 减法的充分性已撤销。** 2026-09-07 独立评审确认 native-free 通知窗口不受 token 清空时序覆盖；release 与 test-probes 均恢复完整有效性判定。I3 仍保留为回收防线，新负向测试直接覆盖同一 JS dispatch 内级联销毁与转换 getter 中销毁/重建。
2. **JS 字符串到 `StringName` 的通用缓存已完成。** 当前实现为 per-arena 512 项 LRU，以 identity hash 分桶并用 handle equality 处理碰撞；覆盖所有现有 fixed-vararg StringName direct 入口及 Callable/Signal tagged value 复用路径，不含 signal 名白名单。非计时结果与证据见第十二节。
3. **对象 identity 结构保持锁定。** 只允许 Runtime 外部 pointer map + 弱引用，目标只求与参照持平；不再探索第四种缓存，也不引入 owner-thread 无锁 ObjectDB、hazard pointer、RCU 或 epoch reclamation。
4. **generated/Host 计数保留。** `generatedMethodDispatchCount` 仍进入 raw metrics 与路径诊断，Engine Typed Host success/reject 原子计数是正式报告证据条件。没有隔离成本和替代 provenance 设计，不能为猜测性的微小收益删掉商业诊断。
5. **容器往返补场景仍冻结。** 新增或补采正式 benchmark 场景需要用户单次明确授权；不得用旧汇总数字推断根因。

当前活动正确性与产物准入已通过，但安全修复后的正式性能验证未通过（见第十五节），method_call 与 frame_mixed 未达原阈值。先回普通 callback 实际调用图重判，不进入 Layer 2/共享内核或 Layer 3 实现；不得为恢复旧性能删除必要安全检查。

## 十、2026-09-04 builtin 锚点非计时闭合

本轮只为 `callBuiltinMethod` 增加 `JSBRADGE_ENABLE_TEST_PROBES` 计数器，并让 `tests/run-v8-fast-api-dispatch-diagnostic.cjs` 的 bundle 显式包含 `godot.full.generated.js` 与 `godot.full.ids.js`。release 配置不累加该计数器。

`vector3` 模式对固定 `Vector3(3, 0, 4)` 每轮调用 `normalized()` 与 `dot()`，共发起 400,000 次 JS 方法调用；结果为 `callBuiltinMethodCount=0`、`fastApiMethodCallCount=0`、`fastApiMethodRejectCount=0`、`intSink=1000000`。**实测结论：** 所测两个方法由 generated JS 本地 facade 执行，正式 run 中约 6.2 ns/方法不是 native 跨界成本。该诊断只数不计时，证据为 `.generated-checks/v8-fast-api-dispatch/latest.json`，SHA-256 `b90dac142de997501c2df93edf7853b68e9988c327e58c284be5fdfe68324518`。

定向验证 `node --check tests/run-v8-fast-api-dispatch-diagnostic.cjs`、`node tests/v8-fast-api-method-regression.cjs`、中文可读性门禁均以退出码 0 通过；加入 StringName 缓存后，完整 `test:windows-v8-development-stage` 与统一五产物非计时准入也已基于当前主工作树重跑通过。未运行正式 benchmark，未同步、构建或验收 Android/微信/抖音。

## 十一、2026-09-04 产品裁决与当前执行边界

1. **动态基线获批。** 目标是按项目用量生成静态热点子集，并在构建期以包体预算选择其余 API 的动态 `MethodBind + Variant` 基线；不得把旧 `stock-gdextension` 运行时开关复活进同一发行包。该构建设计、语义矩阵和包体收益均尚未验证。
2. **两层 API 获承诺。** 兼容节点 API 保持即时语义；显式批量标量 API 必须定义 flush/read barrier、错误索引、背压和诊断可见性。当前只授权细化产品提案，不把未实现接口写成性能结论。
3. **Layer 1 的历史预测通过不等于当前安全闭合。** 最新正式 run 中 `method_call=0.761720`、`signal_callback=0.947378`、`frame_mixed=0.701845` 三项达到预测；随后安全评审恢复 release 校验并隔离 Fast API，故这些倍率仅绑定旧产物。TLS、类兼容性前移和计数器删除继续撤销或暂缓，全部商业闭合标志仍为 `false`。

## 十二、2026-09-04 StringName 缓存与 Layer 3 提案

**实测：** 当前 release DLL 为 81,356,800 bytes；紧邻本批的归档 DLL（SHA-256 `8c969f5eaa9d2642238caa92e8be0b2b8f09a0183218d514a3889db45716776e`）为 81,353,216 bytes，整批净增 3,584 bytes，约 0.0044%。该差值包含缓存、死代码删除和最终链接布局，不能拆成纯缓存符号大小。release 中缓存容量固定为 512，但 hit/miss/eviction 计数只在 test-probes 累加。

**实测：** 当前主工作树完整 Windows development-stage 与统一五产物非计时准入均以退出码 0 通过；StringName 诊断和 arena probe 证明同 handle 命中、hash 冲突后二次相等、LRU 上限、强 `v8::Global<String>` 上限及 teardown/restart 零残留。最新正式 run 已确认 `method_call <= 0.95`、`signal_callback <= 1.10`、`frame_mixed <= 0.85` 三项成立；这只是端到端预测闭合，不能把收益拆归因到单个组件。

**产品提案（未实现）：** Layer 3 v1 只接收强类型标量/固定宽度扁平值，使用 session-bound 弱 TargetSet、生成 descriptor 与有界 command buffer。`flush()` 是同步写屏障，`readBarrier()` 先写后读；兼容节点 API 不隐式 flush。preflight 失败零写入，执行失败保留已完成前缀并返回 command/element 索引；容量满不扩容、不自动提交；逐元素 generation 校验、回调重入拒绝与 teardown 失效是硬契约。release 只按每次 barrier 返回诊断，test-probes 才累加逐类计数。完整成本模型、四平台成立条件与“GodotJS 补齐后残值”见 `jsbradge-layer1-layer3-design-cost-model-2026-09-04.md` 第 5 节。

**当前阻塞点：** 用户已承诺两层 API，但没有授权实现 Layer 3。最新正式 run 的 blocker 是 `object_identity_cache_hit` catastrophic regression、`object_lifecycle` 超预算、`scene_churn`/`data_pipeline` 相对预算超标和 long-session evidence missing；当前可继续的是逐条读取这些真实调用图，并完成构建期动态基线的独立设计与语义/包体矩阵，不能借此重跑正式计时或改公开 API。

## 十三、2026-09-07 单次正式 run 回写

**实测：** 用户批准的唯一一次 `npm run benchmark:windows-v8-canonical-mechanisms` 在 `validate:windows-v8-canonical-admission` 退出码 0 后启动，runId 为 `windows-v8-canonical-mechanisms-20260907T002139Z-11832`。runner 自然退出且退出码为 0，没有重试、补样或读取旧样本拼接；5 对 JsBradge/GodotJS 正式进程均退出码 0，全部 provenance 记录同一工作树 HEAD `040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34`、`dirty=true` 和 patch SHA-256 `2ddc98ee74158317bca287ee9b71cfe5a5ade16c3b62dff5fbf9cb7cff6aa85c`。

**实测：** Runtime artifact SHA-256 为 `d12b216d98e353add472cfb15375657151f08b1ad264bd8559abea8c439828f8`，共同宿主 SHA-256 为 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`。canonical input/report 文件 SHA-256 分别为 `b3e8e8b443dee9ccae87f38e47a390a0e21da5604d231a2b3d8a51058911c3ee`、`aa5a6895842b67a924f0d7fbcc77f9d92994cb288367097508415609bf49b3f4`；report 声明的 canonical input SHA-256 为 `c233bf982a8a19b378e2582872b391926892e60542a334366c7240109ded3369`，report 内部完整性 SHA-256 为 `2418db2be58279f97fcfb6fa39f0341f438185bc5a4020a44825422b020a1ec5`。run 正常完成，目录内没有 `failure-manifest.json`；报告 `blockers` 即失败清单。

**实测（raw sample SHA-256）：** 下表 10 份 raw sample 均由各自 provenance 声明并已读取核对；对应正式进程退出码全部为 0。

| slot | JsBradge raw sample | GodotJS raw sample |
| ---: | --- | --- |
| 1 | `7da86f1a24fdd3a91e53f1fcd12641e98cd185fb86123030f958b50c7be89b06` | `ecefdc8ca31d1f41a9bf6c8e75078b5e7980e3c2627a3346b04ad9a053935b87` |
| 2 | `2d86043e33a80c57c44ee87010e0c71fbc126ecc9f8cc3a8835d99cd3b1e5fd5` | `c702d49cab7991fc1c2b761675bbc8924629f57f12a261e959d6ac5b65270e5f` |
| 3 | `8b6d9c2ff4f4b4ff183a298cf0c66c20ce633a0a4e59f421cfa2a8916458865c` | `f70716920fa3b3cd28d2bb81fcd96775447dab57fbe9e063c8d2d1caa630021c` |
| 4 | `a0e954da80c43f318386a5f40b203bed12620e9a671d4ba56d94bf2b9e4c8445` | `d3a8149f49f9b1e179b85d4d4d0ec05ac557168707499a3dabb0be6bdb96c5a7` |
| 5 | `faabc6f65237239be9495d86bb2be4a73685c89b2ef4cda41f2c352082a2f8c7` | `3ea982e51340eeb357b94ec24090a4e79d9f26d9b1b7e0fcce4b75bb510a1c03` |

| 项目 | 几何均值 | bootstrap 上界 | 结果 |
| --- | ---: | ---: | --- |
| `method_call` | 0.761720 | 0.773476 | Layer 1 预测通过 |
| `signal_callback` | 0.947378 | 0.960075 | Layer 1 预测通过 |
| `frame_mixed` | 0.701845 | 0.705433 | Layer 1 预测与绝对预算通过 |
| `object_identity_cache_hit` | 8.965893 | 9.150671 | 唯一原子场景失败，catastrophic regression |
| `object_lifecycle` | 1.601605 | 1.619130 | family 失败 |
| `scene_churn` | 1.906431 | 1.949688 | workload 失败 |
| `data_pipeline` | 1.262613 | 1.273441 | workload 失败 |

**由实测推导：** 三条 Layer 1 预测没有被推翻，`receiver_method_signature` 与 `signal_callable` 已回到预算内；但 `canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`finalCommercialClaimAllowed`、`runtimeModificationAllowed` 与 `crossPlatformSynchronizationAllowed` 仍全部为 `false`，`longSession=null`。**未验证假设：** identity、scene churn 与 data pipeline 的剩余成本来源尚未由源码调用图闭合；禁止用上述倍率互相推导或复活第四种 identity 缓存。

## 十四、2026-09-07 调用安全修复（当前执行批次）

**实测（源码/定向验证）：** 先在生命周期架构第十七节写明设计和八问成本模型，再修改两道静态门禁；新门禁在旧实现上分别以“Fast API 未隔离”和“release 缺少 owner-thread 守卫”失败，修复后通过。release 与 test-probes 均恢复 wrapper generation 捕获及 arena/epoch/generation/active/native-destroyed 校验；未修改 Host ABI 或生成源码，不复活旧运行时模式。

`test:v8-call-safety` 已加入 Windows development-stage，两个独立进程分别加载 release/test-probes，强制设置 `JSBRADGE_V8_FAST_API=1` 后核对：20,000 次预热标量调用后的旧对象拒绝、级联销毁后的 receiver/property/Object 参数拒绝、错误 class 的方法借用拒绝、256 次同步引擎回调及其中的级联销毁、转换 getter 中销毁/重建后的 generation 拒绝、replacement 未改写、teardown 归零和新 session 初始化。探针 Fast API 进入次数为 0；release 不伪造探针计数。证据分别保存在 `.generated-checks/v8-call-safety/release.json` 与 `.generated-checks/v8-call-safety/test-probes.json`，各次完整命令、日志、SHA 与 runtime provenance 另存独立 run 目录。

**边界：** 此前额外运行的 `v8-wrapper-brand-separation-regression.cjs` 要求旧 `.cpp` 字面量 `TOKEN_FIELD_COUNT = 2`；只读检查 HEAD 与当前源码均不符合该正则。这是既有非活动总门禁的断言漂移，本批不扩大范围修复。首次安全 fixture 对错误 class 预期 TYPE_MISMATCH，但源码普通 callback 的现有契约实际为 METHOD_NOT_BOUND；已按调用图修正 fixture，旧失败 run 原样保留。restart 有一个必要 namespace record，断言与初始化基线相等，而非错误地要求重启后 active 总数为零；teardown 仍必须全归零。

**实测：** 最终输入的完整 `test:windows-v8-development-stage` 与 `validate:windows-v8-canonical-admission` 均以退出码 0 通过。**未验证：** 当前未提交增量的 clean-checkout 重建、正式 30 分钟长会话以及修复后正式性能；不得把活动正确性门禁通过写成全面商业验收。签名族共享内核与 Layer 3 本批不实施，Android/微信/抖音继续冻结。

**实测（最终构建输入）：** 两份 DLL 已按最终头文件与 Runtime 源码重建，source fingerprint 同为 `94fde5f220334053aa4ec73ebcb7b6be16c58f373fe0a41aa37903258e227ee1`。release 为 81,355,264 bytes，相比旧正式 run 的 81,356,800 bytes 净减 1,536 bytes；这是整批链接产物差，不是共享内核裁剪成果或某个函数的可归因大小。Host ABI、editor/template-release 与 canonical 共同宿主源码未改动。

**实测（最终验证证据）：** release 安全报告 SHA-256 为 `c941aed596a79ec4ac4d767c0d5c8408eddbfc5ea8a1b1a0ffabb739197d6ba4`，test-probes 为 `aa6ff709587cb05f89d4dd34f168aaba8f1ff27c831f7824c6f55cab2f99bc81`；两边 `checks=10`、`callbacks=256`、转换 getter 执行 1 次、teardown active record 为 0，restart 与初始化均只有 1 个 namespace record。短时长会话三个进程各完成 12 次 reload / 3,000 次 dispatch，零失败，Working Set / Private Bytes 最大增量分别为 16,584,704 / 17,076,224 bytes；该秒级正确性证据不替代正式 30 分钟 long-session。旧 canonical report 文件 SHA-256 仍为 `aa5a6895842b67a924f0d7fbcc77f9d92994cb288367097508415609bf49b3f4`，没有重跑、补样或覆盖旧证据。

## 十五、2026-09-07 安全修复后的单次正式性能验证

### 15.1 运行与证据身份

**实测：** 用户明确单次授权后，先通过 `validate:windows-v8-canonical-admission`，随后只启动一次 `npm run benchmark:windows-v8-canonical-mechanisms`。最新 run 为 `windows-v8-canonical-mechanisms-20260907T063543Z-31564`，报告于 `2026-09-07T07:01:44.318Z` 生成；runner 与 10 个正式进程均退出码 0，无重试、补样或旧样本拼接。运行正常完成，所以没有单独的 failure manifest；性能失败清单由 canonical report 的 `blockers` 承载。

全部进程绑定 `040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34` 与同一 dirty patch SHA-256 `9a8039a70c003e748266544d5cafae6a56d93281dd6104c680db3789c3f2e2a0`。Runtime SHA-256 为 `2e6df9eaee939e44198d7170a59028a1a2259702cd14b6ef7c5060f9cdc60a7b`，source fingerprint 为 `94fde5f220334053aa4ec73ebcb7b6be16c58f373fe0a41aa37903258e227ee1`，共同宿主 SHA-256 为 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，`testProbes=false`。Host call success=104,903,459，reject=0。

只读核验 30 份 sample/raw/log 文件 SHA 与 provenance 全部一致；从 22 个原子场景和 3 个 workload 的 10 进程 × 20 轮原始样本重算均值与进程比值，25 项几何均值均与 canonical report 一致。

| 证据 | 文件 SHA-256 |
| --- | --- |
| canonical-mechanism-report.json | `1fe0a7fde03349dcef0946c658fc7a51c77f2cff67c43f0ed0cda862b3fdfa0f` |
| canonical-mechanism-input.json | `d09830c3c081b4444db12ffb6f8c2d9b33aad5a8178618445213b249c743b41a` |
| godotjs-core-comparison.json | `5a224a155e52030e5f3f7c6a4c33279dfc0e4f481245d82622aa18e92da326ae` |
| orchestration-processes.json | `7ddc26279ef923f7a49b8cd371fa464d52b5d3a2e2d80240801845200efe9eda` |

report 声明的 canonical input SHA 为 `4010c5e9fa6d046c8af68deafb32b577fda84704eff9b7a7803c324d58bc4b4d`，report 内部完整性 SHA 为 `eb27309611ccd42df976fd383ffd11cec86604440078e417cab629a8a05a31eb`；这些规范化摘要与文件字节 SHA 不是同一口径。core comparison 内部完整性 SHA 为 `516360fba78f8cd8a030368810d2105a0facdcd051f9c705710681d69e04a2b7`。`coreEvidenceValid=true`、`coreComparisonClosed=true` 只说明基础证据完整，不代表性能准入通过。

### 15.2 性能结果

**实测：** 下表统一为 JsBradge/GodotJS 耗时的进程几何均值，数值越低越好。旧 run 列是独立历史观测，不将两次 run 混合作 A/B 因果估计。

| 原预测项 | 修复前 run `...002139Z-11832` | 本次修复后 | 本次 bootstrap 上界 | 原阈值 | 结果 |
| --- | ---: | ---: | ---: | ---: | --- |
| method_call | 0.761720 | 9.918611 | 10.111965 | ≤0.95 | 失败 |
| signal_callback | 0.947378 | 1.050777 | 1.077409 | ≤1.10 | 通过 |
| frame_mixed | 0.701845 | 3.491281 | 3.568430 | ≤0.85 | 失败 |

`method_call` 本次双方平均耗时分别为 917.5519 ns / 92.4746 ns；五个进程比值为 9.709848 / 10.382678 / 9.680573 / 9.865149 / 9.970748，不是单个进程离群。`frame_mixed` 五个进程比值为 3.373834 / 3.622292 / 3.428476 / 3.592058 / 3.446454；最大进程 p50 为 2.395847 ms、p95 为 2.618550 ms，超过 1.0/1.5 ms 的逻辑帧预算，不把该统计冒充真实游戏帧的 p95。

其他结果：object_create_free=1.306173、object_identity_cache_hit=8.965749、object_lifecycle family=1.681544、scene_churn=2.074382、data_pipeline=1.286045。property_basic_value=0.963424、signal_callable=1.050777、variant_container=0.804414、packed_array=0.672288 和 builtin_utility=0.015302 均通过各自 family 预算；builtin 仍是此前已闭合路由的 JS 本地 facade，不能用于说明 native 边界更快。

完整 blockers：

```text
scenario:object_create_free:catastrophic-regression
scenario:object_identity_cache_hit:catastrophic-regression
scenario:method_call:catastrophic-regression
family:object_lifecycle:budget-exceeded
family:receiver_method_signature:budget-exceeded
workload:frame_mixed:relative-budget-exceeded
workload:frame_mixed:absolute-frame-budget-exceeded
workload:scene_churn:relative-budget-exceeded
workload:data_pipeline:relative-budget-exceeded
long-session:evidence-missing
```

`canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`finalCommercialClaimAllowed`、`runtimeModificationAllowed`、`crossPlatformSynchronizationAllowed` 仍全部为 `false`，`longSession=null`。

### 15.3 调用图复核与停止条件

**实测（源码）：** Fast API 被隔离后，普通方法经 `v8_direct_typed_method_call` 的 callback/分发元数据 snapshot、候选匹配、调用帧和完整 receiver 验证，进入 `direct_v8_typed_method_to_native` / cached registry / generated thunk。调用后还无条件经过 `refresh_v8_typed_node_snapshots_after_native_call`；对 JS-owned Node，后续 `query_and_apply_js_owned_node_state` 调用 Host `query_binding_state`。旧零参标量 Fast helper 不经过这套通用 callback 与调用后 Node 状态刷新。源码入口分别为 `v8_typed_bindings.cpp` 的上述函数与 `v8_typed_object_arena.cpp` 的 query/refresh 函数。signal 的 fixed-vararg StringName 专用普通 callback 则仍保留，并未因 Fast 隔离改走相同方法路径。

**由实测推导：** 当前“恢复安全检查 + 全面隔离 Fast API”的保守过渡产物未满足既定性能目标，不能作为达标基线进入下一阶段。普通 callback 的控制与转运成本是下一步必须先审计的工作面；不能把所有差额归因于 native-destroyed atomic、mutex 或 V8 入口本身，也不能用 method_call 的单价推算 frame_mixed 的原因占比。

**未验证假设：** 各步骤耗时、可删除比例与安全的专用普通 callback 能回收多少成本均未隔离；共享 typed 内核是否能达标也尚未证明。本次停止 Layer 2/共享内核/Layer 3 实现，不为追分撤回必要安全检查，不恢复不安全 Fast API。后续先补完整调用图与中文成本模型，若需要新的正式 run 必须再次取得单次明确授权。

## 十六、2026-09-07 独立静态架构审查（仅文档）

用户要求独立判断、必要时核对权威来源，并先设计完整终态，不再通过连续 benchmark 搜索方向。本轮没有改 Runtime/Host/生成器/二进制，没有构建或运行 benchmark。

**实测（源码/权威资料）：** 固定 GodotJS 快照对非 Ref 通常保留 strong Global，receiver 还包含 ObjectDB 验证；JsBradge 自动孤儿 Node GC/挂树强弱切换不是相同的免费语义。V8 13.6.233.17 lowering 与官方抛错测试证明 Fast callback 可传播异常，不能因没有旧 fallback 字段就宣称无法报错。当前 CallFrame 使用 raw storage 按需构造，不能把容量等同于调用成本；Array/TypedArray 的 ptrcall 输出初始化也不能被“typed 一定更快”的表述省略。

**由实测推导（主案，未实施）：** “Godot 生命周期优先 + 不可变 BindingPlan + 共享 typed 调用器”，普通 callback 必须独立满足预算，Fast/batch 只作受契约约束的增益。目标稿已重写在 `jsbradge-final-architecture-and-handoff-2026-09-04.md`；旧稿按原始字节保存在 [本地历史副本](../../.generated-checks/architecture-history/20260907-before-independent-design-b2fce88dd077.md)，SHA-256 为 `b2fce88dd077dbfca3bed5dac74dd65347a2fc5537b63225b4eecbb2949495a2`。历史副本是本地追溯资产，不是 clean-checkout 构建所需输入。本文仍是当前实现/性能事实的唯一入口，不将新设计写成已经交付。

**未闭合：** D1 要取消普通非 RefCounted Object/Node 因 V8 GC 自动销毁的附加语义，改为显式释放/原生级联/受控关闭，并承担 root 内存与遗漏释放代价；这是推荐的产品取舍，尚未单独批准。Invocation/reload、native free/Ref/GC 全交错及本项目 Fast 资格仍需按 P1/P2/P3 设计门落实。未通过这些门，不实施新内核，也不重开 Fast API。最新正式 run、DLL SHA 和所有 canonical false 标志保持不变。

## 十七、职责边界确认与 P1 设计模型（仅静态推进）

用户在区分“业务销毁场景对象”与“手动管理桥接内存”后，确认按最新推荐推进。本次按兼容性保守范围执行：业务表达销毁意图，框架自动处理 wrapper/句柄/引用/失效/回收；现有孤儿 Node GC 兜底保留，不把这次确认解释为批准取消它。目标稿已撤下旧 D1 删减的强制条件，不再把未批准的零所有权查询计入性能预算。

**实测（源码/设计模型）：** 已核对 evaluate/call_function、直接 Callable 回调、reload/dispose 和 payload/isolate 清理入口；reload_in_progress 与活动 JS/plan 借用是不同保护。新增独立的 tests/v8-binding-plan-lifetime-model.cjs，遍历 355 个模型状态、1,228 条转换，84 个 BUSY 拒绝不改变模型状态；移除借用保护或 epoch 判定均产生预期反例。该工具不启动引擎、不计时，runtimeValidated=false；只是 P1 条件协议的模型资产，不是当前 C++ 已通过这些交错的证明。

**未闭合：** 真实入口覆盖、native owner 绕过控制入口的销毁、P2 宿主/GC 交错及 P3 Fast 资格。目标设计第 3.2–3.4 节记录协议、源码账本、条件归纳与模型边界。本次未修改 Runtime/Host/生成器/二进制，未构建或运行 benchmark，最新正式 run 与 false 标志不变。

## 十八、2026-09-07 Windows 调用寿命候选（实际实现与验收）

本节是第十七节之后的新执行批次；上文“仅静态、未修改”的描述属于上批历史。实施前的中文协议与八问成本已写入唯一目标架构第十一节。本批未实施整个共享 codec、identity pointer-map 终态或 Layer 3，也不重开 Fast API。

**实测（源码与构建）：** 高层 initialize/prepare/load/reload/dispose 在状态修改前以 V8 IsInUse 拒绝活动 session，内部 switch/teardown 和底层 bindings/dispose 同时防御；inspector protocol、GC 清理补齐 entered 区间。Runtime owner 的 PREDELETE 取消活动 isolate 的实际析构。普通方法 snapshot 改为不可变元数据指针数组，保留候选顺序、全部 receiver 验证、Host/GC 同步与现有缓存。取消销毁按旧 ObjectID 验证原生存活，恢复相同 generation 的 token、连接与实际 Node roots；正常确认销毁分支不新增 ObjectDB 查询。

**实测（产物）：** 当前两份 DLL 身份见第六节，source fingerprint 同为 `e050ceba7e9adbd32e8390916727fe594a0530dfff11e46e3319f40d3f19f13a`。release 为 81,357,312 bytes，比相邻安全过渡产物增加 2,048 bytes；只代表整批链接产物差，不是逐符号归因。Host ABI/宿主源码未改，不触碰冻结平台产物。

**实测（新增非计时用例）：** tests/v8-session-lifetime-regression.cjs 的元数据借用断言在完整结构体 snapshot 上出现预期失败，改为指针 snapshot 并补取消回滚后通过。真实 fixture 分别从同步信号、A→B 嵌套、microtask、返回 toJSON、全局函数 getter 触发五种控制变更，共 25 项 BUSY 检查；另检查 Runtime 原生 free 与父级联 free，共 27 项。它同时验证普通 Engine-owned Node 的取消销毁/token/信号恢复、JS-owned 挂树 Node 取消后的离树状态与再次释放、转换 getter 内 lazy 注册、新 epoch 正常 reload、嵌套 Runtime 和最终 session 的回收归零。

证据入口为 `.generated-checks/v8-session-lifetime/release.json` 与 `.generated-checks/v8-session-lifetime/test-probes.json`。每次 run 单独保存命令、日志、SHA、provenance 和 evidence.json；这些是实际引擎运行，不再只依赖 runtimeValidated=false 的抽象模型。原有十项调用安全、256 次同步回调和 20,000 次非计时预热仍在默认阶段中，未删 GC/Ref/reload 旧断言。

**失败记录保留：** 首次 lifetime fixture 经 getMeta 取 JsBradgeRuntime 自定义类，现有 typed 返回不识别该类而得到 null；失败保存在 `.generated-checks/v8-fast-api-dispatch-runs/27224-1788774457161/evidence.json`，未修改类型解析来掩盖它。fixture 改为普通 Node+PREDELETE 测通用取消回滚，Runtime owner 则由 GDScript 宿主直接验证销毁保护。此 GDScript 只驱动控制测试，不是业务 fallback。完整阶段首次在文档 SHA 未回填时被门禁阻止；状态文档门禁现允许明确的待验状态，避免强迫新 DLL 继承旧通过结论，实际动态门禁和性能阈值未放宽。

**语义与未验证边界：** cancel_free 只阻止实际析构，Godot 仍会摘树或销毁子节点；本用例已实测 Runtime 取消后离树、session 保持可用，不能声称场景全量回滚。业务依旧可用 queue_free 表达异步销毁，不承担 wrapper/native 引用记账。任意跨线程 memdelete、native 模块卸载、P2 全交错、Fast 资格仍未在本批全面证明；新增检查不能被写成已经完成整个最终内核。

**实测（完整阶段与交付门）：** 本批完整 `npm run test:windows-v8-development-stage` 及 `npm run validate:windows-v8-canonical-admission` 均以退出码 0 通过。72 文件生成幂等、34,680 个 Host thunk/1,035 个 Object 参数顺序、全量属性、双 session arena、旧十项安全、新 27 项控制检查、CommonJS 身份/回收、reload、稳定性与 soak 均通过；两个 session fixture 的 jsOwnedCancelled=true，最终 active/Host binding/三类 pending queue 均为 0。追加收紧后的 CRLF 无关静态入口检查也通过。

| 本批证据 | 文件 SHA-256 |
| --- | --- |
| v8-session-lifetime/release.json | `d86ccfc70c4a20b656dc846dfe4d9b3d28963c080515735ea7fbbcd65b66f4b4` |
| v8-session-lifetime/test-probes.json | `ef67ea27308fa0b3e8eb1e772c170dae3bd2f0d294f6a622d2721a642615ba0f` |
| v8-call-safety/release.json | `9e0d40b4305a5c7340c3fd5b63fa35f18ad02b0b96b7c08be32c9dedc941f107` |
| v8-call-safety/test-probes.json | `f60c95a5dda16a1ec89c03c0f93af5d480ff00e2b0bced8e703f6d1ab1c3a8bf` |
| windows-v8-runtime-long-session/latest.json | `01e7e5bdcc113ef4d1be86218e30c70072f5cf751b262a57d572a9c35b5e5f80` |

表内均位于 `.generated-checks/`。reload 完成 5 次成功、11 次预期失败、8 次 rollback；三个内存回归进程各完成 12 次 reload、3,000 次 dispatch，最大 Working Set/Private Bytes 增量为 15,605,760/15,716,352 bytes。soak 完成 50,000 次 dispatch，最终内存增量 5,464 bytes；这些正确性回归不作为性能样本，也不替代正式 30 分钟长会话。

**验收方式与剩余边界：** 可直接使用第六节 release DLL 和当前 Windows 自定义 Host；复验入口为 `npm run test:v8-call-safety`（两份 DLL 的新旧用例）、`npm run test:windows-v8-development-stage`（完整功能）、`npm run validate:windows-v8-canonical-admission`（五产物身份）。最新 canonical 报告字节 SHA 仍为 `1fe0a7fde03349dcef0946c658fc7a51c77f2cff67c43f0ed0cda862b3fdfa0f`，没有重跑、补样或继承旧成绩；main 仍为 `c17d284652206d48a49c8a8095776f5898c6d383`，研发分支、脏成果及冻结平台边界保持。当前交付是可运行的功能候选，不是最终高性能架构全部完成；完整商业验收仍缺目标内核剩余工作、本批 clean-checkout 重建、正式 30 分钟 long-session、性能和人工验收。

## 十九、2026-09-08 候选 DLL 的单次正式验收

### 19.1 授权、运行与独立复核

**实测：** 用户在上一轮明确的单次 canonical 验收请求后回复“授权继续”。本轮先以退出码 0 通过 `validate:windows-v8-canonical-admission`，随后只执行一次 `npm run benchmark:windows-v8-canonical-mechanisms`，未附加迭代、补样或历史输入选项。runId 为 `windows-v8-canonical-mechanisms-20260908T002148Z-24412`，最终报告生成于 `2026-09-08T00:47:14.652Z`。runner 和 10 个正式进程全部退出码 0；性能失败不是进程执行失败，所以没有另造 failure manifest，九项 blocker 由原报告保留。

本次绑定当前 release SHA `a4d0b170df52b90d8a818e4b6a2c3353abb85313441c4c08bc32fa7670d1e8f3`、source fingerprint `e050ceba7e9adbd32e8390916727fe594a0530dfff11e46e3319f40d3f19f13a`、共同宿主 SHA `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，`testProbes=false`。五个 JsBradge 进程的源码 HEAD 均为 `040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34`，dirty patch SHA 均为 `d256f4122b8ccbe899dfa90e9b142d9cb5083ee4695944d97049ccfaf9c75704`；这是采样时身份，之后的本次文档回填不改写它。

**实测（只读复核）：** canonical 报告完整性验证通过；逐项复核 sample/raw/log/provenance 共 40 份文件的字节数与 SHA，确认双方 10 个进程退出码、版本与产物身份。从 25 项 × 10 进程 × 20 轮的 5,000 个已保存原始样本重算均值、配对比值和 25 项进程几何均值，与报告一致；没有运行任何补测。五个 JsBradge 进程的 Engine Typed Host reject 均为 0。

证据根目录为 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260908T002148Z-24412/`：

| 文件 | 字节 SHA-256 |
| --- | --- |
| canonical-mechanism-report.json | `86a24a5bdbe6ad970350c2c3acdf8ede7866026ad8dcf9434f5c0e5ec6583197` |
| canonical-mechanism-input.json | `c8b9e1b8f4d411d965899abf4b78de6cf60dd54136869e804fe381199a61c2a8` |
| godotjs-core-comparison.json | `d5044e4c4476a628766d3202d5d7072bc99b99f509079a18c4bc8237bf18194b` |
| orchestration-processes.json | `98220a1242f43021299c83e48397e4a3c915fb353e7046a6489b921af865c447` |

report 内部完整性摘要为 `7317ade50195b1267fc62341641fc2c5b2f6f9204629bc8a86f608f2c138a1dd`，规范化 input 摘要为 `161e5f30394e9bc104be3b87a06442757d5acd30b3ccbde04aa6eecf9609ed36`；它们不同于文件字节摘要。

### 19.2 实测结果

下表为 **JsBradge / GodotJS 耗时的进程几何均值**，小于 1 才表示 JsBradge 更快；上界为本次单侧 bootstrap 上界。不混合历史 run 估计因果收益。

| 项目 | 几何均值 | bootstrap 上界 | 判定 |
| --- | ---: | ---: | --- |
| method_call | 9.122315 | 9.248503 | 原预测 ≤0.95 及 canonical family 均失败 |
| signal_callback | 1.097258 | 1.120996 | 原预测 ≤1.10 及 signal family 1.10/1.15 通过 |
| frame_mixed | 3.245054 | 3.295040 | 原预测 ≤0.85、相对与绝对预算均失败 |
| object_identity_cache_hit | 8.491380 | 8.617510 | 原子场景严重退化门禁失败 |
| object_create_free | 1.225019 | 1.244803 | 原子 1.25/1.35 门禁通过，不等于对象域持平 |
| object_lifecycle family | 1.603264 | 1.614372 | 1.05/1.10 持平预算失败 |
| scene_churn | 1.903083 | 1.927746 | 组合负载失败 |
| data_pipeline | 1.271474 | 1.285622 | 组合负载失败 |

method_call 两方进程均值的算术平均为 847.6921 / 92.9151 ns；五个配对比值为 9.130218 / 9.114115 / 8.941685 / 9.004372 / 9.428811，因此不是一个进程离群导致的失败。frame_mixed 最大进程 p50/p95 为 2.197310 / 2.330732 ms，超过 1.0/1.5 ms 预算；这是既定逻辑负载统计，不冒充实际游戏帧尾。

property_basic_value=0.964770、variant_container=0.788894、packed_array=0.666587、builtin_utility=0.015147 均通过各自 family 预算。builtin 路由仍是此前已证实的 generated JS 本地 facade，不用于宣称 native 边界获得同等优势。

**实测：** 九项 blocker 为 identity/method 的原子严重退化、object_lifecycle/receiver_method_signature family 超预算、frame_mixed 相对及绝对预算失败、scene_churn/data_pipeline 相对预算失败、long-session evidence missing。`canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`runtimeModificationAllowed`、`finalCommercialClaimAllowed`、`crossPlatformSynchronizationAllowed` 均为 `false`，`longSession=null`。

### 19.3 判断与停止条件

**实测（先读调用图）：** 当前 method_call 负载是 getChildCount；普通 callback 仍执行候选指针 snapshot、参数/receiver 验证、cached registry→generated thunk→Host，之后进入 Node 状态刷新。指针 snapshot 已去掉完整元数据复制，但没有删除这些剩余步骤；signal 的固定变参普通入口也不是相同调用链。依据为 jsbradge-runner.cjs:2012、v8_typed_bindings.cpp:6542/6786/3824 与 v8_typed_object_arena.cpp:1620。本轮没有修改任何一条 Runtime 路径。

**由实测推导：** 本批调用寿命保护与元数据减法不足以把当前实现带入性能预算。保持已验证的安全修复，但不能将这份功能候选称为商业性能达标版，也不据此跳入 Layer 2/Layer 3 或继续逐 API 追分。该运行验证的是这份有限实现，不是尚未完成的完整共享内核。

**未验证、不作结论：** 各剩余步骤的耗时占比、单个组件的收益及 Amdahl 上限没有独立证据。不能把本次与上次的总体差值全部归于元数据复制，也不能把 identity 与 method 的差值当成查表耗时；不以此为由删除 GC/存活检查或重开未证明安全的 Fast API。

**实测（边界核验）：** 采样前后核对两份 DLL、七份本批相关 Runtime 源/头文件、四份冻结平台二进制及上次 canonical 报告共 14 项 SHA，全部未变；main 仍为 `c17d284652206d48a49c8a8095776f5898c6d383`。本轮没有构建、同步或验收冻结平台，没有 Runtime 修改或破坏性 Git 操作。此次单次授权已经消耗，后续不得重试或补样；任何再进入正式性能入口的动作都需要新的单次明确授权。

## 二十、2026-09-08 普通调用内核／Object 返回整包实施

本节是第十九节性能失败之后、用户批准完整工作包的新实施批次。实施前合同与八问成本已写入唯一目标架构第十二节；没有新的正式 benchmark 授权，本批只构建、检查结构和运行正确性用例。

### 20.1 实际替换范围

**实测（生成与源码）：** 15,678 条方法全部有且仅有一条编译路线；其中普通实例 11,890 条进入共享 native-slot，424 条固定为容器事务。其余为 vararg-dynamic 11、virtual-existing 1,213、static-existing 110、disposal 1、variant-call 18、singleton-existing 2,011，均在 manifest 解释，不算成 native-slot 已迁移数。当前共享签名计划 1,119、默认初始化器 108，未按 152,676 个展开继承槽预建全部 V8 wrapper/方法计划。

已迁移 API 的逐 API typed thunk 在 Windows 生产编译分支中不再定义／注册。普通 callback 通过单目标计划进入共享分类、实际类型 std::variant slot 和 raw ptrcall；数字 ID 兼容入口仍保留其对外载体，但调用同一 bound spec/native invoker，不持有原逐 API thunk。参数分类顺序、缺席默认值、精确 class、转换后 Object/epoch/generation、callback-slot 复核及 Node 状态同步保持；Fast 不重开。

Object 返回改用唯一外部 pointer map：现有 Host attach/native-free 协议继续管理寿命，热命中不再进入 Host.lookup；native-free 同步 exact erase，取消销毁不重新分配 map 节点。额外修正发布失败后的 untransferred handle 清理，使已销毁 native 的句柄不重复释放 native 引用。没有新增 listener/observer 或另一套身份缓存。

生成清单位于 `native/jsbradge_runtime/generated/godot-native-method-routes.manifest.json`，当前文件 SHA-256 为 `004b6c551bf24f64c4f8303484c9eacb145a714f5bc5520f4eef0e1c12b3b8cf`。新增 `generate:godot-typed-bindings:windows` 使用 `--native-only`，Windows stage/idempotence 不再调用会写小游戏 SDK 的生成入口；冻结平台 110 项文件内容已作前后核对且未变。生成幂等门同时保留冻结目录不变断言。

### 20.2 当前产物与定向动态证据

**实测（构建）：** 两份 DLL 已构建，具体 SHA/provenance 见第六节；共同 source fingerprint 为 `bd76695daff5c1789493510c80ac051137592f86b89a6ba5b06bb0b1c0a169f8`。release 为 65,329,664 bytes，上一份正式被测 DLL 为 81,357,312 bytes，整批减少 16,027,648 bytes（约 15.3 MiB）。这是链接产物字节差，不是吞吐提升，也不直接外推 WASM 包体。

**实测（两份实际 DLL）：** `--mode=binding-plan` 已通过 8,192 次普通调用、2,048 次 getChild/getParent identity 命中及 22 项语义检查。test-probes 中两阶段 nativeSlotDispatchCount 分别精确增加 8,192/2,048，plan build、旧 cached adapter、数字 ID 适配与 Host resolve 增量为 0；identityMapHitCount 增加 2,048，wrapperBind/recordAllocation/publish/erase 增量为 0，=== 保持。Host lookup 缺席同时有源码门保证；结构恒零字段不冒充对整个 Host 的动态计数，Node 状态查询没有删除。

语义样例包括错误 arity 的 getter 次序、undefined/null 与缺席默认值、同类/跨类借用、方法转换中 free/recreate、Object 参数失效、lazy 注册、Transform3D/Basis、TypedArray/Variant/PackedVector3Array 返回、空 Ref 返回、已有 Ref identity 与引用余额、新 Ref 返回的唯一 wrapper 引用，以及数字 ID 与普通入口的整数/值/Object/Ref 差分。合法枚举值已测；任意越界 enum 的旧 C++ 未定义行为不声称无损闭合。

**实测（test-probes C++/Godot）：** 双 session arena 的原有 Node/Ref/GC/级联/关闭用例继续通过；新增 native-free 在 drain 前双表归零、constructor/借入 Object/借入 Ref/拥有 handle 的 Ref 发布失败回滚，以及真实 Resource.duplicate 返回 Ref 的物化失败后释放验证全部通过。Native kernel 自测实际构造／析构 41 个返回种类，验证 25 个输入种类及错误 prepared alternative；明确 `nativePtrcallExecuted=false`、`allMethodSignaturesValidated=false`，不把类型存储自测冒充全部 1,119 个实际引擎签名已运行。

两份 DLL 的既有十项调用安全、20,000 次非计时预热、256 次同步回调与 27 项 session 控制检查也通过。session 取消销毁增加 map entry 数保持、test-probes 无重新 publish、旧 wrapper identity 保持的检查。

当前完整阶段留下的定向证据：

| 文件（均位于 .generated-checks） | 本批文件 SHA-256 |
| --- | --- |
| v8-binding-plan/release.json | `6a91bb90d12ac4ee107c29c3759e84619224bb75ae3c1abf6c3e01aa8a3a18fb` |
| v8-binding-plan/test-probes.json | `f8e170062ed7636a0686bf92dec3e841a594884d325e95682cba6d52c38fe644` |
| engine-object-host-arena/latest.json | `e9644dbc57bc651cb12a99a75cf8293dd425f760f4e20954c0d52de313aad8bf` |
| windows-v8-runtime-long-session/latest.json | `77d8e69992e74721c51b3157829a2d7b5ed3097fac3c402754f9e5055cd8c4e0` |

**实测（可见内存布局，不是总分配量）：** native value=88 bytes、native return=112 bytes、MethodSpec=64 bytes；11,890 个 bound plan 的逻辑载荷合计 285,360 bytes，不含 vector/unique_ptr/allocator。map entry 载荷为 24 bytes；实际 bucket、peak、活跃/全局引用数量由报告列出，不把逻辑载荷当完整常驻内存。

### 20.3 保留失败与剩余验收

首轮新增 fixture 对 Variant NIL 误用 null 预期，而现有 V8 scalar codec 明确映射为 undefined；按已读源码修正测试，未改 Runtime 返回合同，失败保存在 `.generated-checks/v8-fast-api-dispatch-runs/31508-1788836915272/evidence.json`。arena runner 已改为先保存命令、日志、SHA/provenance，再断言；失败目录保留，只有成功才清理临时工程。完整阶段中对旧 CAS 顺序和旧架构关键词的静态要求按当前实际结构迁移；没有撤回同步失效或放宽运行断言。单独对迁移后的安全门禁进行 8 项内存中破坏变异，8/8 均被拒绝；这仍只是静态门证据。

**实测（整包出口）：** 同一最终输入的完整 Windows development-stage 已从头到尾退出码 0，五产物 admission 退出码 0。78 文件生成幂等、冻结目录不变、全表路线/旧胶水退出、属性/Host/arena、新旧调用安全、reload/CommonJS/内存/stability/soak 均通过。reload 为 5 次成功、11 次预期失败、8 次 rollback；三个内存进程各 12 次 reload、3,000 次 dispatch，最大 Working Set/Private Bytes 增量为 16,371,712/16,646,144 bytes。soak 为 50,000 次 dispatch，最终内存增量 5,464 bytes；不把秒级内存回归冒充正式 30 分钟会话。

**交付与未闭合边界：** 本批是约定的普通实例／对象返回结构和功能工作包完成，不是整个商业框架或每个 Godot API 的穷尽动态证明。static/singleton/事务/动态路线按 manifest 保留，没有用它们冒充全部 native-slot 化。性能、独立 clean-checkout 重建、正式 30 分钟 long-session 与人工验收仍未闭合；其他平台继续冻结，110 项冻结输入内容保持不变，main@c17d2846 未动。第十九节报告 SHA `86a24a5bdbe6ad970350c2c3acdf8ede7866026ad8dcf9434f5c0e5ec6583197` 与全部 canonical false 标志不变。本批未重跑或补样，不能继承旧 DLL 的速度结论。

## 二十一、2026-09-08 完整候选正式验收与路线判断

### 21.1 单次执行与证据

用户在“冻结当前 DLL，做一次整包 canonical；不达标则进行路线与投入裁决”的建议后回复“按你的想法继续”。本轮将该同意限定为当前完整候选的一次正式运行；没有授权实现下一轮优化、修改门槛或同步其他平台。

**实测：** 先以退出码 0 通过 `validate:windows-v8-canonical-admission`，随后只执行一次 `npm run benchmark:windows-v8-canonical-mechanisms`。runId 为 `windows-v8-canonical-mechanisms-20260908T050416Z-24644`，报告生成于 `2026-09-08T05:26:26.312Z`；runner 和双方 10 个正式进程均退出码 0。固定五对、20 轮预热、20 轮样本、原 contract v2 均未修改，无重试、补样或历史样本拼接。

Runtime SHA 为 `099746f33256f945cd846daeb1160ce7df7292b6363bf624f4c8ddef03c51d6f`，source fingerprint 为 `bd76695daff5c1789493510c80ac051137592f86b89a6ba5b06bb0b1c0a169f8`；共同宿主为 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，`testProbes=false`。五个 JsBradge 进程均绑定 HEAD `040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34` 和 dirty patch SHA `5c31645c11e6a76b901f18650e13b6a5463367c4707f477c52f0edb4748760de`；这是采样时身份，不被随后文档回填替换。

**实测（只读复核）：** canonical 完整性验证通过；40 份 sample/raw/log/provenance 的字节数与 SHA 一致；25 项 × 10 进程 × 20 轮的 5,000 个原始样本均已复算均值、配对比值与进程几何均值，与报告一致。JsBradge 各进程的 Host call reject 均为 0。Runtime／工具／冻结输入等 249 项文件的采样前后 SHA 核对未变，main 仍为 `c17d284652206d48a49c8a8095776f5898c6d383`。

证据根目录：`.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260908T050416Z-24644/`。

| 文件 | 字节 SHA-256 |
| --- | --- |
| canonical-mechanism-report.json | `5b545ec1ba53b86a309f968ff5a9e3b9df031856c1b62e826a30ca6c8fea0caa` |
| canonical-mechanism-input.json | `8fde7ee00fe1eedcb5de606cdc881ada1ed949cc010856db46f51527d0924890` |
| godotjs-core-comparison.json | `61adca0bc718d1d4d8c28d01a9df67a2e5c377ea3932f0dc947c459d542a3f2c` |
| orchestration-processes.json | `ff1bdae93f38eb46bd5b9ac4bb683c75efba66174f600c282567ba0d347d09bc` |

规范化 input 摘要为 `1d76d358004de5f2871be6b920595a0d01b45225c688e617f37b519da2122e49`，report 内部完整性摘要为 `fa764a750f94b3060b21f2c5cfdd718bd9864239a8be4802e4f4dcfd310e28db`，不与文件字节摘要混用。运行正常结束，性能失败由报告 blockers 承载，不另造进程失败 manifest。

### 21.2 实测结果

以下统一为 **JsBradge / GodotJS 耗时的进程几何均值**，低于 1 才表示 JsBradge 更快。上一份候选列只作独立历史观测对照，不混样，也不作组件因果估计。

| 项目 | 上一份 a4d0b170 候选 | 本次 099746f3 整包 | 本次 bootstrap 上界 | 判定 |
| --- | ---: | ---: | ---: | --- |
| method_call | 9.122315 | 4.219396 | 4.292457 | 原预测 ≤0.95 及 family 预算失败 |
| object_identity_cache_hit | 8.491380 | 3.227807 | 3.297508 | 原子严重退化预算失败 |
| signal_callback | 1.097258 | 1.080787 | 1.124965 | 原预测 ≤1.10 及 signal family 通过 |
| frame_mixed | 3.245054 | 1.783810 | 1.797962 | 原预测 ≤0.85、相对及绝对预算失败 |
| object_create_free | 1.225019 | 1.535555 | 1.571989 | 原子严重退化预算失败 |
| node_parent_destroy | — | 1.292604 | 1.380303 | 原子严重退化预算失败 |
| object_lifecycle family | 1.603264 | 1.500950 | 1.533450 | 1.05/1.10 持平预算失败 |
| scene_churn | 1.903083 | 1.767377 | 1.794425 | 组合负载失败 |
| data_pipeline | 1.271474 | 1.297983 | 1.310891 | 组合负载失败 |

method_call 的两方进程均值算术平均为 384.5761 / 91.1802 ns；配对比值分别为 4.298766 / 4.004915 / 4.219115 / 4.305126 / 4.276683。identity 为 487.7747 / 151.1712 ns；不能把两种不同方法的均值相减当成查表成本。

frame_mixed 的最大进程 p50/p95 为 1.149708 / 1.161122 ms：**p95 已在 1.5 ms 预算内，但 p50 仍超过 1.0 ms**，故绝对门失败。它仍是既定逻辑 workload，不是实际游戏帧尾证据。

property_basic_value=0.949858、builtin_utility=0.015626、variant_container=0.794011、packed_array=0.673782 通过各自 family；object_return_first_materialization=1.118754、object_explicit_free=1.062817 通过原子严重退化门，不等于对象域已经持平。builtin 仍是已知 JS 本地 facade 路由，不作为 native 调用能力的证明。

**实测：** 共有 11 项 blocker：create/free、identity、parent-destroy、method 的原子严重退化，object_lifecycle/receiver_method_signature 两个 family，frame_mixed 相对及绝对预算，scene_churn/data_pipeline 相对预算，以及 long-session evidence missing。`canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`runtimeModificationAllowed`、`finalCommercialClaimAllowed`、`crossPlatformSynchronizationAllowed` 全部为 `false`，`longSession=null`。

### 21.3 结论与下一步边界

**由实测推导：** 这份完整普通实例／对象返回候选仍不符合现有商业性能契约。它已经有结构、正确性与约 15.3 MiB 的包体减少证据，方法/identity/混合负载的观测值低于上一份候选，但这些进展没有使总体达标；创建与销毁相关负载也不能据此认定改善。不能把当前失败继续解释成“只差把已经承诺的 pointer map 或共享调用器接上”。

**当时的暂停建议（已被第二十二节的后续授权取代，不再作为执行前提）：** 保留已验证代码与交付资产，当前性能候选判为 No-Go；暂停默认追加 native 性能补丁及 Layer 3 功能扩张，不进入发布用的独立重建、正式长会话或跨平台同步。若仍坚持既定通用预算，下一阶段须先明确是否继续投入这条路线及投入边界，不能自动再开一轮测改；若考虑改变产品目标或生命周期合同，必须由用户另行裁决，不擅自放宽门槛、删除 GC／安全检查或迁移 GodotJS 工程。

**未验证、不作结论：** 本次没有逐段 CPU 成本或组件隔离证据，不能分配 384.5761 ns 中每个步骤的占比，也不能把创建/销毁观测变化归因给 map、Ref guard 或某个锁。No-Go 是对当前候选与产品门槛的判断，不是“任何实现都不可能持平”的物理证明；不重新论证已永久否决的“通用稳定领先 20%”。

本次单次授权已消耗，无重试、补样、Runtime 修改或冻结平台构建。除本节及关联文档的事实回填外，不执行新的路线实现。

## 二十二、2026-09-08 剩余热路径归因与调用期存储修复

本节记录用户否定反复“路线裁决”并明确批准继续后的新批次。目标与门槛不变；执行范围是诊断、共享实现修复和正确性回归，不含正式 benchmark 或冻结平台。

### 22.1 原 DLL 的直接成本证据

**实测：** 新增 Windows release 诊断入口，三个 fixture 先以 1,024 次正确性重放通过，再各执行一次有界 ETW 诊断。当前被采样 DLL 始终为 099746f3，editor Host 为 8544909a；每组预热 20,000 次，采样阶段 scalar 8,000,000 轮／32,000,000 调用、identity 4,000,000 轮／8,000,000 调用、values 300,000 轮／1,200,000 调用。均以退出码 0 完成，不执行 GodotJS、不输出 ns/op，不进入 canonical 目录。

证据根目录为 .generated-checks/windows-v8-native-cost/1788848790486-38468/。目标主线程样本数依次为 14,403／3,914／3,196，其中含普通 callback 栈的样本为 13,394／3,504／2,651。三份 ETL 的 lost events/buffers 均为 0；未能精确命名的 Runtime self 样本为 1,407／323／86，保留为 UNRESOLVED，不能当成零。xperf 解码另报 PID 7000 的非目标元数据事件警告，不把它伪装成零警告；目标 Profile/Stack 已按 PID/TID 选择。ETL 包含系统 CPU/进程/模块事件，不含文件访问或网络负载内容，不对外上传。

**实测（符号与机器码）：** release 无 PDB。第一次隔离重链接误用了 MSVC 14.44，机器码不同，映射已拒绝，失败副本保留；按 PE header 确认原产物使用 14.51 后，以同版和既有对象文件生成 MAP，.text 和 .pdata 的 RVA／大小／SHA 全同。有效 witness 为 .generated-checks/v8-native-cost-symbols/1788848787645-4848/witness.json。原 release 字节未修改；MAP 仅提供函数地址，未恢复内联源码行。

标量与 identity 都直接命中数组构造／析构、NativeValue 构造／variant 析构和旧 ValidatedObjectCall 构造。反汇编确认 native-slot 每调用执行宽 88 bytes、数 16 的 NativeValue 数组构造；外层 callback 无条件预留 45,560 bytes 并调用 __chkstk。**由实测推导：** 未使用参数槽及不执行的旧分支栈帧是可删除的实际步骤；不把上述样本全部当成可删占比，不将任何采样占比换算为旧正式 384.5761 ns 的分项。

### 22.2 本批实现与待验项

实施前中文合同与八问已写入目标架构第十三节。当前源码改为真实数组的有界栈内 placement array-new、实际参数 span、借用的校验 view，以及非内联旧事务 helper；Node 同步、完整 token/slot/Object 检查、identity/GC/Ref/异常次序均保留。新增计数只进入 test-probes，release 不增加逐调用探针。

新增存储静态门在旧实现上以固定 16 槽断言失败；修复后存储、共享内核、分类、单目标计划、旧 snapshot 存储、单次 receiver/free、安全、session、callback slot 和 Fast 隔离门已通过。冷路径门改为检查真实 helper，原断言保留；额外旧 unknown-nibble 门仍要求过时的函数内联 INVALID 守卫，不在当前默认阶段，本批没有为它改变 Runtime 或保留其文件改动。

**初次构建记录：** 原 Python 3.14 安装已缺失，使用随附 Python 加既有 SCons 模块启动构建，没有改全局安装。四并发构建遇到 MSVC C1060 编译堆不足，改为单编译进程复用已完成对象。第一次成功链接后 provenance 写入报 Windows UNKNOWN；标准构建器再次确认产物 up-to-date 后成功写入，未手写或伪造证明。后续完成状态如下。

### 22.3 已完成的构建、动态子项与机器码验证

**实测（构建）：** 最终 release 为 d23ecd7e，test-probes 为 1a8a2e1c，完整 SHA/provenance 见第六节；共同 source fingerprint 为 d3bc07551b08cf8bfb0264d9500cefb18ddbf1d18a2397cf5d6604ca20ce3236。release 为 65,331,712 bytes，相对本批开始的 65,329,664 bytes 净增 2,048 bytes；test-probes 为 65,666,048 bytes，净增 7,680 bytes。没有每 API stub、常驻缓存或 Host ABI 变更；不外推其他平台包体。

**实测（异常用例）：** 初版 56efc400 的普通 8,192 次调用、identity 2,048 次及原有 22 项语义检查通过。新增 16 实参顺序也通过，但新增抛错检查得到 getter 顺序 0,1,1,1；失败保留在 v8-fast-api-dispatch-runs/20564-1788851597050 与 36372-1788851688202。源码确认共享分类器在一个形状抛错后还尝试下一形状，已按目标架构 13.4 修正，没有放宽断言。

阻塞前的 test-probes 已通过 26 项语义检查，首次独立 run 为 v8-fast-api-dispatch-runs/6208-1788852212711。当时最终 release 尚未完成相同阶段，不从探针继承其结果；随后两份最终 DLL 的完整动态结果见 22.5。

**实测（最终 release 机器码）：** 有效 MAP witness 为 .generated-checks/v8-native-cost-symbols/1788852388444-50856/witness.json，.text/.pdata 再次与最终 DLL 全同。外层普通入口的局部栈预留由 0xB1F8（45,560）降到 0x88（136）bytes，序言不再调用 __chkstk；旧事务 body 在独立非内联 helper。native-slot helper 自己仍预留 0xF60（3,936）bytes，旧值为 0xF10（3,856）；不能把整个调用栈误写成 136 bytes，也不能把栈字节缩减当时间缩减。

反汇编和最终 release 构建完整日志保存在 .generated-checks/windows-v8-call-storage-validation/ 的 final-entry-disassembly、final-native-disassembly 和 final-release-build 目录。新增存储门经 7 项内存中破坏变异全部拒绝；当时 native C++ 的对齐／部分构造回滚自测仅已编译，后续实际执行结果见 22.5。

### 22.4 历史验收中断：系统提交内存不足（已在 22.5 恢复）

**实测：** 最终输入启动完整 Windows development-stage，已通过项目／活动路线／中文／资源纯净／构建隔离／产物新鲜度及 MethodBind 签名族等前半段。到生成幂等阶段时，generate:godot-typed-bindings:windows 的 Node 子进程以 3221226505（0xC0000409）异常退出，整阶段退出码 1。该次完整日志和 result.json 保留在 .generated-checks/windows-v8-call-storage-validation/1788852467062-windows-stage-52588/，没有把中断当通过或接用旧阶段结果。

只读系统检查显示总提交上限约 47.9 GiB，当时剩余可提交内存约 338 MiB；随后复核约 1.0 GiB，仍不足以安全重启显式 4 GiB heap 上限的全量生成器。已查询本项目构建／诊断相关进程，没有发现可释放的残留进程。Windows 崩溃事件没有提供额外可用栈，故“该异常退出一定由内存不足引起”仍未验证；资源压力本身已实测，当前不再启动高内存重试，也不终止用户其他程序或更改系统分页文件。

当前 release 新鲜度只读检查仍为 true，main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，最新正式报告 SHA 仍为 5b545ec1ba53b86a309f968ff5a9e3b9df031856c1b62e826a30ca6c8fea0caa。没有正式 benchmark、平台同步或冻结平台构建。

**恢复顺序固定：** 先由用户释放足够系统可提交内存，再继续生成幂等／完整 Windows 阶段与统一 admission，完成最终 release 的动态回归和 C++ 存储自测；通过后只执行本批已约定的一次修后 CPU 归因诊断。正式性能仍需新的单次授权。无需重新讨论产品目标、改变门槛或选择架构。

### 22.5 恢复后的完整 Windows 验收

用户关闭部分程序后授权继续。**实测：** 可提交内存恢复到约 8.1 GiB，两份 Runtime 的 SHA 与 source fingerprint 未变，源码新鲜度检查均通过。本轮没有再修改 Runtime 或构建 DLL。

第一轮恢复运行通过生成幂等后，在 editor 宿主证明检查停止。逐字段只读比对确认唯一差异为 evidence.command.0：本轮临时指定了随附 Python，而原证明使用 .tools/py-scons/Scripts/python.exe；所有源码指纹与宿主字节完全相同。只备份并修复本机 .tools/py-scons/pyvenv.cfg 的 home/version/executable，使原入口实际运行 Python 3.12.14 + SCons 4.10.1；没有改宿主证明、放宽检查或重建 Godot。旧配置保存在 .generated-checks/windows-v8-call-storage-validation/resumed-pyvenv-before.cfg；失败日志保留于 1788854218542-windows-stage-resumed-45216。原入口真实执行与 editor/template 的原 --check 随后通过。

**实测（完整出口）：** 使用修复后的原入口，完整 Windows development-stage 从头到尾退出码 0，日志/命令/结果在 .generated-checks/windows-v8-call-storage-validation/1788855035949-windows-stage-final-16204/。统一五产物 admission 同样退出码 0，证据在 1788855786479-final-admission-20988/。不把此前两次中断拼接成此次完整通过。

- 两份最终 DLL 都通过 26 项调用语义、既有 10 项安全用例、20,000 次非计时预热、256 次同步回调和 27 项 session 控制。包括转换中销毁／重建、旧 token、精确 class 借用、缺席与 undefined、取消销毁、lazy 注册及三类 getter 异常中断。
- 两个 arena session 实际执行 C++ 存储自测：构造数量 0/1/3/16、64 字节对齐、逆序析构、容量拒绝、禁止二次初始化及中途构造异常回滚均通过；同时保留 41 种返回／25 种输入的 codec 自测。该类型自测仍不冒充全部 1,119 个实际引擎签名的穷尽执行。
- 普通阶段 8,192 次 native-slot 调用的参数 span 累计 4,096 槽；identity 阶段 2,048 次调用累计 2,048 槽。未准备固定 16 槽的结论由计数、源码和机器码共同支撑，不从构造数量推纳秒收益。identity ===、map 命中、零额外 wrapper/record 和 teardown 归零继续通过。
- 78 个生成文件幂等；原 Host／属性族、Ref／孤儿 Node GC／native-free／发布失败回滚均通过。reload 为 5 次成功、11 次预期失败、8 次 rollback；三个内存进程各完成 12 次 reload／3,000 次 dispatch，最大进程 Working Set／Private Bytes 中位增量分别为 14,438,400／14,741,504 bytes。soak 完成 50,000 次 dispatch，末尾 memory delta 为 5,464 bytes。秒级内存回归仍不是正式 30 分钟会话。

当前关键动态证据 SHA-256：

| 文件（相对 .generated-checks） | SHA-256 |
| --- | --- |
| v8-binding-plan/release.json | b8822f7f44ce069bb9291d64ce0ddd2a97d239ddf5380083e6fc97cf3c296261 |
| v8-binding-plan/test-probes.json | 27b1e542475f885c50962f3ce4e613ba03264b92629493588526153e5642477f |
| engine-object-host-arena/latest.json | e6d93867ac2142a8e7e4232fe81a15a7e201871ee38979946b3fdf1cb70a6d3f |

### 22.6 一次修后 CPU 诊断及本批收口

**实测：** 完整正确性和 admission 通过后，只启动一次修后诊断命令，固定 scalar／identity／values 三进程，分别执行 32,000,000／8,000,000／1,200,000 次调用，退出码全为 0；DLL 始终为 d23ecd7e，无重建、调参或追加采样。证据根为 .generated-checks/windows-v8-native-cost/1788855937930-27520/，包括命令、PID、ETL、解码警告、1,000 微秒采样周期、函数映射和语义结果。

| 诊断组 | 目标主线程样本 | 含普通调用栈样本 | 未精确命名的 Runtime self 样本 |
| --- | ---: | ---: | ---: |
| scalar | 9,291 | 8,355 | 1,376 |
| identity | 2,699 | 2,363 | 327 |
| values | 2,597 | 2,128 | 55 |

三份 ETL 的 lost buffers/events 均为 0；scalar 有 2 个主线程样本缺栈，其余两组全部有栈。仍有 PID 7000 的非目标元数据解码警告，完整保留，不隐藏为零警告。MAP 的机器码／符号文件 SHA 已重新核对，不能把 UNRESOLVED 或 OTHER_MODULE_OR_JIT 分给某个 Runtime 函数。

**实测（执行路径）：** 三组普通调用栈中未观察到旧 JsBradgeValidatedObjectCall 构造、旧事务 helper 或 __chkstk。仍有实际参数所需的数组构造辅助函数样本 58/17/1，以及实际值／返回的 variant 析构样本，不能宣称所有构造／析构均消失。结合已验证的参数 span 计数与栈预留机器码，确认本批承诺删除的固定容量工作和旧分支栈负担已退出该路径。

**实测（剩余工作，而非可删收益）：** scalar 的 Node 后处理 refresh 栈覆盖 1,992/8,355 个普通调用样本；identity 中覆盖 455/2,363，identity lookup 覆盖 254/2,363；values 的参数快照／转换覆盖 1,457/2,128。以上为各自 inclusive 命中，可重叠、不可相加，不转换成旧 benchmark 的纳秒分项。三个诊断窗口的 Node 查询增量仍为 32,000,008／8,000,008／1,200,008，与修前同值，查询失败均为 0，最终 active record／Host binding 归零。

**由实测推导：** 本轮“直接定位 → 通用修复 → 正确性 → 修后路径验证”工作包已完成。剩余同步／验证／转换成本有实际栈证据，但没有删减安全证明，本批不再追加 Runtime 改动；不从两次诊断的样本总数、持续时间或上述 inclusive 占比推断端到端提速与达标。

**边界与下一步：** 恢复执行前后持久化核对 115 项 SHA（含 110 项冻结平台输入、两份 DLL/provenance 及正式报告），changed=[]；凭证为 windows-v8-call-storage-validation/resumed-20260908-boundary.json 及其 .after.json。main 未动，脏成果保留，正式报告和全部 canonical false 标志未变。下一步固定为当前 d23ecd7e 候选的一次正式性能验收，须用户新的单次明确授权；不是再选择架构，也不是用诊断替代正式结果。当前未提交增量的独立 clean-checkout、正式长会话、人工验收和冻结平台仍未闭合。

## 二十三、2026-09-08 d23ecd7e 单次正式性能验收

### 23.1 本次授权、运行与证据完整性

用户在第二十二节工作包收口后回复“授权继续”。本轮将授权限定为当前 DLL 的一次正式 canonical 验收；先以退出码 0 通过统一五产物 admission，再只通过原 package 入口启动一次正式 run，没有 Runtime 修改、构建、参数调整、重试或补样。

**实测：** runId 为 windows-v8-canonical-mechanisms-20260908T085220Z-15476，报告生成时间为 2026-09-08T09:16:26.076Z。runner 与双方 10 个进程全部退出码 0，五对交替启动顺序、20 轮预热／20 轮正式样本及原 contract v2 均未改变。进程成功表示证据采集完成，不表示性能通过。

实测 Runtime SHA 为 d23ecd7ef539d945d320f21ee06d8a2ad4be4bfa062ee9e8e62270b46faf0f10，共同 source fingerprint 为 d3bc07551b08cf8bfb0264d9500cefb18ddbf1d18a2397cf5d6604ca20ce3236；共同宿主 SHA 为 53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58。五个 JsBradge provenance 均记录 HEAD 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34、dirty=true 和采样时 patch SHA 3eb8fe3987752bc2c9462f12318cf24a2efe3e8e14c4c4c819dfac4cf388013f；该采样身份不被随后文档回填替换。Host call reject 各进程均为 0。

**实测（只读独立复核）：** canonical 输入重建报告逐字段相同，core artifact-backed 重建验证通过；40 份 sample/raw/log/provenance 的字节数与 SHA 全部一致。25 项负载 × 10 进程 × 20 轮的 5,000 个原始值复算 avg/p50/p95 后与 canonical 输入完全相同，最大数值差为 0。没有读取旧样本拼接或重新启动任何正式进程。

证据根目录：.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260908T085220Z-15476/。

| 文件 | 字节 SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | 0450bf20205ccdf17437634468f12cd1c9a7995d0282643e203d2e592a90b802 |
| canonical-mechanism-report.json | 936f15297c544fd8ceb1529af1de20579f96e1bd5a456b62c33898f3e7792dea |
| godotjs-core-comparison.json | 8183908db5d33587cfa9c4b2d03d21e855cd18eff8079cce5cdca17381bf3a23 |
| orchestration-processes.json | 3ec4c22d66ffa69bbc1d204a6cd8ec6aa3cb2b65ef72cbc5cb4ca4d0e2b78d07 |

报告的规范化 input 摘要为 88733f0100782eb3dd792d035000cdb359c74f588b28584a85017a3749d98204，reportIntegrity 摘要为 2264841bc5de272df88b7f2ce918f34723c80311f916642687855e124c50faf5；二者不与文件字节 SHA 混用。只读 audit 为 .generated-checks/windows-v8-call-storage-validation/canonical-d23-20260908-audit.json，SHA 为 498c4e97b6965e12b193284da29424c0d930214e9edb5e3ddcd89c23d27688c5。

前置 admission 完整日志在 windows-v8-call-storage-validation/1788857352411-authorized-canonical-admission-51520/；唯一正式命令日志在 1788857539559-authorized-canonical-once-15568/；只读复核日志在 1788859603862-canonical-d23-audit-29852/。正式进程没有失败，预算失败由报告 blockers 保留，不另造进程失败 manifest。

### 23.2 最新实测指标

以下均为 **JsBradge / GodotJS 耗时的进程几何均值**，越低越好。上一候选仅作独立历史观测对照，不混样，也不将变化全部归因于某一个修改。

| 项目 | 上一候选 099746f3 | 当前 d23ecd7e | 当前 bootstrap 上界 | 当前判定 |
| --- | ---: | ---: | ---: | --- |
| method_call | 4.219396 | 2.812286 | 3.066654 | 原预测及 1.05/1.10 family 预算失败 |
| object_identity_cache_hit | 3.227807 | 2.541078 | 2.708994 | 原子严重退化预算失败 |
| signal_callback | 1.080787 | 1.092930 | 1.185770 | 点估计 ≤1.10，但 family 上界 >1.15，失败 |
| frame_mixed | 1.783810 | 1.383036 | 1.507080 | 原预测、相对及绝对预算失败 |
| object_create_free | 1.535555 | 1.440058 | 1.553760 | 原子严重退化预算失败 |
| node_parent_destroy | 1.292604 | 1.240350 | 1.337053 | 本次原子 1.25/1.35 预算通过 |
| object_lifecycle family | 1.500950 | 1.420629 | 1.521186 | 持平预算失败 |
| scene_churn | 1.767377 | 1.683033 | 1.842942 | 组合负载失败 |
| data_pipeline | 1.297983 | 1.350885 | 1.472160 | 组合负载失败 |

**实测：** method_call 双方进程均值的算术平均为 280.4255 / 99.3803 ns；五个配对耗时比为 2.761677 / 2.738818 / 2.497496 / 2.726939 / 3.414926。identity 为 412.3587 / 161.8763 ns，配对比值为 2.507099 / 2.382288 / 2.269728 / 2.693554 / 2.901514。不能将两种调用的均值相减作为 identity 查表成本。

frame_mixed 的最大进程 p50/p95 为 1.156248 / 1.344025 ms。p95 在 1.5 ms 预算内，p50 仍超过 1.0 ms；前四个进程 p50 在预算内，第五个超出，原规则要求全部满足，故绝对门仍失败。该负载不是实际游戏帧尾证据。

property_basic_value=0.959935、builtin_utility=0.014970、variant_container=0.824500、packed_array=0.692868 通过各自 family。builtin 仍为已知 generated JS 本地 facade，不是 native 跨界成本证明；部分族通过不替代普通调用／生命周期／组合负载通过。

signal 的点估计相对上次只发生很小变化，本次失败来自置信上界越过 1.15；不能将它武断归因于此次 Runtime 修复。第五个 JsBradge 进程多项观测较高，仍完整保留，不剔除、不补采；普通调用与 identity 的五个配对比值都已明显超预算，差距并非只出现在第五个进程。

**实测：** 11 个 blocker 为三项原子严重退化（create/free、identity、method）、三个 family（object_lifecycle、receiver_method_signature、signal_callable）、frame_mixed 相对／绝对两项、scene_churn/data_pipeline 相对两项，以及 long-session evidence missing。canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 全部为 false，longSession=null。

### 23.3 当前结论与边界

**由实测推导：** 当前候选仍未满足既定商业性能预算。第二十二节的结构、正确性和实际步骤减法成果保持，但不能以这些通过或部分观测改善宣布 Windows 性能冻结；这也不是“任何实现都不可能达到目标”的证明，不重新论证已永久否决的通用稳定领先 20%。

**未验证、不作结论：** 剩余同步、校验、转换、创建／回收各步骤的可删比例与 Amdahl 上限，以及本轮各指标变化的单组件因果。现有 CPU 栈证据指出仍执行哪些工作，不自动授权删除必要存活检查、Node GC 同步、引用或失效协议。后续仍围绕同一产品目标和通用调用／生命周期成本，不再要求用户重新裁决目标，也不以 Layer 3 或逐 API 特调掩盖兼容层预算失败。

**实测（封存边界）：** 115 项产物／冻结平台／旧报告 SHA 与 125 项 Runtime 源码／benchmark 工具输入分别前后一致；凭证为 windows-v8-call-storage-validation/canonical-d23-20260908-boundary.json 和 canonical-d23-20260908-source-seal.json 及各自 .after.json。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，脏成果保留，没有 Runtime 修改、构建、冻结平台同步或验收。

本次授权已用于这一个正式 run，不能复用；本轮到结果回写结束，不再启动计时、补样或新的实现。停止的是本次正式测量，不是要求用户改变研发目标。当前未提交增量的独立重建、正式 30 分钟长会话和人工验收也仍未闭合，不能宣称完整商业级。

## 二十四、2026-09-08 分阶段校验整理与参照版本补正

用户批准继续共享调用／生命周期整理，同时询问方案来源、差距和 V8 版本。本批不升级引擎或参照，不运行正式 benchmark；中文设计、安全边界和八问成本已在目标架构第十四节先行冻结。

### 24.1 方案来源与比较口径

**实测（源码）：** JsBradge 不是 GodotJS 上的薄补丁。两者共同使用 V8、Godot 方法绑定、对象 identity 和 weak/strong handle 等机制，但当前 JsBradge 的独立 Runtime/Host、callback slot、arena epoch/generation、两阶段快照、native-slot/事务路线和 Node 状态同步为自身实现。固定 GodotJS 的普通方法直接以 MethodBind::call 执行，receiver 仍经 ObjectDB.has_object 验证；不能以“参照不做安全检查”解释差距。

**实测（版本）：** 最新 raw 中 GodotJS 为 v8-12.4.254.21，JsBradge 为 v8 13.6.233.17。GodotJS 的 SCsub 固定 deps_v8_version=12.4.254.21，impl 标签来自编译期 V8_VERSION_STRING，实际被记录的 v8-version.h 同为 12/4/254/21；JsBradge 构建脚本固定使用 Puerts 13.6.233.17 预编译依赖。这是目前已确认的锁定来源，没有证据表明旧版本被证明更快。

**口径更正：** 历史报告的来源／数值一致性验证通过，不等于“同一 V8 版本”的前提成立。现有指标可描述这两套固定配置的产品差距，不能作为同 V8 的纯绑定层因果实验；版本差异对性能的贡献尚未验证，不能将全部差距归给版本或绑定代码。此处不改写或补采任何旧报告，也不把版本差异当成取消性能目标的理由。

V8 官方建议嵌入方使用稳定版 Chrome 对应维护分支的头部版本，而非数字最大的 tag；当前版本对齐／升级应作为单独的 Windows 依赖工作包，包含头文件、库、构建选项、API/GC/异常和重载验证，不在本批悄悄换库。见 [V8 版本建议](https://v8.dev/docs/version-numbers)。其他平台继续冻结。

### 24.2 本批实现及定向验证

**实测（源码）：** callback 共用单次上下文判定后验证 membership/slot 字段；record 普通／pair 路径在地址检查前验证上下文，fields 只保留原对象字段安全检查，trusted/after-callback 原有前置条件继续成立。Node token 入口直接进入已验证查询主体，cold 入口保留完整检查，Host 查询后的 setter 防御没有删除。allocate 与 constructor 共用分配前置条件和 private 主体，原初始化、attach、publish、Ref、取消／失败回滚保持。显式销毁已有单 membership 入口，本批不跨信号或 Host 边界删检查。

private 阶段标记只在当前 C++ 调用上传递，不存入 record/TLS/JS；没有新身份索引、监听器、每 API 胶水或 Host ABI。release 无新增诊断计数，五个计数仅在 test-probes。

**实测（构建）：** 两份 DLL 由同一 source fingerprint 3032fe29a89abd9037b0da0631913e28eb207f83b0df477b6ac9dc5f76772c27 构建；具体 SHA 见第六节。release 为 65,331,712 bytes，较 d23ecd7e 无字节净增；test-probes 为 65,671,168 bytes，净增 5,120 bytes。字节相同不是耗时相同，也不能外推 WASM 产物。

新增静态门先在旧源码上以缺少分阶段 validator 失败，修复后通过，9/9 内存中破坏变异被拒绝。既有门按真实调用图迁移到 helper，保留全部安全判定；constructor 静态 parser 同时修正为归一化 CRLF，不改变 Runtime 语义。

**实测（定向运行）：** release 与 test-probes 的 26 项调用语义、普通/identity 和新增 1,024 次创建/销毁循环通过。探针普通阶段 record context=8,192、callback context=9,216（Vector3 潜在重入另验）、Node token=8,192；identity 三者均为 2,048；创建/销毁阶段 allocation context=1,024、callback context=1,024，活动对象／Host binding／identity entry 返回初值。两个 arena session 的 22 项非法 token/地址/epoch/generation/role/错误线程用例均通过，原 GC/Ref/销毁/发布失败回滚同时通过。

本批前态 DLL/provenance、arena/bindings 源及 110 项冻结输入摘要保留于 .generated-checks/windows-v8-validation-phase/before-1788862561778/。构建及定向日志在 windows-v8-call-storage-validation/1788863903854-phase-release-build-37484、1788864130185-phase-probes-build-51016、1788864129190-phase-release-plan-312、1788864340914-phase-probes-runtime-50764。同 V8 版本的性能比较资格不由正确性与机器门禁代替。

### 24.3 完成状态

**实测：** 最终两份 DLL 的完整 Windows development-stage 退出码 0，日志/结果位于 .generated-checks/windows-v8-call-storage-validation/1788864697100-phase-windows-stage-17348/；统一五产物机器准入退出码 0，位于 1788865362852-phase-artifact-admission-52960/。没有为了处理参照版本差异修改机器门禁或历史报告。

完整阶段包括 78 文件生成幂等、原 Host/属性族、两份 DLL 的安全／session／26 项调用语义和新增创建销毁计数；arena 两个 session 均执行 22 项上下文负向用例及原 41 返回／25 输入 codec、0/1/3/16 槽构造回滚自测。9/9 分阶段守卫破坏变异被拒绝，销毁事务、Node 孤儿 GC 和 Ref 用例没有删除。

reload 为 5 次成功、11 次预期失败与 8 次 rollback；三个内存进程各 12 次 reload／3,000 次 dispatch。报告的最大进程 Working Set／Private Bytes 中位增量为 16,633,856／17,473,536 bytes；50,000 次 dispatch soak 末尾 memory delta 为 5,464 bytes。仍不将秒级内存回归当成正式 30 分钟会话。

| 当前动态证据（相对 .generated-checks） | SHA-256 |
| --- | --- |
| v8-binding-plan/release.json | 87453b449550c6e4cbc6a1dd8d82e362fae0f0465d1e0ee46607af3f5465e1f1 |
| v8-binding-plan/test-probes.json | fcfbeb5933cf60fd4bd588420d69b302e542b49f36b09f949b2e3dd208d8ba19 |
| engine-object-host-arena/latest.json | ffa438e365f61ba2e352b936fe7caab23d1b20c077d3330b59770915ce9bfe8a |

110 项冻结平台输入前后相同，最新正式报告 SHA 仍为 936f15297c544fd8ceb1529af1de20579f96e1bd5a456b62c33898f3e7792dea；凭证为 before-1788862561778/boundary-after.json。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，GodotJS 参照工作树仍干净，未迁移、升级或重建参照。新 release 包体无净字节增长，实际端到端性能未测，旧 d23ecd7e 成绩不继承。

**该阶段后续建议的更新：** 版本对齐建议未执行；用户随后要求继续实现可选包体／速度模式，当前工作转入第二十五节，不以版本升级替代普通调用实现。版本差异的性能贡献仍未验证，同版本比较资格也未被取消。

## 二十五、2026-09-08 可选 binding profile 的首批实现与验证

本批按目标架构第十五节先写中文接口、安全与成本合同，再修改生成器、native-slot 内核及 Windows 构建入口。只替换参数／默认值和返回存储准备；现有 V8 快照、getter 次序、重入后对象校验、唯一 Host 调用、Node 同步和返回物化保持。没有改 Host ABI、Fast 准入、GC 契约或正式 benchmark。

**实测（静态／构建）：** 15,678 个方法的唯一编译路线保持，11,890 native-slot 方法、424 容器事务；1,119 签名描述在 speed 下引用 723 种按 kind 序列及返回所有权共享的执行代码。compact 默认不含这些展开代码，speed 由 --binding-profile=speed 显式选择；对象文件、DLL、provenance 和定向证据隔离。首次解析 MethodBind 前校验执行器与签名匹配，失败不 fallback。模板是同一份转换规则，不另建对象缓存或生命周期框架。

新增 profile 静态检查覆盖默认选择、非法／重复选项拒绝、冻结目标拒绝、全量签名到实际执行器映射、compact 排除展开代码和对象／DLL 路径隔离。原 native-slot 生成、classifier、kernel、存储、方法计划、分阶段校验和活动路线检查按新源码位置保留断言；当前已运行的这些检查通过。Windows SCons dry-run 路径隔离在当前用户环境通过；沙盒用户的 Git 所有权拒绝保留为失败日志，没有修改全局 safe.directory。

**实测（speed release）：** DLL SHA-256 为 ce03a7a6dc196cd6cf24e94a51c41b1a2cf6ac81d47ebad2f2013a633a900059，65,809,920 bytes；input fingerprint 为 167a3c42bb454bad224ff97339bd1e590f4ef4154a6b805aa48a83da990da84d。产物位于 .generated-checks/native-runtime-speed/windows/release-v8-speed/。实际 release 的 26 项 binding-plan 语义、普通／identity／创建销毁，以及 safety、session 负向／重入验证均退出码 0，无计时结果。

构建日志：windows-v8-call-storage-validation/1788873501144-speed-profile-release-build-52428。定向日志：1788874309668-speed-profile-release-plan-10168、1788874330978-speed-profile-release-safety-44928、1788874337642-speed-profile-release-session-37576。证据分别保存在 v8-binding-plan/speed/release.json、v8-call-safety/speed/release.json、v8-session-lifetime/speed/release.json，不覆盖 compact 或 canonical 证据。

**实测（speed test-probes）：** SHA-256 为 9a942896d35a39286050ac249debbd4f8a4386063ce3eb8f5c5cddd9b2d96a4e，66,172,416 bytes，input fingerprint 为 e9298b8c046ced0edf70b9c24fa1f79767469f9c7fcac26ae3b91279a3fd7402，provenance SHA 为 68fabd3689a4ffe1a22765e615ec4722786fd355927c0dda44f5e6a47bceb4cc。其 binding-plan、safety、session 和完整 Object Host arena 验证均退出码 0。普通阶段 nativeSlotDispatchCount/nativeSlotSpeedDispatchCount 增量均为 8,192；identity 阶段均为 2,048。arena 的两个 session 均从实际 DLL 返回 nativeSpeedSignatureCount=1,119、nativeSpeedMappingValid=true，原 25 输入／41 返回 codec 自测及 GC/Ref/ABA/回滚用例保留通过。签名匹配校验不冒充全部 1,119 组合均执行过 native 调用。

对应日志为 1788874284031-speed-profile-probes-build-47188、1788875007817-speed-profile-probes-plan-50772、1788875016664-speed-profile-probes-safety-44924、1788875023035-speed-profile-probes-session-24528、1788875033416-speed-profile-arena-runtime-47888；arena 证据位于 engine-object-host-arena/speed/latest.json。

**实测（同源 release 包体）：** compact e1bd9ca7 为 65,334,272 bytes，speed ce03a7a6 为 65,809,920 bytes，增量 475,648 bytes（464.5 KiB）。两者及 speed probes 的共同 source fingerprint 均为 92125e73fb10775a6f510d5241e435dbed1873ebff9fcf542497a402c1bcbb07，构建模式不同并分别记录输入指纹。该差值仅描述本批 Windows DLL，不外推 WASM、启动时间、常驻内存或提速。compact release 构建日志为 1788874987558-speed-profile-compact-release-build-51420。

**实测（compact 构建／定向）：** release e1bd9ca7 的 binding-plan、safety、session 均通过，日志为 1788875881427-speed-profile-compact-release-plan-22668、1788875890751-speed-profile-compact-release-safety-31468、1788875900679-speed-profile-compact-release-session-44076。compact probes f134cf63 已构建，65,674,240 bytes，SHA/input/provenance 见第六节，共同 source fingerprint 仍为 92125e73fb10775a6f510d5241e435dbed1873ebff9fcf542497a402c1bcbb07，构建日志为 1788875861675-speed-profile-compact-probes-build-47124。相对上一批 compact，共享 codec 整理后的 release／probes 净字节变化分别为 +2,560／+3,072 bytes；不是完全零增长。可选展开实现的同源增量则分别为 +475,648／+498,176 bytes，未混淆两种比较基线。

**实测（完成门）：** 当前默认 compact 的完整 Windows development-stage 退出码 0，日志为 windows-v8-call-storage-validation/1788878530209-speed-profile-windows-stage-41068；统一五产物非计时 admission 退出码 0，日志为 1788879149957-speed-profile-artifact-admission-26404。四份 DLL 的当前源码／完整输入来源检查均通过。compact probes 普通／identity 的 nativeSlotDispatchCount 分别为 8,192／2,048，nativeSlotSpeedDispatchCount 均为 0；speed 对应两项均等于真实 nativeSlotDispatchCount。两种模式的同一组 26 项调用语义和 GC/Ref/重入用例通过，紧凑产物没有误执行可选展开路径。

本次完整阶段还包括 78 文件生成幂等、默认两份 DLL 的重载事务、CommonJS ScriptInstance 生命周期、三个内存验证进程、stability 和 50,000 次 dispatch soak。三个进程报告的最大 WorkingSet／Private 增量为 15,597,568／16,039,936 bytes；soak 末尾 memory delta 为 5,464 bytes。日志分别位于 windows-v8-runtime-reload-transaction/1788878929526-48788、windows-v8-commonjs-script-instance-lifecycle/1788878961276-46596、windows-v8-runtime-long-session/1788879007736-10916、windows-v8-runtime-stability/1788879039945-30372、windows-v8-runtime-soak/1788879045602-24296。这些是当前 compact 的短程回归，不冒充 speed 的完整长期会话或正式 30 分钟商业门。

**失败与重放保留：** 1788876823476-speed-profile-windows-stage-46940 先因旧测试预期缺少 bindingProfile 字段失败，补齐精确预期后未修改 Runtime。随后 1788877246504-speed-profile-windows-stage-29600 在 StringName 诊断的 load_bundle_manifest 处遇到 mem/mem_new 为空及 CowData<char32_t> 分配失败；失败 run 为 v8-fast-api-dispatch-runs/36112-1788877619670，不能删除或解释为已通过。失败后只读取得系统 committedBytes=48,576,552,960、commitLimitBytes=51,405,320,192；它不是失败瞬间采样，不能据此确定根因。同一 f134 DLL、输入和迭代数原样非计时重放退出码 0，七次资源快照的最小提交余量为 3,446,685,696 bytes，记录在 1788878347237-speed-profile-string-name-memory-31548。未改代码或缩减用例，随后完整阶段通过；该一次性分配失败的因果仍未验证，不宣称永久消除。

**该批结束时未闭合：** 当前增量的独立重建、正式 30 分钟长会话、人工交付和正式性能仍未闭合。同版本性能比较资格不由上述机器检查代替。当时 speed 尚无 canonical 接线，后续接线见第二十六节；其正式性能结果仍为空，不能把定向诊断混作正式性能证据。

原两份 DLL/provenance 与生成签名文件备份在 .generated-checks/windows-v8-speed-profile-before-20260908/。最终逐项复核 110 个冻结输入，changed=[]；边界凭证为 .generated-checks/windows-v8-speed-profile-validation/boundary.json。本批未调用任何冻结平台的生成、同步、构建或验收入口。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 仍为 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，未提交成果保留。旧正式报告 SHA 仍为 936f15297c544fd8ceb1529af1de20579f96e1bd5a456b62c33898f3e7792dea，未重跑、补样或更改闭合标志。

## 二十六、2026-09-09 speed 正式接线与同版本资格门

本批按目标架构第十六节修改验收工具，不修改 Runtime／Host／生成器，不重建四份 DLL，不升级 V8，不执行正式 benchmark，也不启动任何冻结平台。原正确性证据仍绑定第二十五节的相同 DLL／源码；新增工具能力不作为新的性能结果。

**实测（源码接线）：** 原 canonical 的 runtimeDll 参数只在入口 captureRuntime 使用，未传入真正的 runJsBradgeBenchmark；本批把选定 Runtime 的 realPath、bindingProfile 和 expectedTestProbes=false 贯穿 canonical → runner → 项目暂存／来源检查。默认 compact 保持，speed 通过同一入口的 --binding-profile=speed 选择；源／暂存／进程证据 SHA 必须一致，模式错误与探针版在采样前拒绝。每批仍为原五对进程，没有增加次数、轮次、配比或统计参数。

新准入入口复用原四产物检查和共同宿主新鲜度检查，随后读取与 provenance SHA 一致的 V8 版本头。它只写 admission 报告，不调用 sampling orchestrator。版本缺失／头文件不符属于输入失败；构建版本不一致返回 2。正式入口重复执行该资格门；将来真的运行后还逐进程核对实际 V8 标签，新报告保存 profile、实际 Runtime SHA 和版本对，资格不符不会删除不利样本，但阻止性能闭合。

**实测（两种当前产物的非计时准入）：**

| 模式 | 选定 release SHA 前缀 | 产物来源 | 预采样版本资格 | 退出码 |
| --- | --- | --- | --- | --- |
| compact | e1bd9ca7 | artifactsValid=true | preSamplingVersionQualified=false | 2 |
| speed | ce03a7a6 | artifactsValid=true | preSamplingVersionQualified=false | 2 |

两项均明确记录 JsBradge 13.6.233.17、GodotJS 12.4.254.21，blocker 为 comparison:v8-build-version-mismatch；timingStarted=false、正式进程数为 0、rawSampleCount=0。这里的来源检查通过不等于正式采样已经获准，也不等于版本差异导致旧性能差距。

- compact 报告：windows-v8-canonical-commercial/admission/1788916420824-49136.json，SHA-256 为 8175987352dd570d042a78b5a571462f2828a08f28add789856260c63994a78d；调用日志 windows-v8-call-storage-validation/1788916370331-canonical-compact-profile-admission-56992。
- speed 报告：windows-v8-canonical-commercial/admission/1788916420845-55604.json，SHA-256 为 f71618d9755665530a67f78f30c9a05df110c9a643d2d24b6aced41fb9135987；调用日志 1788916384955-canonical-speed-profile-admission-59684。
- Runtime 版本头 SHA 为 7a945b923eec649417fc366a50b1439af006869ca764f37d1d07be15eed47802，共同宿主内 GodotJS 版本头 SHA 为 351125bc04b07c186f6b8e31212659dbb3db933efb586602440d2da0c21edc8d，均与构建记录一致。

**实测（fixture 与历史复核）：** windows-v8-canonical-profile-admission-regression 使用模拟执行器和假 DLL，通过实际文件暂存函数核对选中 SHA；覆盖默认／speed、显式 DLL override 传递、探针／模式混淆拒绝、版本头 SHA 不符、版本不一致在 orchestrator 前拒绝、实际 V8 标签不符以及旧无标签记录不得冒认为 speed。fixture 未启动实际 Godot／benchmark。canonical 报告回归覆盖新资格门、混合模式拒绝、实际版本偏差阻止闭合及历史无标签行为；现有入口、活动路线、Host 构建／阶段、预算 contract、中文可读性检查通过。

旧 windows-v8-canonical-mechanisms-20260908T085220Z-15476 的 canonical 输入由当前报告器按原 generatedAt 只读重建，与保存报告逐字段相同；未写回、改样本或改变旧闭合标志。旧无标签数据只按历史规则复核，不追认为 compact。未宣称本轮执行了整个 benchmark-core 大型 fixture 或新的完整 Godot 动态阶段。

本轮还遇到 Git 初始化和小 Node 堆的提交失败；只读系统快照为 committedBytes=50,420,142,080、commitLimitBytes=51,405,320,192，余量 985,178,112 bytes，而物理可用仍约 9.89 GB。未关闭用户程序或更改系统配置。Node 工具使用 256 MB 堆上限，文件暂存 fixture 去掉了与本项无关的完整 SDK 打包负担后通过；限制的是测试工具，不是 Runtime 或 benchmark 参数。

**该批结束时的结论与下一步：** speed 的产物选择与资格拒绝已经实际接通；当时的阻断是同版本比较条件，以及原有的其他发布门。后续依赖对齐见第二十七节；不以版本升级宣称性能优化，不改变既定预算或固定源码参照，不在资格不满足时消耗新一次正式采样。

**实测（最终边界）：** 对照第二十五节封存记录，四份 DLL SHA 完全相同；110 个冻结输入 changed=[]，main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 仍为 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，GodotJS 源码工作树干净。最新正式 run 仍为 20260908T085220Z-15476，报告 SHA 仍为 936f15297c544fd8ceb1529af1de20579f96e1bd5a456b62c33898f3e7792dea。边界凭证为 windows-v8-canonical-commercial/admission/boundary-20260909.json；没有新正式进程或样本。

## 二十七、2026-09-09 同库共同宿主完成与非计时资格通过

本批按目标架构第十七节实施。保留当前 compact／speed 四份 DLL 和原 12.4 宿主；仅为固定 GodotJS 源码构建隔离的 Windows V8 13.6 比较宿主，并接入原准入入口。没有修改 Runtime、Engine Host 的调用或生命周期实现，没有正式计时。

### 27.1 已实现的隔离与依赖合同

**实测（源码与构建记录）：** build-common-host-shared-v8.cjs 使用 Godot 的 custom_modules 同名覆盖机制，选择 .generated-checks/godotjs-shared-v8-module/GodotJS；原始 .tools/godotjs-source 仍干净并固定于 b1d8b3f4d4688d216657364ddc53db0813444411，原 modules/GodotJS junction 与旧生成模块均保留。1,168 份 C++／头文件与固定来源字节一致，13 份嵌入脚本解压内容一致；适配限定于生成型 config.py／SCsub 和正常生成输出，未特调 GodotJS 对象调用、转换、identity、GC 或 benchmark 业务源码。

共同宿主消费与四份 Runtime provenance 完全相同的 Puerts 13.6.233.17 SDK：122 个输入文件的集合及 SHA 逐项一致，不只比较版本字符串。版本头 SHA 为 7a945b923eec649417fc366a50b1439af006869ca764f37d1d07be15eed47802，Win64 wee8.lib SHA 为 6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea。

V8 消费编译参数从实际 SCons 私有环境导出，记录真实 cl.EXE、INCLUDE 和 tokenized consumerArguments；采用 C++20、/MT、BUILDING_V8_SHARED、PLATFORM_WINDOWS，无 V8_COMPRESS_POINTERS／sandbox。仅私有翻译单元预包含原 SDK 的 v8-forward.h，修复已复现的 TypedArray 名字解析冲突；未改 V8 头或库。原非 V8 引擎环境的上游选项保留，不作为 V8 ABI 的证明。

**实测（防失真检查）：** 构建前后验证生成模块的精确文件集合，拒绝额外／缺失源码；构建、prepare-only、dry-run、check 的退出路径均核对本次调用前后的四份 DLL 及其 provenance。SDK 字节变化、同版本换库、遗漏／重复输入、模块污染、DLL／provenance 篡改，以及调用方伪造共同宿主 provenance 的负向 fixture 均被拒绝。共同宿主可复用 provenance 只绑定其真正构建依赖；本批四份候选保持不变的承诺另由固定前态 SHA 的边界凭证验证，不把未来 Runtime 代码变化误当成共同宿主必须重建。

### 27.2 实际产物与构建失败保留

**实测：** 新宿主为 .tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe，84,990,976 bytes。旧宿主 87,006,208 bytes 及旧 provenance 未改变；宿主体积差不是 Runtime 缩包或提速证据，四份 Runtime DLL 的字节仍见第二十五节。

| 新宿主记录 | SHA-256／指纹 |
| --- | --- |
| exe | b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f |
| common-host-shared-v8.provenance.json | 83306ed733b863f6e369505283483f6a563978fd5abd02e199e902b75e8e4a45 |
| inputFingerprint（1,593 项） | 08bc2dbac9d6a336ef9dd445292448de4d692afb537a4c1d4e69e9668f76cde7 |

provenance 位于 .generated-checks/windows-v8-canonical-commercial/。完整宿主构建和最终来源核验退出码均为 0；最后一次 SCons 重放显示产物 up to date，宿主 SHA 不变。日志为 windows-v8-call-storage-validation/1788930809658-shared-v8-host-build-header-fixed-33628 与 1788932194209-shared-v8-host-final-seal-32688。

**实测（失败保留）：** 先前 main.cpp 的 C1060 日志留在 windows-v8-canonical-commercial/aligned-build-failures/1788922512434-60784；本批 register_types.cpp 的 C2990 留在 windows-v8-call-storage-validation/1788930135498-shared-v8-module-compile-34436。读取头文件并用最小翻译单元复现后，仅添加上述私有预包含，46 个模块翻译单元编译通过，日志为 1788930542580-shared-v8-module-header-fixed-34764。最终编译回归使用实际导出的编译器／参数／环境，移除预包含的负向对照仍产生预期 C2990；证据在 v8-shared-dependency-compile-CLp2J2。没有关闭用户程序、更改系统内存配置或伪造 SCons 缓存。

### 27.3 新宿主上的非计时运行与准入

**实测（实际进程）：** GodotJS 的 9 项基础语义通过，覆盖普通方法、对象 identity、值属性／方法、原生信号、Ref 返回 identity／外部引用释放、容器、父销毁使子失效及 ArrayBuffer。其实际版本为 v8-13.6.233.17；当前 compact／speed 的 release/test-probes 在同一宿主的另外四个进程中均报告 v8 13.6.233.17，五个进程均退出码 0。证据在 .generated-checks/v8-shared-host-smoke-QtquJl/，versions.json 明确 timingCollected=false。旧宿主的相同基础 fixture 也通过，但其 12.4 标签按预期被版本断言拒绝，未篡改旧版本记录。

四份当前 DLL 在新宿主分别通过原有 26 项 binding-plan 语义检查，日志为 windows-v8-call-storage-validation/1788931192422-shared-v8-compact-release-plan-30116、1788931212243-shared-v8-speed-release-plan-26676、1788931221952-shared-v8-compact-probes-plan-33448、1788931230501-shared-v8-speed-probes-plan-19228。这些是新宿主上的定向调用证明，不是新一轮完整 arena、reload／长会话或整个 Windows development-stage。

新 smoke 的测试项目初次遇到用户日志目录权限、导出脚本路径和 release 日志等级问题，失败目录均保留；只修正测试项目布局与报告方式，未改参照实现。启动日志仍含沙盒根证书存储读取提示；既有 binding-plan 最小项目另有 GodotJS 全局脚本缓存提示。断言及退出码通过不表述为日志无告警，也不将未执行的完整阶段记为通过。

**实测（非计时前置资格）：** 原 npm 共同宿主 build／validate 入口现在默认选用隔离同库宿主；正式和 admission 的默认宿主一致。显式旧宿主仍使用旧 checker 并受原版本门约束，未放宽历史资格。当前两次准入结果如下，路径相对 .generated-checks/windows-v8-canonical-commercial/admission/：

| 模式 | 报告文件 | 产物／版本资格 | 退出码 | 报告 SHA-256 |
| --- | --- | --- | ---: | --- |
| compact | 1788932331031-30348.json | artifactsValid=true；preSamplingVersionQualified=true | 0 | 5443b092babaff4adcff146f2e5bf4c1f6d3ad4416f0f78c418162edd5708ac1 |
| speed | 1788932347811-31136.json | artifactsValid=true；preSamplingVersionQualified=true | 0 | f7adf83dca1d09e47b2543645452484dc753b000c68e573d4270de2705360539 |

两项均 blockers=[]、timingStarted=false、双方正式进程数 0、rawSampleCount=0。admission 的 runtimeVersionsVerified=false 按其“只查构建输入”的职责保留；上面的独立 smoke 是实际运行标签证据，不改写该字段。未来正式运行仍必须逐进程核对其自身实际标签，不借用 smoke 代替。

### 27.4 完成边界与下一步

**实测（封存边界）：** .generated-checks/windows-v8-canonical-commercial/shared-v8-boundary-20260909.json 将 12 份保留产物与此前固定 SHA 逐项比较通过，包含四份 DLL／四份 provenance、旧宿主 exe／console／provenance 和旧正式报告；110 个冻结输入未变。main、研发 HEAD、干净固定 GodotJS checkout、旧 junction 均未改变，正式 run 清单未增加。边界文件 SHA 为 dc381550d2988f13112792dca1271d691ec7d1add7c0cfb1211c0ff009f8f74c。本批只操作 Windows，未同步、构建或验收 Android、微信、抖音。

**由实测推导（该批结束时）：** 同版本条件已解除，speed release ce03a7a6 具备产物／依赖前置资格。当时的下一项是固定候选、负载和预算，另获单次授权后验收。后续该次正式启动失败见第二十八节；产物／依赖资格不等于启动环境已通过。

**未验证，不作产品结论：** 当前 compact／speed 相对 GodotJS 的耗时、当前增量的独立重建、新宿主上的完整长期验证及人工发布验收仍未闭合。没有本批正式性能结果，不能称已追平、超过或已可商业发布；旧 d23ecd7e 的失败数字和全部 false 标志原样保留，不继承到新候选。本批不是放弃普通 API 性能目标，也不以批量 API 或版本变更替代该目标。

## 二十八、2026-09-09 授权 speed 正式尝试：启动失败，零性能样本

### 28.1 本次实际执行

**实测：** 用户授权当前 speed ce03a7a6 与同库宿主 b5175a04 执行一批五对进程。重新运行非计时准入，退出码 0，artifactsValid=true、preSamplingVersionQualified=true、blockers=[]；报告为 .generated-checks/windows-v8-canonical-commercial/admission/1788940758828-36584.json，SHA 为 921d51b41922576beeb845849a5e7f49d75fbb37df94f3964f5215347a219c31。

唯一正式 run 为 windows-v8-canonical-mechanisms-20260909T075956Z-33584。GodotJS slot 1 根进程在 raw publication 前以 3221225477（0xC0000005）退出，Job supervisor 返回 253，正式入口退出码 1。日志记录无法打开 user://logs/godot2026-09-09T16.00.19.log，位置为 DirAccess::copy；JsBradge 及后续 slot 未执行。没有 sample、raw sample、进程 provenance、core comparison 或 canonical input/report。lineage 均为 null 是未完成证据发布，不能据此写成“GodotJS 根进程没有启动”。

以下路径相对 .generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260909T075956Z-33584/：

| 证据 | SHA-256 |
| --- | --- |
| failure-manifest.json | c7e3a1e7ed939f830567a87ea375b12c9d50fee39f9b212a2c9e0c90846f9b64 |
| slot-1/godotjs/sample.json.log | e26cc600ec5037733706dc7990cc9175de17295b001eb49f17f48988e73ab02b |
| orchestration-processes.json | 403372aba454820587f6b8f6f3411f69dc0abf2900c5aea81d76d3a9bd47f222 |

正式命令／完整输出／退出记录在 windows-v8-call-storage-validation/1788940796465-authorized-speed-canonical-once-32944/，前置准入日志在 1788940696246-authorized-speed-canonical-admission-26608/。本次授权已消耗，未重试或补样，没有第二批正式进程。

### 28.2 启动目录诊断

**实测（源码／环境）：** 正式 GodotJS runner 的 buildGodotJsRunnerCommand 继承 process.env，没有独立 APPDATA；JsBradge runner 同样继承用户目录。当前 APPDATA 为 C:/Users/Administrator/AppData/Roaming，处于当前沙盒可写范围之外。Godot Windows 的 get_data_path 来自 APPDATA，OS::get_user_data_dir 再拼接 Godot/app_userdata/应用名；正式项目由此指向用户目录中的 JsBradge GodotJS Benchmark Core。此前通过的共享宿主 smoke 显式设置工作树内 APPDATA，两者启动环境不一致；admission 只检查产物／版本，没有验证这一启动条件。

**实测（引擎源码）：** main.cpp 在进入场景前创建 RotatedFileLogger；core/io/logger.cpp:166–167 在 FileAccess::open(..., WRITE) 后没有空值判断，直接调用 detach_from_objectdb。日志无法创建时存在空对象解引用链；本轮未修改该引擎源码。

**实测（非计时对照）：** .generated-checks/v8-native-cost-tools/run-startup-userdata-probe.cjs 使用同一个 b5175a04 宿主、同一个仅报告路径并写测试文件的启动脚本，只改变 APPDATA。工作树内“根路径为普通文件”的不可用目录对照复现 0xC0000005，脚本未运行；可写目录对照退出码 0，writeSucceeded=true。两次均不加载 benchmark 或 JsBradge DLL，timingCollected=false。正向日志仍有根证书存储提示，不称日志无告警。证据位于 .generated-checks/v8-startup-userdata-probe-vYaAov/，evidence.json SHA 为 8364ea0f5cac03a04411e476d5de94c092ee44fb38aba66cf591dc8319c1f958。

**由实测推导：** 本次首先阻断在正式 runner 的启动目录隔离／预检缺口，日志与已复现的引擎启动崩溃机制一致；没有证明 speed 性能不达标。负向对照模拟不可用路径，不冒称已取得本次崩溃栈；最小可写目录对照通过也不等于正式 runner 已修复或五对工作负载已通过。

### 28.3 边界与下一步

**实测：** 本轮前后 125 项产物／冻结输入一致，其中冻结输入 110 项；129 项 Runtime 源码与 benchmark 工具一致。凭证为 .generated-checks/windows-v8-call-storage-validation/canonical-speed-20260909-boundary.json 及其 .after.json、canonical-speed-20260909-source-seal.json 及其 .after.json。main、研发 HEAD、固定干净 GodotJS checkout、原 junction、旧宿主和旧正式报告未变，正式 run 清单只增加本次失败 run。未改 Runtime 或验收工具，未构建、同步或验收冻结平台。

下一步先修复双方正式 runner 共用的工作树内、按 run/slot/engine 隔离的用户数据目录，并在正式进程启动前，以相同宿主／启动环境做不加载 benchmark 的目录可写与启动预检。保留默认日志行为、原负载及统计，不通过关闭日志、扩大沙盒权限或再次正式计时定位此问题。先非计时验证工具修复，之后正式采样仍须新的单次明确授权；本轮没有实施该工具修复。

**未验证，不作结论：** 当前 speed 相对 GodotJS 的性能仍为空；最近完整样本仍是第二十三节的旧 d23ecd7e run，旧结果不继承。当前增量独立重建、长期会话及人工发布等原商业门保持未闭合。

## 二十九、启动工具修复与非计时验证（2026-09-09）

### 29.1 已实现的修复

**实测（源码）：** 双方正式 runner 共用 startup-environment.cjs，将 APPDATA／LOCALAPPDATA 强制置于工作树 .generated-checks/windows-v8-userdata/。目录身份来自完整输出路径和 engine，区分 run／slot／双方；清除大小写别名，保留父进程环境。可写目录与项目不可变输入目录分离，不修改个人 AppData、权限或默认日志行为。创建目录后拒绝普通文件占位、junction／symlink／真实路径跳转；启动前还检查已有活动日志、轮转文件及启动探针文件，拒绝硬链接与其他非普通文件。

**实测（源码）：** 独立 admission 与正式 canonical 入口均接入 startup-preflight.cjs。版本条件满足后，使用已准入的共同宿主，按五对计划目录逐一运行最小 GDScript；不加载 benchmark、JS bundle 或 JsBradge DLL。每次验证 user:// 实际路径、写入、默认日志、PID、退出码和成功标记。任一失败停止在正式 orchestrator 之前，保存命令、目录映射、stdout／stderr、退出信息及可取得的 Godot 日志快照；目录创建失败也标为 startup-preflight，不能伪报已经计时。预检只产生独立启动证据，不预创建正式 run，不提供跳过预检或补样参数。

**由实测推导（范围）：** 这修复了第二十八节已定位的启动目录缺口，不删除或改变 Runtime 热路径步骤。运行包增量为 0 字节，Amdahl 提速不适用；只增加 Windows 测试工具的启动前检查。Android、微信、抖音不执行该 Windows 预检，也未构建／同步／验收。

### 29.2 实际验证

**实测：** 两项新增回归先在旧实现上失败，再通过修复；独立只读审查提出的失败日志封存与写入叶子链接问题也分别补充负向回归后通过。环境回归覆盖双方目录、大小写别名、父环境保持、目录及链接拒绝；预检回归覆盖失败立即停止、退出／标记／PID／路径不符、宿主 SHA 不符、失败证据保存、链接目标不改且不启动进程。profile 接线回归确认启动失败不调用正式 orchestrator。两项新增回归已加入默认 Windows 阶段，但本轮没有重跑整套 Runtime 阶段或构建 DLL。

**实测：** benchmark core 完整工具回归、canonical 共同宿主接线／profile 回归和报告回归通过。真实共同宿主 b5175a04 的 compact／speed 非计时 admission 初验各十个最小进程通过；审查补强后最终检查又各十个全部退出码 0。合计四十个启动进程，均无正式采样、无原始耗时；只把最后二十个作为最终启动证据。最终 artifactsValid、preSamplingVersionQualified、startupPreflightQualified 均为 true，blockers=[]，runtimeLoaded=false；这里的启动通过不证明 Runtime 负载或性能通过。

最终证据路径相对 .generated-checks/windows-v8-canonical-commercial/：

| 模式 | admission | 启动 receipt | receipt SHA-256 |
| --- | --- | --- | --- |
| speed | admission/1788944665338-34880.json | startup-preflight/check-IHyOGJ/receipt.json | 8b5ea2970b80910db75016b49d2d4e0cc9c5cf2a846d95e5660f3f176cb23760 |
| compact | admission/1788944686560-27556.json | startup-preflight/check-bp7kIj/receipt.json | 2dfff38b1ebea3e1348b2059f186d86157232bda40ea390705eb310688ed8d69 |

完整命令和输出分别在 windows-v8-call-storage-validation/1788944641461-startup-final-speed-admission-31264/ 与 1788944665443-startup-final-compact-admission-35988/。各 receipt 保留十个 PID、退出码、目录映射、成功报告和 Godot 日志快照及 SHA。日志中的非致命根证书提示仍保留，不宣称无告警。

最终九项工具／文档回归的完整退出记录位于 .generated-checks/windows-v8-call-storage-validation/1788945054465-startup-final-tool-regressions-25088/，整体退出码 0；另行运行的 benchmark core 完整回归也退出码 0。独立只读审查最终无未解决项，仅认可启动工具修复，不代表 Runtime 性能或发布通过。

### 29.3 边界与下一步

**实测：** 125 项已封存产物／冻结输入仍一致（包含 110 项冻结输入、四份 Runtime DLL、共同宿主及旧正式报告），main 与研发 HEAD 保持原值。正式 run 清单仍为十一项，未增加正式尝试，第二十八节失败证据未改。本轮只改启动工具、回归接线和文档，未改 Runtime、Engine Host、负载、统计或预算；旧脏成果保留。

机器复核凭证为 .generated-checks/windows-v8-startup-tool-fix/audit-1788945141590-37796.json，SHA-256 为 8a1d7d0e89adcafb233eb6d6e94c0e7d8cf5282c8e0cc1ec36a567aa0d240cb6。它还复核最终二十份启动报告／日志、当前预检工具 SHA、固定 GodotJS 干净 checkout 与原 junction；将双方 runner 仅本轮目录／日志接线在内存中还原后，整体 SHA 与修复前封存值完全一致，证明其他内容（含负载）未改。该内存核验不写回源文件。

下一步是对已经生成的 speed release 候选执行一次正式性能验收，不再为启动问题更换 Runtime 架构。本轮“继续修复”仅授权工具修复与非计时验证；正式入口仍需新的单次明确授权，固定五对进程，失败不重试、不补样。

**未验证，不作产品结论：** 当前 speed 与 GodotJS 的正式性能差距仍无新结果；不会把启动通过写成性能追平，也不会继承旧 d23ecd7e 成绩。Windows 性能与完整商业冻结仍未闭合。

## 三十、启动修复后单次正式尝试与控制器内存失败（2026-09-09）

### 30.1 本次执行结果

**实测：** 用户明确授权一次正式性能测试后，只执行了一次 speed 正式入口，runId 为 windows-v8-canonical-mechanisms-20260909T092312Z-36584。所用候选仍为 ce03a7a6 speed release，共同宿主仍为 b5175a04，未修改 Runtime 或重新构建。独立 admission/1788945758487-33728.json 的三项资格均为 true；正式入口自己的十个启动预检也全部通过，receipt 为 startup-preflight/check-4tNTVt/receipt.json，SHA-256 为 bdfc193a37e4974a0fcb24fa092d86399d018998cf23609a65537c0ed6ef4d81（路径相对 .generated-checks/windows-v8-canonical-commercial/）。

**实测：** GodotJS slot 1、PID 37084 退出码 0，发布 raw／sample／log／provenance，25 个场景共 500 个原始耗时值；单进程 provenance 再验证通过。随后 Node.js 控制器 PID 30208 在 JsBradge 工程准备过程中因 fatal heap OOM 退出 134；JsBradge 没有发布样本，slot 2–5 未执行。不存在完整对比报告或 canonical 报告，不能给出 speed 与 GodotJS 的性能差距。本次授权已消耗，未重试、续跑或补样。

路径相对本 run 目录：

| 已保留证据 | SHA-256 |
| --- | --- |
| slot-1/godotjs/sample.json | f9357124cd8f0192572a5e62d44acd11f5f6c88b7924ccdcc1ca71eb228d6204 |
| slot-1/godotjs/sample.json.raw.json | 55fde26ef35d3c427c717b4cb4342858d628e95f9c79620a74ddbafa1cf7a8e7 |
| slot-1/godotjs/sample.json.log | 012c19eff9a306ec508c4ba56060422dca9d52ed311df40ba67f73b51c2fb433 |
| slot-1/godotjs/sample.json.provenance.json | 5572547672b4d1f7e9be4a8e06d47f47d8049f6124477b63cbab4043b17ad622 |
| orchestration-processes.json | b248b9df839f7fad106aee3cdce0a0427c68578d0dd6c347f470390292b43187 |

外层完整命令／错误／退出记录在 .generated-checks/windows-v8-call-storage-validation/1788945838576-authorized-speed-formal-once-after-startup-fix-35416/；output.log SHA 为 e095000a52826f36e36b07a7d3c855c7e2915ef82f6e200f9498516a18b74b7c，result.json SHA 为 f1181c075319e282b82c7deba52a2e0c544d0174bcc232b008d5b1d87f9a5203。fatal OOM 没有执行 JS catch/finally，正式 runner 没有写 failure-manifest.json；本 run 新增 controller-failure-evidence.json 明确标注为助手在进程退出后的外部证据记录，不冒充 runner 自动生成的 manifest。

### 30.2 已定位的配置问题与非计时验证

**实测（配置／日志）：** 本次由助手在 shell 中显式设置 NODE_OPTIONS=--max-old-space-size=256，并错误地把该低堆配置沿用到完整正式控制器。GC 日志最终在约 254 MiB 存活堆附近报告 Reached heap limit；报错来自 Node.js，不是 JsBradge Runtime DLL。启动前观测可用物理内存约 9.69 GB、提交余量约 6.23 GB；不能把人为 256 MiB 堆上限错误归为用户没有关闭程序。

**由实测推导（调用链定位）：** 当前调用顺序为 createJsBradgeBenchmarkProject → writeBenchmarkSampleBundle → buildMiniGameJsResources → SDK 模块发现／TypeScript 转译，再准备正式进程。遗留 sample 目录只有 entry.js 与 package.json，没有生成 SDK 模块或最终 staging manifest；结合该顺序，失败在 bundle 准备返回之前，JsBradge 尚未进入正式运行。没有取得具体 JavaScript 分配调用栈，不把某个 TypeScript 函数或某个 API 武断认定为泄漏点。上述共享构建函数名称含 MiniGame，但本次输出只在 Windows 临时测试目录，不是冻结平台的构建或同步。

**实测（一次非计时诊断）：** 随后只运行实际 JsBradge 工程／bundle／输入证据准备函数，没有调用正式 runner 或启动 Godot；NODE_OPTIONS=--max-old-space-size=1024 时退出码 0，18 个资源生成完成（含 godot.full.generated.js），prepareBenchmarkRunEvidence 返回成功。进程最大 RSS 为 1,094,968 KiB（约 1.04 GiB），这是 Node 准备工具的内存，不是游戏内 Runtime 内存。诊断产生零 Godot 进程、零性能样本；也不证明完整五对正式测试已通过。

诊断入口为 .generated-checks/v8-native-cost-tools/check-windows-benchmark-preparation.cjs；报告为 .generated-checks/windows-v8-controller-preparation/check-QABieh/preparation.json，SHA-256 为 ee12bbfce694b42c0439db141e97b50a8f5ff04e5c37b79bf95fd2e6fc6124fc。完整日志／退出记录在 windows-v8-call-storage-validation/1788946261701-controller-preparation-only-1024-30932/。该诊断不修改正式入口，也没有恢复已消耗的授权。

### 30.3 边界与下一步

**实测：** 125 项受保护文件（含 110 项冻结输入）与 132 项 Runtime 源码／正式测试工具前后一致；main、研发 HEAD、GodotJS 固定 checkout 与原 junction 保持不变，正式 run 清单只增加本次失败尝试（现十二项）。封存依据为 windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260909T092312Z-36584-boundary.json、同名 .after.json，以及 -source-seal.json 与其 .after.json。本轮未修改 Runtime、Host、正式测试工具、工作负载或性能预算；新增的只是证据、非计时准备诊断和文档。

下一步应使用已验证的控制器内存配置，并先验证完整 bundle／证据准备链，不能再用最小 Godot 启动检查代替这一步。若再执行正式测试，仍需新的单次明确授权，不拼接本次 GodotJS 样本，不重试本 run。此次控制器配置失败不构成改动 Runtime 架构的证据。

**未验证，不作产品结论：** 当前 speed 的五对正式性能验收没有完成；最近完整 run 仍是第二十三节的旧 d23ecd7e，旧成绩不继承，性能与商业冻结保持未闭合。

## 三十一、1024 MiB 控制器下的 speed 正式结果：完成采样，性能仍未整体达标（2026-09-09）

### 31.1 唯一一次正式运行与前置检查

**实测：** 用户“继续授权”后，仅启动一次正式入口，runId 为 windows-v8-canonical-mechanisms-20260909T095704Z-27496。显式采用 NODE_OPTIONS=--max-old-space-size=1024，控制器命令本身也带同一参数；固定 speed、五对独立进程、原轮次／负载／预算。没有重试、续跑、补样或拼接第三十节的 GodotJS 样本。

正式前，实际工程／完整 SDK bundle／输入证据准备链退出码 0，18 个资源齐全，最大 RSS 1,093,100 KiB；报告为 .generated-checks/windows-v8-controller-preparation/check-j9ljhT/preparation.json，未启动 Godot、未计时。随后独立 speed admission/1788947755610-37416.json 的产物、版本、启动三项资格全部通过，blockers=[]。正式入口又针对本 run 的目录执行十个最小启动预检，receipt 为 startup-preflight/check-6dzpNP/receipt.json，SHA 为 046c633a148faa6b68672bb98b518aa2fec49b51b25884bb7fd7d7237b03401c；这些不是正式性能样本。

**实测：** 五个 GodotJS 正式 PID 为 30496、37668、35052、3664、35944；对应 JsBradge PID 为 28688、13708、33140、31008、38888。计划顺序仍为 G→J、J→G、G→J、J→G、G→J，十个进程与最终入口均退出码 0。五次 JsBradge 运行内校验通过，Host resolve/call reject 均为 0。系统根证书存储读取提示保留在日志中，不表述为日志无告警。

完整命令／输出／退出记录位于 .generated-checks/windows-v8-call-storage-validation/1788948046503-authorized-1024-speed-formal-once-34652/。本次授权已消耗，后续正式测试仍需新的单次明确授权。

### 31.2 测量身份与复核证据

**实测：** 测量的是 speed release ce03a7a6dc196cd6cf24e94a51c41b1a2cf6ac81d47ebad2f2013a633a900059（65,809,920 bytes），不是 probes 或 compact。共同宿主为 b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f。两边构建版本与全部实际进程标签均为 V8 13.6.233.17，comparisonQualification.passed=true；Runtime source fingerprint 仍为 92125e73fb10775a6f510d5241e435dbed1873ebff9fcf542497a402c1bcbb07。所有进程记录同一脏补丁 SHA：7caf9d9b29ad025636c183ea6095254f290464fdf88ff8f33a053341147827c0。

以下前三项位于 .generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260909T095704Z-27496/：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | 8709ec1cf4d402fff26da905a2d1d0e3fe2ba48e9fbec21f23a9c2e06b139435 |
| canonical-mechanism-report.json | 1d4c5a48be55e47f39d2ce38eb33adabbc071c37b12fed6c70edd7ad2f8d7a2b |
| godotjs-core-comparison.json | 7847dd50f9af6e9cb0692ee31a40f778e39ed1787e2c10701d501b430c7292a5 |
| 独立 audit（下述路径） | 29825fe1b82e2ab0246eec0c442daec0a46ea4dc3f38345da5f852b470093665 |

**实测（只读复算）：** 十个进程共 40 份 sample/raw/log/provenance 文件的 SHA 与大小一致；25 个场景 × 20 轮 × 10 进程共 5,000 个原始耗时值，均值／分位／最大值可复算。canonical 输入重建报告逐字段一致；core 报告完成逐产物／provenance／进程来源重建并通过校验。audit 为 .generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260909T095704Z-27496-audit.json，最终复核日志为 1788949675954-authorized-1024-speed-evidence-audit-normalized-33728/，退出码 0。

首次新增复核脚本错误要求 raw 中序列化的均值与正式 runner 重算均值逐位相等，因浮点末位差异失败；失败日志 1788949622331-authorized-1024-speed-evidence-audit-38232/ 保留。读取 runner 的现有重算规则后，复核改为从未改动的原始轮次重算均值，再做全场景严格比较；250 个场景全部一致。只修正这份事后审计脚本，没有改原始值、正式工具或报告。

### 31.3 正式性能判定

**实测：** 下表均为 JsBradge/GodotJS 耗时比，越低越好；几何均值和 bootstrap 上界来自固定五对原始数据。“通过”指相应既定预算，不等于每项都快于 GodotJS。

| 项目 | 几何均值 | bootstrap 上界 | 对应预算 |
| --- | ---: | ---: | --- |
| method_call／普通调用机制族 | 2.543465 | 2.652080 | 失败 |
| object_identity_cache_hit（完整返回调用） | 2.258999 | 2.294808 | 原子失败 |
| object_create_free（完整事务） | 1.386494 | 1.424930 | 原子失败 |
| object_lifecycle 机制族 | 1.369882 | 1.401900 | 失败 |
| signal_callback 机制族 | 1.041260 | 1.082086 | 通过 |
| property_basic_value 机制族 | 0.966909 | 0.992083 | 通过 |
| builtin_utility 机制族 | 0.015207 | 0.015542 | 通过；JS 本地 facade，不是 native 跨界提速 |
| variant_container 机制族 | 0.862113 | 0.891509 | 通过 |
| packed_array 机制族 | 0.713075 | 0.739723 | 通过 |
| frame_mixed | 1.260154 | 1.294955 | 相对预算失败 |
| scene_churn | 1.518862 | 1.546749 | 相对预算失败 |
| data_pipeline | 1.326084 | 1.356534 | 相对预算失败 |

**实测：** 7 个机制族中 5 个通过；信号的 1.041260／1.082086 满足 1.10／1.15 预算。frame_mixed 各进程最大 p50/p95 为 0.843345／0.990883 ms，绝对 1.0／1.5 ms 预算通过，但相对预算失败。首次物化、显式 free 和父销毁分别以 1.108149／1.149778、1.166287／1.195711、1.191734／1.233724 通过各自原子门，不能代替完整生命周期机制族闭合。

**实测（报告状态）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 均为 false；longSession=null。blocker 为三个原子回退、两个机制族超预算、三个组合负载相对超预算及长会话证据缺失。采样／证据成功不等于性能验收成功。

### 31.4 完成边界与后续主线

**由实测推导：** 当前 speed 候选仍未整体追平 GodotJS，普通对象 API 的端到端成本目标没有完成。此次双方已经使用同一 V8 SDK／共同宿主，不能再把该差距解释为版本不一致。首批 native 准备特化的实现与包体通过，不足以构成高性能版本完成证明；信号、容器和绝对帧预算的通过也不能抵消普通调用及生命周期失败。

后续主线仍是普通对象调用与返回／生命周期的完整调用链，不转向 Layer 3 掩盖兼容 API 的差距；不对同一 DLL 继续采样求通过。任何后续 Runtime 工作先根据实际源码与非计时结构证据闭合成本方案，再按既有安全、包体和平台合同实施；本轮授权只执行验收，没有实施新架构或启动下一轮优化。

**未验证，不作产品结论：** 本次没有同源 compact 的正式对照，不能把相对旧 d23ecd7e 的差异全部归因于 speed；剩余步骤的独立耗时与 Amdahl 数值也未由本次汇总数据证明。当前增量独立重建、新宿主完整长期／人工发布门仍未闭合，Windows 不冻结。

**实测（保护边界）：** 136 项受保护文件（含 110 项冻结输入、四份 DLL／provenance、宿主、旧完整报告及两次失败证据）前后一致；132 项 Runtime 源码／正式工具也未变。main 与研发 HEAD 保持原值，固定 GodotJS checkout 干净，原 junction 未变；正式 run 清单仅增加本次一项，现十三项。凭证为本节 audit 引用的 -boundary.json.after.json 与 -source-seal.json.after.json。本轮没有改 Runtime／Host／正式工具／工作负载／预算，没有构建、同步或验收 Android、微信、抖音，脏工作树成果保留。

### 31.5 同一 speed DLL 的 CPU 热点诊断：定位成立，完整倍率归因尚未闭合

**实测：** 2026-09-09 对本节 ce03a7a6 speed release 与 b5175a04 共同宿主执行既有 scalar／identity／values 三项固定 ETW 诊断，三个进程均退出码 0、语义检查通过、Host reject 与 Node 查询失败为 0，三份 ETL 的 lost buffers/events 均为 0。不记录每调用时间，不运行 GodotJS 对比或 canonical，不产生正式补样。诊断目录为 .generated-checks/windows-v8-native-cost/1788953195716-33116/，汇总与保护复核为其中 diagnosis-audit.json。

**实测：** 仅将既有 speed 对象文件重链接至隔离符号目录；没有编译或覆盖被测 DLL。witness 位于 .generated-checks/v8-native-cost-symbols/1788953087984-27064/witness.json，映射 DLL 与被测 DLL 的 .text、.pdata RVA／大小／字节散列均相同。首次 dry-run 遇到沙箱账户 Git 所有权失败；保留失败日志，原账户下同一命令成功，没有修改全局 Git 配置或依赖校验逻辑。

下表分母均为各自诊断中包含普通方法入口的调用栈样本，**不是正式场景耗时分解**；各行 inclusive 可重叠，不相加。

| 诊断 | 已映射阶段 | inclusive 样本／普通调用栈样本 | 占比 |
| --- | --- | ---: | ---: |
| scalar：四种标量 Node 调用 | 调用后 Node 状态同步 | 1,880／7,699 | 24.42% |
| scalar | native kernel 整段，含准备与 Host 调用 | 1,124／7,699 | 14.60% |
| identity：getChild／getParent | 调用后 Node 状态同步 | 449／2,383 | 18.84% |
| identity | 外部 identity 查找整段 | 216／2,383 | 9.06% |
| values：Vector3／StringName 调用 | JS 参数快照与转换 | 1,566／2,209 | 70.89% |

**实测（计数与源码核对）：** 三项调用数为 32,000,000／8,000,000／1,200,000，Node 查询增量分别为调用数加 8（包含诊断外围／安全点查询）。普通 JS-owned Node 调用后的 refresh 进入 Object Host query_binding_state；Host 调用 Godot Object::get_instance_binding，后者获取 _instance_binding_mutex 并查找 binding，再重建节点状态，Runtime 随后应用 root 状态。GodotJS 普通方法回调没有这条调用后查询，但有自身对象有效性／pointer map／条件 RWLock 检查，不能描述为无安全检查。锁的存在不等于已经证明锁竞争。

**由实测推导：** 当前成本分布支持把普通调用前后处理与值转换作为整段审查对象；已实现的 speed 只特化 native 准备，不覆盖这些阶段。identity 完整返回调用的失败不能等同于 identity map 本身失败，继续发明缓存没有证据支持。

**未验证，不作结论：** 三个诊断并非正式 getChildCount 单场景，也没有 GodotJS 对应 CPU 分解；尚未逐项解释正式 2.543465 倍差距。上述占比不是可安全删除比例、Amdahl 收益承诺或修后追平预测。MAP 有 ICF alias／无内联行保证，Runtime self 未解析样本分别为 457／122／24，不能借邻近符号填补未知。对象同步不能仅凭 const 标志删掉，GC、重入、ABA 与回收合同仍须独立证明。

**实测（保护复核）：** 132 项 Runtime／正式工具来源文件与 136 项受保护产物仍与本节正式运行封存一致；正式 run 清单仍为 13 项，最新报告散列不变，main 与研发 HEAD 不变。本次仅增加诊断工具／证据和本段状态说明，未改 Runtime／Host，未构建或验收冻结平台。

## 三十二、2026-09-10 完整调用入口工作包：实施与验证记账

### 32.1 已完成源码与范围

用户批准最终架构 18.3／18.4；18.5 GC 降频未启用，本轮不是正式性能测试授权。实现先有中文设计与成本模型，再按两项源码任务和一个集中验证任务执行。

**实测（源码／编译单元检查）：** builtin 标签分类覆盖既有 23 种标签；真实 C++ 测试验证未知、大小写、Unicode、NUL、长度边界与分类本身零分配。Vector2／Vector3／Color 仍进入原结构读取。真实安全 fixture 新增标签重定义、可观察二次 getter、异常短路和顺序断言，已在本批 compact／speed 的 release／test-probes 四份 DLL 上实际执行通过，不是仅验证测试源码可解析。

**实测（生成与独立审查）：** 全部 15,678 方法仍是唯一预定路线；11,890 个 native-slot 方法映射到 723 个实际完整 callback 形态、1,119 个元数据签名。108 个默认值初始化函数新增 speed 实际存储初始化形式；默认值只在真正缺席时构造。容器事务、vararg、virtual、static、销毁、Variant call、singleton 等 3,788 个非 native-slot 方法不因本次输入临时换路。完整生成映射由独立断言核对，生成 lookup 的真实 MSVC 编译／执行与 signature／ownership 破坏测试通过；/Zs 检查通过不等于 DLL 已链接或 V8 已运行。

**由实测推导（源码数据流）：** speed 普通标量成功路径不再必经通用兼容解码、NativeValue 中转、旧 native dispatch／executor prepare 和通用返回 visitor；零 supplied 参数不构造通用辅助 frame，必要默认参数仍存在。复杂输入保留兼容快照。两种入口共用同一校验／Host ptrcall 边界，保留 getter 后 token／plan 校验、Node 后同步、Object identity map 和 Ref 返回 RAII。新增探针的定义、字段及调用点均由 test-probes 宏排除，release 不执行探针计数。删除步骤的净性能收益尚未验证。

**实测（源码门）：** 12 项定向回归全部通过；独立 Task 1 审查发现的测试盲点与工具路径 quoting 已修复并复审，Task 2 独立审查无待修项。新增标签与完整入口回归进入既有 Windows call-safety 链。新生成 .inc 纳入 Runtime source fingerprint，真实内容变更且时间戳不变时，旧 provenance 被拒绝。

### 32.2 构建与动态状态

四份旧 DLL／provenance 已逐文件备份；142 个受保护文件和 13 个既有正式 run 已封存。首次 compact 构建在编译前因沙箱账户的 Git ownership 检查退出，日志为 .generated-checks/windows-v8-call-storage-validation/1789004246037-callboundary-compact-release-build-36152/。同一原有 checkout verifier 在沙箱账户失败、项目原用户身份通过，现以原身份、原构建配方和单编译进程继续；没有修改全局 Git 配置或放宽校验。

**实测（构建产物）：** 四份 DLL 均使用既有 SDK、单编译进程完成编译／链接，退出码 0；没有新下载或升级依赖。共同 source fingerprint 为 1022dfb6ac4cf83fee6f1919bbdd6560eb945609e6956f96ba338b97ce1c48a9。下表增量相对本工作包前同一模式的 DLL，不是相对其他历史候选。

| 产物 | SHA-256 | bytes | 本批增量 bytes |
| --- | --- | ---: | ---: |
| compact release（demo 原路径） | 624f5d00a6d2565931d5a17ad1703bc03a21aa876fc111f9bf95233bf2d7a9b9 | 65,335,808 | +1,536 |
| compact test-probes | 8ef72521f9754c3530bd9c9421089b7f15c1dd5eae1672398438fd6e9ecec9c5 | 65,675,776 | +1,536 |
| speed release | a322ac1bd78f1d7f706142f20fafef2e48c6a19350373f20e0652f49c7d741fb | 69,275,136 | +3,465,216 |
| speed test-probes | 5b9457b9fbcf76a9d117ca80fed7ce5b6c77c45db40a4b22ff749429aa3fd0e7 | 69,644,288 | +3,471,872 |

两份 speed 位于 .generated-checks/native-runtime-speed/windows/release-v8-speed 与 release-v8-speed-test-probes，不覆盖 compact 默认发布目录。当前 speed release 相对同源 compact 增加 3,939,328 bytes（约 3.757 MiB）；新增生成 include 为 3,695,975 bytes，仅是源码大小，不算发版包体。两份 compact 的实际 bindings 对象文件不含完整 callback 模板符号字符串，speed 含有；结合编译宏、生成器覆盖和实际入口计数证明模式隔离，不将对象文件大小误当 DLL 函数贡献。

### 32.3 实际调用与剩余验收

**实测（非计时 V8 集成）：** 四份 DLL 均在 b5175a04 共同宿主上通过原 safety／binding-plan；各 14 项安全、28 项调用语义，failures=[]、teardownCompleted=true。speed 两份另通过 27 项 session 检查。第一轮 compact safety 中，后四项标签观察用例误用 property alias setPosition，却断言普通方法的 tag,x,y,z；实际输出 x,y,z。仅将这些用例改为已有 setPosition2／getPosition2 普通方法入口，保留原 getter／异常／值断言和属性测试，独立复审后四份 DLL 均通过；没有为修 fixture 改 Runtime 或重建 DLL。失败日志 1789005225058-callboundary-compact-release-safety-39824 保留。

**实测（test-probes 计数）：** 以下为固定 fixture 的阶段增量，不是耗时或全部 API 的动态覆盖；release 没有这些字段，不把缺失解释为零。

| 阶段 | compact 完整入口／兼容解码／Host | speed 完整入口／兼容解码／Host |
| --- | --- | --- |
| ordinary，8,192 次调用 | 0／3,072／8,192 | 8,192／2,048／8,192 |
| identity，2,048 次完整返回调用 | 0／1,024／2,048 | 2,048／0／2,048 |
| rejected，4 次非法输入 | 0／4／0 | 4／4／0 |

**由实测推导：** 当前 speed 确实使用完整 callback；固定 ordinary／identity 用例的兼容解码次数减少，且每次合法调用仍只触达一次 Host，非法输入不触达 Host。必要的复杂值解码、Node 后同步与身份校验未取消；这些计数不能推出性能倍率。

**实测（完整阶段）：** 既有 test:windows-v8-development-stage 退出码 0，完整日志为 .generated-checks/windows-v8-call-storage-validation/1789007603792-callboundary-full-windows-stage-node-cli-15608/。80 个生成文件重复生成后的内容 SHA 全部不变；包含两项新增真实 C++ 回归、原安全／binding／session、Host 属性族、arena、CommonJS ScriptInstance 生命周期、reload／rollback、长会话、stability 与 soak。默认完整阶段加载 compact release 624f5d00／probes 8ef72521，Host 为 editor 8544909a；不得称为 speed 也完成了长会话验收。

- reload transaction：5 次成功、11 次预期失败、8 次回滚，关闭后活动对象／队列归零。
- 既有长会话 fixture：3 个独立进程，各 12 次 reload、3,000 次 dispatch，最终脚本记录／payload 为 0；进程工作集／Private Bytes 的最大后段对前段中位增量分别为 14,274,560／14,086,144 bytes。每个进程最低观察时间约 5.5 秒；这是现有有界测试，不是小时级长期稳定性证明，也不是正式报告 longSession 闭合。
- soak：50,000 次 dispatch、100 个采样点，末尾内存增量 5,464 bytes。其运行指标不作为 GodotJS 相对性能或正式补样。

**实测（speed 与准入）：** speed 两份的 safety／binding／session 均通过，speed probes 的 arena 在原账户、editor 8544909a 下通过；日志 1789007415408-callboundary-speed-arena-original-user-37804。compact／speed 两种 profile 的五产物／同版 SDK／隔离启动准入均退出码 0，报告分别为 .generated-checks/windows-v8-canonical-commercial/admission/1789006895118-27208.json 与 1789007564489-38936.json。每份准入仅启动 10 次宿主检查，runtimeLoaded=false，正式进程和 raw sample 均为 0；不能拿该门当成实际 Runtime 版本标签或性能测量。

**实测（失败与环境）：** 原沙箱账户 speed arena 的语义 report.ok=true／failures=[]，但被既有 ERROR 门拒绝系统证书库诊断；同一命令切换项目原账户后通过，未改证书设置或错误门，失败现场 13280-1789007218708 保留。完整阶段首次尚未启动 npm 即因包装器不能直接 spawn npm.cmd 报 EINVAL；读取本机 npm.cmd 的实际入口后，用 node/npm-cli.js 执行同一个 npm target，没有改测试脚本。共同宿主定向日志的 global script cache／root certificate store 诊断原样保留；完整阶段唯一 ERROR 是原 stock-reject 负向用例的缺失 Host 接口，源码要求该宿主 fail closed，不是恢复 stock-gdextension 路线。

### 32.4 成本、封存与未完成门

**实测（对象文件成本）：** 对本批前已记录的每模式 53 个对象路径逐份核对，compact release／probes 合计分别为 285,253,969／290,087,529 bytes（增 85,841／89,616）；speed release／probes 为 305,234,701／310,203,377 bytes（增 13,173,899／13,181,216）。这是原始对象文件大小，不是 DLL 内每个函数的贡献。编译资源只保留开始／过程时点观测，未形成完整构建峰值证据；不得以某次 cl 的 peak-so-far 冒充全程峰值。

**实测（证据审计）：** [本批 candidate-audit](../../.superpowers/sdd/jsbradge-windows-v8-call-boundary-implementation-2026-09-10/candidate-audit.json) 的 SHA-256 为 393808effb740d5625ce7e9d9726f47c78c0f3c9e4971f674a8dd76e9f643397。四份 DLL／provenance、106 项当前来源、12 份实际 safety／binding／session 报告和探针阶段计数逐项核对通过；包含完整阶段退出记录、两模式 arena、两份准入及 compact 稳定性证据的散列。142 项受保护条目仅有授权替换的四份 DLL／四份 provenance 改变，其余保持；包括既有封存的 110 项冻结输入，未把此清单核对冒充冻结目录的全量新增文件审计。正式 run 清单仍为 13 项；main、研发 HEAD 与固定 GodotJS 干净 checkout 保持原值。四份旧产物已逐文件保留可恢复备份，未执行整树覆盖或 Git 破坏操作。

**实测（独立审查）：** 三项分项审查及[工作包最终审查](../../.superpowers/sdd/jsbradge-windows-v8-call-boundary-implementation-2026-09-10/final-review.md)均认可本批候选交付，没有未解决的新增 Critical／Important。整体审查独立核对完整 callback／默认值／所有权数据流、全量生成对应关系及现存产物证据；不是仅采用实现者自述。非阻断的环境日志、启动失败证据与测试对象文件输出位置问题保留在实施台账，未以再次修改 Runtime 扩大本包。

**未验证，不作产品结论：** 18.8 Ref 发布协议安全资格、新输入独立 clean rebuild、speed 独立长会话及当前候选正式性能／完整发布门仍未闭合。本包没有启用 GC 降频，也没有改变身份、Host ABI 或 Node 后同步；第三十一节 ce03a7a6 的数字不能继承给本批 DLL。追平目标保持活动，不进入冻结平台，不以 batch／builtin 代偿普通调用目标。

## 三十三、完整 callback 候选的单次正式结果：部分改善，仍未追平（2026-09-10）

### 33.1 执行与测量身份

**实测：** 用户授权“一次正式性能测试”并再次确认启动，两条回复只计一次授权。本次唯一 runId 为 windows-v8-canonical-mechanisms-20260910T035530Z-17676；固定 speed、五对独立进程、原 25 场景／20 轮样本及全部既定预算，没有重试、续跑、补样或拼接历史数据。正式入口和十个正式进程均退出码 0；这只表示采样与证据流程完成，不等于性能通过。

**实测（前置条件）：** 显式采用 NODE_OPTIONS=--max-old-space-size=1024，控制器命令也带同一参数。既有完整 bundle／输入证据准备诊断只替换预期 DLL 身份后执行，18 个资源包含 godot.full.generated.js，最大 RSS 为 1,098,176 KiB，零 Godot 进程、零耗时样本；报告为 .generated-checks/windows-v8-controller-preparation/check-OoSgxV/preparation.json。独立 speed admission/1789012583522-14916.json 的产物、构建版本、启动资格均为 true；正式入口自己的十个最小启动预检也通过，receipt 为 startup-preflight/check-Kogzp8/receipt.json，SHA 为 32d6684e3acab47103b60965b04742247e637a868a139460a0771ba63371fa81（上述 admission／startup 路径相对 .generated-checks/windows-v8-canonical-commercial/）。

**实测（精确产物）：** 测量的是第三十二节 speed release a322ac1bd78f1d7f706142f20fafef2e48c6a19350373f20e0652f49c7d741fb，69,275,136 bytes；source fingerprint 为 1022dfb6ac4cf83fee6f1919bbdd6560eb945609e6956f96ba338b97ce1c48a9。共同宿主为 b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f。两边 Godot 4.6.2、构建 SDK 与全部实际进程的 V8 13.6.233.17 标签一致，comparisonQualification.passed=true。不是旧 ce03a7a6、compact 或 test-probes 的成绩。

| slot | 实际顺序 | GodotJS PID | JsBradge PID |
| --- | --- | ---: | ---: |
| 1 | GodotJS → JsBradge | 23088 | 19632 |
| 2 | JsBradge → GodotJS | 16608 | 9000 |
| 3 | GodotJS → JsBradge | 19692 | 36012 |
| 4 | JsBradge → GodotJS | 11512 | 30716 |
| 5 | GodotJS → JsBradge | 35428 | 3628 |

十个进程均记录同一脏补丁 SHA：3e281dd728e391e8b4b2a66e09155448506c89c4e91ef48179be31a8e14ad705，进程前后工作树身份一致。完整命令／输出／退出记录为 .generated-checks/windows-v8-call-storage-validation/1789012583644-authorized-a322-formal-once-20232/。

### 33.2 原始证据复核

**实测（复算与重建）：** 十个进程的 40 份 sample／raw／log／provenance 文件 SHA 和大小一致，25 场景 × 20 轮 × 10 进程共 5,000 个原始值的均值、分位、最大值全部可复算。canonical 输入重建与发布报告逐字段一致，core 逐产物／provenance／进程来源重建通过；实际进程顺序和互不重叠的执行时间核对通过。五个 JsBradge 进程的 Host resolve/call reject 全为 0。复核只读取已完成数据，不启动 Godot，不产生补样。

以下前三项位于本 run 目录 .generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260910T035530Z-17676/：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | f95fde888bff230be1bbb344246ab3b1ed21ef2756dd0049991e55f8988fe51e |
| canonical-mechanism-report.json | d111e11480381f98a1bfe2e1cbde32b0c68f4077beb7e6a6fbe7c53f94cb5cbd |
| godotjs-core-comparison.json | 677bf89b17cfc7a1d37d58b60d6214869586cb31881a8c940178c7a185bdbc96 |
| 事后复算 audit | 3315e3019056ed10ea1cd774785c8ddd785e25b14245b3448b3cc1b404ec200b |

audit 位于 .generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260910T035530Z-17676-audit.json，复核日志／退出记录为同目录下 1789014209135-authorized-a322-postrun-audit-36700/，退出码 0。事后脚本没有预设“所有闭合标志必须为 false”，各门的实际结果来自未修改的正式报告生成器。

### 33.3 正式性能判定

**实测：** 以下均为 JsBradge/GodotJS 耗时比，越低越好；上界按原 bootstrap 规则生成。“通过”只表示对应的原有预算通过，不代表全部项目快于 GodotJS。

| 项目 | 几何均值 | bootstrap 上界 | 对应预算 |
| --- | ---: | ---: | --- |
| method_call／普通调用机制族 | 2.088089 | 2.153035 | 失败 |
| object_identity_cache_hit（完整返回调用） | 1.998342 | 2.022052 | 原子失败 |
| object_create_free（完整事务） | 1.564124 | 1.626547 | 原子失败 |
| object_lifecycle 机制族 | 1.412996 | 1.451610 | 失败 |
| signal_callback 机制族 | 1.083393 | 1.107485 | 通过 |
| property_basic_value 机制族 | 0.949832 | 0.969548 | 通过 |
| builtin_utility 机制族 | 0.014954 | 0.015268 | 通过；JS 本地 facade，不是 native 跨界提速 |
| variant_container 机制族 | 0.864934 | 0.888473 | 通过 |
| packed_array 机制族 | 0.679087 | 0.704004 | 通过 |
| frame_mixed | 1.136732 | 1.170168 | 相对预算失败 |
| scene_churn | 1.675360 | 1.715381 | 相对预算失败 |
| data_pipeline | 1.332595 | 1.377958 | 相对预算失败 |

**实测：** 7 个机制族中仍为 5 个通过，普通调用与生命周期机制族失败；三个组合负载均未通过相对预算。frame_mixed 各进程最大 p50/p95 为 0.765322／0.856888 ms，通过绝对 1.0／1.5 ms 预算。首次物化 1.118563／1.166745、显式 free 1.231971／1.347371 通过各自原子门；父销毁 1.307686／1.347444 因几何均值超过 1.25 而失败，不能只拿上界未超 1.35 宣称通过。

**实测（报告状态）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 均为 false；longSession=null。blocker 为四个原子超预算、两个机制族超预算、三个组合负载相对超预算及长会话证据缺失。

**由实测推导（跨 run 描述，不作组件归因）：** 与第三十一节旧 ce03a7a6 的各自正式结果相比，普通调用耗时比从 2.543465 降到 2.088089，identity 完整调用从 2.258999 降到 1.998342，混合帧从 1.260154 降到 1.136732；创建销毁从 1.386494 升到 1.564124，场景周转从 1.518862 升到 1.675360。存在改善也存在回退，不能把这批候选称为全面提速。生命周期 family、信号与数据管线的跨 run 点估计变化在约 5% 内，不单凭这些变化推翻或确认架构。

### 33.4 结论与保护边界

**由实测推导：** 当前候选普通调用和既有对象返回仍约需 GodotJS 两倍耗时，完整 callback 工作包没有实现“追平”的硬目标；已有的信号／属性／容器通过及绝对帧预算通过不能抵消该失败。保持当前候选与全部不利样本，不对同一 DLL 重采求通过，不以扩大生成包体或 batch 替代尚未达到的普通 API 目标。

**未验证，不作产品结论：** 本次没有当前 a322ac1b 的逐阶段 CPU 诊断、同源 compact 正式对照或当前输入独立 clean rebuild；不能从跨 run 汇总差值反推出完整 callback 的独立收益、Node 后同步的可删除成本或剩余 Amdahl 上限。18.8 Ref 发布协议、speed 独立长会话与完整发布门仍然开放，本次性能运行不替代这些安全／长期稳定性证明。没有实施新的 Runtime 方案。

**实测（边界复核）：** 本次运行前封存的 142 项受保护文件全部保持原 SHA，含既有 110 项冻结输入、四份 DLL／provenance、宿主与历史正式证据；135 项 Runtime 源码／正式工具前后一致。这是既定条目核对，不冒充冻结目录全量文件审计。main、研发 HEAD、固定 GodotJS 干净 checkout 和原 junction 未变，正式 run 清单只增加本次一项（13 → 14）。凭证为本节 audit 引用的 -boundary.json.after.json 与 -source-seal.json.after.json。正式进程全部结束后才更新状态文档。本轮未修改 Runtime／Host／正式入口／工作负载／统计预算，未重建 Runtime／宿主，未构建、同步或验收冻结平台，脏工作树成果保留；单次正式授权已消耗。

### 33.5 正式运行后的 a322 CPU 与机器码诊断（2026-09-10）

本小节记录 33.4 之后的独立诊断；不重写正式报告，不新增、重跑或补充正式耗时样本，也不把诊断当成第六对正式进程。未修改 Runtime／Host。当前 DLL 仍为 a322ac1b，同源 compact／speed 产物和正式结果保持不变。

**实测（精确符号资格）：** 仅将既有 53 个 speed 对象文件重链接到隔离目录 .generated-checks/v8-native-cost-symbols/1789015050445-14356/，没有编译或覆盖被测 DLL。隔离 DLL 的 .text／.pdata 的 RVA、长度和字节 SHA 与 a322 完全一致，MAP SHA 为 379d9ec35a7ee83ab99024347f88379a20799dbe78a783b877463a16528f7bc2；witness.json SHA 为 a215f838cc8dc2546393d5e663c68e069ea7fa72a418801680c37a22760b3f94。事后重新读取 PE 节和 53 个对象 SHA 均通过，因此只在该资格范围内映射函数，不恢复内联源码行。

**实测（固定诊断与退出）：** 原有 scalar／identity／values 三项 CPU 诊断仅适配当前 speed 产物身份；分别执行 3,200 万／800 万／120 万次原有混合调用。三进程均退出码 0、语义检查通过，Host resolve/call reject、Node 查询失败均为 0；session teardown 后活动记录、identity map、JS-owned Node、待处理队列与 Host live binding／in-flight 均为 0，allBackendsDisposed=true。各 ETL 的 lost events／buffers 均为 0。没有逐调用计时或 GodotJS CPU 对照。

**实测（分析器修正）：** 旧分析器只识别 v8_direct_typed_method_call，无法完整覆盖当前 speed 普通入口。新增隔离适配器同时识别 v8_signature_native_method_call 及 MAP aliases；保留原分析器、原 ETL、每项原文／适配后 SHA 和替换记录。以下 ordinary 分母使用新入口识别。表中的目标线程按进程 SampledProfile 数量最多选取，未另行获取引擎主线程身份证据。

| 诊断 | 目标线程样本／有栈 | ordinary 栈样本 | Node 后同步 inclusive | memset self | 未解析 Runtime self | Node 查询增量 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| scalar | 7,710／7,708 | 6,980 | 1,980 | 316 | 402 | 32,000,008 |
| identity | 2,931／2,927 | 2,516 | 524 | 127 | 133 | 8,000,008 |
| values | 2,112／2,109 | 1,556 | 105 | 66 | 36 | 1,200,008 |

**实测（剩余调用图）：** scalar 的 callback slot 解析、receiver record 解析仍在真实普通栈中；源码分别验证 callback data 与不可信 receiver，并非一次 identity map 查找的不同名称。调用后 Node 同步仍经 token membership／generation 校验、Host query_binding_state、实际状态读取与既有 root 应用；查询增量等于实际调用数加 8 次夹具／安全点查询。values 的兼容快照 inclusive 为 609／1,556，底层 native 参数快照为 598／1,556；identity 的返回物化为 375／2,516、identity map 查找为 287／2,516。上述 inclusive 相互嵌套，不能相加；也不证明 mutex 竞争或可以删除这些校验。

**实测（已定位的额外初始化）：** full callback 的 V8NativeSuppliedFrame 包含三个固定容量 raw-storage 数组，外层使用 std::optional，带 supplied 参数时调用 frame.emplace()。在当前 DLL 的 void(bool)、int(bool)、Object(int,bool) 三个实际 callback 中，反汇编均显示在实际数量数组初始化之前，以 r8d=0xE38 调用 memset，即清零 3,640 bytes。void(bool) 的调用地址为 0x182d101ca，返回偏移 +0x17f；Object(int,bool) 为 0x182d1b2b6，返回偏移 +0x19b，均与 ETW 的 memset 直接调用者偏移吻合。它不是“构造了 16 个 NativeValue”，而是容量级 raw-storage 清零。

**由实测推导（根因范围）：** 无参数 emplace 对当前没有用户自定义构造函数的 frame 做值初始化，带来实际数量 placement array-new 之前的整块清零；只传一个 bool 也支付这一步。该步骤违背按实际使用初始化的成本目标，是确定的实现浪费。它与正式 method_call 的差距必须分开：正式热循环是 getChildCount()，零 supplied 参数在 int(bool) 机器码的 0x182d19797 分支跳过清零，默认 bool 仍按原合同初始化。因此不能用本缺陷解释该场景仍约 2.09 倍耗时。

**实测与限制：** int(bool) callback 的局部栈预留为 4,072 bytes，已查看的入口没有 __chkstk 调用；“预留约 4 KiB”不等于测到了栈探测开销。Object 参数预捕获中的 classify_v8_typed_object_argument 读取 V8 internal fields，不进入 arena membership；不得把它误报成新增 identity map 查找。memset self 还可能包含其他清零调用，不是本 frame 可删除成本的精确计数，更不能作为 Amdahl 的可删除比例。三项诊断不是创建／销毁或 scene_churn 调用栈，尚不能归因本轮这两项正式回退。

**未验证，不作产品结论：** 删除整块清零后的收益、全部普通调用差距的纳秒分解、GC 根准备安全资格和生命周期回退根因均未闭合。当前证据不支持“再修这一项即可追平”，也不支持继续扩大签名展开就能消除 Node／对象有效性处理。正式倍率、所有闭合标志和 18.5／18.8 安全边界不变。

**实测（证据与保护）：** 诊断根目录为 .generated-checks/windows-v8-native-cost/1789015261333-9604/，每项保留 evidence.json、cpu.etl、解码／丢样记录、sampled-map-report.json 与适配证据。汇总 diagnosis-audit.json 的 SHA 为 e52a4c92fb9f13dd75054a09dfb33275bf655531d0a53e750ebb1345c6d29c36；复核日志为 .generated-checks/windows-v8-call-storage-validation/1789016171666-a322-cpu-evidence-audit-32296/，退出码 0。汇总绑定三份反汇编输出及 SHA，并重新核对 135 项源码／正式工具、142 项受保护产物／历史证据均未变，正式 run 清单仍为 14 项，main／研发 HEAD／原 GodotJS clean checkout／junction 未变。新增文件限于隔离诊断工具、日志、符号／ETW 分析和本文档记录，未动冻结平台。

## 三十四、supplied frame 限定修复与新产物验证（2026-09-10）

### 34.1 完整步骤减法与回归

**实测（实施范围）：** 用户明确批准架构 18.11 所列范围。相对修复前已保留的脏文件，v8_typed_bindings.cpp 只有 V8NativeSuppliedFrame 的空函数体默认构造及说明注释增加；去除这段后，换行规范化比较与备份全文完全一致。JsBradgeCallLocalArray 文件未改，没有修改 GC、identity、Host、生成表、默认值、参数分类或 Node 后同步，也没有对单 API 设置特例。设计与成本合同先于 Runtime 修改写入 18.11。

**实测（先失败后修复）：** 新回归从生产源码提取真实 frame、参数／descriptor 定义，并包含真实局部数组与 V8／Godot 头文件，用当前 MSVC 编译运行，不替换 Host 或 V8 调用。旧代码在真实默认值、0／1／16 元素、重建、逆序析构和第三元素构造异常回滚检查通过后，明确失败于整块清零断言；最小修复后全部通过。去掉用户自定义构造、改为首次声明 =default 两项真实编译变异均恢复清零，被回归拒绝。未读取未初始化容量或 padding，frame 大小仍为 3,640 bytes。

- RED：1789017092172-supplied-frame-red-ready-37712，退出码 1；GREEN：1789017144505-supplied-frame-green-36912，退出码 0。真实 fixture 与编译／链接／执行／汇编记录在 .generated-checks/v8-native-entry-c04o8G/。
- 既有 native entry 的 6 项编译 lookup 与 11,890 条完整映射回归通过；这是生成关系覆盖，不是全 API 动态运行覆盖。存储回归 7／7、阶段校验回归 9／9 破坏变异仍被拒绝。
- 初次夹具准备的 C1083（V8 include 路径错误）保留在 1789017045832-supplied-frame-red-36876，不把该编译环境失败冒充预期 RED。修正夹具 SDK 路径后才获得上述真实 RED。

本节上述短日志目录及下文同类目录均位于 .generated-checks/windows-v8-call-storage-validation/。测试驱动开发要求使本次先取得真实 RED 再改 Runtime；独立只读审查未发现本次新增 Critical／Important，不代表发布、整体安全资格或性能已通过。

### 34.2 当前四产物与实际机器码

**实测（构建与包体）：** 四份均用 jobs=1 串行编译／链接，source fingerprint 一致为 a22a602f61251dac9740d1540b38620c7badfaf9018cbde075cd916aea017945，各 106 项来源 SHA 重新核对通过。下表增量相对第三十二／三十三节的修复前四份产物，不从文件总大小推导某函数耗时。

| 产物 | 大小 bytes | 大小增量 bytes | DLL SHA-256 |
| --- | ---: | ---: | --- |
| speed release | 69,262,848 | −12,288 | e2a565b3f8594275c74142342ebc694328eb8c66aa908d3bd704974a5dc01bb5 |
| speed test-probes | 69,632,512 | −11,776 | 1aba8cb21029fbf08bae0346815fef5c8ea687d6378b5a91a05dec40caa9b507 |
| compact release | 65,335,808 | 0 | 35fa5bb59ea08282395e3dbdf3455e41166451720c8abdb1afaa7a32bfcefab5 |
| compact test-probes | 65,675,776 | 0 | 822c57cf590f042bf0810511e99373d7e2a996ad09c5de1c0522310ec11657bd |

四产物顺序对应的 input fingerprint 为：0e25238d55bc199aa83bafca97eb914435aa5f844c7baaac669c56d0665fe181、f68da726963d9b3f4ca17cb808b4dcfcfee85dc175b32511061a7952cdaa4616、0ecad68dc40d6462a24d69f7d219ea7ee3827e310be55eb7d12e55d79eed6ed6、0633928c2f41a3e303317ffd03b55381f7b882bc9d14496c9269913b9e3ea379。provenance 全文、其 SHA 与四条构建成功日志均由 34.4 的 audit 绑定。compact 不使用本 frame；本次为同源新鲜度重建，不能因 SHA 改变推断其热路径发生变化。

**实测（精确符号见证）：** 对新 e2a565b3 使用当前 53 个对象文件隔离重链接，未覆盖实际 DLL。witness 为 .generated-checks/v8-native-cost-symbols/1789017671267-2232/witness.json；当前 DLL 与映射 DLL 的 .text／.pdata 均逐字节一致，MAP SHA 为 48fc302405ac559f253fed2c6b9ab8ba3409c3d8847421a0d3749a3b9713986e。新地址下 void(bool)、int(bool)、Object(int,bool) 三类 callback 的 supplied 分支仅写入各数组指针／计数／标志及 frame 元数据，再调用原实际数量 initialize，原 3,640-byte memset 消失；零 supplied 仍跳过 frame。入口分别为 0x182d107a0、0x182d19ce0、0x182d1b790，initialize 为 0x182f878d0。不得沿用旧 a322 地址解释新 DLL。

**由实测推导：** 已删除完整的“未使用容量预清零”步骤，没有删除实际元素的默认初始化或析构。生产机器码检查覆盖上述三种分支，真实 frame 编译回归覆盖构造机制；不是所有函数逐指令证明，也不把匹配当前编译器 memset／rep stos 形式的检查说成任意未来编译器的通用反汇编器。尚无耗时收益或 Amdahl 占比数据。

### 34.3 新 DLL 正确性与非计时准入

**实测（当前产物）：** compact／speed × release／test-probes 各自运行 safety、binding-plan、session，共 12 组成功。每份分别包含 14 项 safety 检查、28 项绑定／默认值／getter／重入／Ref 返回语义、27 项 session 操作检查。报告绑定实际新 DLL／provenance 和 editor 宿主 8544909a；关闭时 active record、callback slot、identity map、JS-owned Node、GC／native destroy／Ref 队列及 Host live binding／in-flight 均为 0，teardownCompleted=true。release 不含探针，不能把缺失字段当成零。

**实测（两模式 arena）：** speed、compact 分别通过既有真实 DLL 的 Object／Ref／Node 生命周期 fixture，覆盖挂树保活、离树 GC、销毁与 identity、Ref 返回失败回收、两 session、22 项非法校验和实际 native 存储回归。完整语义报告与当前 DLL 身份核对通过。既有 runner 成功后清理暂存项目，保留 latest.json；本次 audit 内嵌这两份完整证据，并绑定外层独立输出日志，不声称成功暂存目录仍存在。

**实测（非计时准入）：** speed admission/1789018164987-15392.json、compact admission/1789018187094-19268.json 的五产物、构建版本和启动资格均为 true（路径相对 .generated-checks/windows-v8-canonical-commercial/）。每模式只进行既定 10 次最小宿主启动，不加载 Runtime，不进入正式进程；timingStarted=false、rawSampleCount=0。这不替代 Runtime 实际工作负载版本标签或正式性能。

**实测（环境及审计准备失败保留）：** 初次沙箱账户 speed release 的三项语义虽成功，启动日志仍有 root certificate store ERROR，不能称为干净启动；原用户上下文下上述 12 组及两组 arena 输出没有 ERROR／SCRIPT ERROR，未改证书、权限或错误门。证据审计首遍误以为成功 arena 暂存目录仍存在而报 ENOENT；按既有 runner 源码改为核对完整 latest 证据和独立输出后通过，未因此重跑测试或改 Runtime。失败日志 1789018394799-supplied-frame-repair-audit-37060 保留。

### 34.4 封存与完成边界

**实测（审计与保护）：** .generated-checks/supplied-frame-initialization/repair-audit.json 的 SHA-256 为 7f43648aa6b7d8f456f563ca15be1e9c7687d2a78494cee97ccba5f7aae7b4b3；完成日志 1789018479880-supplied-frame-repair-audit-completed-18596 退出码 0。相对最近正式 run 的 135 项源码／正式工具封存，仅上述 Runtime 文件变化，其余 134 项未变；新增回归及其入口另在 audit 绑定。142 项受保护产物／历史证据只有四份 DLL 和四份 provenance 按授权替换，其余 134 项未变，包含原封存 110 项冻结输入。该清单核对不是冻结目录新增文件的全量审计。

修复前四份 DLL／provenance、脏 Runtime 源文件及旧动态证据已按相关文件备份于 .generated-checks/supplied-frame-initialization/before-1789017136399/，授权替换的八项原 SHA 与备份逐一一致。main、研发 HEAD、固定 GodotJS 干净 checkout 与原 module junction 未变；正式 run 仍为 14 项，最近正式 input／report／core 三份 SHA 与原封存一致。未执行破坏性 Git、整树覆盖、冻结平台构建或正式补样。

**实测（末端静态门）：** 项目文档状态、唯一活动路线、中文可读性、发布资源纯度及 artifact freshness 回归均以退出码 0 通过。日志分别为 1789018814641-supplied-frame-final-verified-doc-status-32836、1789018814929-supplied-frame-final-verified-active-route-31204、1789018967398-supplied-frame-final-verified-chinese-readability-31580、1789018967673-supplied-frame-final-verified-release-purity-13372、1789018967870-supplied-frame-final-verified-freshness-gate-36952。第一次文档门因摘要缺少既定状态措辞而失败，补齐“完整阶段未重跑／统一准入通过／不能继承 r3”后通过，未修改测试门；原失败日志 1789018763546-supplied-frame-final-doc-status-12392 保留。

**未验证，不作产品结论：** 本限定修复已经完成；当前四份 DLL 无新正式成绩，没有重跑完整 development-stage、独立 clean-checkout 重建或长会话，第三十二节同项结果只属于其原产物。第三十三节 a322 成绩也不继承给 e2a。零实参正式 method_call 原本绕过 frame，本修复不能解释或承诺闭合其约两倍差距；GC 根准备资格、18.8 Ref 发布缺口和创建／销毁回退根因保持开放。追平目标继续活动，不能把本次修复完成标成 Windows 性能或商业发布完成。

## 三十五、Ref 发布窗口真实 GC 隔离诊断（2026-09-10）

### 35.1 授权、真实调用与隔离条件

**实测：** 用户批准架构 18.12 的非计时诊断。新增 tests/run-v8-ref-gc-publication-diagnostic.cjs 与两份 tests/helpers 夹具，使用第三十四节原 speed release e2a565b3 和 test-probes 1aba8cb2，宿主为原 editor 8544909a；没有编译、重链接、修改 Runtime／Host／GC，也没有正式性能进程。所有 SDK 模块、暂存 DLL 与原来源逐 SHA 核对，provenance freshness 通过。

JS 创建 Shader 并设置独有 expando，ShaderMaterial.setShader2 经生成的普通 native-slot 方法持有它；创建／赋值子函数返回后，在同一次 call_ts_instance 内做固定分配，然后经 getShader2 检查原 wrapper 的 expando。控制组额外保留一个 JS 强引用并检查严格 identity；触发组只保留材质，不对 Shader 使用 JS WeakRef，也不提前返回宿主消费队列。审计确认六个进程的赋值／分配／结果检查代码完全相同，唯一控制变量为直接 JS 引用是否保留；后续两进程只修正清理代码。

每子进程有 60 秒超时和 1 GiB private／working-set 超限终止保护，200 ms 轮询，不宣称操作系统硬内存上限；V8 old-space 显式为 256 MiB。固定 256 × 524,288 数组元素，最多保留 16 个数组；数字元素载荷累计约 1 GiB、活跃约 64 MiB，不等于总进程内存或总分配字节。六个进程均自行退出，没有触发资源终止；首次控制组最高观测 private 为 864,227,328 bytes，故不能把本测试描述成只占用 64 MiB。

**观测限制：** probes 已有 GC observer 内部读取时钟，本夹具不增加计时、不导出 pause 字段，只读取计数／堆统计；release 没有这些计数，不伪造零值。GC 前后快照跨越一次 host→JS 调用及其返回安全点，不能逐个定位该区间内的每次 GC。两份 fatal 则发生在 exercise 返回前，尚无 exercise_end 标记或后续显式 GC／清理。

### 35.2 实测结果与夹具错误保留

| 当前 DLL | 仅引擎 Ref 保留 Shader | JS 同时保留 Shader 的控制 |
| --- | --- | --- |
| speed probes 1aba8cb2 | V8 first-pass fatal，退出码 −2147483645（0x80000003） | 分配、expando、严格 identity 通过；修正清理后退出码 0 |
| speed release e2a565b3 | 同一 V8 first-pass fatal，退出码 −2147483645（0x80000003） | 分配、expando、严格 identity 通过；修正清理后退出码 0 |

**实测（目标错误）：** 两个触发组 stderr 均为 Check failed: Handle not reset in first callback. See comments on |v8::WeakCallbackInfo|。进程未超时、未超内存、无 OOM 或证书错误；不是 JS catch 可恢复的异常。Godot GDScript 栈定位在夹具 _run 的 call_ts_instance，两个进程都没有进入 exercise 返回和清理阶段。日志的 V8 C 栈显示的是最近导出符号，不把其中函数名误当成精确内部函数／源码行。

**实测（控制与回收）：** 最终 probes 控制组的 major GC 计数在 exercise 区间从 3 增至 12；wrapper expando／identity 与校验和 36,668 保留。两份 DLL 在控制组解除 JS 对材质和 Shader 的持有后，都经 3 次既有 run_runtime_gc 收敛：活动记录从 3 回到初始 namespace 的 1，identity map／Host live binding 从 2 回到 0，gcReleaseCount 增加 2，待处理队列归 0；dispose 后 namespace 也释放，全部上述活动项为 0。该结果只证明控制组，不替代已经崩溃的 engine-ref-only 组或跨线程证明。

**实测（不是全部首遍通过）：** 初次固定四进程的两个控制均完成 exercise，但清理调用 setShader2(null) 被当前绑定以 JSB_TYPE_MISMATCH 拒绝，控制进程退出码 1；其后状态未收敛是仍保留 state 的直接结果，不能算新的 GC 泄漏证据。仅将清理改为撤去材质／Shader 的 JS 引用，让真实材质析构解除其引擎 Ref，随后使用 --reclamation-controls-only 补完两份 DLL 控制组。没有修改 Runtime 接受 null 的语义，没有重跑崩溃组，没有增加分配强度，初次全部输出与后续证据均保留；这里共六个诊断进程，不是六组性能样本。

### 35.3 根因判断、下一步与不能推出的结论

**实测（源码及 SDK 合同）：** 当前 V8TypedObjectArena::accept_engine_object_host_ref_transition 只发布原子 referenced 状态并入队；owner-thread 同样不立即修改 Global。keep_wrapper_strong 直接读取 published 状态。当前 v8_typed_object_weak_callback 在该判断为 true 时调用 ClearWeak 并返回，不 Reset。实际使用的 V8 13.6.233.17 SDK 的 v8-weak-callback-info.h 第 43—51 行明确要求 first-pass 必须 Reset 触发 handle，不能用该 handle 做其他工作。发布／消费和 weak callback 代码与诊断前封存完全相同。

**由实测推导：** 18.8 的 Ref 发布／Global 强弱不一致窗口现已从源码条件推导升级为实际失败用例。保留 JS 引用的对照能度过实际 GC，撤去该引用的 release／probes 都触发相同 first-pass 合同 fatal；结合上述源码，问题定位为 Ref 根状态更新迟于 GC、随后在 first-pass 尝试 ClearWeak 挽救。不能让游戏业务额外持有隐藏引用作为交付方案，也不能简单删除 ClearWeak、允许重新物化 wrapper 丢失可观察状态，或永久强持有所有 Ref。

**下一步设计约束（未实施）：** 首先修复 Ref 根发布到 V8 root 应用的正确时序，使需要保留的 wrapper 在允许收集前已经可达，并使 first-pass 严格遵守 Reset 合同；需覆盖 owner-thread、跨线程／关闭及增量标记交错，再取得真实失败用例转绿。该方向不自动等于 GC prologue 全量扫描，更不批准删除每次 Node 后同步。Runtime 修改需单独的安全设计与授权；本次批准仅诊断，未越界修复。

**未验证，不作产品结论：** 当前没有完成上述修复，也没有证明 compact 实际触发、跨线程／增量标记／第三方持锁重入全部安全；共享源码不冒充那些动态结果。此缺陷阻断当前候选商业验收，但不解释普通调用约两倍耗时，也不提供任何修复后的 Amdahl 或追平收益。本轮不转为正式 benchmark 求新分数，第三十三节成绩和八个 false、第三十四节新 DLL 未测性能边界保持不变；追平目标仍活动。

### 35.4 原始证据与保护审计

首轮根目录为 .generated-checks/v8-ref-gc-publication-runs/1789020555186-10492/，四个独立项目保留两份 fatal 与两个控制的清理失败；补完控制为同级 1789020789209-2232/。两份 summary.json 的 SHA 分别为 fbf0fda750d96048559eb6cee86b5c1b4e7517835a0ebdfa285923512364ea6f、7d792215320bb421733e52e2043c6ab1b9e11b3658bb5a2bc502446c837d4ed1。

**实测（独立复核）：** 后一目录 diagnosis-audit.json 的 SHA 为 2150fd2059d836bb61c7770ffbed225cd5767ee7bc951420b9c9ff3154c4b1f8；审计命令 node .generated-checks/v8-native-cost-tools/audit-ref-gc-publication.cjs 退出码 0。它重新核对六份 evidence、stdout／stderr／controller 输出、暂存 DLL／entry／GDScript、原 DLL／provenance／宿主和控制／fatal 断言；controller 正常完成不掩盖 Godot 子进程的失败退出码。

两轮各自 290 项保护条目运行前后一致，含既定 Runtime／Host／正式工具、四 DLL／provenance、110 项封存冻结输入与正式报告；中间只有两份新增诊断脚本因清理修正而变化。此计数是清单审计，不是冻结目录全量新增文件审计。正式 run 仍为 14 项；main c17d2846、研发 HEAD 040349fd、固定 GodotJS 干净 checkout 和原 junction 均未变。没有删除测试暂存或旧证据、修改 main、构建冻结平台、重建 DLL、重跑或补充正式样本；脏工作树成果保留。

### 35.5 复现后的只读修复资格审查：固定 V8 上游实现

本小节发生在 35.4 之后，没有新的 Runtime 修复授权。新增内容限于只读来源证据和本文记录，不运行新的 Godot 诊断或正式 benchmark；不是“已有安全方案实施完成”。

**实测（来源）：** Web 工具直取固定 tag 返回 Cache miss；随后在原用户上下文以正常 HTTPS 校验读取 V8 官方主仓 13.6.233.17 的 api.cc、global-handles.cc、heap.cc、mark-compact.cc，均为 HTTP 200，没有关闭证书校验、更新 SDK 或下载新的运行库。URL、取得时间、完整响应解码文本的 UTF-8 SHA 和选定行段保存在 1789020789209-2232/upstream-source-review.json，SHA 为 3d038b9170fe3f517ed513a5fecd7c537a0b421130268fe5a9da970d7eed25df。该目录与 35.4 相同；这是固定版本上游源码资格，不是预编译 V8 库与上游全源码逐字节等价证明。

**实测（first-pass 已过可恢复点）：** 上游 CollectPhantomCallbackData 在安排 first-pass 之前，先把 handle slot 写成 0xCA11 并将节点标为 NEAR_DEATH；InvokeFirstPassWeakCallbacks 随后要求回调把节点释放为 FREE。ClearWeakness 仅把状态改为 NORMAL、清除参数，不恢复原对象地址。因此当前错误不是单纯的断言过严。[官方 global-handles.cc](https://github.com/v8/v8/blob/13.6.233.17/src/handles/global-handles.cc#L535)

**由实测推导：** 在 first-pass 改用 ClearWeak、推迟到 second-pass 再从该 handle 取回对象，或屏蔽 fatal，均不能作为保持原 wrapper 的修复。所需根必须在收集判定之前已经生效；first-pass 的职责应限于 Reset 及无 V8 操作的延迟释放通知。该判断进一步收紧了 35.3 的修复边界，没有实施新的回收协议。

**实测（操作成本与线程边界）：** 上游 api_internal::ClearWeak → GlobalHandles::ClearWeakness → Node::ClearWeakness 是直接转发和节点状态／参数写入，已检查链路没有堆分配、业务 JS 或 Godot 调用；状态存储为普通 uint8_t flags_，不是原子字段。实际 SDK 的 v8-locker.h 明确将 handle 访问也算作 isolate 使用，要求单线程排他及正确的线程切换协议。[官方 API 实现](https://github.com/v8/v8/blob/13.6.233.17/src/api/api.cc#L644)，[官方句柄状态实现](https://github.com/v8/v8/blob/13.6.233.17/src/handles/global-handles.cc#L457)

**由实测推导：** owner-thread 在合法、尚未进入弱收集的窗口直接提升现有 Global，具有明确的源码实现依据；但这不是完整修复的安全证明。不能把该写入复制到任意 Host 回调线程，也不能因为“没有分配”就跳过 session／generation／活动状态及 GC 阶段约束。GodotJS 的 owner-thread 即时路径可作参照，仍不能代替 JsBradge 自己的关闭／回收证明。

**实测（根扫描时序）：** Heap::CollectGarbage 在主收集前调用 prologue，主收集内执行 first-pass，之后才进入外部 epilogue。prologue／epilogue 可导致嵌套 GC，官方代码明确不能将它们与实际 GC 周期简单一一对应。MarkLiveObjects 即使从增量标记进入最终暂停，也在停止增量标记后调用 MarkRoots，再遍历强根。[官方 Heap 收集流程](https://github.com/v8/v8/blob/13.6.233.17/src/heap/heap.cc#L1558)，[官方最终根扫描](https://github.com/v8/v8/blob/13.6.233.17/src/heap/mark-compact.cc#L2464)

**由实测推导：** 收集前应用已发布根有时序依据；仅“在 prologue 清一次队列”仍不能证明覆盖该时点之后才到达的跨线程发布。若提出 GC 期同步，需要给出发布线性化点、嵌套 GC 行为、与 Object binding mutex 的锁顺序及关闭时 producer 退出证明，不能只增加一个 GC 标志位便宣称安全。此处没有实际跨线程／死锁新复现，不把条件推导标为已发生事故。

**实测（仓库消费与关闭职责）：** 当前 drain_ref_transition_queue_at_safepoint 除更新 Global，还校验 published／consumed 序号及状态奇偶、处理重入队，最后调用 try_recycle_record_on_owner_thread。ref_external_reference 表示已消费状态，不能在仅提前更新 Global 时随手改写，否则可能破坏下一次 delta 校验。Host 进入 CLOSING 后，既有 binding 的回调仍可能到达；最终关闭才要求 live_bindings／callbacks_in_flight 归零。arena 的 generation 推进受 GC／native destroy／Ref 队列标志约束，detach_for_isolate_dispose 又要求完成 teardown。以上为已读取源码事实，不是新增测试结果。

**当时的下一步范围（随后已获批准，实施见第三十六节）：** 推荐围绕“Ref 根同步事务”完成修复设计：合法 owner-thread 的保活及时应用；跨线程发布与 GC 收集决策有可证明的同步关系；解除保活和 native／record 回收保留延迟安全点，first-pass 不再承担反向保活。不得直接在 Host Ref 回调中调用现有完整 drain，不得顺带删除 Node 后同步或换 identity 缓存。此处保留 35.5 审查时点，不能再将“待批准”作为当前工作阻断。

**实测（末端保护）：** 重新读取 35.4 的 290 项清单均与封存 SHA 一致，原 diagnosis-audit.json SHA 仍为 2150fd2059d836bb61c7770ffbed225cd5767ee7bc951420b9c9ff3154c4b1f8。源码审查不贡献性能数字、包体增量或新正确性通过；本轮生产步骤没有改变，Windows 性能／商业目标和 Ref 缺陷继续开放。

## 三十六、Ref owner-thread 部分修复与跨线程阻断（2026-09-10）

### 36.1 已批准并实现的限定段

**实测：** 用户批准 Ref 根同步修复后，先在唯一目标架构 18.13 写入中文安全／成本模型，再修改 Runtime。相对本轮相关文件备份，生产逻辑只在 accept_engine_object_host_ref_transition 的原发布／入队之后增加 referenced=true 的 owner-thread 即时保活；不消费账本、不降级、不查询 Host、不回收 record、不修改 weak callback。外线程仍只发布与入队。没有改 Host、Godot 核心、Node 同步、identity、ABI、SDK 或生成模式。

**实测（真实 RED／GREEN）：** 新增 Ref 探针要求真实外部 Ref 构造后、drain 前 Global 已 strong，同时要求消费账本和后续弱化仍延后。旧生产逻辑配新测试的 speed probes b62afb28，在两个 Runtime 中都得到 refcountedStrongBeforeDrain=false、refcountedBookkeepingDeferred=true、refcountedDemotionDeferred=true；原 drain 后状态与最终释放通过。原生进程正常退出码 1，确认预期断言失败，不是崩溃或超限。修复后四份产物的既有验证及两模式 arena 均通过对应新断言。此探针不是真实 GC 替代品，分配 GC 另见 36.3。

RED 证据为 .generated-checks/v8-ref-root-owner/red-1789023741213-42684/evidence.json，SHA-256 为 21fb0345b9c58253ed3062b5736f1c2e3a4fa291c3f3e8a6d434cd0c59a39033。隔离项目保留实际 b62 DLL、输入指纹和构建／新鲜度日志；该中间 DLL 的原 provenance 全文没有单独归档，不将后续 GREEN provenance 冒充它的来源文件。

**由实测推导（安全范围）：** 本段保证合法 owner-thread true binding 回调返回前，仍可用的原 Global 已提升。Godot 的脚本与 extension Ref hooks 先于该 binding 回调，因此不能扩大为“任意同线程重入都已安全”。独立只读审查没有发现本段新增的 Critical／Important 缺陷；这不是完整发布资格。first-pass 反向 ClearWeak 的旧分支仍存在，后述外线程用例仍可触达，完整修复没有完成。

### 36.2 当前四产物与包体

**实测：** 四份产物 jobs=1 串行重建成功，共用 source fingerprint 4b7d551dad1933715b38d6c1e2c86e61dc29a6128a10252789c801cc75df6814，各 106 项来源 SHA 与当前源文件逐一核对。下表增量相对第三十四节旧四产物。release 的零净增量只描述最终文件大小，不意味着新增分支没有指令或 CPU 成本。

| 产物 | bytes | 增量 bytes | DLL SHA-256 |
| --- | ---: | ---: | --- |
| compact release | 65,335,808 | 0 | 48f40e695d002e79ecadd995217106a963c21946645525126e18eb5c6a7f5047 |
| compact test-probes | 65,678,848 | +3,072 | 9e5fb73a9f1da12cc9cf9da3ceaea7ce8d1ef572a9f0f3edcad63ad4431d3063 |
| speed release | 69,262,848 | 0 | e512d1402aee16a54d31a15b3415963713763231c8632a6b9526eb6d0f6c3287 |
| speed test-probes | 69,634,048 | +1,536 | 37a18ac9dd05ede8fa3e4ff1a096f342007b6cf5351b30394369daa10653dc19 |

对应 input fingerprint、provenance SHA、source 条目数量和原大小均完整保存在 36.5 的 audit 中。四条构建日志分别为 1789024026479-ref-root-green-compact-release-38260、1789024069380-ref-root-green-compact-probes-18344、1789023938999-ref-root-green-speed-release-40316、1789023824979-ref-root-green-speed-probes-18156，位于 .generated-checks/windows-v8-call-storage-validation/。没有给任何新 DLL 继承 a322 或 e2a 的性能／机器码／独立重建结论。

### 36.3 已通过的实际覆盖

**实测（同线程分配 GC）：** 原 ShaderMaterial fixture 通过 --candidate 精确绑定新产物，分别运行 speed 的 1789024373109-17460 与 compact 的 1789024412086-42464。每组 release／probes × JS-retained／engine-ref-only，共 8 个独立进程均正常退出码 0，无 first-pass fatal，无 watchdog 终止；expando、checksum=36668、解除引用后的自动回收及 teardown 收敛通过。probes 的 major GC 次数增加；release 只报告实测结果，不伪造独立 GC 次数。严格 === 检查属于保留 JS 引用的控制组；engine-ref-only 通过独有 expando 检查原 wrapper 状态，不能将其无直接 JS 引用的 identity 字段当成独立 === 证明。

两个 summary 的 SHA-256 分别为 021c24966e99a7b509d02f1d629879b6e72ab78d71470d37671f553c2383489e、595936bb718ce71118f0551967f62947c1733448653ed493979e0bd75b5bb142，路径均在 .generated-checks/v8-ref-gc-publication-runs/。各自 290 项保护输入运行前后不变。沿用 60 秒、256 MiB old-space、固定分配及 1 GiB 进程内存轮询终止阈值；不是 OS 硬内存沙箱，不产生性能样本。

**实测（既有验证）：** compact／speed × release／test-probes 各运行 safety、binding-plan、session，共 12 组退出码 0；两模式 arena 亦退出码 0。两 session 的新增三个 root／账本标志、最终 Ref 释放均为 true，现有非法 token、epoch／generation／错误线程、GC／Ref、销毁、getter／重入与关闭收敛检查仍通过。arena latest 完整证据 SHA 为 compact 296996b53e01b6141ab8c9b21c9580f39dccc70179292b908b9bf05c8fb364af、speed fff2a0203c684a3ced448c70710906dba80501fa680ee042327e7db5f23c52a9；12 份实际 DLL 绑定及 SHA 在 audit 中。成功 arena 项目由既有 runner 清理，完整 latest 与独立日志保留。session 的 busy／重入关闭和 reload／rollback 通过，不等于真实 worker 与关闭同时发生的验证。

### 36.4 实际跨线程失败及其边界

**实测：** 新增 tests/helpers/v8-ref-gc-worker-fixture.cjs，并给原隔离控制器增加 --producer=worker。JS 只把数字 ObjectID 发给预先创建的控制节点；真实 Godot Thread 取得并持有 Shader，owner 用 wait_to_finish 建立完成顺序，随后在同一次 JS 执行内撤去 JS 引用并运行原固定分配。没有通过 Object／Variant 参数在 owner 上偷偷建立 Ref，也没有手工 Reset、额外 JS WeakRef、业务强引用兜底或任意 sleep。

固定四进程结果位于 .generated-checks/v8-ref-gc-publication-runs/1789024736961-43556/，summary SHA-256 为 492f54d195ca0c649c3896ed5108d6fea47d64892a0c5b0b7bf97123c135237e。四例均实际记录 held=true、nativeReferences=2、ownerThread=1、workerThread=47、pendingRefTransitions=1。这里是 worker 完成并入队之后才开始分配，不是对 GC 进行中晚到通知的复现。

| 用例 | 原生退出码 | 实际结果 |
| --- | ---: | --- |
| speed probes，JS-retained | 0 | GC、expando／===、回收与 teardown 通过 |
| speed probes，engine-ref-only | −2147483645 | Handle not reset in first callback，未到 exerciseEnd |
| speed release，JS-retained | 0 | 状态、===、回收与 teardown 通过；GC 未独立计数 |
| speed release，engine-ref-only | −2147483645 | 同一 fatal，未到 exerciseEnd |

控制器退出码 1 如实保留两个缺陷；四进程均不是超时／内存终止，291 项保护输入无变化。engine-ref-only 的 evidence SHA 分别为 b1f6e64e6b5b3e9538e3d5abcbdb4caa043ba7adc85d022f9d02ae66bfb723cd、cce979906dedb7b650932650bf0ce12c02cae138d224fbf256e25634bcd77cbd；控制组分别为 86bdba9932f8a2b31cf3a8ff3dd3a80a4f1cc3b7301d7582c9cfffeddfcb0829、c88a4f19b75b7265ebacbb38341ae430df91d94bb50c70a7316328e3bfe3622b。原日志、资源信息和失败输出没有删样或覆盖。

**由实测推导：** owner-thread 提升确实关闭了原已复现的同线程窗口；当前外线程队列不在这次分配前应用根，依旧触发旧 first-pass 错误。这不是性能不足，也不是版本不同造成的推论。仅在 GC prologue 处理当前已发布根可能覆盖此固定用例，但尚不能证明 GC 后续发布、脚本／extension hooks 重入、并发关闭和 native 回收之间的完整安全关系，因此未将该局部想法继续写进生产代码。

### 36.5 证据保护与未完成门

**实测：** 本轮相关备份为 .generated-checks/v8-ref-root-owner/before-1789023288753-31820/，包含旧四 DLL／provenance 和原有脏源码；boundary.json SHA 为 f9b26b9fb0419db3e4473bdf9779649729dbfd78de2797988443e26bf8c66733。14 份将被原 runner 更新的验证 JSON 另保存在 validation-before-1789024145546/。这些是针对相关文件的备份，未整树复制或覆盖。

owner-only audit-1789024788947.json 的 SHA 为 3c20185f77ef2a376a4fcba61a4cd7647008c58ea93a944026e62403b02084cf；加入真实 worker 结果核验的 audit-1789025656711.json SHA 为 3e73bb9a6009ff4b37615fdc083ffafa458a471077ffcd2ccb18504e89f713e6。两者位于 .generated-checks/v8-ref-root-owner/，均退出码 0。后者逐一复核 RED、四新产物及来源、8 个 owner 成功、12+2 原验证，以及两个 worker 控制成功和两个 fatal 的真实退出与日志 SHA；审计通过不代表被审计的失败用例通过。

**实测（文档补正后的末端复核）：** audit-1789026184014.json 重新核对同一组产物／原始证据和 295 项清单，SHA 为 199493e03d457d2b10b00d0048f2d412f7b0436d099244fa97a8998d9740af6c；日志 1789026171979-ref-root-final-evidence-audit-44232 退出码 0。项目文档、中文可读性、唯一活动路线、arena、session、call-safety 六项静态检查均以退出码 0 通过，日志按 ref-root-final-* 命名保存在 .generated-checks/windows-v8-call-storage-validation/。这些检查不启动新的 GC 或正式性能进程，不改变第三十六节的两个真实 fatal。

**实测（范围保护）：** 封存 295 项受保护输入只出现获准的 Runtime／测试／文档和四 DLL／provenance 变化，其余既定冻结输入、Host 与旧正式证据不变；不是冻结目录全量新增文件审计。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 仍为 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净，正式 run 清单仍为 14 项。没有重跑正式 benchmark、补样、构建宿主或冻结平台。

**未验证，不作产品结论：** 完整 Ref 根同步、真实跨线程关闭、增量标记交错仍未闭合；当前 DLL 尚未跑完整 development-stage、统一五产物 admission、独立 clean rebuild、长会话或正式性能。已通过项只能保留其实际范围。后续必须先形成同时覆盖根判定与原生回收的协议，不用单次 prologue drain、first-pass 强行 Reset 丢失 expando、永远保活或业务额外持有引用绕过缺陷；详细必要条件由唯一架构稿维护。当前不得转入商业验收或用 batch／builtin 覆盖普通 API 目标。

## 三十七、Runtime-only Ref 回收修复（2026-09-10）

### 37.1 范围与已实现路径

**源码核实／实测：** 用户要求按 Godot TS／JS 方案继续，不扩到 Godot 核心改造。架构 18.14 的核心引用计数改造建议已撤回，活动合同为 18.15。只修改 V8 arena、binding 生命周期及测试；Host 实现／ABI、Godot 核心、Node 后同步、外部 identity map 结构与 SDK 均未修改。

本批增加收集前仅提升现有根的 GC prologue（既有 Ref 待处理链、无摘链／分配／Host 调用），析构及 isolate detach 成对注销；weak first-pass 删除反向 ClearWeak，只 Reset 并入队。Global 已空的合法迟到通知不复活句柄。Ref 退役不再伪造 native_destroyed，归还统一走已有 release_retained_refcounted；只有 Host 成功才清除尚欠的一份 retain、计一次释放。退休通知在 binding 脱离后消费，正常 GC 和关闭均收尾；关闭先确认 live bindings／in-flight 为零，不能直接清零掩盖生产者。

**实测（RED／GREEN）：** 新增真实 GC 后再由 worker 取得 Ref 的旧逻辑 RED，在两 session 中均确认 Global 已空、native 仍由框架持一份引用，然后失败于合法迟到通知，rejected 增 1。隔离目录 .generated-checks/v8-ref-root-gc/red-1789027633158-43920/ 保留 f54d8e4a DLL 与其原 provenance 全文；evidence SHA 为 b9b7651a7a6fb2c3b97899607ed4b90407e4118972547ec56eaa3edc1acd44c4。新 speed probes 的真实 GC、一次归还、native 仍活、唯一冷重建和最终原生回收全部通过；初次 GREEN 证据 .generated-checks/v8-ref-root-gc/green-1789028467050-42516/evidence.json 的 SHA 为 283e40fafd295e925c3fa4d48296b5e132e03b972a6d9b51423013bee5429255。

### 37.2 四份同源 Windows 产物

**实测：** 四次 jobs=1 构建均退出 0，共用 source fingerprint 5558ea0a12d3fb477b0731128b672440e8fb2d5242b1a286054c01bfbff5d741。增量相对第三十六节四产物，不把净字节增量当作 CPU 成本。

| 产物 | bytes | 增量 bytes | DLL SHA-256 |
| --- | ---: | ---: | --- |
| compact release | 65,336,320 | +512 | cba1e490bff3f34446cdf3a0450c9fcd529014daac87cea65d2bde959b31b05e |
| compact test-probes | 65,695,232 | +16,384 | 5c80f1821e52be930f2865ad2db15cea1d327904b9dff4e7a51e14eb5b36afe2 |
| speed release | 69,263,360 | +512 | 3abce329d4dae5c9b236234bb79d1a70a46533b402b7f1db2dba23691bc34287 |
| speed test-probes | 69,650,432 | +16,384 | f5a1a8e50d87e0300b0a5d37f3eaac06276b77ad1c4094dfb4db87e213477907 |

构建日志位于 .generated-checks/windows-v8-call-storage-validation/：1789028272715-ref-root-gc-green-speed-probes-44396、1789028505496-ref-root-gc-green-speed-release-44456、1789028757181-ref-root-gc-green-compact-release-44308、1789028965769-ref-root-gc-green-compact-probes-36984。首次 RED 构建曾因 sandbox SID 的 Git dubious ownership 退出 2；没有修改 safe.directory，改在原用户环境运行同一命令后成功。

### 37.3 原始分配 GC 与退役覆盖

**实测：** 原夹具固定分配量、超时和内存轮询阈值均未变化。四组各四进程、合计 16 进程全部正常退出 0：speed worker 为 1789028680943-40592，speed owner 为 1789029119160-8284，compact owner 为 1789029151279-6464，compact worker 为 1789029182489-36436，均在 .generated-checks/v8-ref-gc-publication-runs/。原有 expando、checksum=36668、解除外部 Ref 后的自动回收和 teardown 收敛全部通过；probes 观察到 major GC 增量，release 没有独立 GC 次数。engine-ref-only 的 identity 字段不冒充独立 === 证据，原 wrapper 状态由独有 expando 验证。每组来源保护清单运行前后不变，没有正式性能原始值。

**实测（退役窗口）：** 新增 probes-only 一次性 hook，安排 GC 回收／关闭 × 正常归还／一次 Host 前失败，共四情形。真实 std::thread 在 record 已退役、Host 尚未 detach 时取得 Ref 并完成通知。关闭组有独立 close_root 保证初次 drain 不提前回收，hook 断言 disposed=true；失败组核对 retain、generation、native pointer 及待回收状态未丢失，重试后只归还一次，队列与 binding 清零，最后外部 Ref 解除后 native 实际消失。该测试不修改 Host，也不伪装为任意 Host 内部失败或所有 in-flight／detach 竞争的覆盖。

**实测（既有语义组）：** speed／compact × release／probes 的 safety、binding-plan、session 共 12 组，以及两模式 arena 均退出 0，当前 14 份 JSON 已绑定本批精确 DLL。两模式 arena 各两个 session 都通过真实 GC 后迟到 Ref 的四项检查与四种退役／关闭情形。speed 总入口日志为 .generated-checks/windows-v8-call-storage-validation/1789029350089-ref-root-gc-speed-correctness-43852/；compact 同组检查由 37.5 的完整 Windows 阶段重新运行。

### 37.4 审查与完成边界

**源码审查：** 独立只读审查相对本批备份未发现新增 P0／P1／P2，确认 prologue 无 Host／分配／摘链，注销成对，退休队列 pin、Ref 失败重试及关闭测试窗口符合限定设计。该审查没有运行测试，不是动态通过的来源。

**未验证，不作产品结论：** 活动 Ref 记录的旧 parity 检查仍假定回调严格交替，Godot 原子计数早于 binding mutex 的合法乱序存在源码反例；本批仅让退休记录不再据该账本操作 V8，没有宣称已修复活动乱序。GC 中途取得 Ref、其他 hooks 重入、全部并发关闭仍不在本批通过范围。独立 clean rebuild 与新正式性能尚未在本节闭合；下面的完整阶段、有限内存／稳定性验证和非计时准入不能替代这些门。原正式 a322 数字不可继承，本次没有性能结论，不得宣布追平或商业验收完成。

### 37.5 完整阶段、非计时准入与证据保护

**实测（完整 Windows 阶段）：** 本批 compact cba1e490／5c80f182 的完整 test:windows-v8-development-stage 退出 0，日志为 .generated-checks/windows-v8-call-storage-validation/1789029491609-ref-root-gc-full-windows-stage-37944/。既有生成幂等、Host 产物检查、负控制、语义、ScriptInstance、reload、有限会话内存、stability 与 soak 均按原入口执行，没有构建 Host 或 Godot 核心。stock 宿主缺少强制 Host 符号的错误是既有负控制的预期结果，不是要求修改引擎的故障。

当前精确报告路径及 SHA-256：

| 验证 | .generated-checks/ 下的报告路径 | SHA-256 |
| --- | --- | --- |
| reload 事务 | windows-v8-runtime-reload-transaction/1789029960953-43716/report.json | f61cbfa5c9b5ad2d736b8fa820272620375427f5562e9d59a8b5445d8a93c080 |
| CommonJS ScriptInstance | windows-v8-commonjs-script-instance-lifecycle/1789029997348-1704/report.json | 8f241f28cf0386b41e9b93c7d0ca0ed51633f68a00e1c58a839599fdc3a53c0c |
| 有限会话内存 | windows-v8-runtime-long-session/1789030042424-18772/report.json | 30792d05a4766a9a18d9a1daae993ced6f9eb4a0b2ffee6eaec3b5dc07f8c386 |
| stability | windows-v8-runtime-stability/1789030074674-34176/report.json | 1ee90b880566fad04cc04c62d35b2371c11a4cdde91e22d1ba6f1250ab02169b |
| soak | windows-v8-runtime-soak/1789030081009-43872/report.json | 513ee255fc5f1201e23d994190f553d506ac518947bfa28f987d627a3bda7973 |

reload 为 5 次成功、11 次预期失败、8 次 rollback；有限内存测试为 3 个独立进程，各 12 次 reload／3,000 次 dispatch，最大进程 Working Set／Private 前后窗口中位增量为 12,316,672／11,800,576 bytes。soak 为 50,000 dispatch、100 个原有稳定性观察点，末端内存增量 5,464 bytes。这些是既有有限正确性／资源门，不能称为生产长跑、正式性能样本或 canonical longSession 闭合；speed 没有在本批另跑该完整阶段。

**实测（两模式非计时准入）：** compact 与 speed 均退出 0，报告分别为 .generated-checks/windows-v8-canonical-commercial/admission/1789030548479-42780.json（SHA ab9bbf4e7a5f03483603beb6b90f682af0a898d5794408ef6b02b80483e8256b）与 1789030611594-23584.json（SHA 7a8e10af4a1380a50ff51c4fbf48855a99671346eafc3544cfa555a9de993997）。artifactsValid、preSamplingVersionQualified、startupPreflightQualified 均为 true；两个构建输入版本同为 V8 13.6.233.17。每模式各 10 个隔离启动进程不加载 Runtime，不执行业务或采样；runtimeVersionsVerified=false、timingStarted=false、formalProcessCount 两边均 0、rawSampleCount=0、performanceConclusionAvailable=false。对应日志为 1789030486555-ref-root-gc-compact-admission-12532／1789030592780-ref-root-gc-speed-admission-36428，不把版本输入检查冒充实际工作负载版本核验。

**实测（证据审计）：** .generated-checks/v8-ref-root-gc/audit-1789030741067.json 的 SHA 为 c0de0669bfbaa7bd461906a7481aaa2385d13f28e5963b27fdbbcf13d0b0fe14；日志 1789030728861-ref-root-gc-final-evidence-audit-23728 退出 0。审计逐一核对四 DLL／完整 provenance／每份 106 个源码输入、原 RED 与 worker fatal、当前 16 个成功进程及原始日志、12+2 语义证据、完整阶段与 speed 正确性入口、五份运行报告，以及两模式 admission／startup receipt。早期 audit-1789030080164.json 只覆盖当时已完成的限定集合，SHA 为 e4db3e906f495cb8255f97153193ce21f23cc2a01988b7eb91f811d0e26ad4e1，不冒充后续完整阶段证据。

**实测（静态收尾与范围保护）：** 状态、中文、唯一活动路线、arena、session、call-safety、单次释放七项静态门均退出 0，日志以 ref-root-gc-final-* 为标签保留；限定文件 git diff --check 通过。299 项封存清单只出现获准的 Runtime／测试／文档及四 DLL／provenance 变化，清单内冻结输入、Godot 核心参考文件、Host 与旧正式证据不变；这是相关输入清单核对，不是冻结目录全量新增文件审计。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 仍为 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，GodotJS 固定 checkout 干净，正式 run 清单保持 14 项。没有提交、合并、覆盖脏工作树、构建冻结平台、重跑正式 benchmark 或补样。

## 三十八、活动 Ref 通知乱序的原生状态核对（2026-09-10）

### 38.1 范围、根因与先失败后修复

**实测／由实测推导：** 本批按用户批准的架构 18.16 实施，只修改 Runtime arena／绑定及探针测试。真实两个 worker 的原生计数操作先完成、binding 通知后到；测试通过既有 ScriptInstance hook 延迟旧 false，形成已先收到 true、最后却收到旧 false 的顺序。原生实际计数仍为 2，旧消费者误拒合法通知并漏掉 GC 前保活。不能按最后 bool 或通知奇偶重建 native 状态；现有 Host V1 已提供实际 reference_count，无须改引擎或 Host ABI。

所有下列目录均位于 .generated-checks/v8-ref-notice-state/，每份 evidence.json 同时绑定实际 DLL／完整 provenance、宿主、子进程资源观察和原始日志 SHA；旧 DLL／provenance 归档在各目录 archived-dll/。最长 60 秒、进程内存轮询终止阈值 1 GiB；均为正常结束，不将超时或内存终止当作目标缺陷。

| 固定诊断 | 目录／DLL 前缀 | 进程退出／结果 | evidence.json SHA-256 |
| --- | --- | --- | --- |
| 真实乱序 RED | red-1789032848895-8096／c0a31b55 | 1；两 session 原生 2、发布值 5→6、漏根及状态／回收 false | 1a790f3a41dd3a9c7aa0dba32ff5e8bf2781987914b47c299af020abe94be3b4 |
| 增加查询与创建边界的 RED | red-1789033517344-11040／3323daf8 | 1；同样乱序失败，queryCount=0，边界组失败 | c2654a7eb795613895dd93df743b8d3b318990dc9f2328b90ffb25cde10f725a |
| 首轮修后、构造夹具错误 | green-1789033744318-8464／085fa678 | 1；原乱序及查询／attach／cold 通过，构造二次申请导致回收失败 | 9aa09a7770972ca606898a555302869e188bfa25c0e849c88d163f8a3ecd692b |
| 修正夹具后的 GREEN | green-1789034043709-40292／dce50336 | 0；两个 session 原乱序四项、18 项边界断言及最终回收全部 true | c697611d2b94819f0c53c123c481f1e160a036436bd370fb7d974d29d40ffd61 |

**实测（测试修正，而非第二个生产方案）：** 首轮修后构造测试错误地把 construct_typed_object 已经持有的对象再作为新 JS-owned 对象传给 materialize_v8_typed_object，绕开生产构造绑定链。只将测试改成生产同链 materialize_v8_typed_record，并要求 wrapper 绑定后 native count 仍为 2（框架一份、测试 worker 一份）；生产修复未因该夹具错误再次改变。原失败日志与对象残留警告保留，不删除或改写。最后成功进程最大观察 Private／Working Set 为 297,451,520／341,843,968 bytes，无 ERROR、fatal 或对象泄漏警告；这些是资源观察，不是性能样本。

### 38.2 已实现合同与验证边界

**源码核实／由实测推导：** 活动 Ref 的普通安全点按已有 Host 原生计数设置 root；通知序号只表示需要核对，不再用 last-bool／parity 推断状态。GC prologue 与首次 wrapper 绑定对未核对通知保守保活，不在 GC 中查询 Host。查询失败保留 pin、generation 和确切 native retain，返回失败以供后续重试，不污染非法通知计数。查询期间有新通知则不消费旧快照，保持待办与强根；再次处理才按新原生计数收敛。attach 不提前消费通知，constructor 在 Host 发布 binding 前设置 callback 所需 Ref 类型，初始化 CAS 不覆盖已到达序号。退役／关闭仍保持 18.15 的 detach 后消费与归还失败重试。

测试边界拦截只存在于 test-probes：临时替换该 arena 的 Host 函数表副本，在真实 Host 操作已返回后安排真实引用操作／一次失败返回；未修改 Host 实现、真实 session、原生状态或生产 ScriptInstance。真实乱序主例没有伪造通知计数或手工 Reset 代替 GC。两个查询竞态用例分别覆盖快照为 1 后取得 Ref，以及快照为 2 后释放 Ref；不将这两个时序称为任意多线程交错穷尽。

**独立源码审查与证据解释：** 审查未发现本批新增 Critical／Important 问题，可继续限定验证；不是合并或全并发签收。已按源码核实其前提：现有真实 Host query 不重入 V8／关闭，正常 drain 不在 Object binding mutex 回调内执行，owner drain／recycle 串行，detach 阻断该 binding 的后续回调。新 query 仍取得已有 Object binding mutex，不能报零锁竞争成本。RED 附加边界组复用已经出现永久拒绝标志的 arena，其后续返回值／回收 false 不能逐项独立归因；真实乱序、原生计数 2、最后 false、漏根、拒绝增加与 queryCount=0 则有直接观测。GREEN 以无拒绝状态运行并逐项要求真实状态及回收通过。

**未验证范围：** 本批不覆盖所有 GC 中途新取得引用、第三方 hook 重入和任意平台组合。已回收弱 wrapper 的冷重建许可不变；普通 API 性能目标没有因正确性测试通过而闭合。下列四产物的既有正确性与来源审计已完成，但没有独立重建或新正式 benchmark，不能继承旧 DLL 的性能成绩。

### 38.3 当前四产物

**实测（重建与来源，不是性能）：** 四份 Runtime DLL 均单编译进程构建退出 0，共同 sourceFingerprint 为 290cc5a1393e83918be3732ea3593404184225f0b2e643b6d0899068b7c08654。以下增量相对本批 304 项封存前的第三十七节四产物，不与更早 benchmark 的 DLL 混比。

| 模式 | bytes／净增 | DLL SHA-256 | inputFingerprint |
| --- | --- | --- | --- |
| compact release | 65,337,344／+1,024 | 0b0578e52e5e0d7c70ab2b97b7f927ea08b37081d8d2b5e7901571fc6c8745b1 | bec2ca8ef6aded2d80267cd880e331779e307dbf903cfbd52d3d1b4c9ebdf41a |
| compact probes | 65,720,832／+25,600 | eed8e110e51d7ca2074a5af5c365215d4cc0eec49ab1ee80bb1413025d0ae5a6 | ace76bb04fd05f3757840727ab14c1dbb55c2ea7028ab0a2ffdf4512d21539ee |
| speed release | 69,264,384／+1,024 | 0cbf6776a6b5b5cd27b71071945b9bbd99c6a0a06dc5f03267e90f740f9e5f54 | d0854ac8969e2a12b2276dd922bd6f20311271ba467bfcc7de23fe1d12a3b36f |
| speed probes | 69,675,008／+24,576 | dce50336bcf2997d389f19f34b482eef246671c16c46515530aadcc10a7bb606 | d71ee583734746085ca0ddd85e9805d716657c9f92d2c86369d1affb67deb422 |

完整 provenance 文件 SHA 按上表顺序分别为 c7c883db3390ca56f94d61d9d47cbfdce5d1816e6538922ae9cd1930c0f1914f、25ea8cf4da6b2650460718436544515a8751166a07b2f29065b1f87b10ec7bbe、b23ab1d84bd9c1ccfa6de2fd1811f0763eb290879f8fe280cf112547b6fc64fb、dfa4871900f41e2d01363e4ee541d8fa07d4775c1c92b81b88c554534bcae723。两种 release 的本次安全修复净增均为 1 KiB；更多测试代码只进入 probes。speed 的较大生成内核仍为可选体积模式，未改变冻结平台路线。

**实测（验证执行记录）：** speed 正确性入口 1789034321757-ref-notice-speed-correctness-42080 已退出 0。完整 compact 阶段首次 1789034405579-ref-notice-full-windows-stage-23752 在文档门即退出 1，原因为本节尚未填入新 DLL 的实际 SHA；未进入运行时阶段，不是 Runtime 失败。补齐上表后按原入口继续，保留首次完整日志，不删除或放宽门禁。

第二次完整入口 1789034481970-ref-notice-full-windows-stage-current-44972 仍在文档门退出 1，原因为顶部改写后缺少门禁要求的“当前结论”待验／独立重建语句；只修正文档，使其真实表达本批待验，未修改门禁或 Runtime。这两次尚未进入动态阶段，不计为修后运行测试。

### 38.4 原固定 GC 用例对当前四 DLL 的验证

**实测：** 未改原分配量、GC／expando／identity／回收断言，串行运行四组，每组 release／probes × 有／无额外 JS 强引用，共 16 个子进程均正常退出 0，report.ok、preserved、identity、converged 全为 true，checksum=36668；没有超时、超内存终止或丢弃失败样本。probes 的 8 个进程均独立观察到 major GC 计数增加；release 没有该独立计数，不伪造相应测量。

| 模式／生产者 | .generated-checks/v8-ref-gc-publication-runs/ 下的目录 | summary.json SHA-256 |
| --- | --- | --- |
| speed／owner | 1789034680969-38656 | e819266340164d3f390e27eb346be784fa7208a1c697ab7ed030d3e18b0ad5c8 |
| speed／worker | 1789034720636-45496 | d801041f74d17e9dae07b6a7c37dcbaeb4a5cfeb1a7572bb78eb0e1224b002d3 |
| compact／owner | 1789034757125-40312 | 6277b98e9c4b2771cd23dfbcac6834e0d978a78880dc3ec2986082f5162df13d |
| compact／worker | 1789034795898-34252 | 427c797fccd6375d181cd88c31624a290285036989dd1a11b3b4158e331e8abb |

worker 均由真实不同 Godot 线程取得 Ref，检查其 nativeReferences=2、pendingRefTransitions=1 后才执行原分配阶段；控制组仍保留原 JS 强引用。16 进程的最大观察 Private／Working Set 分别为 863,477,760／713,535,488 bytes，低于原 1 GiB 轮询终止阈值；不是操作系统硬内存上限或性能结果。四组 protected input 的前后 SHA 与 Git／正式 run 清单均相同，boundaryUnchanged=true；旧失败仍按 38.1 保留。

### 38.5 两模式非计时准入

**实测：** compact／speed 均退出 0，artifactsValid、preSamplingVersionQualified、startupPreflightQualified 均为 true，blockers 为空。报告为 .generated-checks/windows-v8-canonical-commercial/admission/1789034972879-31952.json（compact，SHA 527aed9b186b983f97bef5e6ad92d562802b73b459507c6881fe368f1cc095a9）与 1789034993019-43312.json（speed，SHA 9d451c90762b4932bf66e66beab6158d29b7cf986656fbea1054b1a07b5dfbb6）。每模式各 10 个隔离 Godot 启动预检不加载工作负载 Runtime；runtimeLoaded=false、runtimeVersionsVerified=false、timingStarted=false、rawSampleCount=0、formalProcessCount 双方均 0、performanceConclusionAvailable=false。此门只验证产物、构建版本输入和启动环境，不是实际工作负载版本核验或追平性能验收。

### 38.6 当前完整阶段与有限资源验证

**实测：** compact 完整入口 1789034542127-ref-notice-full-windows-stage-verified-docs-36316 退出 0；result.json SHA 为 15c09b767fc2a7bbf3350cedd8adca3c9c7b79688365f609e70ecd96d0faa320，完整 output.log SHA 为 46582b9c2f388821ab88586af6294640344f69dc6725779820534ce1e052bda4。日志里的 stock-reject 缺少 Host 接口是既有负例的预期拒绝，不是 Runtime 修复失败，也不代表恢复 stock 运行路线。speed 既有正确性入口同样退出 0（38.3），本批没有为 speed 另跑 compact 的整个资源阶段。

四产物的 safety／session／binding-plan 共 12 组动态证据及两种模式 arena 共 2 组，均校验为当前 DLL SHA、退出 0、report.ok=true。arena 的两个 session 均保留原迟到 Ref、关闭／退役、归还失败重试断言，并通过本批真实乱序、18 项边界检查；对应 after 的 pending Ref／GC、rejected 与 live binding 都为 0。完整阶段还确认 80 个生成文件的重复生成内容 SHA 不变。

| 验证 | .generated-checks/ 下的报告路径 | SHA-256 |
| --- | --- | --- |
| reload 事务 | windows-v8-runtime-reload-transaction/1789035091616-43836/report.json | 2d63d9dc6d6cda898051cf40a1ee0b003e3a0978e48c0792426a80a130fd914f |
| CommonJS ScriptInstance | windows-v8-commonjs-script-instance-lifecycle/1789035137850-32360/report.json | bb007cf0623db31cd6cd1a02c7579298cd69e1eec5f689e6377d31f6a3cd2568 |
| 有限会话内存 | windows-v8-runtime-long-session/1789035183426-20420/report.json | b8ba991bde8c683d04ac361e12e2d433ac59ab57dd6166211ad59a8acc4c5e23 |
| stability | windows-v8-runtime-stability/1789035216303-44948/report.json | 94ef7d05d11d91af375a9f51c3b8e0a7d4263d24f11043e18bd0a7147aa20f24 |
| soak | windows-v8-runtime-soak/1789035222635-36360/report.json | 4f82084e023443e8cfdbf83ac3fce2f72f51a7a742b750ffda8ec042b54cd892 |

reload 为 5 次成功、11 次预期失败、8 次 rollback。有限会话为 3 个独立进程，各 12 次 reload／3,000 次 dispatch、failedDispatchCount=0、teardownClosed=true；最大进程 Working Set／Private 前后窗口中位增量为 19,902,464／20,307,968 bytes。soak 为 50,000 dispatch、100 个既有稳定性观察点，末端内存增量 5,464 bytes。上述输出不用于 GodotJS 耗时比较，不当作 canonical longSession 闭合或正式性能样本。

### 38.7 审计与本批完成边界

**实测：** 最终证据审计 .generated-checks/v8-ref-notice-state/audit-1789035299791.json（SHA 1fce1a43f72509a845641a123a8482c2c82934f84fedd9c10fb0a3ce5eb2683d），对应 1789035280585-ref-notice-final-evidence-audit-44312 日志退出 0。核对四 DLL、完整 provenance 及每份 106 个源码输入、两次 RED、夹具失败、GREEN、16 个 GC 进程及日志、12+2 动态证据、完整阶段、五个运行报告、两模式 admission 与 startup receipt。原 27 份文件和 14 份动态证据备份也按封存 SHA 核对。

304 项保护清单只出现本批允许的三个 Runtime 文件、arena 测试入口、四个现有文档及四 DLL／provenance 变化；清单内 Godot 核心、Host 源码／ABI／二进制、冻结输入和旧正式证据不变。这是相关输入清单核对，不是冻结目录全量新增文件审计。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 仍为 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净；正式 run 清单保持 14 项。未提交、合并、覆盖脏成果，未同步／构建／验收冻结平台，未修改引擎或 Host，未重跑正式 benchmark、重试或补性能样本。

**完成的是 18.16 限定缺陷修复和上述 Windows 验证，不是追平或商业目标。** 下一步回到这份固定候选的正式普通 API 性能验收；必须取得新的单次明确授权，不能用正确性通过、旧 a322 数据或有限稳定性观察代替。未验证的独立重建和其他并发边界仍如实保留，不以本轮完成自动扩到引擎改造、GC 降频或冻结平台。

## 三十九、当前 Ref 修复候选的单次正式性能验收（2026-09-10）

### 39.1 单次授权、固定产物与执行

**实测：** 用户明确授权“这一次正式测试”后，只执行一次正式入口，runId 为 windows-v8-canonical-mechanisms-20260910T102832Z-40268。固定 speed release、原五对独立进程、25 个场景、每场景 20 个正式原始值及既定预算，未修改 Runtime、Host、引擎或正式工具。十个正式进程与入口均退出 0；无重试、续跑、补样、筛样或历史样本拼接。预算失败是正式报告结论，不伪造为进程失败。

**实测（本次测量身份）：** 实际加载第三十八节 speed release 0cbf6776a6b5b5cd27b71071945b9bbd99c6a0a06dc5f03267e90f740f9e5f54，69,264,384 bytes；sourceFingerprint 为 290cc5a1393e83918be3732ea3593404184225f0b2e643b6d0899068b7c08654，inputFingerprint 为 d0854ac8969e2a12b2276dd922bd6f20311271ba467bfcc7de23fe1d12a3b36f。共同宿主 SHA 为 b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f，固定 GodotJS commit 为 b1d8b3f4d4688d216657364ddc53db0813444411；双方全部进程实际为 Godot 4.6.2／V8 13.6.233.17，comparisonQualification.passed=true。不是 compact、probes 或旧 a322 的成绩。

**实测（前置准备）：** NODE_OPTIONS 与正式 Node 命令均显式采用 --max-old-space-size=1024。复用既有非计时准备诊断，仅替换预期 DLL SHA；18 个资源包含 godot.full.generated.js，最大 RSS 为 1,095,820 KiB，零 Godot 进程、零性能样本。报告 .generated-checks/windows-v8-controller-preparation/check-1LkBdp/preparation.json 的 SHA 为 e187c64550d0a9a73be769d12dc3f3f42901caa00a2bd438284640b302a30145。独立 speed admission/1789036176737-40028.json 的产物、构建版本、启动资格均为 true，SHA 为 e241437b88dbb5e5a1294fd4b19fc3a25b9f4cb7a3ab7c41525c70e1554c42a2；正式入口自己的十个最小启动预检也通过，receipt 为 startup-preflight/check-2D8Ffr/receipt.json，SHA 为 675629e7df61a15df7079b0bbffe829025a6ce401d8cbcc8f927c50670eb71c6（后两类路径相对 .generated-checks/windows-v8-canonical-commercial/）。预检不加载 Runtime，不计入正式十进程。

完整正式命令／输出／退出记录在 .generated-checks/windows-v8-call-storage-validation/1789036229223-authorized-0cb-formal-once-23976/；result.json／output.log SHA 分别为 f4ab12aa4ecac0e673e4dd70349f8e1bf3b0375b52853bed1c80b00d506023e6、b45cd8ce8718b88d6118211a5db599f9f9c45f54e5381a054b206a9ebca0d318。十进程按五个 slot 交替双方先后顺序、串行执行；均记录同一脏补丁 SHA f8cf0946aab66720808bf4129d495a880216a65d8a7da5492a6da23afa536f13，进程前后工作树身份一致。

### 39.2 实测结果与限定读法

**实测：** 下表为 JsBradge／GodotJS 耗时比，越低越快；bootstrap 上界与预算完全沿用原 contract。“通过”表示对应原有预算通过，不等于所有项都快于 GodotJS。

| 项目 | 本次几何均值 | bootstrap 上界 | 原有预算 |
| --- | ---: | ---: | --- |
| method_call／普通调用机制族 | 2.063377 | 2.101150 | 失败 |
| object_identity_cache_hit（完整返回调用） | 1.794460 | 1.806121 | 原子失败 |
| object_create_free（完整事务） | 1.388914 | 1.411389 | 原子失败 |
| object_lifecycle 机制族 | 1.310457 | 1.326552 | 失败 |
| node_parent_destroy | 1.232498 | 1.242663 | 原子通过，不代替整个生命周期族 |
| property_basic_value 机制族 | 0.983415 | 0.996825 | 通过 |
| signal_callback／signal_callable | 1.036913 | 1.075446 | 通过 |
| builtin_utility 机制族 | 0.014963 | 0.015279 | 通过；JS 本地 facade，不是 native 跨界提速 |
| variant_container 机制族 | 0.824126 | 0.839499 | 通过 |
| packed_array 机制族 | 0.678639 | 0.698055 | 通过 |
| frame_mixed | 1.126753 | 1.137496 | 相对失败，绝对通过 |
| scene_churn | 1.609072 | 1.634595 | 失败 |
| data_pipeline | 1.315249 | 1.345044 | 失败 |

**实测：** frame_mixed 的五进程最大 p50／p95 为 0.778752／1.113915 ms，满足既定 1.0／1.5 ms 绝对预算，但其相对性能未通过。五个 JsBradge 进程的 Host resolve/call reject 全为 0，不能把本次性能失败解释成测试期间 Host 调用被拒绝。

**由实测推导（仅跨 run 观察，不作组件归因）：** 与第三十三节 a322 旧候选相比，identity 完整调用耗时比由 1.998342 变为 1.794460，创建销毁由 1.564124 变为 1.388914；普通调用仍从 2.088089 到 2.063377，未消除约两倍的端到端差距。两份 DLL 之间包含 supplied frame 和后续 Ref 正确性修复，本次不是只切换 Ref 核对步骤的消融实验；不能把比值差异当成某个查询、清零、GC 或缓存的独立成本，也不能据此宣称已找到剩余差距根因。

**实测（最终判定）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 八项均为 false；longSession=null。普通调用、identity 完整调用、创建销毁、生命周期机制族和三个组合负载的相对门仍未通过。属性、信号和容器的通过不能代偿这些失败；Windows 仍不冻结，当前版本不能作为已追平 GodotJS 的版本验收。

### 39.3 原始数据、来源复核与保护边界

**实测：** 十进程共 40 份 sample／raw／log／provenance 文件的 SHA 和大小一致；25 场景 × 20 轮 × 10 进程的 5,000 个原始值，均值／分位／最大值全部复算通过。canonical 输入重建报告逐字段一致，core 逐产物和进程来源重建通过；实际版本、选定 DLL、运行顺序及时间不重叠均核对通过。只读审计退出 0，没有启动 Godot 或新增耗时值，未预设各性能门应为 true 或 false。

前三份文件位于 .generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260910T102832Z-40268/：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | ef1400a9aaf914f2ee242fc90fc2b4c982bdd89d7f4426740d84d40a6e761ca1 |
| canonical-mechanism-report.json | 2694fd75f44552af337e3fe227077775b63a9a1e8ccf14da64d3544edd6e3922 |
| godotjs-core-comparison.json | afdc3598db6ac5a3364f9b31abae863d178e54d0911777182e46df433962849e |
| 事后只读复算 audit | 582a3e59e12591e07019eac966a75fd05561aab1e4c57acaeca191e82e042a76 |

audit 为 .generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260910T102832Z-40268-audit.json；完整复核日志／退出记录为同目录下 1789037623612-authorized-0cb-postrun-audit-29264/。本次授权封存边界 SHA 为 0ae1abd23bbf41ce550058f08cffc7d5ffcedbe8d5e404b2f0c17d80e84282a0。

**实测（报告回填前审计）：** 307 项相关保护文件与 135 项 Runtime／正式工具源码输入前后 SHA 均不变；旧正式 run 清单 14 项全部保留，只新增本次一项。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 仍为 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净、原模块 junction 未变。没有改 Runtime／Host／引擎、构建冻结平台或覆盖脏成果；本节回填发生在正式采样及只读审计完成之后，不改写已封存的工作树身份。这是相关保护输入核对，不是冻结目录全量新增文件审计。

**完成边界：** 本次单次正式测试及复算完成，性能追平与商业目标未完成；授权已消耗，不继续重试或补样。本次不实施新的 Runtime 优化、引擎改造、GC 降频或批量 API。后续若要解释或改动剩余差距，仍须基于当前热路径源码和同源证据，不把旧 CPU 栈、跨 run 比值相减或未验证方案冒充当前 DLL 的原因结论。

## 四十、speed 普通方法连续区间校验减法（2026-09-10，限定实现与验证完成）

**实测（实施顺序）：** 用户要求继续后，先在最终架构 18.17 写入完整步骤、安全、包体／平台、维护、Amdahl 和产品价值合同，再修改 Runtime。封存目录 .generated-checks/v8-method-boundary/before-1789040215577-12840/ 包含 311 项相关输入、32 份文件和 14 份动态证据备份，边界 SHA 为 73c814b862ec5a3fc961551c40ccd247d5f5e93dc97cff971441fa69f954089a。main／研发 HEAD 及原 15 项正式 run 已核对；旧四 DLL／provenance 均已保留。

**实测（RED 与静态 GREEN，不是运行时或性能通过）：** 新 tests/v8-method-boundary-regression.cjs 先在旧代码上因缺少新 method-entry 接线而退出 1，完整日志为 .generated-checks/windows-v8-call-storage-validation/1789040589257-method-boundary-red-44124/。实现后 1789040812901-method-boundary-static-green-43416 退出 0，7/7 新破坏变异被拒绝；原 phase 9/9 变异、stable callback slot 和 native profile 静态门也通过（1789040910181-method-boundary-validation-static-36316、1789040910409-method-boundary-stable-slots-44476、1789040910610-method-boundary-profile-static-44880）。首次补丁工具报告 reparse point 错误但部分文件已写入，已逐项 readback 并只补齐缺失的两个测试文件，没有覆盖旧成果。

**源码事实与待验要求：** speed full callback 不再对内部 callback data 查 membership 集合；新 receiver 阶段复用本次 callback 上下文，仍先校验 receiver 地址及 epoch／generation 范围，再读完整记录。getter 后重新校验 plan／arena／epoch；Object 实参的公共 resolver 不改。speed Node setter 只省已有无重入 query 返回后的 owner／地址重复检查，其状态拒绝条件、root 切换和 query 本身保留；compact 保留原入口与 guards。新增 18 项 C++ receiver／setter guard 检查计划使 speed self-test 从 22 增为 40，compact 仍为 22；其中 setter 单测是受控元数据拒绝检查，不冒充真实 Node／GC 交错。

### 40.1 四产物重建与首轮 speed 正确性

**实测（构建）：** 四份 Windows Runtime 均单编译进程构建退出 0，共同 sourceFingerprint 为 74c662d8281b2fa96d59fa9df226baa8304a56575413131408dc93904e53c06c，每份 106 项源码 SHA 已核对。下表增量只相对本批封存的第三十八节四产物，不从源码行数推算。

| 模式 | bytes／本次增量 | DLL SHA-256 | inputFingerprint |
| --- | ---: | --- | --- |
| compact release | 65,337,344／0 | 20903723da1463c5998e9c17dfb7517c90870198f87175b59cc5b9f579136742 | b7156d90ed74fe2994a5ad65859e041d818155abfc62a9519dfa62af92a6aaa4 |
| compact probes | 65,720,832／0 | 7f93069c39f93e3185e41dd3783a575a5f884b3a9cb0dfdb4e1e5fb634450e83 | 45df2a211c7244a4b57b4d34f0546e061b97d94e660db4ab8d6b69a2eb6194ce |
| speed release | 69,120,512／−143,872 | 8bb5ad9210a0230f5ea01e5707826791350b2d1b45685643bf43c7b930ccc3db | c4b903f8087d0d25b3ac2f1d2335899d36277e9197d25490345f0bd8c1281438 |
| speed probes | 69,539,840／−135,168 | 8231c94a4f803bb8b6ea1eb6d26e1807a405034971bc90d3a08b2ad30bf39981 | cfc7a43996c7b34f5acc0336417bb91bcdb7aaee59491eb12b0d3ba0793c22c2 |

完整 provenance 的文件 SHA 按表中顺序分别为 839303c25bdb6d90374baee951a9ef57b2c89ad314affc69f063d3ae7f9d6d15、c58e7b0d568758399181af069106ec388450fd31ceb1fe4fd7d1e9fc17e3d2ce、3baec9841b5ec362eacbe0ea33478e925c8babee590f4f16cee9235449bb2e06、c8219f0635ef59c9682d9f6e50d875367ee747876004c18e8d726580f7427e6a。speed release／probes 分别净减 140.5／132 KiB，compact 两份大小不变；这不是性能收益证明。

**实测（首轮 speed）：** 既有 test:v8-speed-correctness 全入口退出 0，日志 .generated-checks/windows-v8-call-storage-validation/1789041474040-method-boundary-speed-correctness-3892/。release／probes 的 safety、session、binding-plan 与 arena 均通过；speed 两个 arena session 的 phase self-test 为 40／40，method-entry view 的实际 sizeof 为 40 bytes，原 Ref 乱序／迟到／退役及 Node 回收断言仍通过。普通 8,192 次、identity 2,048 次的 recordContextValidationCount 均为 0，callbackContextValidationCount 为原 9,216／2,048；Node query 仍为 8,200／2,056（含原固定安全点八次），没有降频或失败。

### 40.2 原固定 Ref-GC 16 进程

**实测：** 原 owner／worker × compact／speed × release／probes × 有／无额外 JS 引用的 16 个固定进程全部正常退出 0，report.ok、preserved、identity、converged 均为 true，checksum=36668。8 个 probes 进程观察到 major GC 计数增加；8 个 release 没有独立 GC 计数，不伪造该指标。未改变分配量、断言、超时或压力，没有重试或挑选结果。四组 boundaryUnchanged=true，原始日志与精确 DLL／provenance 一并保留。

| 模式／生产者 | .generated-checks/v8-ref-gc-publication-runs/ 下目录 | summary.json SHA-256 |
| --- | --- | --- |
| speed／owner | 1789042036218-44244 | db0c3fe0fd98ce3dfc02d5265c3ef0b4d1153fa7d1e81be28a139a632ebff019 |
| speed／worker | 1789042145736-26168 | 2494a2c3a70ea03786ad5d94029dda92ad3ba7c61c3d71068bb2c6c3ca3c4bf5 |
| compact／owner | 1789042283677-27616 | 9bc465121bac0665b0272005ae068f2e1d238802642ca9c97c16cd51f9a26642 |
| compact／worker | 1789042339021-40968 | 34d72f55f1b1a43d454d5454105f0463cb8eb40a214b1d9d7598130d87ec8ac5 |

worker 使用实际不同 Godot 线程取得 Ref，nativeReferences=2、pendingRefTransitions=1 后执行原用例。16 进程最大观察 Private／Working Set 为 863,608,832／787,709,952 bytes，低于原 1 GiB 轮询终止阈值；不是操作系统硬上限。上述有限用例不是全部并发组合证明，也不是性能样本。

### 40.3 完整 Windows 阶段与保留的静态失败

**实测：** 首次完整阶段 1789041671488-method-boundary-full-windows-stage-9040 在 v8-native-slot-kernel-regression 的静态接线断言退出 1：断言仍要求旧 snapshot／receiver helper 名称。只把该测试的两处名称对齐到本节新入口，保留转换、重入再验证、Object 实参、arity、native 调用及 Node 后同步的顺序要求；没有再次修改 Runtime 或重建 DLL。修改前全文补充备份为 .generated-checks/v8-method-boundary/kernel-contract-before.cjs，SHA 65d1996b7704ca7d7405478fdcfa4198c523e34079725b22cde2046a4a4e6bdd，最终审计确认除两处名称替换外字节完全一致。原失败完整保留，不当作 Runtime 动态失败或删去失败记录。

**实测：** 对齐后的完整入口 1789042565201-method-boundary-full-windows-stage-aligned-2472 退出 0，result.json SHA 为 15c09b767fc2a7bbf3350cedd8adca3c9c7b79688365f609e70ecd96d0faa320，output.log SHA 为 8d57a0b8aeb8ade1340cdfa48c4c686770d17bbe7349ffbee47da988f4bdfe71。日志内 stock-reject 缺少 Host 接口仍是原有负例。compact／speed 共 12 份 safety／session／binding-plan 证据和两份 arena 均绑定新 DLL 并通过；compact phase self-test 仍为 22，speed 为 40。该完整阶段的资源测试使用 compact，不将其转称为 speed 已单独完成完整资源阶段。

| 验证 | .generated-checks/ 下报告路径 | SHA-256 |
| --- | --- | --- |
| reload 事务 | windows-v8-runtime-reload-transaction/1789043378183-16532/report.json | fd4b0e4ea846f3ea26f84030f0d78d58775b3f730ef71fb28009473daf6ed450 |
| ScriptInstance 生命周期 | windows-v8-commonjs-script-instance-lifecycle/1789043437812-20992/report.json | d7c33958e249e68ae1a468efd297c95349b9b5a37b0e17d84f2eab048750147b |
| 有限会话内存 | windows-v8-runtime-long-session/1789043495090-45800/report.json | 6dbb00977fc94c3d908ed775a076d9100c7da9dee0aa31aebb3dfb4bb7dd1319 |
| stability | windows-v8-runtime-stability/1789043531768-26760/report.json | 29e9c23dcea0b6b3cea98a585a5a376a9a9f862cbf6a26cfcc7b38b346e30c97 |
| soak | windows-v8-runtime-soak/1789043538517-39040/report.json | a9dd2d0438cc5a35368b32d02e74bc12edd9681b098149ab92c405a1643d9aee |

reload 为 5 次成功、11 次预期失败、8 次 rollback；3 个有限会话进程各 12 次 reload／3,000 次 dispatch，failedDispatchCount=0、teardownClosed=true。最大进程 Working Set／Private 的前后窗口中位增量为 18,513,920／19,443,712 bytes。soak 完成 50,000 dispatch／100 个既有稳定性观察点，末端内存增量 5,464 bytes。不能拿这些观察的耗时输出替代正式 GodotJS 对比，也不自动关闭 canonical longSession。

### 40.4 可选模式与非计时准入

**实测（编译形态）：** 读取八个实际 COFF 对象文件的定义符号，确认新 method-entry snapshot 和 receiver 阶段函数只在 speed release／probes 中定义，compact 两份均无这些定义。未重链接或生成新符号 DLL；这不是完整机器码成本归因。证据 .generated-checks/v8-method-boundary/objects-1789042164822.json，SHA 1a33b5017cf71d8fececbb21e785f85cc4624539158134b6646d4f9eb4f8bfa4。

**实测（准入）：** compact 与 speed 均退出 0，artifactsValid、preSamplingVersionQualified、startupPreflightQualified=true，blockers=[]。对应 admission/1789043388226-35052.json（SHA 08a1f3341c80fbad2704fbb98a46fd5c1ec3355a8279a7954b95de44a2966778）与 admission/1789043430482-18984.json（SHA 06d69c97cd211cf0eb2bcfedf410e7416f5fe933677fceff66e7df5c5169fe22），路径相对 .generated-checks/windows-v8-canonical-commercial/。每模式十个最小启动预检不加载 Runtime；runtimeLoaded=false、runtimeVersionsVerified=false、timingStarted=false、rawSampleCount=0、formalProcessCount 双方均为 0。它们不构成新正式性能成绩。

### 40.5 最终证据、边界与尚未完成项

**实测：** 最终审计 .generated-checks/v8-method-boundary/audit-1789043683806.json，SHA 25ecc5280edb5ab1b99fbcfb5ce5d87b2d7f76d7a611955092abb08b55f16442；执行日志 1789043659412-method-boundary-final-evidence-audit-40020 退出 0。核对四 DLL／完整 provenance／各 106 项源码、原 32 份备份和 14 份历史动态证据、16 个 GC 进程及原始日志、12+2 动态验证、两模式准入、完整阶段和五份资源报告，并复核 COFF 对象 SHA 及补充 kernel 测试备份。没有用旧 DLL 的动态数据代替新产物。

311 项相关保护清单只出现本批三个 Runtime 文件、既定测试／三个现有文档与四 DLL／provenance 的变化；补充 kernel 静态门文件另经精确两处名称替换核对。清单内 Host／引擎源码和二进制、冻结输入、旧正式证据均未变；正式 run 清单仍为 15 项。main 保持 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 保持 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净。未提交、合并、覆盖脏成果，未同步、构建或验收冻结平台。这是相关输入清单审计，不是整个冻结目录的新增文件审计。

**完成的是 18.17 限定步骤减法与上述 Windows 验证，不是性能追平。** 新 speed release 8bb5ad92 没有正式性能结果，不能继承 0cbf6776 的数字，也不能由少了三项操作／140.5 KiB 推导速度。Node 状态查询事务仍存在，未启用 const／方法白名单、GC 降频、引擎改造或新身份缓存。后续限定独立审查见 40.6；新输入独立重建及未覆盖的并发／完整商业边界仍开放，不执行未经单次授权的正式采样。

### 40.6 固定候选的独立审查与控制器准备（2026-09-10）

**实测（独立源码审查，不是重新测试）：** 用户同意先由独立审查 agent 检查这次三个 Runtime 文件的增量。method_boundary_review 对照本批 before 备份、当前源码、slot／plan 的注册与关闭、getter／GC、Host query 的完整调用链和已有 speed 动态证据，未发现此次增量新增的阻断级安全／正确性问题。结论是保持 8bb5ad92 不变，进入既定正式测试资格流程；不因审查继续改代码、重建或重复完整正确性测试。整理记录为 .generated-checks/v8-method-boundary/independent-review-20260910.md，SHA aa8f687b36b8b6e3bbf308b88bc6e3ce405ba03dc28d845eba516342bf9e6242。

**审查的条件与边界：** 受信 Data 仍受 slot owner／isolate／kind／role／epoch／tombstone 检查；slot 与计划本体不随集合扩容移动，IsInUse 拒绝和 isolate 先销毁、arena 后释放保护借用。潜在 JS 转换后重新 admission，receiver 的地址和 captured generation 校验保留；primitive 转换可能发生 GC，但不执行用户 JS，也不自行销毁方法计划或进行 owner record 回收。Node query 传 nullptr binding callback，不进入创建回调；后续原生状态读取不调用 JS／Runtime 安全点，因此此次 record-ABA 合并前提成立。

**不得扩大为原生并发销毁证明：** Object binding mutex 只覆盖 binding 查询，退出该函数后才读取其他状态；它不是原生 Object 的 lifetime pin。任意外部线程同时销毁 Object 与 owner query 的安全性没有由本次审查证明，旧 owner／membership 检查也不能提供这种保护。第三方 Host 替换或新增回调／销毁行为必须重审；新增 setter 六项仍只属于 guard 单测，不冒充真实并发交错。以上限制不作为本次增量的新阻断，也不从商业未闭合项中删除。

**实测（原证据复核）：** 主代理重新读取关键关闭次序与 Host/mutex 范围，现有只读审计再次退出 0：.generated-checks/v8-method-boundary/audit-1789045791766.json，SHA 仍为 25ecc5280edb5ab1b99fbcfb5ce5d87b2d7f76d7a611955092abb08b55f16442；日志为 1789045777446-method-boundary-review-evidence-check-28996。四 DLL／源码指纹、14 份动态证据、阶段结果、备份与 15 项正式 run 未变；没有运行 Godot 或重采原测试。

**实测（非计时准备）：** 复用既有完整 bundle／输入证据准备链，仅替换预期 speed DLL SHA，显式使用 NODE_OPTIONS 与 Node 参数 --max-old-space-size=1024。1789046265421-method-boundary-reviewed-controller-preparation-31220 退出 0，18 个资源包含 godot.full.generated.js，最大 RSS 为 1,092,496 KiB；godotProcessesStarted=0、rawSamplesPublished=0、timingCollected=false。报告位于 .generated-checks/windows-v8-controller-preparation/check-apTtHi/preparation.json，SHA 为 2f09b194f9ca71620d5947093e329a56257793595c78191734eb641295d0a36b。此准备没有加载 Godot、创建正式 run 或消耗正式测试授权；实际准入和启动环境仍须在新获授权的正式执行前按原流程核对。

## 四十一、8bb5ad92 的单次正式结果：普通调用改善，整体仍未达标（2026-09-10）

### 41.1 授权、执行与精确身份

**实测：** 用户在明确的“一次固定五对、不重试、不补样”问题后回复“授权”。本轮只启动一次正式入口，runId 为 windows-v8-canonical-mechanisms-20260910T133120Z-43308，固定 speed release、原 25 场景／20 轮／五对独立进程及全部既定预算。十个正式进程和入口均退出 0，实际先后顺序按 slot 交替；没有重试、补样、筛样或拼接历史值。本轮未修改 Runtime、Host、引擎或正式统计工具。

实际测量第四十节的 speed release 8bb5ad9210a0230f5ea01e5707826791350b2d1b45685643bf43c7b930ccc3db，69,120,512 bytes；sourceFingerprint 为 74c662d8281b2fa96d59fa9df226baa8304a56575413131408dc93904e53c06c。共同宿主仍为 b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f，固定 GodotJS commit 为 b1d8b3f4d4688d216657364ddc53db0813444411。全部实际进程均为 Godot 4.6.2／V8 13.6.233.17，comparisonQualification.passed=true，不是 compact 或 probes 的成绩。

**实测（本轮前置）：** NODE_OPTIONS 与正式 Node 命令均显式采用 --max-old-space-size=1024。完整准备链 check-KNUBV4/preparation.json 退出 0，18 个资源包含 godot.full.generated.js，最大 RSS 1,071,968 KiB；零 Godot、零样本，SHA 为 5474f6b70f03587dd4d6d3be996ee2c597425b21224fe66351c1baed2de81729（路径相对 .generated-checks/windows-v8-controller-preparation/）。独立 admission/1789047150317-18376.json 产物／版本／启动资格均为 true，SHA 4e80149248ab2ee1a2f80e40aa7669c420d8e8fa95408f3375c3885037e3efd5；正式入口自身的十个启动预检通过，receipt 为 startup-preflight/check-2MrFwP/receipt.json，SHA 777bb9d85196478e14445fd2a032af609bee3be74eea2bab396150889c1c1131（后两路径相对 .generated-checks/windows-v8-canonical-commercial/）。启动预检不加载 Runtime，不计入十个正式进程。

命令／完整日志／退出记录位于 .generated-checks/windows-v8-call-storage-validation/1789047327577-authorized-8bb-formal-once-18440/；result.json／output.log SHA 分别为 952f1f13666614cf1717916a6075ec6edb27f4538babdf63fad5b26d9219296c、4f812b22ae26d13b02c1fbb335c1648628c58d878a2ea7eb0267db1dc42a0af4。十个进程均记录同一脏补丁 SHA 07d6b1cd221d2bc4d250fc15640c34a8abf59f8abfb399e4ae8d740b86d2ef47，进程前后工作树身份一致。五个 JsBradge 进程的 Host resolve/call reject 全为 0。

### 41.2 正式数值与判定

**实测：** 表中是 JsBradge／GodotJS 耗时比，越低越好；上界沿用原 bootstrap 规则。“通过”只代表对应预算通过，不表示全部场景稳定快于 GodotJS。

| 项目 | 上次 0cbf6776 均值 | 本次 8bb5ad92 均值 | 本次上界 | 原预算 |
| --- | ---: | ---: | ---: | --- |
| method_call／普通调用机制族 | 2.063377 | 1.861794 | 1.922799 | 失败 |
| identity 完整返回调用 | 1.794460 | 1.662810 | 1.699594 | 原子失败 |
| object_create_free 完整事务 | 1.388914 | 1.304914 | 1.360575 | 原子失败 |
| object_lifecycle 机制族 | 1.310457 | 1.264925 | 1.294099 | 失败 |
| signal_callback／signal_callable | 1.036913 | 0.938693 | 1.068558 | 通过 |
| property_basic_value 机制族 | 0.983415 | 0.966949 | 0.990210 | 通过 |
| builtin_utility 机制族 | 0.014963 | 0.014772 | 0.015051 | 通过；JS 本地 facade |
| variant_container 机制族 | 0.824126 | 0.910743 | 0.940347 | 通过，但跨 run 耗时比不利 |
| packed_array 机制族 | 0.678639 | 0.698095 | 0.716326 | 通过 |
| frame_mixed | 1.126753 | 1.081190 | 1.121211 | 相对失败、绝对通过 |
| scene_churn | 1.609072 | 1.515834 | 1.569378 | 失败 |
| data_pipeline | 1.315249 | 1.445864 | 1.495129 | 失败，跨 run 回退 |

**实测：** frame_mixed 的五进程最大 p50／p95 为 0.734453／1.120828 ms，满足原 1.0／1.5 ms 绝对预算，但未满足相对预算。首次物化 1.117748／1.155153、显式 free 1.144839／1.175551、父销毁 1.166301／1.193937 通过各自原子门，不能代替生命周期族闭合。信号均值低于 1、上界高于 1，不能写成“已证明稳定快于 GodotJS”。

**由实测推导（跨 run 观察，不作单组件归因）：** 普通调用耗时比下降约 9.77%，identity 下降约 7.34%，创建销毁下降约 6.05%；混合帧的约 4.04% 变化仍落在既定约 5% 容差内，不单据此声称稳定提升。相反，data_pipeline 耗时比上升约 9.93%，Variant 容器族上升约 10.51%；原始结果全部保留，不因为仍通过某个预算而隐藏不利变化。不能把这些比值差异拆成 callback 哈希、线程检查、Node query 或缓存的独立纳秒成本，也不凭本轮推断数据管线回退原因。

**实测（总判定）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 八项均为 false，longSession=null。普通调用仍需 GodotJS 约 1.86 倍耗时，identity 约 1.66 倍；三个组合负载的相对门都未通过。当前不是已追平或全面提速的验收版本，Windows 不冻结，不能以信号／属性／容器或绝对帧预算通过代偿这些失败。

### 41.3 原始证据、边界与授权完成

**实测（只读复核）：** 40 份 sample／raw／log／provenance 文件 SHA 与大小一致；25 场景 × 20 轮 × 10 进程共 5,000 个原始耗时值的均值／分位／最大值复算通过。canonical 输入重建报告逐字段一致，core 逐产物／provenance／进程来源重建通过；十个不同 PID、交替先后与串行执行核对通过。该审计不启动 Godot 或产生新的耗时值，未预设任何性能门必须通过。

前三份文件位于 .generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260910T133120Z-43308/：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | 71787328f6cc4cc86d7a9efb51b23dd4bf3734767cf029b46ba0b0094796c15e |
| canonical-mechanism-report.json | 34f977cdba914059166afbd853d3b3b95addca4ff0e485d448e36d9fc9c632b5 |
| godotjs-core-comparison.json | bb85c4b4eb69e99841e0ec77db0267ca61117480102df5f3603b9699991f0a54 |
| 事后复算 audit | 8e99a32de397ff1356498e2147b540f2bc198dc4d8c3c8b5ef0549ea266d6e44 |

audit 路径为 .generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260910T133120Z-43308-audit.json；复核日志 1789048788058-authorized-8bb-postrun-audit-27236 退出 0。单次授权封存边界 SHA 为 4274bd4f2c97dd2986878c71831ca3141cc97d1ee5a47f5680a776b5abb8c3b5。

**实测（回填文档前）：** 317 项相关保护文件、135 项 Runtime／正式工具输入均前后不变；原 15 项正式 run 全部保留，只新增本次一项。main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 仍为 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净，原模块 junction 未变。没有修改 Runtime／Host／引擎、提交／合并或构建冻结平台，脏成果保留。文档只在采样与复核结束后回填，不改写已封存工作树身份；此处为相关输入清单审计，不是冻结目录全量新增文件审计。

**完成边界：** 本次单次正式测试及复算已完成，授权已消耗，不能继续重试或补样。实际有改善也有回退，当前减法不足以实现追平目标。Node 查询事务仍在，不能由此直接断言它占全部剩余差距；本轮不据汇总数字继续修改 Runtime、扩大生成、改引擎或取消必要 GC。

## 四十二、固定候选的双边 CPU 归因（2026-09-10 至 11，诊断完成）

### 42.1 原定范围与解释纪律

**范围：** 用户同意沿现有主干继续优化；本批先补充当前 8bb5ad92 与固定 GodotJS／共同宿主 b5175a04 的同负载 CPU 调用栈证据。只新增隔离诊断、符号和证据，不修改 Runtime／Host／Godot 源码，不覆盖现有 DLL／宿主，不构建冻结平台，不运行 canonical、不输出新的 ns/op 或双方性能倍率。

**固定用例：** ordinary 为与正式 method_call 相同的单一 Node3D.getChildCount()/get_child_count() 零实参循环，不混入 setProcess 等其他签名；正式数据管线直接复用既有 workload-runtime-source 的两种 API 表达和完整规模，每次600轮，保持全部容器与 TypedArray/PackedArray 操作和校验。CPU 采样前在各自独立进程准备、预热，按标记开始／停止 ETW，保留 PID、实际版本、命令、源码／产物 SHA、退出、语义结果与原始 ETL。追加的循环仅为获得栈样本，不进入正式统计，不将不同循环的样本数相除当吞吐倍率。

**符号资格：** 当前宿主没有现成 PDB/MAP。仅从现有构建图／对象文件获取链接参数，在独立目录重链接符号副本，不执行编译器或覆盖原文件；SConscript 在解析期的自动写入只在内存捕获，其他外部写入拒绝。副本 .text／.pdata 的 RVA、大小、字节必须与原产物完全一致，否则相应 MAP 不可用于归因。保留缺失、ICF 别名和未知帧，不靠最近符号强行归类；既有旧 DLL 的 MAP 不继承。

**安全与解释约束：** 只停止本次成功创建的 ETW 会话，不取消用户既有 Kernel Logger；各诊断进程有超时／固定次数，所有失败和不完整采样保留。记录 lost events/buffers，丢事件不伪称完整证据。优先按实际阶段划分互斥样本，inclusive 可重叠、不得相加，不从原正式总分相减猜组件成本。源码调用图解释栈，不用栈名替代线程、ABA、GC 或回收证明。

**成本与四平台边界：** 本批无生产步骤删除、发行包体增量为零；符号副本／ETL 是诊断磁盘开销，单独保留。只在 Windows 运行，Android／微信／抖音仍冻结；不把 Windows 栈结果外推到其他 ABI 或 JS/WASM 后端。维护面为固定负载适配、受控 ETW 与符号证据，不新增 identity 缓存、listener 或引擎状态镜像。Amdahl 的可删比例尚未知，诊断不承诺追平；只有后续确认可删除的完整步骤才进入设计。参照补齐后的产品价值仍是合格的普通 API 性能、可选体积、构建诊断、reload 与稳定性，不把“多一份分析”当产品收益。

### 42.2 固定产物、真实进程与符号资格

**实测：** 四个非计时 smoke 后，各执行一个 ordinary／data CPU 诊断进程，共四个 ETW 记录；均退出 0、failure=null。ordinary 预热 2,000,000 次、诊断循环 32,000,000 次，checksum=32,000,000。data 预热 20 batch，诊断 32 batch、每 batch 600 轮；纯 JS 公式的每 batch 校验为 46,896,368，双方结果均为 1,500,683,776。没有计每调用耗时、调用 canonical、补正式样本或重采 ETW。以下目录均相对 .generated-checks/windows-v8-dual-native-cost/；当前分类只使用 attribution-v2.json。

| 诊断目录 | PID／Windows 主线程 TID | 主线程样本／含栈样本 | attribution-v2.json SHA-256 |
| --- | --- | --- | --- |
| 1789058030867-godotjs-method-17328 | 28504／45256 | 4097／4096 | 35b2674b3f93a26d7834924f21f90c4ff8201e139609b772d15ae885e9a0c5a5 |
| 1789058046565-jsbradge-method-19256 | 25664／24508 | 6175／6173 | 1417c5eeccc3b9eaf04430ed5641345b5917708ab196bcf3bf6c3bf13d8025ad |
| 1789058064237-godotjs-data-15812 | 32644／32676 | 17212／17212 | 3762359eb4ccf9e074faab0dc2fe45c5fecd67d04d011e4ae07d26d384e6ed9a |
| 1789058099522-jsbradge-data-26500 | 43812／33028 | 23458／23456 | 537cf908919179577be39bbe560a7f6e8ab80faf9023b8cd90f7ef85c9431278 |

主线程由独立进程句柄下唯一最早创建线程确定，并与 ETW thread 事件交叉核对；不是选采样最多线程。Godot 报告的 caller/main ID 也一致。四份 ETL lost events／buffers 均为 0；记录窗口仍含阶段打印和工作前后少量轮询，不能把全部 mainSamples 当成纯业务函数的精确时间。

**实测（符号）：** 共同宿主符号见 .generated-checks/v8-dual-cost-symbols/1789055782756-40112/witness.json，SHA 7674c58f919c598dbf32394f44aeaa940452b07b2b162b6568d491ce29023196；Runtime 符号见 .generated-checks/v8-native-cost-symbols/1789056203610-42360/witness.json，SHA df72fd38a51e7ba262fe27a6408c207cf92433d8c39a0a3e3b73d4eba518172e。两份隔离重链接副本与原 b5175a04／8bb5ad92 的 .text、.pdata RVA／大小／字节全部一致，审计再次解析 PE 复核。只执行链接器生成副本，未运行编译器、替换原产物或修改源码。

**实测（资源观察，不是性能对比）：** 四进程最大 Private／Working Set bytes 依表顺序为 41,578,496／69,582,848，392,462,336／415,608,832，401,428,480／402,956,288，467,709,952／513,290,240。monitor 的 2 GiB 与 180 秒是 250 ms 轮询检查阈值，不是操作系统硬内存限制；另有 240 秒外层 watchdog。监控仅针对本次已启动进程句柄，ETW 只停止本次成功创建的会话。

### 42.3 普通方法：后处理和校验是实际成本，不是全部差距的解释

**实测：** ordinary 栈分类以最内层 JS→native 普通方法 callback 为边界，不包含外层 GDScript→Runtime 的 MethodBind。下表是各自普通方法栈内互斥分类的样本数；分类包含对应函数及其子栈，并非每项精确可删耗时。

| 分类 | GodotJS（3254 个普通方法栈样本） | JsBradge（5464 个） |
| --- | ---: | ---: |
| Node 后处理，含 token 复核与状态同步 | 0 | 1511 |
| 入口／receiver 验证 | 1715 | 1306 |
| 引擎调用 | 512 | 597 |
| 参数／默认值准备 | 2 | 95 |
| 返回转换 | 233 | 164 |
| 其他／内联未分解／未知 | 792 | 1791 |

**实测（源码对照）：** JsBradge 的 v8_signature_native_method_call 在 Host 调用之后执行 refresh_v8_typed_node_tokens_after_native_call；arena 校验 token 后经 query_binding_state 读取真实 Node 状态，再应用 roots。Host 仍经 Object::get_instance_binding 的 binding mutex，不是简单读取一个布尔值。getChildCount() 没有 supplied 参数，但其 Godot 签名仍有默认参数准备；不能把“零 supplied”写成 native 内核完全无参数工作。

GodotJS 的 _godot_object_method 从 External 取 MethodBind，js_to_gd_obj 经 verify_object→自身 object_db_.has_object 校验，再准备实际参数并 MethodBind::call，之后转换返回。它也执行 receiver 校验；不能把它描述为不校验或零成本安全。当前源代码中没有 JsBradge 这一套每调用 Node 挂接状态/root 同步，双方既有非 Ref Node root 合同的差异仍见架构 13／18.5，不能为了抹平成本取消 JsBradge 的孤儿 Node GC。

**由实测推导：** Node 后处理分类约占 JsBradge 普通方法栈样本的 27.65%，说明值得优先研究其责任边界；它不是“可安全删除 27.65% CPU”的证据。Host query 自身 inclusive 为 806，不能再与 1511 相加。不能将两进程样本数相除产生新速度比，也不能乘正式 1.861794 推组件纳秒或预测追平。普通方法还有入口、receiver、Host 与未分解成本；这轮没有证明 Node 同步足以解释全部剩余差距。

### 42.4 数据管线：已解析的热点位于另一条调用链

**实测：** JsBradge data 的 23,458 个主线程样本中，普通方法 callback 栈样本为 0，Node 后处理分类为 0；参数转换分类 6,234，其他／内联未分解／未知 16,409，引擎调用分类 736，入口分类 79。GodotJS data 的主线程样本为 17,212，普通方法栈样本为 2,820；同一 GraphEdit.connections 属性负载在双方进入的回调路线不同。采样为零不是全部执行指令的计数证明，不能写成绝无任何该类操作。

**实测（重叠 inclusive，仅用于定位）：** JsBradge Dictionary set／get／erase 回调分别为 5,019／4,574／2,119，V8 Utf8Value 构造为 2,103，is_v8_native_variant_wrapper 为 1,326，GraphEdit.connections 原生 setter／getter 为 885／658。它们相互重叠，不能加总。ntdll 的 self 样本 5,363 没有系统函数符号，不能全部叫作 malloc；动态/JIT/未映射 self 为 1,225。MAP 存在 ICF 共址：CowData<char16_t> 赋值首名也对应多种 CowData 引用函数，GodotJS 的某些模板首名看似菜单／解析器，但不能据首名声称这些业务正在执行。另核对 IsExternal 与 Utf8Value 构造各自 MAP 地址无同址别名；保留未解析部分，不把 v2 分类包装成完整 CPU 成本模型。

**实测（源码对照）：** Dictionary get／set／erase→convert_variant_argument→v8_value_to_godot_variant→try_v8_scalar_value_to_godot_variant；其中 String 进入 v8_value_to_godot，实际执行 V8 Utf8Value 后再 String::utf8。两处 PackedStringArray 输入也独立执行同样中转。godot-cpp 的 String::utf8 再调用引擎 UTF-8 解码接口。普通 String helper 未传已知长度，当前 Godot append_utf8 在负长度时还会执行 strlen。

固定 GodotJS 的 JSB_UTF16_CONV_PREFERRED=1，Helper::to_string 使用 V8 String::Value→String::utf16；TypeConvert 的 STRING 和动态 Variant 转换另有已有 StringName 缓存命中分支。**本轮没有缓存命中计数，不能宣称 data 的特定 key 全部命中，也不能以 StringName 拷贝样本反推命中率。** 动态命中分支返回 STRING_NAME，而 JsBradge 当前 primitive String→Variant 是 STRING，不能盲目照搬而改变公开类型。Godot UTF-8／UTF-16 解码均有 NUL/BOM 行为，仅补长度不等于修复 NUL 语义；替换编码必须做逐输入差分。

**由实测推导：** 统一普通 String 输入、去掉中间编码有源码和栈上的双重依据，属于可单独验收的实现减法；它不能解释零 supplied 普通调用，更不能由当前候选的一次 trace 确定 data 跨正式 run 回退的原因。数值分类、wrapper 校验／物化、容器与 Godot 操作也有实际成本，本节不将全部 1.445864 耗时比归因于字符串。

### 42.5 工具修正与失败保留

**实测（诊断工具，不是 Runtime 回归）：** 符号准备前四次目录 1789054878066-31148、1789054994159-11060、1789055126213-21220、1789055387677-28272 保留于 .generated-checks/v8-dual-cost-symbols/。前两次审计误拦截空设备 NUL；随后分别遇到 SCons -n 后 executor 已释放和 hook 返回空目标。最终在构建图已读、builder 未执行时捕获链接参数；SConscript 自动生成文件写入只在内存接收。日志中 dry-run 的 Compiling 文本不能冒充运行过编译器。

两个早期 GodotJS smoke 1789056319752-godotjs-method-28548、1789056756300-godotjs-method-25572 超时保留。实际先缺 flush，之后确认 release 的 console.log 被 JSB_MIN_LOG_LEVEL 编译条件跳过；不能把两次均说成 stdout 缓冲。仅修夹具为 Godot print 阶段标记，再取得四个成功 smoke；不改 GodotJS。成功 smoke 仍是旧证据 schema，没有后来补入的 runner/monitor/contract seal 字段；它们的原记录、实际 entry SHA、checksum 和 stdout 保留，不事后伪造字段。

首版 attribution.json 把外层 GDScript→Runtime MethodBind 错计为 JS→Godot 引擎工作，使 JsBradge data 的引擎分类达到错误的约 97.9%；该结论撤销。v2 仅重读原 events.csv，在普通 callback 边界截断，非普通 data 不再按泛化 MethodBind 归引擎，并补 scalar 参数转换分类。四个 ETW 不重采，旧 v1 不覆盖。v2 复算日志 1789058780026-dual-cost-attribution-v2-42048 退出 0。分类是有优先级的栈匹配，剩余未知显式保留。

最终审计首次 1789059577633-dual-cost-final-evidence-audit-40816 因把旧 smoke 当成已有 expectedChecksum 字段而退出 1；只调整审计读取旧 schema，继续对实际值与固定公式核对，不改 smoke／trace 或运行新进程。

### 42.6 证据审计、架构判断与下一工作包

**实测（文档回填前）：** .generated-checks/v8-dual-cost-audit-before-docs-1789059653298.json，SHA 8b60f6e45534cbfbc5bb8d796c16faa3907de65965c125ec610c0a94760ff9da，日志 1789059643399-dual-cost-final-evidence-audit-aligned-34832 退出 0。364 项保护文件均未变；四 smoke／四 trace 的 72 项原始文件、两份符号见证、PE 代码与展开段、实际 DLL、退出／checksum／主线程、ETL/CSV/v2 哈希复核通过。正式 run 仍为 16，最新仍为第四十一节；不是新的 5,000 值复算或 formal 采样。

main 保持 c17d284652206d48a49c8a8095776f5898c6d383，研发 HEAD 保持 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34、分支 codex/full-commercial-framework；固定 GodotJS checkout 干净。Runtime／Host／Godot 源码和原产物未改，脏成果保留，未提交／合并，未同步、构建或验收冻结平台。这是相关保护清单，不冒充所有目录的全量新增文件审计。

**由实测推导（工程选择，不是性能承诺）：** 保留外部 pointer map、不可变 BindingPlan、共享 typed 调用器、compact/speed 与框架自动生命周期主干。已通过的属性／信号／容器等预算与真实调用图不支持“整条独立 Runtime 路线无价值”的结论；普通调用仍失败，也不支持“现有热路径已经合理到无须修改”。架构 18.18 的普通 String 输入共享转换已在可选 speed 中去掉短字符串 UTF-8 中转，覆盖方法／Variant／PackedStringArray，不增加缓存、不改测试 key 或业务 API、不改 Node/Ref GC；非计时差分、路径计数、新 DLL 和 Windows 正确性验证已完成，正式性能另需新的单次授权。

**未验证、不能写为结论：** 该工作包的实际速度／包体变化、普通调用安全去除 Node 后同步的方案、data 跨 run 回退的单一原因、追平／超过全部 GodotJS 场景。本轮没有新 DLL、没有性能提升交付；八项闭合标志继续为 false，不启动 Layer 3 来代偿普通 API 失败。

## 四十三、普通 String 输入共享转换：Windows 非计时完成（2026-09-11）

**范围：** 本节记录架构 18.18 的已实施 Windows V8 speed/compact 变更。只修改 Runtime、既有 test-probes 计数和非计时验证接线；未修改 Godot Host／引擎／GC／identity 协议，未构建冻结平台，未启动正式 benchmark。

**实测（授权与保护）：** 用户按 18.18 已写定设计要求继续后实施。先封存 `.generated-checks/v8-string-input/before-1789104074015-55500/boundary.json`（SHA `7932189f28ac6da81de13e5bd0900e960cbe29454d9f9f7ef456b18d85840367`），含 438 项相关保护输入、41 份文件备份及 14 份旧动态证据副本；四份旧 DLL／provenance 均可追溯。sourceFingerprint 仍由现有构建器对 106 项 Runtime 源码计算，不拿 Git HEAD 代替脏源码身份。

**实测（实现与产物）：** 新共享入口 `read_v8_primitive_string` 覆盖普通 String 参数、primitive String→Variant、通用与 typed PackedStringArray 输入。speed 使用两个各 257 元素的局部数组：V8 `WriteV2` 写入 uint16_t 数组，兼容检查循环复制到 char16_t 数组，再经 Godot UTF-16 接口构造；不强转这两种 C++ 字符类型的指针。compact 保持 UTF-8 路径。NUL、需要解释的开头 BOM、孤立代理项、超长输入和非 primitive Value 使用原路径；内部 U+FEFF 作为普通字符处理。四份产物均由同一 sourceFingerprint `9bf40ebf7866b0894b3ecebd7246f7caf1bebafeb42977c3469e1b3b40734dd3` 生成：

| profile | SHA-256 | bytes | 相对封存旧产物 |
| --- | --- | ---: | ---: |
| compact release | `ce1bb629955f6771c3e963279997db947c96b606d3983977995c883b5454b393` | 65,336,832 | −512 |
| compact test-probes | `a2ce02026cb6d0a3ce22c177ee7084fbed0ded1aa58b5c98027ed667227a1476` | 65,729,024 | +8,192 |
| speed release | `315549f17ef176211fba9fb610a0f4018bf2aabb71d59b2ed84283ba2ba71e1a` | 69,121,536 | +1,024 |
| speed test-probes | `256c82a9fc4a08d78d6f75f150d4a41c30c3d69feaa1c36e2a3c95f9baed5e4e` | 69,545,984 | +6,144 |

包体差是文件实测值，不能推导速度收益；compact release 的默认 demo DLL 已由项目构建工具更新，旧版本在 `.generated-checks/v8-string-input/before-1789104074015-55500/` 封存。

**实测（内容、类型与路径）：** 27 类输入、12 类候选直达，覆盖空串、ASCII/Latin-1、中文、emoji、合法代理对、255/256/257 边界、长串、NUL、BOM、孤立代理项、拼接/slice 和高位字符。每类经过 String 方法、Dictionary 键和值、PackedStringArray push/set 七次输入，共 189 次。speed binding-plan direct=84、legacy=105；compact arena direct=0、legacy=108；speed arena direct=48、legacy=60。原生探针将新路径与旧 `Utf8Value` 解码逐项比较，通用与 typed PackedStringArray 均通过；coercive object 的 getter/call 顺序及异常结果保持旧行为。四种 profile binding-plan 和 compact/speed 两种 arena 均退出 0；已有 lifecycle／GC／Host 断言全部通过，所有运行均 `timingCollected=false`。

**实测（对象代码）：** `.generated-checks/v8-string-input/objects-1789108605992/report.json` SHA `11c869cb3f52d89be95d5b18f3a04d365477c26d8c399eb275947742436889e4` 读取四产物的实际 COFF 输入并反汇编。speed 引用并调用 V8 `WriteV2` 与 Godot `String::utf16`，compact 对应对象无这两个引用；不是 Runtime 自己定义了 V8 函数。speed release 共享入口代码中，合格分支越过 Utf8Value，拒绝分支仍调用原 Utf8Value/utf8；可见 `sub rsp,490h`（1,168 bytes 的该项栈预留），未看到数组全容量清零。寄存器保存、被调函数栈及链接器变换不包含在这个数字里，不将 COFF 当作完整 DLL 的逐行映射或速度证明。此核查未重新链接、编译或启动 Runtime。

**实测（安全与完整阶段）：** 当前四产物的 safety／session／binding-plan 共 12 份报告及两份 arena 均通过；定向报告保存在 `.generated-checks/v8-string-input/binding-plan/` 和 `arena/`，各自仍有独立 runRoot／原日志。完整默认 Windows 阶段日志 `1789114813723-string-input-full-windows-stage-21300` 退出 0，包括生成幂等、Host/全量属性、调用安全、reload、ScriptInstance、有限会话、stability、soak。阶段使用 compact 完成资源项，不转称为 speed 已单独执行全部资源阶段。日志中的 stock-reject 缺少 Host 接口是既有预期负例，不是本批 Runtime 失败。

以下资源报告路径相对 `.generated-checks/`，均绑定本批 compact DLL：

| 验证 | 报告路径 | SHA-256 |
| --- | --- | --- |
| reload 事务 | windows-v8-runtime-reload-transaction/1789115390066-52684/report.json | 78915a0acd8a2c9ca0fa61e0933eb2b74bfa5379de3dfc2f27dbe37eb7aadb45 |
| ScriptInstance 生命周期 | windows-v8-commonjs-script-instance-lifecycle/1789115424973-25156/report.json | ac0f02096d8d7aa097569bc20d4f6792d7d2a371dffb7eed6fe1c738db7b6af8 |
| 有限会话内存 | windows-v8-runtime-long-session/1789115479724-8240/report.json | 295429178d91443572d23259be97334d0706ca859c5325fd5f5bf8d781f482d2 |
| stability | windows-v8-runtime-stability/1789115518979-53740/report.json | b65a6ab59380c2d6a12dca8359e2a30c5213007e77ff9d146a8d555cad1a8ce8 |
| soak | windows-v8-runtime-soak/1789115527955-43964/report.json | 25ae5160d388018f4752acbcd86ab5ec3cd56b386c21fb90e20ef05c7ecbae51 |

reload 为 5 次成功、11 次预期失败、8 次 rollback；有限会话的 3 个进程各 12 次 reload／3,000 次 dispatch，failedDispatchCount=0、teardownClosed=true。最大 Working Set／Private 前后窗口中位增量为 15,884,288／16,060,416 bytes。soak 完成 50,000 dispatch／100 个既有观察点，末端内存增量 5,464 bytes。阶段保留原有耗时／暂停遥测，但不用于新正式性能倍率，也不关闭 canonical longSession。

**实测（固定 Ref/GC 回归）：** 原分配压力、额外 JS 引用有/无与 owner/worker 条件未改，compact／speed × release／probes 共 16 个进程全部退出 0，原 wrapper 属性／identity 保留与回收断言通过。四组目录为 `.generated-checks/v8-ref-gc-publication-runs/1789115617074-53728`、`1789115657029-48192`、`1789115689968-23972`、`1789115722911-40316`；每组前后相关保护输入相同。probes 独立记录 major GC 增量，release 只报告实际语义和回收结果，不把缺少 GC 计数说成零次或独立计数已验证。有限用例不证明任意第三方 hook／全部并发销毁安全。

**实测（非计时准入）：** compact 的 `admission/1789115808593-39916.json` 与 speed 的 `admission/1789115829773-29148.json`（相对 `.generated-checks/windows-v8-canonical-commercial/`）产物、构建输入版本及隔离启动资格均通过，blockers=[]。每模式十个最小启动进程均不加载 Runtime；runtimeVersionsVerified=false、runtimeLoaded=false、timingStarted=false、rawSampleCount=0、双方 formalProcessCount=0。它们不消耗正式测试授权，也不代替正式进程的实际版本标签核验。

**失败留存与收尾：** 旧代码上的新静态门按预期退出 1。边界静态检查曾拒绝新增 npm 命令名，随后去掉不必要的新命令，只在原 test:v8-call-safety 接入测试，未放宽白名单；一个工具检查因找不到 python 失败，配置项目已有 Python 后通过。隔离报告适配器首轮因换行匹配失败退出，未启动 Godot；修正定位后通过。日志 `1789104203206-string-input-static-red-12272`、`1789105889566-string-input-boundary-static-27364`、`1789105968938-string-input-boundary-static-aligned-51756`、`1789108069403-string-input-binding-compact-release-44180` 均保留。早期只覆盖六份定向报告的 audit 文件不删除，也不冒充当前完整验收。

**实测（最终证据）：** 统一记录为 [本批验收审计](../../.generated-checks/v8-string-input/acceptance-20260911.json)，覆盖四 DLL／完整 provenance、12+2 定向报告、COFF 与反汇编、16 个 Ref/GC 进程、完整阶段及五份资源报告、两模式准入、上述失败和 438 项保护输入；报告同时封存文档与新增测试的哈希。main 保持 c17d284652206d48a49c8a8095776f5898c6d383，研发分支／HEAD 保持 codex/full-commercial-framework／040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净，正式 run 仍为 16。未提交、合并、覆盖无关脏成果或构建冻结平台；保护清单不冒充所有目录的全量新增文件审计。

**由实测推导：** 本包确实删除了短 primitive String 的 UTF-8 中转步骤，并保留了危险输入的旧路径；它是可通用的转换层减法，没有按 benchmark key、方法名或业务 key 特调。是否改善正式 `data_pipeline`、改善幅度以及是否抵消新 UTF-16 复制成本，仍未验证。Amdahl 上限不能由 2,103 个 inclusive Utf8Value 样本计算；本包不改变普通调用的 Node 状态同步，也不关闭八个正式闭合标志。

**完成边界：** 架构 18.18 的实施及本节限定 Windows 验证完成，当前候选固定为 315549f1，不因收尾继续改 Runtime。下一步是另获一次正式性能授权后，按原 25 场景／20 轮／五对独立进程和原预算执行整套测试：观察数据管线是否改善，也检查其他机制是否回退，不缩成单 API 测试。本轮没有新正式成绩，旧 8bb5ad92 的数字不继承；未授权前不重跑、不补样、不转投 Layer 3，也不宣称已追平。

**随后执行：** 用户随后单次授权的正式测试已完成，见第四十四节；上段保留本包非计时交付时的边界，不继续将当前候选描述为没有正式结果。

## 四十四、315549f1 单次正式结果：容器改善、混合帧通过，普通调用仍未追平（2026-09-11）

### 44.1 授权与固定输入

**实测：** 用户在明确的“原 25 场景、20 轮、五对进程，不重试、不补样”问题后回复“授权”。只启动一次正式入口，runId 为 `windows-v8-canonical-mechanisms-20260911T092442Z-19552`；没有缩减场景、修改迭代量／预算、重试、补样或拼接历史值。正式入口与十个正式进程均退出 0，slot 先后按原计划交替。

本次实际测量 speed release `315549f17ef176211fba9fb610a0f4018bf2aabb71d59b2ed84283ba2ba71e1a`，69,121,536 bytes，sourceFingerprint 为 `9bf40ebf7866b0894b3ecebd7246f7caf1bebafeb42977c3469e1b3b40734dd3`；共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，GodotJS commit 为 `b1d8b3f4d4688d216657364ddc53db0813444411`。十个实际进程均为 Godot 4.6.2／V8 13.6.233.17，comparisonQualification.passed=true；不是 compact 或 probes 的成绩。

**实测（前置）：** Node 环境及命令均显式采用 `--max-old-space-size=1024`。完整控制器准备 `check-l4PoLq/preparation.json`（相对 `.generated-checks/windows-v8-controller-preparation/`）通过，18 个资源含 godot.full.generated.js，最大 RSS 1,093,868 KiB，零 Godot／零样本；SHA 为 `87e206e8ff06ff5b0cf36e4d24e630a337d00fb69d430d853d12136c417d4a98`。独立准入 `admission/1789118750531-55276.json` 的产物／构建版本／启动资格均为 true、blockers=[]，SHA `0eb3c3282cd6c6c7ba06f5fc2d8ca5692d9fc8f5fe8e5cb47a7e537d605a5a24`。正式入口自身的十个最小启动预检也通过，receipt 为 `startup-preflight/check-G6GnRx/receipt.json`，SHA `0c3b74e567baa68ccb9d5c42dd8c5ae8e5b15a6843286a2354aec96e0d653dc1`（后两路径相对 `.generated-checks/windows-v8-canonical-commercial/`）；这些预检不计入十个正式进程。

命令及原始输出保存在 `.generated-checks/windows-v8-call-storage-validation/1789118826290-authorized-315-formal-once-33900/`。result.json／output.log SHA 分别为 `9ea345f735938866e1d4830840ade872dc10e01231f2d56fe2b543b19ff81d8b`、`1f6bf816be546a7aff470ce467496fe6da25cde7b479cb967df3700b5b832228`。十个进程的脏工作树 patch SHA 均为 `3abf4af0b1beae017268856293b1c82a0c9088f62401d4977677be3177a44bba`，各进程前后身份相同，五个 JsBradge 进程的 Host resolve/call reject 均为 0。

### 44.2 完整结果与限制

**实测：** 下表为 JsBradge／GodotJS 耗时比，越低越好；均值为原统计定义的几何均值，上界沿用原 bootstrap。通过只代表相应预算通过，不等同于稳定更快。

| 项目 | 上次 8bb5ad92 均值 | 本次 315549f1 均值 | 本次上界 | 原预算 |
| --- | ---: | ---: | ---: | --- |
| 普通调用／receiver_method_signature | 1.861794 | 1.914201 | 1.964517 | 失败 |
| identity 完整返回调用 | 1.662810 | 1.652728 | 1.688574 | 原子失败 |
| object_create_free 完整事务 | 1.304914 | 1.300627 | 1.326573 | 原子失败 |
| object_lifecycle 机制族 | 1.264925 | 1.233094 | 1.248501 | 失败 |
| signal_callback／signal_callable | 0.938693 | 1.062942 | 1.084196 | 通过；本次不比 GodotJS 快 |
| property_basic_value | 0.966949 | 0.950564 | 0.962808 | 通过 |
| builtin_utility | 0.014772 | 0.015366 | 0.015588 | 通过；JS 本地 facade |
| variant_container | 0.910743 | 0.673921 | 0.684862 | 通过 |
| packed_array | 0.698095 | 0.640538 | 0.651512 | 通过 |
| frame_mixed | 1.081190 | 1.005124 | 1.026824 | 相对及绝对通过 |
| scene_churn | 1.515834 | 1.500785 | 1.532335 | 失败 |
| data_pipeline | 1.445864 | 1.167425 | 1.195998 | 失败，但本次比值改善 |

**实测：** frame_mixed 的五进程最大 p50／p95 为 0.679715／0.720755 ms，满足原 1.0／1.5 ms 绝对预算；此次相对预算也通过。其耗时比接近 1，不宣称已稳定快于 GodotJS。data_pipeline 仍约多 16.7% 耗时，普通调用约为 1.91 倍、identity 约为 1.65 倍，场景周转约为 1.50 倍；容器领先不能抵消这些失败。

**由实测推导（跨 run 观察，不是单组件归因）：** data_pipeline 耗时比下降约 19.26%，Variant 容器族下降约 26.00%，PackedArray 下降约 8.24%，混合帧下降约 7.04%。信号耗时比反向增加约 13.24%，虽然仍满足其预算，也必须保留该不利结果。普通调用约 +2.81%、identity 约 −0.61%、创建销毁约 −0.33%、生命周期族约 −2.52% 的变化在既定约 5% 容差内，不能据此声称稳定改善或判定某个新回退原因。这些都是完整负载的比值变化，不能拆成 UTF-8 中转、额外 String 构造、Node query 或锁的独立纳秒成本。

**实测（总判定）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 八项均为 false，longSession=null。报告的 catastrophic-regression 原子标签是相对 GodotJS 的既定上限判定，不表示这些项目相对上次候选发生了灾难性回退。第四十三节的有限会话／GC 正确性证据不自动接入本报告或关闭 longSession。

### 44.3 复算、边界及下一重点

**实测（只读复核）：** 40 份 sample／raw／log／provenance 的大小和 SHA 一致，25 场景 × 20 轮 × 10 进程共 5,000 个原始耗时值的均值、分位和最大值复算通过。canonical 输入支持的报告逐字段重建、core 基于实际产物／来源的重建、十个不同 PID、交替顺序及串行边界全部通过；审计没有启动 Godot、预设性能门必须通过或产生新耗时值。

前三份文件位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260911T092442Z-19552/`：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | 5f5c17aa0c79a5d3036adffb61730a7633be20152c56732264b6c806ad2f064a |
| canonical-mechanism-report.json | 7ab5bc0d6fc3276c575a9131da5fc5d16c20ab9897a601307ec89eed87cfb481 |
| godotjs-core-comparison.json | 6cd5b35d5b61e5df4867fcecbc96a968e5ca990f00483b6e65276a7f28ebc873 |
| 事后原始证据审计 | 0adcf87b866e0723d56f183f0ecc73dc5a065bce0f73b6583db98337fb5ff907 |

审计文件为 `.generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260911T092442Z-19552-audit.json`，执行日志 `1789120291781-authorized-315-postrun-audit-8352` 退出 0。单次授权边界 SHA 为 `d8c9cd86c7de9b99eb046549d460d390ae02f13980f045822db70c9c17f1253a`；回填文档前，444 项相关保护文件和 135 项 Runtime／正式工具输入未变，原 16 项正式 run 全部保留，仅新增本次一项。main 与研发 HEAD 保持 c17d284652206d48a49c8a8095776f5898c6d383／040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净，原模块 junction 未变。没有修改 Runtime、Host、引擎、正式统计工具或旧报告，没有提交／合并或构建冻结平台；此处是相关输入清单，不是整目录新增文件审计。

**由实测推导（工程判断）：** 保留已实施的字符串转换减法；本次数据密集机制与混合帧给出了有利结果，没有理由因此推倒 pointer map／BindingPlan／compact-speed 主干。下一重点应是仍有明显差距的普通调用及对象往返完整路径，而不是继续堆叠已领先的容器专项优化或转投 Layer 3。本次并未证明可以安全删除 Node 后同步，也未确定信号跨 run 不利变化的原因；新的 Runtime 方案仍须先给源码步骤与安全成本证明，不凭汇总数继续修改。

**授权完成：** 本次正式测试与复算已完成，单次授权已消耗。不重试、不补样，不把局部改善写成已全面追平或商业闭合。

## 四十五、受信回调元数据与已知地址重验（2026-09-11，实施与验证记录）

**范围：** 按架构 18.19 先写中文设计和安全成本，再实施 Runtime-only、speed-only 的重复检查减法。私有 callback Data 保留原布局／slot／epoch，只移除完整普通方法入口的重复布局检查；调用后只有已验证 receiver 复用分配地址归属，Object 实参及公共入口仍查地址。identity lookup 复用私有 publish 的地址不变量；map、mutex、tuple、generation、native-free 和弱引用协议全部保留。字符串实现、Node 实际状态 query、Host／引擎和正式工具不改，本轮不运行 benchmark。

**实测（保护）：** `.generated-checks/v8-trusted-call-boundary/before-1789122686360-36012/boundary.json` SHA `179aa323dc50834486ef22b309920bea2d552c4271fd24f6d8d79718d16872c0`，488 项相关输入、43 份备份和 14 份既有动态证据已封存；包含四旧 DLL／provenance 和最新正式成绩。main 与研发 HEAD 不动，原 17 个正式 run 保留。

**实测（当前四产物）：** sourceFingerprint 均为 `b1843931836a7f0b0d6c515a0bcbd9e4f6c5ba6e76aad420705fa93cc6d821d8`。

| 产物 | SHA-256 | bytes | 相对 18.18 |
| --- | --- | ---: | ---: |
| compact release | a9b0ec8560daefedc84e81322c3439330ea7246f865a998d4aad25f369473b64 | 65,336,832 | 0 |
| compact probes | 8682c761f243792030464e6db5b83cba1e021f444f5c4be6dafa2781617c78cd | 65,731,072 | +2,048 |
| speed release | 997219a7a421016fba871f0a9780ed643c5103e60c6ab998b67d8f9cc09fe37a | 69,129,728 | +8,192 |
| speed probes | 053e3bed4a597f1ec178cbb4511448385e104d7e7b18506525df50296496badf | 69,559,296 | +13,312 |

**实测（当前定向验证）：** 12 份 safety/session/binding-plan 及两份 arena 已通过，报告在 `.generated-checks/v8-trusted-call-boundary/calls/` 与 `arena/`，每次原始 runRoot 和日志保留。speed 普通 8,192 次调用的 nodeTokenAddressLookupCount=0、nodePostCallKnownAddressCount=8,192，Node query 仍为 8,200（含原安全点 8 次）；identity 2,048 次命中的地址查询为 0，原 map 查询、命中和 known-address 计数均为 2,048。compact 保持旧地址查询次数。动态原生方法同步重入 JS 后创建 600 个 Node，arena 从 1 页增至 3 页，receiver／identity 保持正确；没有在信号中销毁 emitter。新增原生 guard 测试含真实页扩容和错误线程，共 13 项；generation 改写是 guard 单测，不冒充真实并发 ABA。原 27 类字符串、8/7/9 项相关静态变异与既有生命周期断言保留。

**实测（编译形态）：** `.generated-checks/v8-trusted-call-boundary/objects-1789124922057/report.json` SHA `455df2f66d69aeb2acff7dd028c933be55b26271accbbe6601daa37a6feaf801` 核对四产物的 12 项函数存在性与 COFF 代码：metadata entry 和 known-address 后置入口仅在 speed 定义，compact identity lookup 仍引用 owns_record_address，speed lookup 不引用它。指定函数节的原始字节、重定位与符号保存到诊断副本，其他代码节只在副本中清空后用于有界反汇编；原对象未改、未编译／链接。speed entry 没有显式 IsObject／InternalFieldCount 调用，但 V8 内部字段访问仍带自身类型检查与 SlowGetAlignedPointerFromInternalField 分支，不声称已变成零检查裸指针读取。新 Node 后置入口保留 epoch/generation 比较并跳转到原 query 主体。此处不是完整 DLL 的源码行归因或性能数据。

**实测（完整阶段与资源）：** 日志 `.generated-checks/windows-v8-call-storage-validation/1789125074569-trusted-call-full-windows-stage-45308/` 退出 0，包含原全部静态／Host／属性／调用安全、reload、ScriptInstance、有限会话、stability 与 soak；资源项使用 compact，不冒充 speed 单独完成全部资源阶段。stock-reject 的缺少 Host 接口输出仍为既有预期负例。

以下五份报告均绑定本批 compact DLL，路径相对 `.generated-checks/`：

| 验证 | 报告 | SHA-256 |
| --- | --- | --- |
| reload 事务 | windows-v8-runtime-reload-transaction/1789125586519-51072/report.json | 1a410e4c79e84a6c1888049370a07d958245050bce9bf4a6cdc5dc34c3430df3 |
| ScriptInstance | windows-v8-commonjs-script-instance-lifecycle/1789125627738-37088/report.json | 1d85b4595e49efdf941b66ffa1064cfe33f8ea15c09fdbad6306a9fdaed3971f |
| 有限会话 | windows-v8-runtime-long-session/1789125681924-46112/report.json | 5453a58bad87c16fbc602d0d3a086d7a2b89633b732301d5db333cadf9fcf0ae |
| stability | windows-v8-runtime-stability/1789125716839-45044/report.json | 250c7d0eb927e2b012d6a58ab014131c8b960890cd4c8c0812d3392db6cca022 |
| soak | windows-v8-runtime-soak/1789125726392-20392/report.json | e0399cdda5de29f62d6f4724f513b7a4cc1532236c872330fe64c093bb502680 |

有限会话 3 个进程各 12 次 reload／3,000 次 dispatch，failedDispatchCount=0、teardownClosed=true；最大 Working Set／Private 前后窗口中位增量为 14,770,176／15,179,776 bytes。soak 完成原 50,000 dispatch／100 个观察点，末端内存增量 5,464 bytes。原有时长／暂停遥测保留，但不作为新的正式性能对比或 canonical longSession 闭合证据。

**实测（固定 Ref/GC）：** 未改变原分配压力、额外 JS 引用有/无、owner/worker 条件；四产物共 16 个固定进程均退出 0，原 wrapper／identity 保留和回收断言通过。四组根目录为 `.generated-checks/v8-ref-gc-publication-runs/1789125807135-52036`、`1789125847157-54264`、`1789125885980-39916`、`1789125927843-9144`，各组保护输入前后相同。probes 的 major GC 增量独立可见；release 不含该计数，不能把缺失解释成零次或独立 GC 计数已验证。仍只证明这些有限用例。

**实测（准入）：** compact `admission/1789126045091-15912.json`、speed `admission/1789126068908-54928.json`（相对 `.generated-checks/windows-v8-canonical-commercial/`）的产物／构建版本／启动资格均为 true，blockers=[]。每模式 10 个最小隔离启动不加载 Runtime；runtimeLoaded=false、runtimeVersionsVerified=false、timingStarted=false、rawSampleCount=0、双方 formalProcessCount=0，不消耗正式测试授权。

**静态失败保留：** 新门在旧代码上按预期退出 1，日志 `1789122976735-trusted-call-static-red-54960`。一次旧 validation-phase 接线断言仍在公共函数体内寻找 generation，实际检查已迁入共享字段函数，因此 `1789123987004-trusted-call-context-static-44624` 退出 1；只让该断言和对应变异跟随真实调用链，保留原 9/7 项拒绝，新增 8 项仍全拒绝。`1789124196565-trusted-call-context-static-aligned-38140` 通过；没有因此再改 Runtime 或弱化 generation。上述日志位于原 windows-v8-call-storage-validation 目录，不删除失败记录。

**最终审计与保护：** 统一 [本批验收审计](../../.generated-checks/v8-trusted-call-boundary/acceptance-20260911.json) 核对旧备份、488 项保护输入、四 DLL／完整来源、12+2 报告、13 项 guard／真实重入扩容、指定 COFF 字节、16 个 Ref/GC 进程、完整阶段与五份资源报告、两模式准入、相关日志和文档哈希。原 17 个正式 run、main c17d284652206d48a49c8a8095776f5898c6d383、研发 HEAD 040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34 与固定 GodotJS checkout 保持；没有提交、合并、覆盖无关脏成果或构建冻结平台。保护清单不代表整目录新增文件的全量审计。

**完成边界：** 18.19 的限定实现、计数门及所列 Windows 验证完成，候选固定为 997219a7，不在收尾继续改 Runtime。本轮没有正式性能授权或新样本，不能继承第四十四节数字，不能从步骤／字节变化推导 ns/op 或追平。下一次正式测试须新的单次授权，并保持原完整场景、五对进程、预算及不重试／不补样规则；Node 同步、对象 identity 和完整商业未闭合项不被本包代偿。

**随后执行：** 用户随后单次授权的正式测试已完成，见第四十六节；上段保留非计时交付时点，不继续将当前候选描述为没有正式结果。

## 四十六、997219a7 单次正式结果：普通调用与 identity 改善，整体仍未追平（2026-09-11）

### 46.1 授权、执行与固定身份

**实测：** 用户对“原 25 场景、20 轮、五对进程，不重试、不补样”单次测试回复“授权”。本轮只启动一次正式入口，runId 为 `windows-v8-canonical-mechanisms-20260911T114031Z-19524`。入口与十个正式进程均退出 0，slot 先后顺序按原计划交替；没有删减场景、改预算、重试、补样或读取历史值拼接本次输入。

实际测量 speed release `997219a7a421016fba871f0a9780ed643c5103e60c6ab998b67d8f9cc09fe37a`，69,129,728 bytes，sourceFingerprint `b1843931836a7f0b0d6c515a0bcbd9e4f6c5ba6e76aad420705fa93cc6d821d8`。共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，固定 GodotJS commit 为 `b1d8b3f4d4688d216657364ddc53db0813444411`。实际十个进程均为 Godot 4.6.2／V8 13.6.233.17，comparisonQualification.passed=true；不是 compact 或 probes 的成绩。

**实测（前置）：** Node 环境与命令均显式采用 `--max-old-space-size=1024`。准备链 `check-XSULf6/preparation.json`（相对 `.generated-checks/windows-v8-controller-preparation/`）含全部 18 个资源及 godot.full.generated.js，最大 RSS 1,096,276 KiB，零 Godot／零样本，SHA `476a820452bf2b6528b955ed1a0e863a61a7d66d1c6d1671a15a06a7fe5d49a4`。独立准入 `admission/1789126907129-33256.json` 资格均通过、blockers=[]，SHA `0b9011eb96a290f370e5bbc04b87b921cd85ba9ff08606f80485371bdf0487cd`。正式入口自身也通过十个最小启动预检，receipt 为 `startup-preflight/check-XuGm2w/receipt.json`，SHA `0d6993069bd6c0b48ac1246ec457beedf5bed37cdd53c42a01e5ea750ac81ead`（后两路径相对 `.generated-checks/windows-v8-canonical-commercial/`）。预检不计入十个正式进程。

完整命令／日志位于 `.generated-checks/windows-v8-call-storage-validation/1789126975095-authorized-997-formal-once-54164/`，result.json／output.log SHA 为 `b666d772fc2bb23e02949a41a94560cc97648fc8dcba8687971ced9cdca32f5c`／`7c0f5f177daa0ed8416919eaae97354d04c0017dfded106c10f70f9d7bd1126e`。十个正式进程的脏工作树 patch SHA 均为 `b52e4afa588609b7dc0120486d343ac877bbb0eacba1871cef90736ca3b97852`，各进程前后相同；五个 JsBradge 进程的 Host resolve/call reject 都为 0。

### 46.2 全部主要指标与判定

**实测：** 表中是 JsBradge／GodotJS 耗时比，越低越好；均值及上界沿用原几何均值／bootstrap。通过预算不等于稳定更快。

| 项目 | 上次 315549f1 | 本次 997219a7 | 本次上界 | 原预算 |
| --- | ---: | ---: | ---: | --- |
| 普通调用／receiver_method_signature | 1.914201 | 1.721290 | 1.801743 | 失败 |
| identity 完整返回调用 | 1.652728 | 1.549015 | 1.595690 | 原子失败 |
| object_create_free 完整事务 | 1.300627 | 1.334500 | 1.387398 | 原子失败 |
| object_lifecycle 机制族 | 1.233094 | 1.268637 | 1.302305 | 失败 |
| signal_callback／signal_callable | 1.062942 | 1.065255 | 1.104008 | 通过；本次不比 GodotJS 快 |
| property_basic_value | 0.950564 | 1.000593 | 1.022010 | 通过 |
| builtin_utility | 0.015366 | 0.015028 | 0.015316 | 通过；JS 本地 facade |
| variant_container | 0.673921 | 0.723900 | 0.741868 | 通过；跨 run 比值不利 |
| packed_array | 0.640538 | 0.692413 | 0.721670 | 通过；跨 run 比值不利 |
| frame_mixed | 1.005124 | 0.969416 | 1.004361 | 相对及绝对通过 |
| scene_churn | 1.500785 | 1.505530 | 1.566883 | 失败 |
| data_pipeline | 1.167425 | 1.204348 | 1.253346 | 失败 |

**实测：** 普通调用仍需 GodotJS 约 1.72 倍耗时，identity 约 1.55 倍，场景周转约 1.51 倍，数据管线约 1.20 倍；当前不是全面追平版本。混合帧的五进程最大 p50／p95 为 0.720818／0.914343 ms，满足原 1.0／1.5 ms 绝对预算；相对预算也通过。其均值低于 1、上界略高于 1，不能写成稳定领先 GodotJS。

**由实测推导（跨 run 观察，不是组件纳秒）：** 普通调用耗时比下降约 10.08%，identity 下降约 6.28%。Variant 容器比值增加约 7.42%、PackedArray 增加约 8.10%、属性增加约 5.26%，这些不利变化完整保留，不能因为预算仍通过而省略。数据管线约 +3.16%、混合帧约 −3.55%、生命周期族约 +2.88%、场景周转约 +0.32% 落在既定约 5% 容差内，不单据此判断稳定改善／回退或修改架构。本轮没有把 Data 形状检查或地址范围查询独立计时，不能从比值差反推每步成本，也没有确定容器不利变化的单一原因。

**实测（总判定）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 八项均为 false，longSession=null。原子 catastrophic-regression 标签仍是相对 GodotJS 的既定上限判定，不表示相对上次 DLL 的灾难性回退。第四十五节的有限资源验证不自动补成 canonical longSession。

### 46.3 原始复核与完成边界

**实测（只读审计）：** 40 份 sample／raw／log／provenance 的 SHA 与大小一致；25 场景 × 20 轮 × 10 进程共 5,000 个原始值的均值、p50、p95、最大值复算通过。canonical 输入支持的报告和 core 基于实际产物的报告逐字段重建通过；十个不同 PID、交替顺序和串行进程边界正确。审计没有启动 Godot、追加样本或预设某个性能门必须通过。

前三份文件位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260911T114031Z-19524/`：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | aca75ee7f4163ca35ae21585cf6973a580e44b734c1f81120d9fa2b3f80f04d1 |
| canonical-mechanism-report.json | e525bf2668e5c016ef6f68bc0901444f97fbcb2533bc401c0fb363813eb19586 |
| godotjs-core-comparison.json | 3715b89a31bf410fc8d17e2a091d111f092fe93ef40c6250ca28ac04ce43a3c0 |
| 事后原始证据审计 | 8ed781e74973d92a426d9bfdf8b2e310f49548caca41ebea8708f52983a1a2ef |

审计文件为 `.generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260911T114031Z-19524-audit.json`，日志 `1789128495206-authorized-997-postrun-audit-45988` 退出 0。授权封存 SHA 为 `1d224bf0749ab70932621a9f82e637b0c54ed870ebbb7067ecaa16461dfc2422`；回填文档前，493 项相关保护文件及 135 项 Runtime／正式工具输入不变，原 17 个正式 run 全保留，仅新增本次一项。main／研发 HEAD 仍为 c17d284652206d48a49c8a8095776f5898c6d383／040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定 GodotJS checkout 干净、原模块 junction 不变。没有修改 Runtime、Host、引擎、统计工具或旧报告，未提交／合并或构建冻结平台；相关清单不等于全目录新增文件审计。

**由实测推导（工程判断）：** 本包对普通调用和 identity 的预定方向有实测支持，可以保留，但收益不足以达到追平目标，且不能称为所有路径无回退。下一步仍应针对普通调用／对象往返的完整剩余步骤；实际 Node 查询与其他必要校验保留，不能由 1.72 倍直接推定它们各占多少或获得删除许可。本轮不继续叠加 Runtime 修改、不扩大缓存、不转投 Layer 3 来代偿失败。

**授权完成：** 本次唯一正式测试和复算完成，单次授权已消耗；不重试、不补样，不把局部进展升级为商业闭合。

## 四十七、固定 native 计划冷准入与热校验分离（2026-09-11，限定非计时验证完成）

### 47.1 实施与产物

**实测（源码与构建）：** 按架构18.20先冻结中文设计、封存997219a7及脏源码，再修改两个 V8 cpp；另更新一个 kernel 头文件注释，不改其实现。speed 在 data 复用／发布前验证固定签名、required／total 元数据、Host descriptor和完整默认值表，native candidate只接受不可变生成类表的明确兼容结果。专用 callback去掉通用 validator调用及每次缺席时的默认表形状检查；实际默认值仍逐次构造。原动态对象／getter／arity校验、Node query、identity、Ref GC、Host与引擎不变，compact及数字ID路径保留通用校验。

四份Windows产物均以jobs=1串行构建成功，共同sourceFingerprint为 `f269cc75a497fe3c5036ba6c8f0aaf81ea073909cf574fd61bf6e8aa024e22eb`。以下字节属于当前候选，不是正式性能结果：

| 产物 | SHA-256 | bytes | 相对997批字节变化 |
| --- | --- | ---: | ---: |
| speed release | 88067ec89be7a766648207183bad0cf56c037fe07f6ddbe148881e33fc98cfff | 69,210,624 | +80,896 |
| speed probes | 686f3f5b0571d30a9f9f11016e620ce4e8a3d8bd8d725c556d95c7a98a1a2371 | 69,636,096 | +76,800 |
| compact release | 524d5dc20128ffa96bbfc4cab724287c97fe25ed8570f075caff77f952351194 | 65,336,832 | 0 |
| compact probes | b935c29a6a4151609b76af4282a91ef99f649f457e95d6d696c020f7ec46b153 | 65,731,072 | 0 |

**实测（COFF，不是计时）：** 封存的997对象与上一包COFF SHA一致，其723种专用入口均有一次通用validator调用；当前speed release／probes的723种入口均无该调用。当前speed通用invoker仍含原校验，其485字节函数代码与997逐字节相同；编译器在同一翻译单元内将validator内联，不能要求它必须留下外部call重定位。compact仍无这723种专用入口。speed专用函数节总字节从2,747,193变为2,827,996；源码删除分支不等于编译器代码缩小，更不等于DLL减少。本包实际增加约79 KiB release包体，仅由可选speed承担，不以代码体积推性能。

旧／新COFF报告分别为 `.generated-checks/v8-native-plan-admission/objects-before-1789131730155/report.json`（SHA `e34daaa6fcd9f1aeb9be2a748506d1a5ae5a334be8119ddf8a559d1cb997dd88`）及 `objects-after-1789131919017/report.json`（同目录族，SHA `8b9ef9301b3698329808fd2b9d5e056baa3f2ba1adadbed769e08ef45748a8e1`）。它们保存原COFF副本、函数代码SHA和重定位，不是重新链接的发布DLL。

### 47.2 当前验证及失败留存

**实测：** 新静态门先在旧源码退出1，实现后13/13破坏变异拒绝。生产冷准入函数与真实类型的40项编译检查通过，initializer调用为0；原6个编译映射和11,890个生成方法映射通过。原9/7/8项phase／method／trusted边界变异继续通过。旧storage测试要求专用callback必须调用通用validator，与本包分期合同冲突；只替换该断言为专用arity／模板容量及无重复validator的检查，保留通用容量检查和原7/7破坏变异。该测试原字节另封存为 `.generated-checks/v8-native-plan-admission/native-call-storage-before-18-20.cjs`，SHA `ae677ff254095443643d9296422e66b529373ff7ed8c0d78f7525a5063ccfa47`。

**实测：** 新四产物的safety／session／binding-plan共12份动态回归、speed与compact两份arena均通过；compact六份调用回归只由原完整development-stage执行，没有另外重复。完整阶段日志 `1789132308118-native-plan-compact-stage-45120` 退出0，包含80文件生成幂等、原7/9/7/8及新增13项源码变异、实际40项冷准入检查和原调用／reload／ScriptInstance／有界内存／稳定性／soak。8,192次普通调用仍为8,192次Host ptrcall、8,200次Node query（含冷查询）；2,048次identity返回仍有2,048次原map命中及Host调用，原生回调创建600 Node的页扩容与原identity保持测试通过。计数不证明纳秒收益。

**实测：** compact／speed × owner／worker × release／probes × 保留／撤去额外JS引用的16个固定Ref/GC进程全部退出0，原expando、identity及回收断言未变。四个summary位于 `.generated-checks/v8-ref-gc-publication-runs/` 的 `1789133170389-16004`、`1789133210150-14444`、`1789133244923-55112`、`1789133284853-6308`，保护边界均不变；probes记录到major GC，release不含该计数，不能将其缺失解释为零或独立确认相同GC窗口。两模式准入均blockers=[]、timingStarted=false、rawSampleCount=0，每个执行原十个不加载Runtime的最小启动预检；记录为 `.generated-checks/windows-v8-canonical-commercial/admission/1789133426970-40724.json` 与 `1789133449357-8644.json`。这些结果绑定新SHA，不是继承997批。

**失败留存：** 编译夹具首次漏链接已有godot-cpp静态库，按原supplied-frame夹具的/MT及库链接后通过，没有因此改Runtime。沙箱构建首次被godot-cpp的Git所有权门拒绝，使用获准的原用户权限后四产物通过，没有修改safe.directory。COFF检查器首次误要求同翻译单元内联的通用validator保留call重定位，改为核验保留的类检查引用及实际函数字节；读取正被重建的活动路径也曾失败，比较最终使用重建前保存的原字节副本。COFF失败输出见本次工具记录，副本和成功报告均保留。首次完整阶段在任何Godot验证前因状态文档缺新compact SHA退出1，补写实际产物后原阶段通过，不放宽文档门。构建、编译夹具和门禁完整日志留在 `.generated-checks/windows-v8-call-storage-validation/` 的 native-plan 标签目录。

### 47.3 证据出口与完成边界

验收记录为 `.generated-checks/v8-native-plan-admission/acceptance-20260911.json`，由该目录族的acceptance-config显式列举12份调用报告、两份arena、四份Ref/GC summary、五份资源报告、两份准入和全部对应命令日志；审计器为 `.generated-checks/v8-native-cost-tools/audit-native-plan-admission.cjs`。它核对四DLL来源与实际SHA、原边界538项及额外封存的storage测试、旧COFF与当前对象代码、main／研发HEAD和18个原正式run，不把相关清单当作全磁盘新增文件审计。

**实测（有限资源门）：** compact三个长会话进程最大working-set／private增量为12,967,936／13,238,272 bytes；原soak的100个观察点、50,000次dispatch通过，所报告内存首末增量5,464 bytes。这是原有界回归的口径，不填充canonical longSession，也不拿原soak附带的耗时遥测作为正式benchmark成绩。五份资源报告由上述审计清单逐项绑定新compact SHA。

**完成边界：** 本包完成限定结构减法与列出的Windows非计时验证，未修改运行时公开API、默认值语义或自动回收。唯一最新正式run仍为第四十六节的997219a7，已消耗授权；本轮无新正式进程／样本，不重跑／补样。没有测出本包净耗时变化，不能继承旧1.721290／1.549015或宣称追平，八项闭合／允许标志仍false。下一步是在新的单次明确授权下对固定88067ec8运行原完整正式对比；此之前不继续叠加Runtime优化、变更预算或转投Layer 3代偿普通调用。

## 四十八、88067ec8单次正式结果：普通调用与identity继续改善，整体未追平（2026-09-11）

### 48.1 授权、执行与固定身份

**实测：** 用户在88067ec8限定验收交付后回复“授权继续”。本轮只启动一次原正式入口，runId为 `windows-v8-canonical-mechanisms-20260911T140528Z-9508`，仍为原25场景、20轮、五对独立进程与原预算。十个正式进程及入口全部退出0，slot顺序按原计划交替，无重试、补样、删减场景或历史样本拼接。

实际Runtime为speed release `88067ec89be7a766648207183bad0cf56c037fe07f6ddbe148881e33fc98cfff`，69,210,624 bytes，sourceFingerprint为 `f269cc75a497fe3c5036ba6c8f0aaf81ea073909cf574fd61bf6e8aa024e22eb`。共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，固定GodotJS commit为 `b1d8b3f4d4688d216657364ddc53db0813444411`。十进程实际Godot 4.6.2／V8 13.6.233.17均匹配，comparisonQualification.passed=true；不是compact或probes成绩。

**实测（前置）：** 控制器环境与命令均显式设置 `--max-old-space-size=1024`。完整准备链的18资源含godot.full.generated.js，maxRss为1,102,872 KiB、Godot／样本数均0；报告 `.generated-checks/windows-v8-controller-preparation/check-FuMYWW/preparation.json`，SHA `1b220343d440d9ac9192c8728cccf0c9a150dedb8e126940f4e7beeb3bbd7eee`。本次独立准入 `.generated-checks/windows-v8-canonical-commercial/admission/1789135490950-34900.json` 全部资格通过、blockers=[]，SHA `07bef0295ee8ee5c1fb744b11490d66d2b80f591861d4e5917d004756f22b6de`。正式入口自身另完成原十个最小启动预检，receipt位于同目录族 `startup-preflight/check-HzSTPU/receipt.json`，SHA `5bac21a46d93e7c8f734b494f105f6a8b350983840cb538df3936fbc19be5469`；预检不混入十个正式进程。

完整命令／输出位于 `.generated-checks/windows-v8-call-storage-validation/1789135572535-authorized-880-formal-once-25912/`，result.json／output.log SHA为 `5cfb36da7b823c1ca47b8ad212126e5b2f7fea825b33b6fa204fd51a64399737`／`a4471aa169e547d63720679da46f66749ef38a0d421ad0ba9b0cf796b42df3eb`。十进程脏工作树patch SHA均为 `cbe600511dfe7397078636a75d5e9b61383eabedfe3ef67eba3f1bf0b468b789`，每进程前后相同；五个JsBradge进程的Host resolve／call reject均为0。

### 48.2 全部主要指标与判定

**实测：** 以下为JsBradge／GodotJS耗时比，越低越好；均值及单侧上界沿用原统计方法。通过预算不等于每项不慢于GodotJS。

| 项目 | 上次997219a7 | 本次88067ec8 | 本次上界 | 原预算 |
| --- | ---: | ---: | ---: | --- |
| 普通调用／receiver_method_signature | 1.721290 | 1.519723 | 1.540859 | 失败 |
| identity完整返回调用 | 1.549015 | 1.386230 | 1.408368 | 原子失败 |
| object_create_free完整事务 | 1.334500 | 1.265951 | 1.283890 | 原子失败 |
| object_lifecycle机制族 | 1.268637 | 1.199658 | 1.206218 | 失败 |
| signal_callback／signal_callable | 1.065255 | 1.017305 | 1.039968 | 通过 |
| property_basic_value | 1.000593 | 0.947056 | 0.962908 | 通过 |
| builtin_utility | 0.015028 | 0.015061 | 0.015251 | 通过；JS本地facade |
| variant_container | 0.723900 | 0.701564 | 0.716875 | 通过 |
| packed_array | 0.692413 | 0.668950 | 0.679523 | 通过 |
| frame_mixed | 0.969416 | 0.905991 | 0.921797 | 相对及绝对通过 |
| scene_churn | 1.505530 | 1.431086 | 1.458184 | 失败 |
| data_pipeline | 1.204348 | 1.190196 | 1.203617 | 失败 |

**实测：** 混合帧五进程最大p50／p95为0.614433／0.661948 ms，满足原1.0／1.5 ms绝对预算；本次相对比值和上界也都低于1。普通调用仍需GodotJS约1.52倍耗时、identity约1.39倍、对象创建／销毁约1.27倍、场景周转约1.43倍、数据管线约1.19倍，当前不是全面追平版。其余三个生命周期原子项首次物化、显式free及parent destroy均通过本次原子预算，不等于生命周期族通过或这些原子已全部追平。

**由实测推导（跨run同口径观察，不是组件成本）：** 普通调用比值下降约11.71%，identity下降约10.51%，混合帧下降约6.54%；属性族约下降5.35%，生命周期族约下降5.44%，create/free约下降5.14%。信号约下降4.50%、Variant约下降3.09%、PackedArray约下降3.39%、场景周转约下降4.94%、数据管线约下降1.18%、builtin约增加0.22%，在既定约5%容差内不单据此判断稳定变化。全部主要机制没有大于约5%的不利跨run变化，但这不是长期“所有路径无回退”证明。不能把上述比值差分配为validator、默认表、Node query或某一个组件的纳秒；本轮没有各组件独立计时。

**实测（总判定）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed八项仍为false，longSession=null。第四十七节有界资源报告不自动填成canonical longSession；原子catastrophic-regression标签仍是相对GodotJS的既定上限判定，不表示相对997版灾难性回退。

### 48.3 原始复核、保留项与完成边界

**实测（只读审计）：** 40份sample／raw／log／provenance的SHA和大小一致，25场景×20轮×10进程共5,000个原始值的均值、p50、p95和max复算通过。canonical输入支持的报告与core基于实际产物的报告重建通过；十个不同PID、交替顺序及串行边界正确。本次复核没有启动Godot、收集新值或预设性能结果。

前三项位于本次正式run目录：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | 69f5ee6d677a2b995a9f08794ebbb0ba38fc7e44e9422949fa700de952e3e950 |
| canonical-mechanism-report.json | 158fba9dc28000c9b5750d4c2cbb846ccfb72d4e15fac8b4f9bcbe328f84a46d |
| godotjs-core-comparison.json | 1743b7a4c57755995c6d4c46c2f7a019cd6481897b6e6f16b0e0e4e7aa3eef8b |
| 原始证据审计 | 8e4939253e5e64345af4fcf52f70e794e002c5d70e5c67fb717fc4b214d1f9b2 |

审计文件为 `.generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260911T140528Z-9508-audit.json`，复核命令日志 `1789136938696-authorized-880-postrun-audit-52620` 退出0。授权封存SHA为 `22c6ee0b6a8482e9d9b706223a62d5583b3b568b578de902dc34b557cfc0bb1b`；回填文档前638项相关保护文件及135项Runtime／正式工具输入均不变，原18个正式run保留，仅增加本次一项。main／研发HEAD仍为c17d284652206d48a49c8a8095776f5898c6d383／040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，固定GodotJS checkout干净、原模块junction不变；无构建、Runtime／Host／引擎修改或提交／合并，冻结产物及原脏成果保留。相关清单不是全磁盘新增文件审计。

**由实测推导（工程判断）：** 本次结果支持保留18.20的通用减法，普通调用、identity与混合帧的预定方向有实测支持；但剩余差距仍明确，不能升级为追平、架构冻结或商业验收完成。下一工作仍须针对普通调用／对象往返的已读调用链寻找可证明的减法，不能拿1.52／1.39倍替代组件测量或授权删除Node同步／GC。本轮停在已完成的固定候选正式验收，不追加Runtime优化、第四种缓存或Layer 3来掩盖未通过项。

**授权完成：** 本次唯一正式测试和复算已完成，单次授权消耗，不重试、不补样。第四十七节QA中的文档SHA属于采样前快照；本轮仅回填四份活动文档，不因这些文档SHA变化重建DLL或重跑既有正确性测试。当前88067ec8的成绩只来自本节，不继承、不拼接旧结果。

## 四十九、18.21 speed零 Object 参数后处理去重（2026-09-14，非计时验证完成）

### 49.1 实施与完整步骤减法

**实测（源码与构建）：** 当前共享 `refresh_v8_typed_node_tokens_after_native_call` 在调用开始声明 `JSBRADGE_TYPED_MAX_ARGS + 1` 个 arena／record 指针并建立 `refresh_once` 去重闭包；speed 固定 native callback 的零 Object 参数调用只会刷新 receiver。已在 `JSBRADGE_NATIVE_CALL_SPEED` 下加入早分支：validated receiver 进入既有 `refresh_js_owned_node_state_after_validated_call`，普通 speed 入口进入既有 `refresh_js_owned_node_state`。零Object参数路径绕过去重闭包装配、调用和visited访问；非零Object参数仍走原去重路径。该分支覆盖实际调用此共享helper的speed入口，不能按fixed／legacy方法名推断范围；compact不启用。实际栈预留的补正见50.3。

下层 owner／disposed／arena／epoch／generation／active／native_destroyed 检查、Node Host 状态查询、wrapper 强弱切换、native-free、Ref transition、孤儿 Node GC、identity map、返回物化和错误顺序均未删除。该步骤只减少栈临时载体与控制流，不减少 `nodeStateQueryCount` 或 Host 调用次数。

四份产物已以 jobs=1 构建成功，当前字节与上一候选的变化如下：

| 产物 | SHA-256 | bytes | 相对88067ec8 |
| --- | --- | ---: | ---: |
| speed release | 19c1765b9a39c88612e44b524289d67894f496053b5b67756c5eb9435e8d312b | 69,211,136 | +512 |
| speed probes | aa67f84f8d6737a2d01e6a67b8ce7816e49b6cc43721c67c62bfbe62bb5743db | 69,636,608 | +512 |
| compact release | 66a291e95a9ee209a085da04f56dd627318da58fb3fd68909965aec8be515fd7 | 65,336,832 | 0 |
| compact probes | 58e59e1723df795e6e1b8930e01f45b28489de497e50066abddf625275ca0cd6 | 65,731,072 | 0 |

speed 的 512 字节增加属于共享早分支与布局，不能由此推断运行时收益；compact通过编译宏排除此早分支，大小不变是独立产物观察。

### 49.2 验证合同与当前边界

**实测：** `tests/v8-post-call-fast-path-regression.cjs` 的4/4源码破坏变异已拒绝；既有 native-slot kernel／binding-plan／method-entry 静态和编译门继续通过。新speed四产物的safety／session／binding-plan与arena回归、完整 Windows development-stage均退出0；零参数ordinary增量仍为8,200次Node query、8,192次known-address/token校验和8,192次Host ptrcall，identity增量仍为2,056次Node query、2,048次known-address/token校验和2,048次Host ptrcall，与88067ec8基线一致。带Object参数的跨arena、generation、native-free和visited去重断言保持。

**由实测推导（安全范围）：** 早分支调用的是原有下层函数，未引入新 pointer、Global、TLS 或 lifetime pin；因此它不改变对象 identity 结构或回收线性化点。`argument_count` 来自当前调用现场，用户 getter／Object 参数不能误走零参数分支；已知 receiver 的 record 对照和下层 generation 检查仍在。静态变异不能替代真实线程交错，但本包没有扩大线程或 Host 协议。

**性能、包体、平台与维护：** 可删工作只在所有固定 native 无 Object 参数调用共享的入口成立，不按接口名选择；f、r、h 尚未测量，继续使用 `S=1/(1−f×r+h)`，不从1.519723或旧CPU摘要反推收益。新增代码仅进入speed，当前包体增加512 bytes；Windows V8是唯一实施平台，Android V8须另验同一callback／arena／Host合同，微信／抖音WASM没有该native入口并继续冻结。维护新增一个分支和4项变异门，不新增缓存、listener、observer或GC算法。

**实测（完成门）：** 新speed／compact四产物的调用语义、安全、arena、生成器和完整 Windows development-stage均退出0；stage报告显示3个长会话进程最大working-set／private增量为11,280,384／11,366,400 bytes，soak为100个观察点、50,000次dispatch，内存首末增量5,464 bytes。针对本次后处理分支新增执行的compact／speed × owner／worker × release／probes四组Ref/GC有界诊断全部退出0，保活、迟到通知、identity和回收断言保持。没有新增Ref/GC状态或改变GC路径。正式性能授权已消耗，本包不启动benchmark，也不把本包结果与第四十八节正式数值拼接。

### 49.3 完成边界

本包删除的是零Object参数调用的临时visited载体与空去重控制流，不删除Node Host状态查询、wrapper保活、identity、generation、native-free或孤儿Node GC。当前speed包体相对88067ec8增加512 bytes，compact不变；没有对本包单独计时，因此不从该字节变化推导性能。精确命令、speed六份调用报告、两份arena、四份Ref/GC summary、完整stage日志和四产物SHA由 `.generated-checks/v8-post-call-zero-arg/` 封存目录族及本节记录维护。本包完成该限定实现与非计时验证，不继承第四十八节正式性能数值，不新增正式授权。

## 五十、18.22 Host 状态投影融合（2026-09-14，非计时验证完成）

### 50.1 实施范围与固定产物

**实测（源码）：** 在 `query_and_apply_js_owned_node_state_in_valid_context` 的成功Host查询后，speed先比较既有node_attached与返回attached位，再acquire读取native_destroyed；状态不变且未失效时直接返回，状态变化或观察到失效时仍进入原投影／setter路径。compact保留原实现。Host query、查询失败处理、Node状态变化、强弱Global切换和native-free协议均未删除。

四份新产物均以jobs=1重建，共同sourceFingerprint为 `6a142342947cd6d27237966b45ca578459fe4479b8fdc3f18529dab369090b39`：

| 产物 | SHA-256 | bytes | 相对18.21 |
| --- | --- | ---: | ---: |
| speed release | 0cdadc8588a2a1609fe2d5cb2c9c28d4e094c200ac54022068b5df939cebc2fe | 69,211,136 | 0 |
| speed probes | 0797c4b4e4d6caa821a58206d6f6a1f08914759129c992efd76110367b0222df | 69,636,608 | 0 |
| compact release | bbf5e4dc2235b1fa7924813af58e9ca96751fcfb2a3c51724fa420bc348e1b9c | 65,336,832 | 0 |
| compact probes | 4c37a98117f6b5e26988542a2bee069463c5d20f479fbf3e83476ccedb9401dc | 65,731,072 | 0 |

**实测（机器码）：** COFF报告为 `.generated-checks/v8-node-state-projection/objects-1789352684310/report.json`，SHA `772518bfb1c0ce42289fa69f0c7419731204f2980ea7ec392899c81aae76cf14`，含四产物对应的原字节摘录及重定位。speed release的query函数长319 bytes，compact为276 bytes；speed的0xD9比较attached、0xE1加载native_destroyed，0xE7跳到0x125成功返回，绕过0xFE／0x10D两次record写入及0x113的setter调用。状态变化或最后失效检查不通过仍进入原setter。偏移只属于所封存COFF函数节，不是DLL绝对地址。DLL字节不变不代表函数代码没有增加。

### 50.2 正确性与证据分层

**实测（静态／编译夹具）：** 新5/5源码破坏变异、原4/4 zero-Object、8/8 trusted-boundary及其余原门均通过。新增 `node tests/v8-node-state-projection-regression.cjs --compile` 编译生产query函数控制流，compact／speed各17项、共34项检查通过：不变状态、attach／detach、Host失败、缺Node标志、查询期间发布native_destroyed、失效／非Node／错误ownership／缺Host和session等。夹具使用受控Host／record／setter替身，只证明分支路由，不能冒充真实V8 GC或并发销毁测试。完整编译／执行文件位于 `.generated-checks/v8-node-state-projection/fixture-y8xOJL/`，独立日志为 `1789352955047-node-projection-compiled-checks-49352`。

**实测（实际新DLL）：** speed六份safety／session／binding-plan、两模式arena和compact完整development-stage通过。ordinary阶段增量为8,200次Node query、8,192次known-address/token及Host ptrcall，identity阶段为2,056／2,048／2,048；两阶段nodeStateTransitionCount增量均为0。这里比较的是各阶段after−before，不是累计计数。原arena仍覆盖真实挂接／脱离、wrapper保活／回收、native→JS重入创建600 Node、页扩容、generation及关闭边界。

**实测（Ref/GC）：** 原固定四组、16个进程全部退出0；compact／speed × owner／worker的summary依次位于 `.generated-checks/v8-ref-gc-publication-runs/` 下 `1789350787502-60036`、`1789350832399-12132`、`1789350880487-65084`、`1789350923131-4228`。保活、expando、identity、回收和边界不变断言保留；release缺少major-GC探针，不把缺失当成独立观察到相同GC窗口。

**实测（完整阶段／准入）：** stage日志 `1789351093671-native-plan-compact-stage-67248` 退出0；五份有界资源报告分别为reload `1789351832456-67132`、ScriptInstance `1789351937477-44516`、long-session `1789352027801-55232`、stability `1789352072418-63416`、soak `1789352087572-62060`，在各自既有证据目录。长会话最大working-set／private增量12,173,312／13,565,952 bytes；soak 100观察点、50,000 dispatch，内存首末增量5,464 bytes。它们不是canonical longSession，也不使用附带耗时遥测形成性能结论。两模式独立准入日志 `1789352694273-native-plan-admission-compact-48180` 与 `1789352752463-native-plan-admission-speed-59696` 均退出0，版本／来源／最小启动资格通过，不产生正式样本。

### 50.3 18.21机器码补正与完成边界

**实测后的补正：** 18.21的“去掉17槽临时载体”表述过宽。当前speed两个refresh实例的机器码在共同序言仍有 `sub rsp,180h`，即384 bytes栈预留；零Object路径在0x38跳到0x11D，实际绕过去重闭包装配、闭包调用及visited访问，不能写成栈容量消失。原指针数组没有逐元素初始化，也不能从其声明容量推构造次数。依据为 `.generated-checks/v8-node-state-projection/post-call-objects-1789353197228/report.json`，SHA `17faa2f406bbf97d1c22d6de03cc29fca5fb5f5a3e3cb87fae60e63345a7ac68`。此外该早分支按实际共享helper的Object token数量生效，不按fixed／legacy方法名划分；未经过此helper的路径不受影响。此处只更正描述，没有追加Runtime改动或重新跑性能。

**实测（实施前封存）：** `.generated-checks/v8-node-state-projection/before-1789349511516-66936/boundary.json`，SHA `db187d8a18c90dd9f0afc7a2b45460b36bb3300d5757aeff428d33f6c96097d8`，保留18.21的四DLL／provenance和相关源码。新变异门初次锚点命中前置return／atomic而未命中早分支，修正为限定早分支后5/5拒绝，失败输出在本次工具记录中；未为变异失败修改Runtime。

**证据出口：** 最终验收清单位于 `.generated-checks/v8-node-state-projection/acceptance-20260914.json`，将四产物、12份调用报告、两份arena、4份Ref/GC summary、5份资源报告、2份准入、COFF和编译夹具分别绑定，不把有限夹具当作完整并发证明。

**完成边界：** 当前完成公共后处理的限定减法与上述非计时验证；未新增Host ABI、引擎改动、identity缓存或GC算法。当前0cdadc85的净性能尚未测量，不能继承88067ec8的1.519723／1.386230。最新正式run仍为第四十八节、19个既有正式run保持，授权已消耗；下一次正式测试仍需新的单次明确授权。

## 五十一、0cdadc85单次正式结果：主攻项变化未越过误差容差，创建销毁与数据管线不利（2026-09-14）

### 51.1 授权、执行与比较范围

**实测：** 用户对固定候选0cdadc85回复“授权”。本轮只启动一次原正式入口，runId为 `windows-v8-canonical-mechanisms-20260914T031930Z-54876`。原25场景、20轮、五对独立进程、交替顺序及全部预算保持不变；十个正式进程和入口均退出0，没有重试、补样、删样本或读取历史数据拼成本次输入。

实际测量speed release `0cdadc8588a2a1609fe2d5cb2c9c28d4e094c200ac54022068b5df939cebc2fe`，69,211,136 bytes，sourceFingerprint为 `6a142342947cd6d27237966b45ca578459fe4479b8fdc3f18529dab369090b39`。共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，GodotJS commit为 `b1d8b3f4d4688d216657364ddc53db0813444411`；十进程实际Godot 4.6.2／V8 13.6.233.17一致，comparisonQualification.passed=true。不是compact或probes成绩。

**比较边界：** 上一个正式测量候选是88067ec8。本次包含18.21和18.22两项公共后处理增量，没有19c1765b的独立正式样本；因此只能比较两项组合与880版，不能分别归因或声称每个接口获得同样收益。

**实测（前置）：** Node环境及实际命令均显式采用 `--max-old-space-size=1024`。准备链18资源包含godot.full.generated.js，maxRss为1,093,600 KiB，Godot／样本数为0；报告 `.generated-checks/windows-v8-controller-preparation/check-nB94V4/preparation.json`，SHA `9ec42dd97a563a922d178fc046229a0bcc07472f5818aff02ab5bf77d23ab2ef`。独立准入 `.generated-checks/windows-v8-canonical-commercial/admission/1789355609966-44668.json` 全部资格通过，SHA `4e78f0f8ad9d7d9f2438033dca4b9ebee14ba602eb61e772fab486d768bfb51a`；本次独立准入约8分钟，期间仅只读查看进程，未终止或重跑，未据此认定某个组件或环境因素是慢的唯一原因。正式入口另外完成本run的十个最小启动检查，receipt为同目录族 `startup-preflight/check-5TwfpD/receipt.json`，SHA `06d235df7642490cd77419e23acfbb95245493b4d8c452ead52f3854f95c5318`。前置检查不计入正式进程／样本数。

正式命令与完整输出位于 `.generated-checks/windows-v8-call-storage-validation/1789356022665-authorized-0cd-formal-once-50788/`；result.json／output.log SHA为 `113d9442b368bc840dea512ec494815cad027a5755673802c9547f1f256d38aa`／`3ec39312898f27cef94ca13dfe3414df26688ac4ae3045c8e3fe142da11c1eb4`。十进程dirty patch SHA均为 `7807bcab152bdef85e10c8cad4b0d7e4eac03b134fff32b0e1b2ca385e0bcb24`，每进程前后相同；五个JsBradge进程Host resolve／call reject均为0。

### 51.2 完整主要指标

**实测：** 以下是JsBradge／GodotJS耗时比，越低越好。均值、bootstrap上界和判定全部沿用原报告；通过预算不等于所有情况下不慢于GodotJS。

| 项目 | 上次88067ec8 | 本次0cdadc85 | 本次上界 | 原预算 |
| --- | ---: | ---: | ---: | --- |
| 普通调用／receiver_method_signature | 1.519723 | 1.467183 | 1.555458 | 失败 |
| identity完整返回调用 | 1.386230 | 1.340108 | 1.420311 | 原子失败 |
| object_create_free完整事务 | 1.265951 | 1.366517 | 1.434223 | 原子失败 |
| object_lifecycle机制族 | 1.199658 | 1.208541 | 1.267960 | 失败 |
| signal_callback／signal_callable | 1.017305 | 0.919232 | 0.990676 | 通过 |
| property_basic_value | 0.947056 | 0.966885 | 1.015799 | 通过 |
| builtin_utility | 0.015061 | 0.013964 | 0.014660 | 通过；JS本地facade |
| variant_container | 0.701564 | 0.708789 | 0.764798 | 通过 |
| packed_array | 0.668950 | 0.668437 | 0.715730 | 通过 |
| frame_mixed | 0.905991 | 0.912960 | 0.959962 | 相对及绝对通过 |
| scene_churn | 1.431086 | 1.491451 | 1.514815 | 失败 |
| data_pipeline | 1.190196 | 1.271403 | 1.328512 | 失败 |

**实测：** 混合帧五进程最大p50／p95为0.811045／0.938983 ms，仍满足1.0／1.5 ms预算；上次对应0.614433／0.661948 ms，两次绝对值变化完整保留，不用相对比值接近推断绝对耗时也不变。普通调用仍约为GodotJS的1.47倍，identity约1.34倍、创建销毁约1.37倍、场景周转约1.49倍、数据管线约1.27倍，当前不能作为全面追平版本。其余三个生命周期原子项首次物化、显式free及parent destroy通过原子预算，生命周期族仍失败。

**由实测推导（跨run观察，不是组件耗时）：** 普通调用比值下降3.46%、identity下降3.33%，均未超出既定约5%容差，不据此宣布主攻项有稳定净改善。创建销毁比值增加7.94%、数据管线增加6.82%，属于必须保留和继续审查的不利变化。本次尚未确定其原因，不能把它们直接归咎于setter、Host query、代码布局或前置检查慢。

信号比值下降9.64%，builtin下降7.28%；后者仍是JS本地facade，不能计为本次native后处理收益。属性约+2.09%、Variant约+1.03%、PackedArray约−0.08%、混合帧约+0.77%、场景周转约+4.22%、生命周期族约+0.74%，在约5%容差内不单据此判稳定变化。具体原子项与原始值均保留，不把family或组合负载比值相减当作组件成本。

**实测（总判定）：** canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed八项仍false，longSession=null。既有非计时资源门没有自动补成canonical longSession；原子catastrophic-regression标签仍表示相对GodotJS的预算上限，不表示相对880版的灾难性回退。

### 51.3 复核与工程结论

**实测（只读审计）：** 40份sample／raw／log／provenance的SHA和大小均匹配，25场景×20轮×10进程共5,000个原始值的均值、p50、p95和max复算通过。canonical输入支持的报告和core基于真实产物的报告重建通过；十个不同PID、交替顺序、串行边界及实际版本一致。复核没有启动Godot或产生新样本。

前三项位于本次正式run目录：

| 证据 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json | bbed71a7da94d3ec5efa6e815aabb75203a14f8767dcc302f2d7397ef9545511 |
| canonical-mechanism-report.json | c5e9253607774f2a69ff66b0d96562494ea544aa8a8079fc218479252e9f3235 |
| godotjs-core-comparison.json | d54c1b7fa2e4d29ecd242bc6e06c8355dfae37e1bbb039d589a4ddab7d2b22a1 |
| 原始证据审计 | 64325121e0457c064c806eedc191e2429ce1af3d3df50b0165367dd2129f50f1 |

审计文件为 `.generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260914T031930Z-54876-audit.json`，日志 `1789358584702-authorized-0cd-postrun-audit-63576` 退出0。授权封存SHA为 `1a88a3e5a62877577bee41639e35103a22c122aa81568330812b246166766b71`；回填文档前713项保护输入及135项Runtime／正式工具输入均未变，原19个正式run保留，仅增加本次一项。main／研发HEAD仍为c17d284652206d48a49c8a8095776f5898c6d383／040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34，GodotJS checkout干净、原模块junction不变。没有构建、Runtime／Host／引擎修改、提交／合并或冻结平台同步。相关清单不是全磁盘新增文件审计。

**由实测推导（工程判断）：** 当前结果不足以把18.21／18.22组合认定为相对880的更优性能交付；不把3%左右的主攻项变化包装成突破，不以信号／builtin的有利比值抵消创建销毁与数据管线的不利变化。保留两批完整证据与当前正确性结果，不自动回退源码或二进制，不继续以叠加小分支作为已证明的追平方案。后续应先按源码审查不利负载与被改公共路径的对应关系；不得从汇总差额直接指定根因，也不靠重新采样挑成绩。

**授权完成：** 本次唯一正式测试与复算完成，授权已消耗，不重试、不补样。第五十节QA文档SHA属于正式测试前快照；本轮只回填四份活动文档，不因文档SHA变化重建DLL或重跑正确性。当前0cdadc85的正式事实只由本节维护，不继承旧成绩。

### 51.4 880→0cd 不利变化的只读因果审查（2026-09-14）

**由实测推导（结论边界）：** 已证实两轮存在候选DLL改动以外的广泛减速，以及明显不同的系统资源状态。现有证据不能把创建销毁的+7.94%和数据管线的+6.82%唯一归因于18.21／18.22，也不能反过来宣称这两项改动没有性能影响、全部损失都由内存造成。当前正式失败判定和全部样本保留；本节不产生新成绩，不改变51.2的验收结果。

#### A. 实际输入与机器码，而非按文件名推断

**实测（既有文件核验）：** 对两轮共20个正式进程的471个不同证据／输入文件核对SHA与大小，保留全部10,000个原始值并复算场景均值。两轮共同宿主SHA仍为b5175a04，两组JsBradge DLL分别为88067ec8与0cdadc85。两轮各进程的场景顺序、迭代数量、observableResult、设备标识及20轮warmup／20轮采样协议一致；实际Godot进程前后均为High、0xfff。

**实测：** GodotJS的负载源码、场景、project.godot、evidence扩展及配置逐文件一致。release实际加载的 `.godot/GodotJS/benchmark_runner.js` 另行核对，十份均为 `a79320b33207484175c8b06f409d8e3289fd3f3efb4a2391f6809e0139aa4207`，不是只核对未加载的.ts文件。其extension_list只有evidence扩展，没有加载JsBradge Runtime的条目。JsBradge的entry和SDK文件同样一致；差异仅为DLL／provenance、staging总字节数+512、资源清单生成时间及临时来源路径。未发现计时负载内容变化。

**实测：** 构建provenance的106份源文件中仅bindings.cpp和arena.cpp变化；1,273项构建输入与bindingProfile=speed、testProbes=false等构建选项逐项相同。将两处修改函数的旧文本只在审计脚本内存中复原，整个源文件SHA分别精确匹配880构建记录，确认执行代码变化限于18.21／18.22；相邻CRLF/LF变化已纳入核对，没有回写或回退源码。早期bindings快照不是880整文件，不能直接冒充旧源码；只有整文件SHA匹配后的复原结果用于证明。

**实测（原COFF比较）：** 880的完整bindings对象与当前speed对象中，28,480个函数类型符号记录（含编译器异常清理片段）有28,478个代码字节及符号重定位引用一致；只有refresh helper的两个模板实例变化。723个固定签名callback全部一致；直接属性get／set、构造、free及receiver验证入口也一致。get／set代码节分别仍为1,990／6,174 bytes。该结果排除了这些入口被意外重新编译出不同主体代码的判断，**不等于整份DLL布局相同，也不证明其间接被调函数或运行条件相同**。

#### B. 两项负载实际触达什么

**实测（源码核验）／由实测推导（正常成功调用路径）：**

| 负载步骤 | 真实路径及本次改动覆盖 |
| --- | --- |
| object_create_free | `new Node3D → root.addChild → root.removeChild → node.free`，不是单独free。构造走Host附着构造与wrapper绑定；正常显式free以explicit_destroy=true销毁，不走仅为自动回收准备的Node查询分支。 |
| addChild／removeChild | generated native-slots固定调用，实际均有一个Object token；18.21的零Object快捷分支不适用。调用后仍刷新receiver和child，仍做Host query。 |
| attached状态投影 | 已挂接root自身状态不变，18.22可以跳其setter；child在add／remove后分别改变状态，仍走投影写入、setter及必要的ClearWeak／SetWeak。不能把整项创建销毁事务都当作“不变状态命中”。 |
| data_pipeline计时体 | Array／Dictionary／PackedArray的clear、push、get、set、erase，以及GraphEdit.connections属性往返、返回容器length／dispose；GraphEdit与其他容器的prepare／cleanup在时钟之外。 |
| GraphEdit.connections | direct属性入口 → generated native_variant_getter／setter → raw ptrcall → MethodBind；正常分支没有进入本次修改的Node后处理。容器方法和dispose走native Variant wrapper／arena，不是Node方法后处理。 |
| 两端计时时钟 | JsBradge的Time.getTicksUsec走singleton入口，返回整数；已追到generated Time thunk及Host raw ptrcall，这条正常路径也不调用Node后处理。 |

**实测（定位）：** 核对源码包括 `tools/windows-v8-benchmark-core/jsbradge-runner.cjs:1880、1991`、`godotjs-runner.cjs:822、962`；`tools/windows-v8-canonical-commercial/workload-runtime-source.cjs:225`；`v8_typed_bindings.cpp:3953、5835、7250、8272、8402、9178、9307`；`v8_typed_object_arena.cpp:1631、1900、3152、4402`；generated shard_000的GraphEdit native Variant属性函数及shard_019的Time thunk；`native/jsbradge_engine_typed_host/engine_object_host.cpp:68、601`、`engine_typed_host.cpp:348`；native Variant container／wrapper的对应回调与dispose。

**由实测推导：** 上述覆盖关系不支持“普通方法后处理变慢直接拖慢了整个data_pipeline”的解释。18.21／18.22没有删除创建、销毁、Host查询、实际挂接切换或容器操作这些完整步骤；不能从局部控制流减法承诺这两项组合负载会显著改善。跨场景堆状态、GC、safepoint和代码布局的间接影响仍未被排除。data_pipeline里JsBradge显式dispose、GodotJS不显式dispose是两轮共有的原合同差异，不是这次新增变化。

#### C. 不变参照也减速，资源条件确实变化

**实测（直接读取绝对耗时）：** 下表为每轮五个进程avgNs的算术均值，未从双方ratio反推。object_create_free单位ns／事务，data_pipeline单位ns／逻辑round；不是跨组件成本估计。

| 项目 | 880轮GodotJS | 0cd轮GodotJS | GodotJS绝对变化 | 880轮JsBradge | 0cd轮JsBradge | JsBradge绝对变化 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| object_create_free | 2,457.456 | 2,713.701 | +10.43% | 3,111.399 | 3,715.837 | +19.43% |
| data_pipeline | 860,177.883 | 1,015,048.317 | +18.00% | 1,023,682.300 | 1,293,054.000 | +26.31% |
| method_call | 94.3464 | 105.6301 | +11.96% | 143.3713 | 155.2717 | +8.30% |
| builtin_vector_method | 746.7327 | 874.8201 | +17.15% | 11.2457 | 12.2360 | +8.81% |

**实测：** GodotJS的25个场景平均绝对耗时全部增加；JsBradge的25项也全部增加。method_call的相对比值改善不能解释成JsBradge绝对耗时下降。不把GodotJS某个增幅作为通用校正系数，也不相减得到“纯Runtime退步”。

**实测（正式进程pre／post，每轮20个快照，非计时区间连续采样）：**

| 系统资源范围 | 880轮 | 0cd轮 |
| --- | ---: | ---: |
| 可用物理内存 | 7.84–9.90 GiB | 1.96–3.96 GiB |
| 系统committed | 43.26–45.22 GiB | 57.39–60.14 GiB |
| 距离commit上限余量 | 8.43–10.39 GiB | 1.95–4.39 GiB |

**实测：** 两轮JsBradge五进程的全部已报告runtimeMetrics一致，包括Host成功调用104,903,459、生成method 64,119,452、property 42,720,007、对象wrapper 2,849,966、显式对象销毁2,449,965、native容器wrapper／显式回收7,897,761；Host拒绝为0。这不支持“本次多执行了调用、多分配了wrapper或漏执行原有显式回收”的解释，但计数相同不等于字节、峰值或GC暂停相同。

**实测：** 新轮JsBradge第3／4进程的object、data、method及JS本地builtin均较慢；完整20轮序列、前后半轮均值与全部资源点已保存，未删除这两个进程。轮内有升有降，不呈统一单调恶化。GodotJS第1进程的前／后10轮method_call分别约120.79／100.45 ns，data_pipeline约1.102／0.936 ms，也有进程内漂移。这些只是观测，不能当作特定GC事件或CPU降频证据。

#### D. 真正的证据缺口与后续边界

**实测（采集源码与字段）：** 正式资源校验检查字段来源、PID、值域、亲和性和时序；没有以CPU空闲率、频率稳定性、缺页／换页或跨run内存余量等条件保证因果隔离。`High + 0xfff`也不是独占CPU。release的v8GcTotalPauseNs、Scavenge／MarkSweep等字段均为null，含义是没有采集，不是零。已有正式证据没有这两项负载计时区间内的CPU调用栈、Ready／上下文切换等待、硬缺页及GC事件对应关系。

**由实测推导（工程判断）：** 比较资格通过保证的是原合同规定的版本／负载／证据资格，不保证跨日期只有DLL这一个变量改变。因此，这次两项ratio变化尚不能用于唯一指定Runtime修复点。它也不使当前性能自动通过；两份正式结果、八个false和现有正确性事实均不变。

**未验证，不能作为结论：** 分页、调度竞争、CPU频率变化、GC分布及链接后代码布局，分别贡献多少；18.21／18.22组合在受控同环境下的净收益。不能把可用内存下降等同于已经观测到硬缺页，不能以COFF相同排除V8 JIT／分配／回收的间接影响。

**下一步范围（未执行）：** 如果继续锁定剩余原因，应先对固定旧／新DLL、同一共同宿主和原负载采集一次有界调用栈与系统事件诊断，分清在执行桥接代码、等待调度还是处理缺页／GC；只有对应证据指向具体可删步骤后再提出Runtime修复。不得直接复用旧 `run-windows-v8-native-cost-profile.cjs` 的默认配置：它面向demo的compact DLL／editor宿主及scalar／identity／values负载，不是本次两个固定speed候选的当前共同宿主合同。新诊断需要明确授权，不借“继续审查”重跑正式测试、补样或改引擎。

**实测（本轮产出）：** 本轮仅新增离线审计脚本／JSON并回填本节；未构建、加载或执行Runtime，未新增正式run／采样、回退源码／DLL、修改Host／引擎／冻结平台或提交合并。诊断脚本不启动子进程，只读取既有文件并写入新的诊断目录。

**实测（收尾保护核对）：** 当前106份Runtime源文件仍匹配0cd构建provenance，speed DLL及最新正式报告SHA未变；main／研发HEAD仍为c17d2846／040349fd，分支未切换。现存20个run目录全部保留，其中包含 `20260902T1249Z-pre-admission-failure`；目录数量不能表述为20次成功正式测试。没有因本轮审查新增run，八项闭合／允许标志仍false。

| 离线证据 | SHA-256 |
| --- | --- |
| [20进程、输入、全部原始值与资源审计](../../.generated-checks/v8-regression-root-cause-20260914/audit-1789360679019/report.json) | 2b5c88bd7cd4d8e775cf5f1a5a1933cd249c44f8d61fc84152c5f46d5923dff9 |
| [原COFF代码及重定位比较](../../.generated-checks/v8-regression-root-cause-20260914/coff-1789360759133/report.json) | c5fec9bd4be0f5a9aa3b62c93f1a6727584ff7eb14e2823339e3bfbe52304a37 |

审计脚本为 `.generated-checks/v8-regression-root-cause-20260914/audit-existing-evidence.cjs` 和 `compare-existing-coff.cjs`。第一次内存复原严格SHA检查因相邻CRLF被旧补丁改为LF而拒绝输出；补入原始行尾核对后整体SHA匹配，未放宽SHA校验。两份最终报告均来自完整检查通过后的离线运行，不冒充新的动态实测。

## 五十二、授权归因诊断：公共容器重复校验已确认，历史回退未唯一归因（2026-09-14）

### 52.1 执行范围与证据质量

**实测：** 用户在51.4审查后授权一次固定旧／新DLL的有界调用栈与系统事件诊断。本轮不是正式benchmark，未新增canonical run或性能成绩，未运行GodotJS负载。共同宿主固定b5175a04，旧／新Runtime固定88067ec8／0cdadc85。四个隔离进程串行，各只启动一次；源码、原DLL、Host与冻结平台不改。创建销毁逐字复用原事务函数，计1,280,000次、预热200,000次；数据管线复用原函数和每批600逻辑round，计64批、预热20批，prepare／cleanup在采集外。两版同类负载的entry SHA与结果校验和相同。

**实测：** 预检没有运行Godot。首次沙箱内启动ETW失败；沙箱外采集包括CSwitch／ReadyThread栈时触及512 MiB文件上限。最终保留调度事件，只为Profile／HardFault采集栈。全部失败文件保留；没有把预检或失败采集算成正常样本。

| 候选／负载 | PID／主TID | 负载结果 | 采集边界／质量 |
| --- | --- | --- | --- |
| 880创建销毁 | 67636／34276 | 1,280,000，退出0，正常清理 | 7,460个主线程CPU样本，0丢事件／0丢buffer |
| 0cd创建销毁 | 22516／56428 | 1,280,000，退出0，正常清理 | 5,842个主线程CPU样本，0丢事件／0丢buffer |
| 0cd数据管线 | 50788／58992 | 64批校验和−1,293,599,744正确 | 日志先满512 MiB，会话消失；控制器拒绝停止不再存在的会话并终止子进程，无正常teardown。保留45,554个CPU样本，但丢31个buffer，明确为失败／截断证据 |
| 880数据管线 | 33436／34648 | 同一64批校验和正确，退出0，正常清理 | 8秒发起停止采集，实际窗口包含停止延迟，约10秒；剩余负载不采集。10,170个CPU样本，0丢事件／0丢buffer。不是完整64批窗口 |

**实测（必须保留的工具问题）：** 四个隔离项目均因缺少 `.godot/global_script_class_cache.cfg` 输出一次 `Could not load global script cache` 启动错误。已读Godot `ProjectSettings::get_global_class_list`，该路径在载入失败后标记已加载并返回现有列表；不能把这条启动错误说成循环内反复I/O，也不能因此将进程标为clean正确性验收。已在诊断适配器中补入空cache生成，但只做静态修正，没有改原采集项目或重跑。因此本轮不宣称“四项完整正确性通过”。此前三个进程未开启system资源快照，只保留了进程内存监控；不能补写未采集的物理内存／commit。

### 52.2 动态计数与调用栈确认了什么

**实测（整个负载前后生产计数器）：** 两版创建销毁的新增构造、销毁、wrapper绑定及record复用均为1,280,000；Node状态查询均为5,120,004，状态切换均为2,560,000。两版数据管线整个64批均只增加4次Node状态查询。数据新版的计数和校验和是在日志满被控制器发现之前由已完成的JS调用返回，仍与“不完整ETW／无正常清理”分开记录。

**由实测推导（结合51.4调用链）：** 数据管线不是每次容器操作都在运行Node后处理；4次查询与外围safepoint边界相符。18.21／18.22不是数据管线热循环的直接提速路线。创建销毁仍保留每事务的四次Node查询和两次实际状态切换，不能把局部setter融合说成删除了这些工作。

**实测（当前观测窗口，非历史归因）：** 完整的两份创建日志及旧数据有限窗口均未观测到目标主线程HardFault；观测到的Ready等待分别为3,297／2,784／802微秒。trace包括握手、轮询与health采集，不能把调度区间当作净负载计时。新版截断数据日志也未记录到目标主线程HardFault，但因丢buffer不能据此排除缺失段中的事件。上述结果不支持把本次已观测窗口的主要执行成本解释成等待调度或硬缺页，**不证明9月14日原正式run没有分页／降频／GC影响**。GC仅有已解析栈中的观测，不等于完整GC暂停总量。

**实测（符号可靠性）：** 共同宿主复用既有MAP见证，原宿主SHA、MAP和映射副本SHA均核对。新Runtime仅将既有对象重新链接到隔离符号目录，没有编译源码或执行映射副本；其.text的RVA／长度／字节及.pdata与0cd原DLL完全相同。旧Runtime没有对应MAP，旧Runtime帧明确保留为未解析，不套用新版本地址。MAP的ICF别名保留在attribution-v2.json；首个别名不代表唯一函数含义，不能将GDScriptParser／RPC等折叠别名认定为业务实际执行，也不把外围GDScript启动支架认作TS业务fallback。

**实测（新版已保留的数据窗口，仅作热点定位）：** 45,554个主线程样本中，已解析的包含式栈计数包括Dictionary set callback 8,970、get callback 7,297、scalar→Variant转换8,329、read_v8_primitive_string 5,997、wrapper形状检查3,379、GraphEdit属性get／set 3,393／2,579。这些栈嵌套且部分采集丢buffer，**不可相加、不可换算为可删除成本或两版性能倍率**。它们证明这些转换与容器入口真实出现在CPU热路径，不证明它们独自造成相对GodotJS的全部差距。

### 52.3 已证实的公共冗余：正常容器写入重复检查wrapper形状

**实测（源码＋原COFF）：** `v8_native_variant_container_methods.cpp` 的 `resolve_explicit_native_receiver` 对正常this先调用 `is_v8_native_variant_wrapper`。随后Array.set／push、Dictionary.set及PackedArray对应mutator经require_receiver／require_typed_receiver进入 `require_v8_native_variant_callback`，再次对同一receiver调用 `is_v8_native_variant_wrapper`。该检查包含InternalFieldCount、field 1与IsExternal；中间的callback_registry只读取回调数据／registry，没有执行JS用户getter。

**实测：** 当前container methods COFF为 `31d9e6cfbfec58719928b1b872567c55bd9328ed0f3477334bfb3c5604fff89b`，wrapper COFF为 `feac5a871ec6b55be4aa7af423a1e3d823a935161530267dc88680e1bad2694b`。Dictionary set的0x4c重定位指向第一次shape检查，0x150指向require_callback，后者0x1a再次指向shape检查；Array.set／push也保留该调用链。set里的0x83是显式receiver的互斥备用分支，**不能把它与正常this分支相加说成每次三次检查**。这不是仅凭源码行数推测编译器没有优化。

**由实测推导：** 存在可进一步设计的公共入口减法，而非新增缓存或单API特调。该冗余在880和0cd中都存在，**不是已证实的+6.82%或+7.94%回退根因**。字符串键转换也是真实热点，但不能把正常语义所需的字符串构造全部算作冗余。

### 52.4 下一步判断与不可越过的边界

**由实测推导（工程建议）：** 不继续拿跨日期的两个差额指定Runtime修改点，也不再以Node后处理作为data_pipeline的主要提速方向。若继续优化，下一包应先设计公共容器入口“一次形状判别、继续完整生命周期／类型验证”，把已确认的重复步骤合并；字符串转换另作独立成本审查，不同时叠改。该方向尚未实施，不自动获得Runtime修改或新正式测试授权。

**设计候选的成本边界，未验证：** 拟删除的是重复shape解码，不是registry/runtime_id/active/type/已释放检查；局部判别结果只在同一callback、用户参数转换之前传递，不建立跨调用状态或第四种缓存。必须用错误receiver、跨runtime、dispose、借用方法、显式receiver及转换重入回归证明错误和生命周期语义不变，不能拿形状证明代替存活证明。没有新生成表或静态API副本，实际DLL字节增减待构建核验；Windows V8是唯一验证目标，Android V8只具备共享源码适用性，微信／抖音的非V8入口不假称获得收益，冻结平台不构建或同步。维护范围是一条共享入口和对应回归，不改Host／引擎／GC协议。尚无重复步骤的互斥计时份额f，Amdahl上限只能写作1/(1−f)，不能从包含式栈计数承诺追平。如果GodotJS补齐同样入口减法，本包没有独占性能壁垒，JsBradge仍需靠完整TS/JS开发、诊断、热重载、构建profile与生命周期质量兑现产品价值，这些商业门也不能因本包自动通过。

**未闭合：** 历史两项退步的唯一原因仍无法由当前证据恢复；新版数据采集不完整，旧Runtime符号未完整解析，项目启动错误和隔离负载不同于正式25场景交错也都限制归因。不得将本轮写成已证明内存原因、已证明新DLL更快、已追平GodotJS或商业验收通过。不得为填满表格自动重跑、补样或抹去失败。

**实测（封存）：** [授权诊断封存与全部证据索引](../../.generated-checks/v8-regression-root-cause-20260914/authorized-attribution-seal.json)，SHA `cb3a1390d1378e8ab0f0abbe95bc026db9b5b917590c30736a74b6e8a65fb3a0`。四份entry／DLL／Host SHA、计数、ETL、stderr、采集质量、COFF重复校验证据及所有ICF别名可追溯。当前106份Runtime源码仍匹配0cd构建provenance，原DLL和最新正式报告SHA未变；main／研发HEAD仍为c17d2846／040349fd，原脏成果保留。没有剩余本轮负载或自建ETW会话；只有隔离诊断文件、符号副本和本节新增，无Runtime／Host／引擎改动、冻结平台操作或新正式run。最新正式成绩仍为第五十一节，八项闭合／允许标志仍false。

## 五十三、可选speed公共容器入口去重完成（2026-09-14，非计时专项验收）

### 53.1 授权、范围与实际实现

**实测：** 用户在第五十二节限定方案后确认“继续”。先补架构18.23中文设计／成本及安全边界，再保存四份旧DLL、provenance和目标CPP到 `.generated-checks/v8-container-receiver-once/before-1789365172850/`。相对旧四份构建provenance，106份Runtime源文件中仅 `backends/v8/v8_native_variant_container_methods.cpp` 改变，1,273项构建输入逐项不变。

**实测（实现）：** speed私有选择器记录本次receiver的shape判别，公共 `require_mutating_receiver` 先保留callback registry错误优先级，再把已判别的receiver交给原 `require_trusted_v8_native_variant_callback`。未找到合法形状时仍走旧require_callback错误路径；this优先于显式receiver，即使this已dispose也不换参数。record空、registry归属、runtime_id、active、类型与generic container种类检查都保留。用户转换仍在原验证之后，shape判别不跨用户代码／调用保存，不新增缓存、全局状态或GC／ABA协议。

**实测（包体触发的模式限定）：** 首次未加模式隔离的speed候选a913f609通过117项检查，但DLL增加1 KiB。为落实“增包必须可选”，最终减法仅启用 `JSBRADGE_NATIVE_CALL_SPEED`；compact预处理保留原选择器及原入口。没有修改字符串转换、Node同步、Host、引擎、SDK或冻结平台。

### 53.2 最终四产物与编译证据

**实测：** 四产物以Windows x86_64、template_release、jobs=1构建，sourceFingerprint统一为 `c5ad84268e803ae900dfe5f07683ae13ce3d69150c512cd02168bdbad64fdf9d`。首次沙箱构建被依赖Git所有者检查拒绝，改用正常用户环境构建；未修改safe.directory或依赖仓库。中间产物不冒充最终DLL。

| 产物 | SHA-256 | bytes | 相对本包前 |
| --- | --- | ---: | ---: |
| compact release | 8d416d44bcf70933a73e75c2150c3ec13105c65e4b89e2428a1b1c51c42ee74b | 65,336,832 | 0 |
| compact probes | 2f45c9ac681efe95d910db1dc8bccef6015bae7a812cdbb5af2d451d21477cab | 65,731,072 | 0 |
| speed release | d90f092e40ed736c63d8ad30fa4ebd5e991220824777bba8734ac467123861aa | 69,212,160 | +1,024 |
| speed probes | 3f471fb97c542844e1e0e6621eb678e529beedd0dadcf13514a6f38931db24d9 | 69,637,632 | +1,024 |

**实测（实际callback，不按源码函数存在推断）：** 编译器把共享选择helper内联进callback。23个speed入口（Array两项、Dictionary一项、10类PackedArray各set／push）均含已验证形状入口和无效输入的旧检查入口；compact没有该helper，23项仍只沿原检查路径。原COFF的Array.set在0x48调用this形状检查，成功后跳过0x83显式候选检查；0x14e测试保存的局部判别，0x155调用trusted验证，失败形状则在0x15c调用旧验证。trusted函数保留记录／类型检查，不再重复field 1形状检查。两个候选探测互斥，不按静态call数量说每次都执行。

**实测（compact边界）：** 发布DLL大小不变，.text的RVA／长度／SHA和.pdata与旧bbf5e4dc完全一致；完整DLL SHA变化不能据此冒充字节完全相同。speed的代码大小变化也不等于已测得纳秒改善。

编译证据：`.generated-checks/v8-container-receiver-once/code-1789367048165/report.json`，SHA `5342519505e448289378a4a5b08efd6a0d2eba64458f1316934807bc1414a2c9`；包含原COFF重定位及Array.set字节相同摘录／反汇编。第一次审计对“存在独立helper调用”的断言被内联结果否定，最终检查的是实际23个callback，不放宽形状与记录验证要求。

### 53.3 正确性与未通过项分开记录

**实测（本包新增）：**

- `v8-container-receiver-once-regression.cjs`通过，7项源码破坏变异拒绝，接入原native-call-profile门；检查speed／compact选择和原trusted验证保留，不冒充动态GC证明。
- 最终四份DLL各117项真实V8公开调用检查通过，controller退出0且stderr为空。覆盖正常／显式／借用调用、this优先、空push、错误类型、Proxy拒绝、已dispose receiver，以及getter中重入写入、释放无关容器后外层转换完成。没有宣称允许getter销毁正在操作的receiver或覆盖任意并发ABA。
- compact／speed probes分别执行原100,000-wrapper容器矩阵，method／值语义／输入错误／显式回收／stressDeltaExact／stressZeroLeak均通过。新增真实foreign callback registry拒绝，以及缺失registry优先于receiver错误的检查通过；测试使用同一isolate内另一registry，不称为跨isolate传递V8对象。
- `npm run test:v8-speed-correctness`退出0：原release／probes的safety、session、binding-plan六个进程及Object Host arena通过。六份归档报告绑定d90／3f47，arena对应宿主8544909a；新公开容器检查使用固定共同宿主b5175a04。两种宿主证据不混为一次正式采样。

四份新公开用例证据在 `.generated-checks/v8-container-receiver-once/` 下：`1789366343854-compact-release`、`1789366517662-compact-probes`、`1789366672920-speed-release`、`1789366819205-speed-probes`。它们均包含空global script cache，不继承第五十二节诊断项目的启动错误。

**实测（旧源码检查的既存失败）：** 另外显式运行的五项旧测试没有报全绿。用备份CPP及原入口断言在内存中回放“修改前／修改后”，得到相同失败签名：container-methods禁止StringName／NodePath输出里的String(value)，packed-numeric和direct-hotpath把Node信号release_queue误算作旧Variant cell依赖，wrapper-architecture仍要求构建helper内联旧产物路径，native-container-wrapper仍要求旧TS class而非现行factory出口。本包没有修改命中这些断言的其他生产输入，也没有为修绿而删保护或重写Runtime。回放仅执行Node源码测试，无DLL／Godot运行，证据 `legacy-source-replay.json`。这些独立旧测试不在当前受支持的完整Windows阶段命令中；后续完整阶段和准入已通过，见53.5，仍不等于仓库所有历史测试全绿或商业验收通过。

### 53.4 交付与性能边界

**实测（封存）：** [限定修复验收与产物索引](../../.generated-checks/v8-container-receiver-once/acceptance.json)，SHA `2de2276acb9f2b9dcc0a47620508d5ceb6bf8f87292e93be1829a650e5c36f51`。包含四产物／原始日志／动态检查／六份既有套件报告／代码证明／修改前后旧测试回放。新增命令 `npm run test:v8-container-receiver` 与 `npm run test:v8-container-receiver-speed` 只做对应profile正确性，需先构建匹配release／probes及准备共同宿主。

**由实测推导（完成范围）：** 23个可选speed公共写入口的重复形状识别已移除，默认compact发布代码不变，原错误和生命周期检查在本包用例范围内保持。该修复不是历史+6.82%或+7.94%回退原因的证明，也不是全面追平方案完成。Amdahl可删除份额和净性能尚未测量，不从栈计数或DLL字节推导速度。

**边界：** 当前d90／3f47没有正式性能成绩，不继承0cd或880的数字。最新正式run仍为第五十一节，正式报告SHA未变、八项闭合／允许标志仍false，longSession仍null。本轮没有benchmark／ETW或冻结平台构建／同步，没有修改GC、Host、引擎、identity或提交合并；main@c17d2846与研发HEAD@040349fd不动，脏成果和旧产物备份保留。下一步若要判断净性能，必须另获一次正式测试授权；本包不自动继续第二项Runtime优化。

### 53.5 完整Windows阶段及两模式准入收尾

**实测：** 专项通过后继续执行原 `npm run test:windows-v8-development-stage`，退出0；没有只做几项检查就把旧完整阶段结果转移到新DLL。包括文档／平台边界、生成与80文件幂等、Host与全量属性、调用／session／binding-plan、ScriptInstance、重载、三进程长会话内存、stability与soak。生成内容SHA全部不变。soak沿用其原有内部健康统计，本轮不将其avgDispatchMs当成canonical性能成绩，标准长会话检查也不填入canonical longSession。

**实测：** compact与speed分别执行原 `validate-admission.cjs`，均退出0，artifactsValid、preSamplingVersionQualified、startupPreflightQualified均true，blockers为空；各十个最小启动进程，不加载Runtime负载，formalProcessCount两侧均0、rawSampleCount=0、timingStarted=false。准入的runtimeVersionsVerified仍false，按其原合同只证明构建版本／产物和隔离启动，不冒充正式负载里的实际版本／性能验证。

| 完成记录 | 路径（相对.generated-checks） |
| --- | --- |
| 完整Windows阶段 | windows-v8-call-storage-validation/1789368166278-receiver-once-full-stage-67740/result.json |
| compact准入 | windows-v8-canonical-commercial/admission/1789369742608-41432.json |
| speed准入 | windows-v8-canonical-commercial/admission/1789369911360-55724.json |

**实测（最终保护复核）：** 四份DLL SHA仍为53.2，194项冻结／历史正式顶层保护文件内容不变，20个既有run目录不变（含历史预准入失败目录），未新增正式run。Runtime源码增量仍只有container methods CPP；本轮完整阶段和准入没有构建或同步冻结平台，没有再改DLL或Runtime代码。

最终[完整阶段及准入封存](../../.generated-checks/v8-container-receiver-once/full-stage-acceptance.json)，SHA `6014675c0162df3f513e9a35ed391312f7433b12d17b275b05052acfda4855e8`，包含完整日志、20个最小启动的receipt、长会话／重载／稳定性报告和保护清单。53.4的专项封存仍保留，不覆盖、不拼接成性能成绩。该封存生成于最终文档回填前，不因文档变化重建DLL或重跑验证。

## 五十四、18.23 d90 speed正式性能结果（2026-09-14）

### 54.1 执行与复算

**实测：** 用户在18.23专项和完整Windows非计时门禁通过后回复“继续”，按既有单次授权边界执行一次原25场景、20轮、五对独立进程。正式run为 `windows-v8-canonical-mechanisms-20260914T073627Z-10880`，实际speed DLL为 `d90f092e40ed736c63d8ad30fa4ebd5e991220824777bba8734ac467123861aa`，共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，GodotJS参照commit为 `b1d8b3f4d4688d216657364ddc53db0813444411`。Node准备显式使用 `--max-old-space-size=1024`，18项资源含`godot.full.generated.js`，未把准备时间计入scenario。

**实测：** 10个正式进程及入口退出0，40份sample／raw／log／provenance均存在；40份证据SHA、5,000个原始值、场景统计和canonical input-backed／core artifact-backed报告重建通过。Host resolve／call reject均为0，实际V8版本两侧为13.6.233.17，bindingProfile=speed、testProbes=false。正式测试没有重试、补样、删样或读取旧报告拼接。

**实测（保护）：** 正式输入前393项保护文件和135项source/tooling seal在采样后均未变化；20个旧run目录全部保留，只新增本run。main仍为`c17d2846`，研发HEAD仍为`040349fd`，GodotJS checkout干净，冻结平台未构建／同步。正式run审计输出：[d90正式复算](../../.generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260914T073627Z-10880-audit.json)，SHA `16f7c26fbfe044d1a76c523edce01d7947e4112eba25f640e96e2dda02792897`。

### 54.2 精确性能结果

**实测：** 以下为报告直接给出的JsBradge／GodotJS耗时比，越低越好；`bootstrapUpper`为原合同单侧上界。它们只属于d90本次正式run，不继承0cd或18.23非计时结果。原子项和机制族门槛不同，“通过”不等于不慢于GodotJS。

| 项目 | 比值 | bootstrapUpper | 判定 |
| --- | ---: | ---: | --- |
| object_create_free | 1.419098 | 1.561514 | 失败 |
| object_return_first_materialization | 1.165925 | 1.240630 | 通过 |
| object_identity_cache_hit | 1.454121 | 1.534491 | 失败 |
| object_explicit_free | 1.238753 | 1.319525 | 通过 |
| node_parent_destroy | 1.307297 | 1.394413 | 失败 |
| method_call | 1.566390 | 1.650096 | 失败 |
| property_get_set | 1.018814 | 1.101053 | 通过 |
| vector3_write | 1.006869 | 1.073299 | 通过 |
| signal_callback | 1.116882 | 1.232095 | 原子通过；signal_callable族失败 |
| frame_mixed | 0.967198 | 1.045899 | 通过 |
| scene_churn | 1.598477 | 1.739203 | 失败 |
| data_pipeline | 1.310094 | 1.421181 | 失败 |

**实测：** mechanism family中，`object_lifecycle=1.312588`失败，`receiver_method_signature=1.566390`失败，`signal_callable=1.116882`失败；`property_basic_value=1.012824`、`variant_container=0.767039`、`packed_array=0.720186`和JS本地`builtin_utility=0.015425`通过。`frame_mixed`绝对p50最大845,082 ns、p95最大1,191,000 ns，绝对预算通过；这不是全面性能通过。

**实测：** `windowsCanonicalPerformanceClosed=false`、`commercialWorkloadsClosed=false`、`windowsCanonicalCommercialClosed=false`、`longSessionAbsoluteMemoryClosed=false`、`finalCommercialClaimAllowed=false`仍为false，`longSession=null`。本次d90相对0cd的正式比值不是全局改善：`object_create_free`从1.366517升至1.419098，`object_identity_cache_hit`从1.340108升至1.454121，`method_call`从1.467183升至1.566390，`scene_churn`从1.491451升至1.598477，`data_pipeline`从1.271403升至1.310094；这些是跨run观察，不用于推导组件成本或断言回退由容器去重造成。

### 54.3 工程结论

**由实测推导：** 18.23公共容器入口去重在正确性和模式隔离上成立，但本次正式结果没有证明其带来净性能收益；它不能解释或抵消普通调用、对象生命周期和数据管线的剩余差距。容器族本来已低于GodotJS，本次没有把正式性能提升归因于该局部步骤，也不把局部回退归因于它。

**实测：** 正式报告保留原始内存、调度、PID、版本和五对顺序；审计确认没有样本缺失。没有把d90结果写回旧run或修改旧报告，未启动第二次正式测试。新DLL仍不能作为“追平甚至超过GodotJS”的验收版本。

**实测（绝对耗时，五进程avgNs算术均值直接读取，不从ratio反推）：** data_pipeline的JsBradge从0cd轮1,293,054 ns降至d90轮1,230,230 ns，GodotJS同时从1,015,048 ns降至937,149 ns；method_call的JsBradge从155.2717 ns至160.5412 ns、GodotJS从105.6301 ns至102.4874 ns；创建销毁的JsBradge从3,715.837 ns至3,708.265 ns、GodotJS从2,713.701 ns至2,603.463 ns。因此不能把耗时比上升一概写成新DLL绝对耗时上升，也不能将数据管线绝对下降直接归功于入口去重。新轮正式进程pre/post可用物理内存范围为3.71–7.98 GiB，旧0cd轮为1.96–3.96 GiB；这只说明系统条件变化，不能替代计时窗口缺页／调度／GC归因。本轮不追加因果诊断。

**执行记录说明：** 一次辅助准备命令、一次启动包装命令因漏传显式Node堆参数被首行断言拒绝；正式started标记、source seal和run目录均尚未创建。补齐命令参数后才首次进入正式入口，无正式进程重试。完成后一次重复调用只读审计被“输出已存在”保护拒绝，未覆盖既有审计或运行统计。上述控制器失误不应隐去，也不当作多次正式采样。

**下一步边界：** 不继续堆叠小型局部修复。若继续，应回到已确认的普通调用和对象生命周期完整调用图，提出能同时删除多步通用路径的方案，并先做源码／机器码与非计时验证；新的正式测试必须另获单次授权。当前可交付结论是：**18.23专项修复正确性通过，正式性能未通过，JsBradge仍显著慢于GodotJS的关键对象／方法路径。**

## 五十五、普通调用与 identity 根因审查（2026-09-14，源码核验，非计时）

### 55.1 `method_call` 的真实热路径

**实测（源码核验）：** canonical `method_call` 的 JS 负载只是对同一 `Node` 重复调用 `getChildCount()`／`get_child_count()`；两侧迭代次数和返回值校验一致。JsBradge 的 speed 入口实际为生成的 `v8_signature_native_method_call`，不是一个只含 ptrcall 的裸 thunk。一次调用仍执行：

1. 从 JS wrapper 的 internal fields 读取 receiver record／generation；
2. 从 callback data 读取 slot／epoch，并通过 arena 解析 trusted method dispatch；
3. 建立 `V8NativeMethodEntryView`，取 registry；
4. 对参数帧做签名匹配（零参数仍进入模板路径）；
5. 再次解析 receiver record，检查 arena／epoch／generation／地址归属／active／销毁状态；
6. 执行 native method plan；
7. 调用后执行 Node token 收敛检查；
8. 将返回值转成 V8 值。

这些步骤均直接存在于 `v8_typed_bindings.cpp` 的 `v8_signature_native_method_call`、`snapshot_v8_native_method_entry`、`snapshot_v8_typed_object_receiver` 和 `resolve_record_pointer_after_callback_validation` 调用链中。**由实测推导：** 普通零参数调用的主要差距来源是通用安全边界的固定成本叠加，而不是参数转换或 Godot 方法本体；但当前没有逐步骤纳秒计数，不能声称每一步的独立占比。

### 55.2 `object_identity_cache_hit` 的真实路径

**实测（源码核验）：** `materialize_v8_engine_object` 在返回对象前调用 `find_engine_identity_record`；该函数进入 `lookup_engine_identity_record`，对 `engine_identity_mutex` 加锁，在外部 pointer map 中查找，再验证 runtime、generation、arena、registry、active、native_destroyed、Host binding 和 object key。命中后才复用已有 `js_object`。该 map 是当前锁定的唯一 identity 结构，不是可删除的重复缓存。

**由实测推导：** identity 命中慢的可证固定步骤是“互斥锁 + map 查找 + 完整生命周期校验 + V8 Global 读取”。不能通过取消 identity map、改成裸 ObjectDB 或新增第四种缓存解决；任何优化必须保持 JS `===`、ABA 防护和弱引用回收语义。当前没有证据证明 GodotJS 使用了何种等价校验，因此不能把差距归因于某个 GodotJS 内部实现。

### 55.3 对象创建／销毁的边界

**实测（源码与负载核验）：** `object_create_free` 的计时体包含 `new Node3D()`、`addChild`、`removeChild`、`free()`；`object_explicit_free` 只包含创建和 free；`node_parent_destroy` 包含父子创建、挂接和父 free。它们会触达 wrapper materialization、Host identity publication、Node 状态投影和 deferred/free 生命周期路径，不能用单独 `free()` 的结论替代整条事务。

**实测（既有隔离 CPU 栈证据）：** 旧的同源非计时 ordinary 诊断在 JsBradge 普通方法 callback 栈中观察到 5,464 个样本，其中 1,511 个落入 Node 后处理分类（含 token 复核与状态同步）；该分类约占该诊断栈样本的 27.65%，但属于 inclusive 栈分类，不是可直接删除的纳秒份额。identity 诊断中，返回物化分类为 375/2,516 样本，identity map 查找分类为 287/2,516；这些分类同样相互嵌套，不能相加。证据来自既有 `.generated-checks/v8-node-state-projection/before-1789349511516-66936` 诊断归档，不是本次 d90 正式样本，也不继承为新的 benchmark 成绩。

**未验证假设：** 当前没有逐操作计数器或同机 GodotJS 源码调用图，无法证明差距主要来自构造、挂接、identity publication、Host 往返或回收中的某一项。下一轮设计前必须先补齐这些非计时计数证据；否则继续改 Runtime 仍属于猜测。

### 55.4 下一步设计约束

**明确结论：** 下一步不是再做一个局部 receiver／container 微优化，而是设计“已验证 callback admission 后的同一调用内 fast record”路径：只在 callback 生命周期内复用已完成的 slot／arena／receiver 证明，不跨调用保存，不改变外部 identity map，不放宽回收或 ABA 校验。设计必须同时覆盖普通方法、返回对象和 Node 生命周期，先做源码静态证明、COFF 机器码核对和非计时正确性，再申请一次正式 benchmark。若该方案不能删除上述完整步骤中的至少两类固定工作，不能继续实施。

### 55.5 与 GodotJS 源码的直接对照

**实测（本地 GodotJS v1.1.0-alpha3-4.6.1 源码）：** GodotJS 在 `bridge/jsb_object_bindings.cpp::_godot_object_method` 中从 `info.Data()` 直接取 `MethodBind*`，receiver 通过 `TypeConvert::js_to_gd_obj` 检查 wrapper internal fields 后调用 `Environment::verify_object`／`object_db_.has_object`，随后准备 `Variant` 参数、调用 `method_bind->call`，最后做一次 `gd_var_to_js` 返回转换。其普通方法路径没有 JsBradge 的 callback slot／epoch 解析、外部 pointer-map identity 查询和调用后 Node 状态投影。

**实测（对照边界）：** GodotJS 也不是无校验或零成本：它同样检查 receiver 存活、参数数量、参数类型并构造 Variant；`js_to_gd_obj` 的 `object_db_.has_object` 是其对象有效性检查。两边不能用“GodotJS 直接裸调”解释差距。

**由实测推导：** 当前可证的架构差异是：JsBradge 把“wrapper 安全、跨 runtime/ABA、外部 identity、Node 自动回收收敛”放进每次普通 callback 的同步路径；GodotJS 把对象句柄验证和 MethodBind 调用放在较短的单 callback 路径中。普通方法的性能差距首先应从 JsBradge 独有的 Node 后处理和多阶段 token/slot admission 着手，而不是继续优化已经优于 GodotJS 的容器族。

**未验证：** 目前尚无同一机器、同一版本、同一调用的 GodotJS COFF 逐指令对照，不能把上述源码差异换算成纳秒或承诺某个百分比收益。下一步只验证一个通用候选：对引擎明确标记为 const 且不产生 Node 生命周期/挂接变化的方法，证明其可跳过 Node 状态投影；没有元数据证明的调用继续走完整安全路径。

## 五十六、const 方法后处理分流：源码 GREEN，产物待编译（2026-09-14）

**实测（TDD RED→GREEN）：** 新增 `tests/v8-const-method-refresh-regression.cjs`，先在缺少 spec 字段时按预期失败；随后最小改动使其通过。当前回归确认：`JsBradgeNativeMethodSpec` 携带 `is_const`，生成器从 `method.isConst` 写入该字段，speed callback 对 const receiver 保留 callback admission 后的 record liveness 验证但跳过 receiver 自身 Node Host 状态投影；Object 参数和 non-const 路径仍保留原 refresh。compact 行为没有新增分支。

**实测（生成输入）：** Windows native-only 生成命令完成；当前生成的 `godot_native_method_plans.cpp` 中 `Node.get_child_count` 已写入 `true`，`TreeItem.get_child_count` 写入 `false`。生成源幂等、活动路线和 `git diff --check` 均通过。新增 package script 为 `test:v8-const-method-refresh`。

**实测（构建修复）：** 构建校验代码在禁用全局 Git 配置后，改为对每次只读查询显式传入当前 checkout 的 `-c safe.directory=<resolved checkout>`；`godot-cpp` ownership 阻断已解除。release DLL 构建成功，SHA `08e81386e642e0ea394a4c33b1d7450ea64f306f060e5730d28228d15cf53f46`；test-probes DLL 构建成功，SHA `289b3093dd5def7d4c11a79093c3c4542765297eb5d457f7e7f34aa662e5707e`。构建过程实际编译并链接了新的 `godot_native_method_plans.cpp` 与 `v8_typed_bindings.cpp`。

**实测（动态语义与宿主诊断分层）：** 新 release 产物启动后，容器 fixture 的117项语义检查和 teardown health 均报告 `ok=true`；test-probes 的 native self-test 也报告 `ok=true`。两次进程的 stderr 只有 Godot 4.6.2 Windows 宿主在当前隔离账户调用 `OS_Windows::get_system_ca_certificates()` 时产生的固定两行 `Failed to read the root certificate store` 诊断，源码已核对为 `CertOpenSystemStoreA("ROOT")` 失败，不是 Runtime、fixture 或脚本错误。验证器现将这两行精确匹配为 `knownHostDiagnosticOnly=true` 并保留原文；任何其它 stderr 仍失败。新的证据为 `.generated-checks/v8-container-receiver-once/1789386362644-compact-release/evidence.json` 与 `.generated-checks/v8-container-receiver-once/1789386368710-compact-probes/evidence.json`。这证明当前 DLL 的非计时容器语义和 native self-test 通过；不等同于性能验证或干净宿主环境验收。

**未验证：** 新产物尚未进入完整 Windows development-stage，也没有任何正式 benchmark。旧 d90 性能成绩不适用于本次 const 分流。必须先处理宿主根证书 stderr 的既有环境问题，再重新执行非计时动态门禁；不因此启动正式性能测试。

**下一步边界：** 只解决构建环境的依赖仓库 ownership 证明后重建 release/probes，先执行 const/non-const、Object 参数、dispose、重入和完整 Windows development-stage 非计时门禁；通过后才考虑申请正式 benchmark。不得在构建阻断期间修改实现或重跑正式性能。

## 五十七、2026-09-14 正式采样记录：本次为 compact，不能继承为 speed 结果

**实测：** 用户授权后启动了一次新的 Windows V8 canonical 正式采样，run 为 `windows-v8-canonical-mechanisms-20260914T120749Z-16152`。采样完整落盘 5 对 10 进程，使用新 release DLL `08e81386e642e0ea394a4c33b1d7450ea64f306f060e5730d28228d15cf53f46`，共同宿主与 GodotJS 对齐，V8 为 `13.6.233.17`。

**实测（关键结果）：** 该 run 的 provenance 明确为 `bindingProfile=compact`，而 const receiver 分流仅在 speed profile 生效。因此本轮不能证明 const 优化收益，也不能把旧 speed 成绩或本轮 compact 成绩拼接成 speed 结论。compact 对照中 `method_call` 几何比为 `2.6815`、`object_create_free` 为 `1.3934`、`data_pipeline` 为 `1.3693`、`frame_mixed` 为 `1.3471`；canonical 闭合为 `false`，这些数字只描述本轮 compact 产物在当前环境的结果。

**实测（证据位置）：** 完整报告为 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260914T120749Z-16152/canonical-mechanism-report.json`，输入及 provenance 为同目录 `canonical-mechanism-input.json` 和各 slot 目录。运行期间出现的 root certificate store 两行仍是已确认的宿主诊断，不改变本轮 profile 判定。

**明确更正：** 启动命令未显式传入 `--binding-profile=speed`，runner 默认值是 `compact`。这是本轮执行参数错误，不是 Runtime 结论；本轮不宣称 const 优化已改善性能。若要验证该优化，必须另行以 `--binding-profile=speed`、新 speed DLL 和同一 canonical 协议执行一次正式采样；在未重新授权前不启动第二轮。

## 五十八、2026-09-15 const 分流安全审查与 speed 前置验证

**实测（源码审查）：** `Node.duplicate` 在生成表中为 const，但 Godot 实现会通过 `_duplicate_properties` 调用原对象 `get(name)`；`Object::get` 可进入 `script_instance->get`。因此 C++ const 不是“无重入、无脚本回调、无 Node 状态变化”的证明。原先让 const receiver 跳过 Host 状态收敛的 speed 分支已判定不安全；同时发现该条件编译 lambda 未捕获 `receiver_const_method`，compact 不会覆盖此编译缺陷。

**实测（修复）：** 已删除 const 授权 post-call bypass，恢复 speed 与 compact 的原 receiver 状态收敛；保留 `is_const` 描述性生成字段，但不再以它改变生命周期/回收路径。新的静态回归明确拒绝“const 元数据单独授权绕过”，并核对 `Node.duplicate` 这一反例；活动路线门禁通过。没有改 Host、GC、identity、ABA 或回收协议。

**实测（构建与非计时）：** speed release 重新编译链接，DLL SHA `84c1f4be05d7634dee6d6bba12d8d50c3fea3e5637a6aa3a304cb566c1bc2cc3`；speed test-probes 重新编译链接，DLL SHA `7132528a1a7c8cf2d3beffc9e32bb85cd191f0a7f0c2dd2c826dc945cc92f227`。两者均通过 freshness/provenance；speed release 与 speed test-probes 的容器 fixture 均通过 117 项语义检查，native self-test 通过。证据分别为 `.generated-checks/v8-container-receiver-once/1789432882080-speed-release/evidence.json` 与 `.generated-checks/v8-container-receiver-once/1789433514853-speed-probes/evidence.json`。

**明确结论：** 当前 speed 产物已经具备非计时正确性前置条件，但 const 分流不再提供性能收益；不得把 compact 正式采样结果或旧 speed 结果继承到新 DLL。尚未启动新的 speed 正式 benchmark。

## 五十九、2026-09-15 speed 正式采样：新 DLL 已验证，但性能准入仍未闭合

**实测：** 经用户单次授权，显式使用 `--binding-profile=speed` 完成新的 5 对 10 进程 Windows V8 canonical 正式采样。Run：`windows-v8-canonical-mechanisms-20260915T010222Z-28296`。provenance 的 speed DLL SHA 为 `84c1f4be05d7634dee6d6bba12d8d50c3fea3e5637a6aa3a304cb566c1bc2cc3`，V8 `13.6.233.17`，共同宿主与 GodotJS 对齐。

**实测（几何均值比，JsBradge/GodotJS）：** `method_call=1.5650`（bootstrap upper `1.6622`）、`object_create_free=1.3061`（`1.3441`）、`object_identity_cache_hit=1.4255`（`1.4686`）、`data_pipeline=1.2396`（`1.2763`）；`signal_callback=1.0390`（`1.0810`）、`frame_mixed=0.9383`（`0.9583`）。canonical 机制族闭合为 `false`，剩余 blocker 包含 object lifecycle、receiver method signature、scene churn、data pipeline 及 long-session evidence。

**由实测对照既定预测：** `signal_callback` 已落入此前 `≤1.10` 预测，但 `method_call` 未达到 `≤0.95`，`frame_mixed` 未达到 `≤0.85`；因此不能进入 Layer 2，也不能把这轮结果表述为追平 GodotJS。该结论只描述本次 speed DLL 的正式样本，不把 compact run 或旧 DLL 成绩混入。

**证据：** 完整报告为 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260915T010222Z-28296/canonical-mechanism-report.json`，输入/provenance 为同目录 `canonical-mechanism-input.json`，10 个 sample 位于各 slot 目录。

**下一步边界：** 这轮已经证明“参数正确、speed 产物真实消费、const 分流回滚后的完整安全路径”均可测；同时证明当前主要差距仍在普通 receiver/object 生命周期与 identity 路径，而不是证书诊断、profile 误选或 const 快路径。下一步应只做基于已读调用图的非计时成本拆分/源码对照，不能继续凭汇总比值猜测或直接投放新的 Runtime 优化；新的正式采样需针对明确改动重新授权。

## 六十、2026-09-15 ordinary/identity/create-free 计数拆分（无计时）

**实测（speed test-probes binding-plan）：** `.generated-checks/v8-binding-plan/speed/test-probes.json` 的 ordinary 阶段增量为 8,192 次 accepted method calls：`receiverResolveCount=8,192`、`nodeTokenValidationCount=8,192`、`nodePostCallKnownAddressCount=8,192`、`nodeStateQueryCount=8,200`（多出的 8 次为固定阶段查询）、`callbackContextValidationCount=9,216`。binding-plan 每个 iteration 包含 8 个 ordinary 方法调用，因此 callback-context 校验折算为 1.125 次/方法调用，不能表述为每次 9 次。同一阶段 `identityMapLookupCount=0`、`identityMapKnownAddressCount=0`。因此 `method_call` 的正式比值 1.5650 不能归因于 identity map；可直接证实的固定步骤是 receiver/callback admission、Node post-call 收敛和 callback context 校验。

**实测（identity 阶段）：** 2,048 次 identity map lookup 全部命中；speed 已为 `identityMapAddressLookupCount=0`，但仍执行 `identityMapKnownAddressCount=2,048`。没有新增 wrapper、record 或 erase。该路径与 ordinary method 路径分离，不能用前者汇总数字推后者成本。

**实测（create-free 阶段）：** 1,024 次创建/释放产生 `allocationContextValidationCount=1,024`、`nativeDestroyCount=1,024`、`recordReuseCount=1,023`；`nodeTokenValidationCount=0`、`nodePostCallKnownAddressCount=0`。所以 `object_create_free=1.3061` 的已证热路径是记录分配/复用、销毁和 Host 生命周期，不是普通方法 post-call 查询。

**实测（GodotJS 对照源码）：** GodotJS `_godot_object_method` 直接从 `info.Data()` 取 `MethodBind*`，做一次 `js_to_gd_obj`、argc 校验、栈上 Variant 参数构造、`method_bind->call` 和返回 Variant 转换；没有 JsBradge 的 callback slot/epoch 多入口校验或调用后 Node 状态投影。该源码事实解释了“固定步骤集合不同”，但不能把任何单步骤换算成纳秒。

**由实测推导的唯一下一候选：** ordinary 路径应只研究“同一 V8 callback 内传递已完成的 callback-context proof”，减少重复 `callback_context_valid` 的 owner/disposed/epoch 检查；proof 必须在可能触发 JS getter、Host 回调或重入的边界失效，且 post-call 仍保留 receiver generation/ABA、Node 状态收敛和回收验证。该候选尚未实施、尚未证明机器码收益，不得进入 benchmark。

**未验证：** 当前计数没有逐条记录 callback-context 校验来自哪一个具体入口，也没有 GodotJS 的同等计数器；因此尚不能宣称 9 次校验就是 1.565 比值的主要纳秒来源。下一步先做源码调用点映射和非计时 proof 失效夹具，达不到“通用、可证明、跨重入安全”则放弃该候选。

## 六十一、真实根因：当前 Host 隔离架构让普通 Node 方法结构性落后

**实测（调用图源码对照）：** JsBradge speed 的无参 `Node.get_child_count()` 经过 `v8_signature_native_method_call`，先解析 callback slot/epoch 和 receiver record/generation，再由 `jsbradge_invoke_prepared_native_method` 调用 `jsbradge_call_engine_typed_raw_ptrcall` 的 Engine Typed Host ABI 函数指针；调用结束后，`refresh_js_owned_node_state_after_validated_call` 还会进入 `query_and_apply_js_owned_node_state_in_valid_context`，通过 Engine Object Host ABI 的 `query_binding_state` 读取 Node binding state。该链条不是汇总数字推理，已逐个读到源码调用点。

**实测（计数闭合）：** speed binding-plan ordinary 阶段的 8,192 次 accepted calls 对应 8,192 次 receiver resolve、8,192 次 Node token validation、8,192 次 `nodePostCallKnownAddress` 和 8,200 次 Node state query；registry 的 native host ptrcall 计数与 accepted native calls 一一对应。identity 阶段另有 2,048 次 pointer-map hit，但 ordinary 阶段 identity lookup 为 0，所以 ordinary 差距不是 identity map 造成的。

**实测（GodotJS 对照）：** GodotJS `bridge/jsb_object_bindings.cpp::_godot_object_method` 从 `info.Data()` 直接取得 `MethodBind*`，执行一次 `TypeConvert::js_to_gd_obj`/ObjectDB 有效性检查、Variant 参数构造、`method_bind->call` 和返回转换；源码中没有 JsBradge 的 Engine Typed Host raw-ptrcall ABI，也没有每次调用后的 Engine Object Host `query_binding_state`。GodotJS 的 ObjectDB 校验不能等价替代这两个额外 Host 边界。

**明确结论（架构层）：** 当前 `engine-typed-host-required + engine-object-host-v1` 路径下，普通 Node 方法的额外 Host ABI 调用和 Node 状态查询是结构性成本；继续优化 callback slot、identity map、const 标志或局部 record 检查，不能消除这条链上的固定步骤。这解释了 speed 正式样本中 `method_call=1.5650` 而容器/标量族接近或优于 GodotJS 的分化结果。

**架构决策建议（尚未实施）：** 产品应提供两个 Windows/PC 构建模式：

1. `portable/compact`：保留当前 Host ABI，包体小、引擎边界清晰，接受普通 Node 方法有固定损耗；
2. `in-process/pc-speed`：Runtime 与 Godot V8 Host 同模块链接，直接持有生成的 `MethodBind*`/ptrcall 入口，并把 Node 生命周期投影与调用合并为一个引擎侧边界；保留同样的 ABA、回收和 identity 证明，但删除跨 DLL Typed Host 与每次独立 `query_binding_state`。

**重要更正（实测源码）：** `native/jsbradge_engine_typed_host/engine_typed_host.cpp` 的现有 `call_raw_ptrcall` 已在引擎模块内把 opaque handle 转为 `MethodBind*` 并执行 `method->ptrcall`。因此“再复制一套 GodotJS 式 direct MethodBind backend”不是第一优先级，也不能冒充新的根因。第一可落地架构动作应是新增一个可选 fused host entry：在同一引擎侧函数内完成 `MethodBind::ptrcall` 与 Node binding state 读取，返回 ptrcall 结果和 state，让 Runtime 删除独立的第二次 `query_binding_state` ABI 往返；portable 旧 ABI 保留不变。

这不是继续局部缝补，而是删除一整个跨 ABI 步骤的通用 Host 接口改造。它仍需独立设计包体/维护/平台矩阵与线程/回收证明，之后再实现。当前没有修改 Runtime，也没有把该建议冒充成已验证性能结果。

## 六十二、2026-09-15 speed 生命周期查询减法：非计时已闭合

**实测（实现）：** speed 普通 callback 的 receiver post-call 现在只执行 callback-local record/generation/ABA liveness proof，不再执行 `query_and_apply_js_owned_node_state`；Object 参数仍保留原 refresh。compact/portable 路径未改。弱 GC 入队后的 owner-thread destroy、explicit free、ref/native-free 和 safepoint 路径仍保留 Node binding state 查询。

**实测（计数）：** speed test-probes binding-plan 通过，ordinary 阶段 `nodeTokenValidationCount` 保持完整，`nodePostCallKnownAddressCount=0`，普通阶段 Node state query 只剩固定 safepoint 查询；teardown 仍报告 `nodeStateQueryCount=75`，没有把生命周期查询删除。证据 `.generated-checks/v8-binding-plan/speed/test-probes.json`。

**实测（构建与语义）：** speed release DLL SHA `f339f8c781aa82e10fcabe5ad2193ca41acc19b7b4850375a4df72d7b7decfea`；speed test-probes DLL SHA `6337967d8e4f58226e25d52de7ada8043abf4df6a6cbf6aa5e1ae3a02de5c89a`。两者均通过 117 项容器语义和 native self-test：`.generated-checks/v8-container-receiver-once/1789438479622-speed-release/evidence.json`、`.generated-checks/v8-container-receiver-once/1789438486226-speed-probes/evidence.json`。Ref/GC 隔离诊断四个 bounded case 均正常退出并通过，证据根 `.generated-checks/v8-ref-gc-publication-runs/1789438564613-39612/`。

**未验证：** 尚未测新 DLL 的正式性能收益；旧 speed 成绩不能继承。下一步只在非计时回归和完整 Windows stage 通过后，另行授权一次正式 benchmark，不能把本轮计数直接换算成 ns/op。

**实测（完整 stage 前置更新）：** 为匹配本批源文件，compact release/probes 已重新构建，SHA 分别为 `ebb458daa128d29a4cde258ec979cf1887ac80522d0cd57bb82d7c0c764a43fd` 与 `ec3180eccc4c21a266b13226a4a6c42f4591cd7df3082304af93b5f014edfd65`。native-slot 生成回归已更新 `is_const` 元数据列的读取，仍逐项验证 11,890 个 native plan 与 1,119 个签名；这是测试合同同步，不改变 Runtime 语义。完整 Windows development-stage 正在继续，未启动正式 benchmark。

**实测（完整 Windows development-stage 尾部闭合）：** 在同步 compact 产物和静态合同后，MethodBind resolver、CommonJS ScriptInstance 生命周期、reload transaction、long-session（3 进程）、stability 和 soak（50,000 dispatch）均通过。`test:v8-call-safety` 的 release/probes safety、session、binding-plan 也通过；新的 post-call 合同由 `v8-trusted-call-boundary-regression` 与 `v8-post-call-fast-path-regression` 通过。期间没有创建 canonical benchmark run、没有计时样本、没有构建冻结平台。

## 六十三、2026-09-15 lifecycle query 减法正式结果

**实测：** 经单次授权，以 speed profile 完成新的 5 对 10 进程 canonical run：`windows-v8-canonical-mechanisms-20260915T032259Z-49928`。实际消费 DLL 为 `f339f8c781aa82e10fcabe5ad2193ca41acc19b7b4850375a4df72d7b7decfea`，V8 `13.6.233.17`，provenance/profile 对齐。

**实测关键结果：** `method_call=1.5760`（bootstrap upper `1.6125`）、`object_create_free=1.3034`（`1.3175`）、`object_identity_cache_hit=1.3849`（`1.4015`）、`node_parent_destroy=1.2672`（`1.3658`）；`signal_callback=0.9932`（`1.0249`）、`frame_mixed=0.9462`（`0.9572`）、`data_pipeline=1.1757`（`1.1927`）。canonical 仍为 `false`，blocker 仍包含 object lifecycle、receiver method signature、scene churn、data pipeline 和 long-session evidence。

**明确结论：** 本次改动没有改善 `method_call`，因此“删除普通调用后的 Node ownership query 就能解决主要 method_call 差距”已被正式 speed 样本否定。data_pipeline/signal/frame 的变化不能由单轮 ratio 证明来自本改动；没有同机绝对耗时/组件计数对照，不能归因。下一步不能继续沿 lifecycle query 方向挤牙膏，必须回到 `method_call` 的 callback/typed conversion/Host ptrcall 固定成本逐段计数。

**证据：** `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260915T032259Z-49928/canonical-mechanism-report.json` 与同目录 `canonical-mechanism-input.json`。本轮没有触碰 main 或冻结平台。

## 六十四、2026-09-15 receiver 双重 proof 的源码闭合（只读审查）

**实测（调用顺序）：** speed native signature callback 在 `v8_signature_native_method_call` 中先完成参数快照/可能重入后的 `resolve_record_pointer_after_callback_validation`，得到供 ptrcall 使用的 `ValidatedV8TypedReceiver`；native Host ptrcall 返回后，`refresh_v8_typed_node_tokens_after_native_call` 再次调用同一类 `resolve_record_pointer_after_callback_validation`。这两次不是 Node state query，也不是 identity map：第一次保护“参数转换/JS getter 之后到 native 进入前”，第二次保护“native 执行可能重入/销毁/回收之后到返回值物化前”。

**实测（计数）：** 最新 speed binding-plan ordinary 阶段 8,192 calls 对应 `receiverResolveCount=16,384`、`nodeTokenValidationCount=8,192`、`nodePostCallKnownAddressCount=0`、`nodeStateQueryCount=8`、`identityMapLookupCount=0`、`v8NativeHostPtrcallCount=8,192`。因此当前能确定的额外步骤是每次调用前后各一份 record/generation proof；不能再把它描述成 ownership query。

**实测（GodotJS 对照）：** GodotJS `_godot_object_method` 在 `MethodBind::call` 前做一次 `js_to_gd_obj`/ObjectDB 校验，调用后直接做 Variant 返回转换，没有第二个 JsBradge arena record proof。原因是 GodotJS 的 wrapper/ObjectDB 与 Environment 共同持有对象生命周期；JsBradge 的第二次 proof 是独立 Runtime 的 ABA/native-free/reentry 合同的一部分。

**未验证：** 当前还没有证明普通 `Node3D.get_child_count()` 这种具体 MethodBind 在 native 执行期间绝不会触发可导致 record recycle 的回调；也没有证明所有 11,890 native-slot 方法共享该性质。因此不能把第二次 proof 泛化删除。后续若继续，只能先建立按通用效果/重入合同划分的方法族证据；在证据出现前冻结 Runtime，不再提出“删一次校验就能追平”的结论。

**下一步已固定：** 撤销无性能收益的 lifecycle-query 实验，设计 speed-only callback invocation lease：一次完整 receiver proof 后固定当前 record 的 recycle 边界，native-free 只标记失效并延迟 recycle，post-call 读取 destroyed/cancelled 状态而不重复完整 record resolve。先做线程/ABA/异常回收模型和非计时负向变异，再决定是否修改 Runtime；未完成前不启动 benchmark。

## 六十五、2026-09-15 invocation lease 第一阶段：非计时通过，尚未测性能

**实测（实现与计数）：** speed callback 在参数转换后的完整 receiver proof 成功后获取 owner-thread invocation lease；lease 期间 record 不进入 free list/recycle，native-free 仍先设置 `native_destroyed` 并排队；post-call 用 lease validity 检查替代第二次完整 address/generation resolve，RAII 在返回值物化/异常展开后释放。compact 不增加 lease 字段或路径。

**实测（speed test-probes binding-plan）：** ordinary 8,192 calls 的 `receiverResolveCount` 从此前 16,384 降为 **8,192**；`nodeTokenValidationCount=8,192`、`nodeStateQueryCount=8`、`nodePostCallKnownAddressCount=0`、Host ptrcall=8,192；teardown 仍完成全部 native destroy/GC/ref 收敛。证据 `.generated-checks/v8-binding-plan/speed/test-probes.json`。

**实测（构建与语义）：** speed release/probes 当前 SHA 分别为 `23e4471aed266b91ad08c019a4be66cf042d4e83364d23b37de7fa321da1416e` 与 `72d5b976e7fc3565b16b6975357d33de3b90c3511d2e3ed56278a3bbc9da51ab`；两者均通过 117 项容器语义和 native self-test：`.generated-checks/v8-container-receiver-once/1789449253224-speed-release/evidence.json`、`.generated-checks/v8-container-receiver-once/1789449259768-speed-probes/evidence.json`。invocation lease 静态合同、4 项 mutation rejection、活动路线门禁通过。

**实测（lease 模型）：** `v8-invocation-lease-model-regression.cjs` 覆盖 held lease 下 native-free 不 recycle、destroyed 立即使 lease 无效、wrong generation、overflow、double-release 和异常归还；这是有界状态模型，不冒充真实线程/回调并发证明。

**实测（lease 后 compact 产物）：** compact release/probes 已重建，SHA 分别为 `0bc791599661dac0e7cdcd797e5ab6c8d1a34869ba1b4320b091d85c5c901567` 与 `6d77d65199405fed4122ca853183c2fc3bcefe61532f0769f94a15bc557e8f5f`；development-stage freshness 需以这两个新 provenance 为准。

**未验证：** lease 尚未经过完整 Windows development-stage，也没有新的正式 speed benchmark；不能把 receiver resolve 计数减少换算成性能收益。下一步先验证 native-free-during-call、exception unwind、teardown/reload 和 lease overflow/double-release 的真实语义，再申请 benchmark。

**实测（更新）：** lease 接入后的 compact release/probes、Engine Typed/Object Host、GC/Ref、reload、CommonJS、long-session、stability、soak、speed safety/session/binding-plan 和容器语义均通过；`npm run test:windows-v8-development-stage` aggregate 退出 0。lease 的 native-free during call 目前只有状态模型和既有 owner-thread/native-free/teardown 实际验证，尚未有专门同步 callback 销毁 receiver 的真实夹具；因此仍不启动 benchmark。

**实测（同步回调负向夹具）：** 新增的 signal 发射期间 `receiver.free()` 夹具确实观察到外层 `JSB_OBJECT_DISPOSED`、lease 后 record/Host binding 收敛；但 Godot 同时输出 `Object was freed or unreferenced while a signal is being emitted`。该夹具违反 Godot signal 发射期间销毁对象的宿主约束，已保留为负向证据，不能记作正确性通过，也不能据此证明所有同步回调销毁场景。

**实测（正式 arena speed 验收）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 通过；lease trusted boundary self-test 13 项、generation guard mutation、native-free queue、Node detached/attached GC、Ref、explicit free、teardown 全部通过。证据使用 speed release `23e4471aed266b91ad08c019a4be66cf042d4e83364d23b37de7fa321da1416e` 与 probes `72d5b976e7fc3565b16b6975357d33de3b90c3511d2e3ed56278a3bbc9da51ab`。

**实测（development-stage）：** lease 接入后的 compact release/probes freshness、全量生成/Host/GC/Ref、speed safety/session/binding-plan、resolver、reload、CommonJS、long-session、stability、soak 全部通过；aggregate `npm run test:windows-v8-development-stage` 退出 0。没有启动 benchmark。

## 六十六、2026-09-15 invocation lease 正式 speed 结果

**实测：** 用户授权后以 speed profile 完成唯一新的 5 对 10 进程 canonical run：`windows-v8-canonical-mechanisms-20260915T063817Z-51788`。实际 DLL SHA `23e4471aed266b91ad08c019a4be66cf042d4e83364d23b37de7fa321da1416e`，sourceFingerprint `3dea7ee6d58764137aee6ef78f79e2999999b952f350f8c8afa53ca97d466e63`，共同宿主/V8 provenance 对齐，报告完整性字段存在。

**实测关键结果（当前 run）：** `method_call=1.4785`（bootstrap upper `1.5235`）、`object_create_free=1.3123`（`1.3585`）、`object_identity_cache_hit=1.3075`（`1.3504`）、`frame_mixed=0.8468`（`0.8861`）、`data_pipeline=1.1152`（`1.1695`）。canonical 仍为 `false`；blocker 仍包括 object lifecycle、receiver method signature、scene churn、data pipeline 和 long-session evidence。

**由同协议上一轮直接对照（仅描述结果，不归因）：** `method_call` 几何比从 `1.5760` 降至 `1.4785`（-6.19%）；JsBradge 绝对均值从约 `158.5 ns` 降至 `151.3 ns`，但同轮 GodotJS 分母也从约 `100.7 ns` 变为 `102.4 ns`，所以不能把全部比值变化归因于 lease。`frame_mixed` 点估计进入 `≤0.85` 预测范围，但整体 canonical 仍未闭合；不能把单项点估计当作商业准入。

**明确结论：** invocation lease 是目前第一个有源码证明、非计时计数证明、完整 Windows 非计时验收和正式 speed 结果共同支持的有效优化；它确实减少了第二次 receiver resolve 并改善了 method_call，但距离 GodotJS 仍有结构性差距，不能宣称追平。下一步不再继续本 lease 微调；若继续优化，必须针对剩余 callback/typed conversion/Host 固定成本提出新的可证明改动并重新走同样门禁。

**证据：** [canonical report](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260915T063817Z-51788/canonical-mechanism-report.json)、同目录 `canonical-mechanism-input.json`；工作树脏状态前后保留，未触碰 main 或冻结平台。

## 六十七、2026-09-15 Host 成功计数热路径减法（非计时）

**实测（源码与旧正式产物）：** 当前正式 run `windows-v8-canonical-mechanisms-20260915T063817Z-51788` 所用 speed DLL provenance 为 `testProbes=false`。其对应 COFF 中 `jsbradge_call_engine_typed_raw_ptrcall` 在 Host 返回后无条件执行 `lock inc`，源码 `jsbradge_engine_typed_host_client.cpp` 也无条件更新 `g_call_success_count/g_call_reject_count`；正式 slot 样本的 Host call success 计数达到 104,903,459。GodotJS 同一路径没有这组进程级 Host 计数原子 RMW，但仍有自身的 Variant/MethodBind 处理，不能据此把 GodotJS 描述成“无安全成本”。

**设计决定：** 删除 release 成功 Host 调用的全局 success 计数选择与原子 RMW；失败 reject 计数保留在冷分支；test-probes 保留精确 success/reject 计数。Host ABI/capability、MethodBind/raw ptrcall、lease、异常、owner-thread 生命周期、pointer-map + weak-reference identity 和 generated dispatch 不变。完整成本、安全、平台矩阵和 Amdahl 边界见 [2026-09-15 成本模型](jsbradge-host-call-telemetry-cost-model-2026-09-15.md)。这项减法通用于共享 Host helper，不针对某个 benchmark 方法。

**实测（Windows V8 候选构建与机器码）：** speed release 新 DLL SHA `d3ef3e5fa920630089724c789c47b2ab6f569ed806be26db1070c88a4cd98c1c`，69,553,664 bytes，provenance `sourceFingerprint=e5e5af69a283c819e624140f7a71f6ae4f440f995ba4776fce40351e1bf8d7cd`；speed test-probes SHA `80e847c79db867376eec4f4846820e37f3603068933c86530bf61d37b63dc6f3`，69,982,208 bytes。release COFF 符号没有 `g_call_success_count`，raw ptrcall 的 `lock inc` 只在 reject 分支；probes COFF 仍有 `g_call_success_count` 和成功分支 `lock inc`。这是源码、provenance 和反汇编三者一致的确定性结果，不是性能推测。

**实测（非计时正确性）：** speed release/probes 的 invocation-lease native-free 夹具均通过，证据分别为 `.generated-checks/v8-invocation-lease-native-free/1789471139803-release/evidence.json` 和 `1789471139807-probes/evidence.json`；实际 health 为 release `callSuccessCounterEnabled=false, callSuccessCount=0, callRejectCount=0`，probes `true, 3, 0`。`node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 通过，最新封存 `.generated-checks/engine-object-host-arena/speed/latest.json` 的 failures 为空且所有 timingCollected 均为 false。

**实测（静态/契约回归）：** Engine Typed Host architecture、benchmark Host gate、canonical report、common-host runner、canonical contract、native call profile、native method entry、method plan 回归全部退出 0；旧样本没有新 counter-mode 字段时仍按旧 success 计数契约解析。正式报告新增 release 证据分支：`callSuccessCounterEnabled=false` 时要求 reject=0 且 generated method/property dispatch 正向证据大于 0，不把 0 success counter 误报为 Host 不可用。

**未验证：** 新 DLL 尚未进行任何正式 canonical benchmark、ETW 计时或补样；不能把删除的 RMW 换算为纳秒、百分比，也不能把它写成已追平 GodotJS。当前唯一正式性能结果仍是第六十六节的旧 DLL run。下一步只有在另获一次正式测试授权后，才比较新 DLL 与同协议 GodotJS；在此之前不继承旧成绩、不宣称性能收益。

## 六十八、2026-09-15 零参数标量普通 Callback 直达（非计时闭合）

**实测（源码调用图）：** GodotJS 的 `_godot_object_method` 从 `info.Data()` 取得 `MethodBind*` 后直接进入 `MethodBind::call`；JsBradge 生成器原本已经为 `Node.get_child_count` 等 **3,244** 个零参数 bool/int/float 方法生成 direct thunk，但 `v8_fast_api_enabled()` 固定返回 `false`，普通 JS callback 因而仍落到通用 signature/storage/plan 路径。新增的 speed-only 注册表由同一生成器按 `(declaring_class_id, method_id)` 生成二分表；普通 callback 在 generic native callback 之前选择共享 `v8_direct_typed_zero_arg_scalar_method_call`。没有启用 V8 Fast API，也没有写 `get_child_count` 专用分支。

**实测（安全步骤保留）：** 新 callback 对显式参数调用回退原 generic callback；零参数调用仍完成 callback slot/epoch、receiver token/class/generation 校验、`V8InvocationLease`、direct thunk、lease/native-destroy 失效判断和现有 post-call liveness refresh。没有新增 identity cache、stable record、ObjectDB 无锁访问或 GC/Host 协议变化。`v8-fast-api-method-regression`、native-slot/kernel、native method entry、method plan、Engine Typed Host 静态回归全部通过。

**实测（speed test-probes binding-plan）：** ordinary 8,192 次 JS 调用中，3,072 次进入新增 direct scalar callback；generic `v8NativeFullCallbackCount`、`nativeSlotDispatchCount`、`v8NativeHostPtrcallCount` 各为 5,120；`generatedMethodDispatchCount` 仍为 8,192。`receiverResolveCount=8,192`、`nodeTokenValidationCount=8,192`、`nodeStateQueryCount=8`、`nodePostCallKnownAddressCount=0`。这是新 route 的实际分发证据，不是由 benchmark 比值反推。release binding-plan 同样通过；其 `callSuccessCounterEnabled=false` 是既定 release telemetry 策略，不能把 0 解读为没有 Host 调用。证据：`.generated-checks/v8-binding-plan/speed/test-probes.json`、`release.json`。

**实测（运行时正确性）：** 最新 speed release/probes 的 binding-plan、safety、session、Engine Object Host arena 和 invocation-lease native-free 诊断均通过，失败列表为空；Node detached/attached GC、explicit free、Ref、ABA/generation、teardown 和 reload 语义未改变。证据目录包括 `.generated-checks/v8-call-safety/speed/`、`.generated-checks/v8-session-lifetime/speed/`、`.generated-checks/v8-binding-plan/speed/` 和 `.generated-checks/v8-invocation-lease-native-free/1789476686500-release/`、`1789476686474-probes/`。没有启动正式 benchmark、没有构建或验收冻结平台。

**实测（产物/包体/provenance）：** speed release DLL SHA `512e2d1faa7daa0d72bb32d1215d8defc776d9be77aa782a6e173fa013a3b8d2`，69,692,928 bytes；speed test-probes SHA `d1f8dd6e5069dfaa19ba42000f792f3d24bb03dfde363ad3b1159e39501c900f`，70,124,032 bytes；两者 sourceFingerprint 均为 `63cc3e012779d2f5f1e6ea14fb610690f1ae4bdcdec69412cc346bae3d88ceb4`。相对第六十七节 Host telemetry 候选 release 69,553,664 bytes，speed release 增加 139,264 bytes；该表和 callback 仅在 `JSBRADGE_NATIVE_CALL_SPEED` 编译，compact 不接入。

**由实测推导：** 对 benchmark 的 `method_call` 负载，`Node.getChildCount()` 的零参数调用现在确实删除了 generic frame/storage/plan 路径；仍保留 V8 callback、一次 receiver proof、lease、Host raw ptrcall 和标量返回。该结构性减法具有通用生成器覆盖边界，但不能从计数换算 ns 或 GodotJS 比值。

**未验证：** 新 speed DLL 的正式 `method_call`、object lifecycle、data pipeline、frame mixed 比值和长期商业门仍未验证；旧 run 不适用于本 DLL。下一步只需在用户另行授权后执行一次正式 Windows V8 speed benchmark，结果独立记录，不继承旧成绩。

## 六十九、2026-09-15 零参数标量普通 Callback 直达正式 speed 结果

**实测（唯一一次正式运行）：** 用户明确授权后只执行一次 `npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed`；Node 控制器使用 `NODE_OPTIONS=--max-old-space-size=1024`。Run 为 `windows-v8-canonical-mechanisms-20260915T131653Z-54536`。固定 5 对／10 个独立正式进程、22 个机制场景 + 3 个商业 workload、每场景 20 轮预热 + 20 轮采样，共 5,000 个原始耗时值；10 份日志均退出码 0，5 个 process pair 的 provenance、共同宿主和调度证据均通过。没有重试、补样、筛样或拼接历史值。

**实测（产物与版本）：** 实际消费 speed release DLL SHA-256 为 `512e2d1faa7daa0d72bb32d1215d8defc776d9be77aa782a6e173fa013a3b8d2`，大小 `69,692,928` bytes，`testProbes=false`，`sourceFingerprint=63cc3e012779d2f5f1e6ea14fb610690f1ae4bdcdec69412cc346bae3d88ceb4`；共同宿主 SHA-256 为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`。双方实际 V8 均为 `13.6.233.17`，报告完整性 SHA-256 为 `cd4919d84e30c5118b9c6728b513f9562206753b0fd88a577cdee3eca41b7f87`。

**实测（JS bundle 边界）：** 该 run 发生在本节生成器/profile wiring 之前；正式 sample bundle 的 `godot.typed.generated.js` 仍是 compact 形状（无零参数 facade 分支），因此本 run 只验证当时的 C++ speed route，不能被解释为已测到本节的 JS facade 减法。

**实测（关键绝对耗时与几何比）：** 下表的绝对值是 5 个正式进程各自 `avgNs` 的直接算术平均，仅用于读数；准入仍以报告的逐进程几何比及 bootstrap upper 为准。

| 场景 | JsBradge ns/op | GodotJS ns/op | 几何比 | bootstrap upper | 该项预算 |
| --- | ---: | ---: | ---: | ---: | --- |
| `method_call` | 155.558 | 102.555 | 1.5170 | 1.6169 | 未通过 |
| `object_identity_cache_hit` | 215.221 | 170.615 | 1.2616 | 1.3073 | 未通过 |
| `object_create_free` | 3516.820 | 2875.942 | 1.2243 | 1.2941 | 通过 |
| `signal_callback` | 462.280 | 427.770 | 1.0818 | 1.1244 | 通过 |
| `frame_mixed` | 649989.783 | 732274.300 | 0.8891 | 0.9320 | 通过 |
| `data_pipeline` | 1063034.050 | 942990.600 | 1.1291 | 1.1908 | 未通过 |
| `scene_churn` | 2381893.250 | 1727815.250 | 1.3796 | 1.4360 | 未通过 |

其余容器／PackedArray 场景的报告几何比均低于 1.0（`property_get_set=0.9454`、`vector3_write=0.9856`，Packed/Array/Dictionary 为 `0.5658–0.8024`）；这不抵消普通 Node 调用和对象 identity 的 blocker。

**实测（闭合状态）：** `canonicalMechanismMatrixClosed=false`、`commercialWorkloadsClosed=false`、`windowsCanonicalPerformanceClosed=false`、`windowsCanonicalCommercialClosed=false`、`longSession=null`。剩余 blocker 为 `object_identity_cache_hit` 与 `method_call` catastrophic regression、object lifecycle／receiver method signature 预算超限、scene churn／data pipeline 相对预算超限以及 long-session evidence 缺失。全部 cross-platform synchronization 和 final commercial claim 标志仍为 `false`。

**由实测推导：** 新增零参数标量 callback 的非计时分发证据是真实的，但本次正式 `method_call` 点估计为 `1.5170`，没有证明该路由带来性能收益，也没有达到 GodotJS 对齐目标；不能进入下一层优化或宣称商业级追平。与上一轮 `windows-v8-canonical-mechanisms-20260915T063817Z-51788` 的比值变化只能作为描述，两个 run 的进程／内存时点不同，不能据此把变化归因于该 callback 路由。

**未验证：** 该路由在机器码层相对 generic callback 的独立纳秒成本、`method_call` 未改善的唯一底层原因、长期会话及其它平台性能均未验证。证据见 [canonical report](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260915T131653Z-54536/canonical-mechanism-report.json) 与同目录 `canonical-mechanism-input.json`。本轮未触碰 `main`、Host／引擎协议或冻结平台。

## 七十、2026-09-15 零参数可选参数生成分支：正式 bundle 已接入（非计时）

**实测（源码与生成器）：** 已把 `Node.getChildCount()` 的真实热路径继续追到 JS 生成层：原生成代码在零参数调用时仍构造 `[includeInternal]`、执行 `.slice(0, arguments.length)`，再通过 `Function.apply`；这段开销发生在 C++ callback 之前。生成器现仅对 `hasDefaultArguments && !varargMethod` 增加带 `JSBRADGE_SPEED_ZERO_ARG_DEFAULT_*` marker 的 `arguments.length === 0` 分支，零参数走 `nativeMethod.call(nativeObject)`；显式 `undefined`、显式参数和 vararg 仍保留原 `apply + slice` 语义。C++ callback、receiver proof、invocation lease、Host ptrcall、异常和回收协议均未改动。完整成本与安全边界见 [调用边界成本模型](jsbradge-method-call-boundary-cost-model-2026-09-15.md)。

**实测（仓库生成产物）：** 生成器回归、vararg 回归、binding source 回归和 `node --check` 均通过。由当前 registry 重新生成的 `js-core/generated/godot.typed.generated.ts` SHA-256 为 `30AE4992E1C963A4FFF13D0FC5F4CE8CF31DE5DDDEB19511AA251C8E0AEFC13E`；相对原文件只增加可选参数零参数分支（无删除），未改 native/Host 生成表。

**实测（正式资源构建链与 profile 隔离）：** `buildMiniGameJsResources` 和 benchmark staging 现在显式传递 `bindingProfile`，默认 `compact`；speed 构建保留 marker 内分支，compact 在转译前剥离整段。隔离输出显示 compact `godot.typed.generated.js` 为 `13,818,204` bytes、零个 omitted-default 分支，且 SHA 与旧正式 bundle 完全一致 `85E9DE579287329B42FA04F7D592068EF36E04AA80C5F2DAF548D6846142ED01`；speed 为 `13,903,276` bytes、693 个分支，增量 `85,072` bytes。speed 最终 JS 对零参数、`true` 参数和显式 `undefined` 三种调用的非计时 receiver/参数数量 smoke test 通过；compact 同样通过。

**由实测推导：** 下一次 `--binding-profile=speed` 正式 benchmark 的 `method_call` 负载会消费这项改动；compact 与冻结小游戏不会携带该新增代码。它删除的是 JS facade 的完整数组分配／slice／apply 步骤，而不是 C++ callback 的安全校验。该改动具备生成器级通用边界，但其独立纳秒收益、对 `method_call` 比值的改善幅度及对其它场景的影响仍不能由源码或旧 run 推算。

**未验证：** 当前正式 speed run `windows-v8-canonical-mechanisms-20260915T131653Z-54536` 使用的 DLL 与 bundle 早于本节改动，旧结果不能继承。尚未重跑 benchmark、未改 Runtime DLL、未构建或验收冻结平台。下一步仅在获得新的单次 Windows V8 speed benchmark 授权后采样并独立记录；在授权前不宣称性能提升。

## 七十一、2026-09-15 speed bundle profile 分支正式结果

**实测：** 用户重新授权后执行一批完整 Windows V8 speed canonical run：`windows-v8-canonical-mechanisms-20260915T152826Z-8840`。5 对／10 个正式进程全部成功，25 个场景、每场景 20 轮预热 + 20 轮采样，正式报告与原始样本完整；实际 speed DLL SHA `512e2d1faa7daa0d72bb32d1215d8defc776d9be77aa782a6e173fa013a3b8d2`，V8 `13.6.233.17`，共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`。

**实测（bundle 已确认消费 speed 分支）：** slot-1 的最终 `jsbradge/generated/godot.typed.generated.js` 含 `arguments.length === 0` 分支；同目录 `jsbradge.minigame-resources.json` 明确记录 `bindingProfile: "speed"`。因此本 run 不再是旧 compact bundle。

**实测（关键结果）：** `method_call` 几何比 `1.5320`、bootstrap upper `1.5625`；`object_create_free=1.2770`（`1.3044`）、`object_identity_cache_hit=1.2886`（`1.3074`）；`signal_callback=1.0658`（`1.1059`）；`frame_mixed=0.8928`（`0.9082`）；`scene_churn=1.4480`（`1.4893`）；`data_pipeline=1.1436`（`1.1577`）。容器／PackedArray 族仍大多优于 GodotJS，`property_get_set=0.9547`、`vector3_write=0.9175`、`builtin_vector_method` 的 JsBradge/GodotJS 为 `0.01477`。canonical 与 commercial 仍未闭合。

**由实测推导：** 这次结果没有证明 JS 零参数 facade 分支带来性能改善；`method_call` 仍约为 GodotJS 的 1.53 倍。与上一 run `1.5170` 的差异不能归因于该分支，因为两个 run 的逐进程环境不同；但本 run 已证明 speed bundle 真实消费了该分支，且目标差距依旧存在。下一步不能继续沿“数组／slice／apply 是主要根因”方向猜测，应把它判定为未形成可观测收益的候选，回到 JS facade 之外的固定成本（V8 callback admission、typed conversion、Host ptrcall／返回物化）做源码级分段诊断。

**未验证：** 本轮没有逐段计时器，不能给出该分支的独立纳秒贡献；也没有修改 Runtime/Host 或冻结平台。正式证据见 [canonical report](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260915T152826Z-8840/canonical-mechanism-report.json)。

## 七十二、2026-09-16 零参数标量 trusted callback membership 减法（非计时闭合）

**实测（源码调用图）：** speed 零参数标量 callback 原先通过 `resolve_callback_slot`，每次执行 callback-slot membership set 查找；同一 Runtime 的普通 generated native callback 已通过 `resolve_trusted_callback_slot`，保留 owner/isolate/kind/role/tombstone/epoch/payload 全字段校验而省略 membership 查找。由于两者的 Data 都由 Runtime 私有 `make_v8_callback_data` 创建，trusted 入口只接入零参数标量 callback；signal/property/destructive/compact 路径保持普通 resolver。

**实测（实现与静态安全）：** 新增 speed-only `snapshot_v8_trusted_direct_method_dispatch`，只改变 callback Data 解码器选择；receiver generation/ABA、invocation lease、Host ptrcall、Node refresh、GC、identity 和错误路径未改。静态回归 `v8-trusted-direct-scalar-regression` 通过，明确检查普通 resolver false 分支与 speed-only 范围。

**实测（构建与非计时）：** speed release DLL SHA `aa8138f423934f4d2a533d4273f45961ba16e949efc1bba605babdf5b6888f81`；speed test-probes DLL SHA `a3024d322e1e31866a7fe22bed763438e6d6e8d45d0830a9c453aa58dcde0fad`。`test:v8-speed-correctness` 全部通过，包含 release/probes safety、session、binding-plan、Engine Object Host arena；trusted boundary self-test 13 项、generation guard、native-free queue、Node/Ref/GC、teardown 均通过。所有这些均为非计时证据，没有创建新的 canonical benchmark run。

**由实测推导：** 这是当前 `method_call` C++ callback 路径中已确认的完整冗余步骤，通用性强于按 API 特判；其理论收益是删除一次 hash-set membership lookup，仍不能消除 Host ptrcall、receiver proof、lease 或返回物化。下一步只有在用户再次授权正式 Windows V8 speed benchmark 后，才能验证其实际纳秒收益。

**未验证：** membership lookup 的独立纳秒成本、对 `method_call` 的实际改善、其它商业 workload 的影响均未测；旧 run 不能继承到新 DLL。

## 七十三、2026-09-16 真实 method_call 路径更正：Windows V8 不经过 TS facade（非计时）

**实测（真实 sealed bundle 路径）：** 使用正式 run `windows-v8-canonical-mechanisms-20260915T152826Z-8840` 的 slot-1 provenance、bundle、DLL 与共同宿主，复制并校验所有 consumed input SHA 后，执行一个有界非计时 route proof。fixture 复用了该正式 bundle 中的 `runMethodCall` 方法体，只执行 8 次 `state.methodProbeNode.getChildCount()`，不产生 raw timing sample。

**实测（结果）：** `directNativeObjectInstances=true`；`new Node3D()` 的 prototype 是 `__jsbradgeTypedGodot.Node3D.prototype`；native object 不在 TS `Node` prototype 链上；真实 `getChildCount` method 不是生成的 TS facade；8 次真实调用的 facade 计数为 **0**、返回和为 8。将同一 facade 作为正向控制直接调用一次，计数为 1，证明探针没有失效。Godot 进程退出 0，私有内存峰值约 869 MB，未触发 1 GB bounded limit。证据 `.generated-checks/v8-method-route-reachability/1789534762844-10756/evidence.json`。

**明确更正（实测）：** 之前把 `Node.getChildCount()` 生成的 TS `nativeMethod.apply + slice` 作为正式 Windows V8 `method_call` 热路径，是错误的调用图推断。该 facade 在 direct-native V8 backend 的真实 benchmark 调用中不可达；因此七十节的 JS facade 减法不是当前 Windows V8 `method_call` 性能解释，不能继续作为优化依据。compact/speed bundle 的 profile 隔离仍是正确的包体机制，但本候选对 Windows V8 method_call 的 Amdahl 贡献应视为 0（按真实路径证据，不是由耗时推导）。

**由实测推导：** 当前真实 `method_call` 路径直接进入 native prototype callback；剩余可研究成本集中在 callback Data 解码、receiver token/generation/lease、generated scalar thunk、Engine Typed Host raw ptrcall 和返回物化。七十二节 trusted callback membership 减法仍位于真实路径内，下一次正式性能验证应只针对该 C++ 候选。

## 七十四、2026-09-16 trusted callback membership 减法正式 speed 结果

**实测：** 用户授权后完成新的 5 对／10 进程 Windows V8 speed canonical run：`windows-v8-canonical-mechanisms-20260916T050127Z-26400`。所有进程成功，25 个场景完整采样；实际 DLL SHA `aa8138f423934f4d2a533d4273f45961ba16e949efc1bba605babdf5b6888f81`，sourceFingerprint `b47c898bf30ca9f8f66dc74aa2cca26412722461ce760947b1c4b7ddc1183a78`，V8 `13.6.233.17`，共同宿主/V8 资格通过。

**实测（关键结果）：** `method_call=1.4164`（bootstrap upper `1.4789`）；`object_create_free=1.2549`（`1.3411`）、`object_identity_cache_hit=1.2168`（`1.2845`）、`object_return_first_materialization=1.0327`（`1.0959`）、`data_pipeline=1.0737`（`1.1618`）、`frame_mixed=0.8542`（`0.9271`）、`scene_churn=1.4295`（`1.5432`）。容器族仍明显优于 GodotJS；`property_get_set=0.9081`、`vector3_write=0.9392`、`builtin_vector_method=0.01417`。

**由实测对照（不做跨环境因果归因）：** 上一正式 run `20260915T152826Z-8840` 的 `method_call` 为 `1.5320`、JsBradge 平均绝对值约 `150.04 ns`；本 run 为 `1.4164`、约 `143.85 ns`。点估计下降约 7.55%，但 GodotJS 分母也从约 `97.81 ns` 变为 `101.65 ns`，且两批逐进程资源环境不同，因此不能把全部下降量归因于 trusted membership 减法。可以确定的是：新 DLL 已正式测到，结果仍未达到 `≤1.05`／`≤1.10` receiver method family 准入，不能宣称追平。

**由实测推导：** trusted callback membership 减法位于真实 Windows V8 热路径，且该 DLL 已通过非计时验收并完成正式测试；但跨 run 的分母和环境变化使其独立性能收益仍无法归因，不能说它已经解释了差距的某个部分。该 run 的 `method_call` 比值仍为 1.4164。后续只审查真实 callback 的剩余执行步骤，不从本轮比值推算 receiver proof／lease、generated scalar thunk 或 Host raw ptrcall 的单项纳秒。

**闭合状态：** canonical 仍为 `false`；blocker 包括 object lifecycle、receiver method signature、scene churn、data pipeline 和 long-session evidence。证据见 [canonical report](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260916T050127Z-26400/canonical-mechanism-report.json)。

## 七十五、2026-09-16 零参数 scalar carrier 机器码审查（非计时）

**实测（COFF/源码）：** 当前 speed release/probes 的 `v8_direct_typed_zero_arg_scalar_method_call` 目标代码分别为 1,726/1,737 bytes，函数序言均预留 `0x328` bytes 栈空间；同一对象中的 `jsb_typed_direct_zero_arg_int_call_Node_get_child_count` 为 444 bytes。`JsBradgeValidatedObjectCall` 源码仍包含 receiver 加 `JSBRADGE_TYPED_MAX_ARGS` 个 validated argument 槽，而零参数 scalar thunk 仍以该 carrier 作为函数参数。审查报告：`.generated-checks/v8-scalar-boundary-audit/objects-1789536634552/report.json`。

**实测（调用关系）：** scalar callback 的机器码仍依次调用 receiver snapshot、trusted direct dispatch、record resolve、invocation lease、generated scalar thunk、Host raw ptrcall 和返回值转换；generated `Node.get_child_count` thunk 仍含首次 Host descriptor 初始化/resolve 的静态局部路径，后续通过缓存 method handle 调用 raw ptrcall。Host raw ptrcall 本身 release 机器码为 173 bytes、probes 为 182 bytes；这些是 COFF 形状事实，不是逐段纳秒计时。

**由实测推导：** 当前最有证据的下一候选不是继续改 Host 或 identity，而是为零参数 bool/int/float scalar thunk 引入 receiver-only validated view，删除无参数调用携带的 16 槽 carrier；有参数/复杂返回/legacy thunk 保留旧 ABI。完整安全、包体、平台和维护模型见 [carrier 成本模型](jsbradge-zero-arg-scalar-carrier-cost-model-2026-09-16.md)。尚未修改 Runtime，尚未构建或测试该候选。

## 七十六、2026-09-16 receiver-only scalar carrier 最终产物与非计时验收

**实测（实现范围）：** 已按第七十五节方案完成生成器级 carrier 减法。3,244 个既有 bool/int/float 标量入口在 V8 speed 下使用只含 registry/receiver 的 `JsBradgeValidatedScalarCall`，不新增另一套 API 入口。零个实际传入参数包含支持的默认参数形状；显式参数继续原 callback。compact／未选择 V8 speed 的配置通过类型别名保留完整 carrier。三类未启用的 Fast API helper 因共享生成 thunk 同步签名，未启用 Fast API。Host、引擎、identity、GC、lease 和 Node refresh 协议未改。

**实测（最终构建）：** release SHA-256 `806e74cb952bfd0d6619f2a0b7d8ab15f8260c4e14ecc9991c198705eda12274`，69,693,440 bytes；test-probes SHA-256 `72abd0f6a55bbb4da456da67f52721158621080d0c0ea9b02003a646b2a21b62`，70,124,544 bytes。共同 sourceFingerprint 为 `2e9ff90fd40f647379d442eb61e9eb39809813be5bdb5c8e20d7bf304eac49d3`。release 大小与上一正式 aa8138f4 完全相同，净增量 0 bytes；不能从回调缩小直接预测整个 DLL 缩小。

**实测（最终 COFF）：** release scalar callback 代码 1,726→1,538 bytes，probes 1,737→1,549 bytes；两者 `sub rsp` 的立即数均为 `0x328→0x118`（808→280 bytes，不包含 push 等其它栈占用）。callback 对完整 `JsBradgeValidatedObjectCall` 构造函数的调用从 1 处变为 0 处。acquire/valid/release invocation lease 和 Host raw ptrcall 函数的代码字节及重定位逐项一致；`Node.get_child_count` thunk 仍为 444 bytes。报告：[最终 COFF 对照](../../.generated-checks/v8-scalar-boundary-audit/objects-1789561139813/carrier-comparison.json)。这些是机器码事实，不是纳秒数据。

**实测（静态与真实 DLL 回归）：** generator、scalar carrier（3,244 个声明/定义/注册项及负向控制）、Fast API quarantine、call-safety、native-call-profile、trusted scalar 静态检查通过。`test:v8-speed-correctness` 的组成命令本轮分拆执行：release/probes 各自的 safety、session、binding-plan，加同一 speed arena 验证，全部退出 0，消费哈希逐一核对为上述最终产物。safety 各 16 项，新增 float 返回值和释放后拒绝；binding-plan 各 28 项语义检查及原分发计数均通过。完整默认/显式参数、跨类借用、generation、同步回调、session 重入、Node/Ref/GC、teardown 覆盖未弱化。这些有限夹具不等于长期商业会话证明。

**实测（非计时准入）：** 首次提前执行准入时，旧 probes 的源码指纹被正确拒绝，未启动采样；没有修改或绕过门禁。probes 构建完成后再次执行准入通过：`artifactsValid=true`、`preSamplingVersionQualified=true`、`startupPreflightQualified=true`、blockers 为空。10 次仅宿主启动预检均成功，Runtime 未加载、正式进程数 0、raw sample 数 0、`timingStarted=false`；双方构建输入 V8 为 13.6.233.17。证据：[非计时准入](../../.generated-checks/windows-v8-canonical-commercial/admission/1789561206894-20020.json)。

**由实测推导：** 此项确实消除了真实 callback 的完整 carrier 构造调用及多余栈占用，并且当前限定正确性夹具通过；可以申请下一次正式测试。不能据此说减少了 528 bytes 内存写入，更不能断言解释了 41.6% 差距或已追平。Amdahl 中可删除时间占比 p 未知，不能用栈帧或代码字节比例代替。

**未验证／边界：** 最终 DLL 的性能收益、长期会话、compact 的新二进制和其它平台均未验证。未运行正式 benchmark 或补样，正式 run 目录数量维持 29（目录数不是成功 run 数）；main 仍为 c17d284652206d48a49c8a8095776f5898c6d383，脏工作树成果保留，冻结平台没有构建/同步/验收。旧正式成绩仍只属于 aa8138f4，商业闭合标志不变。

汇总证据：[最终非计时验收清单](../../.generated-checks/v8-scalar-boundary-audit/acceptance-1789561228935.json)，SHA-256 `4f1e7de0f15bd70e6d538552cfaefbc1ec6335ef7ffb2afec1c1118d296aae2f`。下一步仅在新的单次授权后执行正式 Windows V8 speed benchmark，不在授权前追加 Runtime 优化。

## 七十七、2026-09-16 receiver-only scalar carrier 单次正式 speed 结果

**实测（执行与完整性）：** 用户重新授权后，仅运行一次 `npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed`，退出码 0；run 为 `windows-v8-canonical-mechanisms-20260916T122254Z-36172`。5 对／10 个独立进程全部成功，22 个机制场景加 3 个商业负载，每场景 20 个正式值，总计 5,000 个值；40 份 sample/raw/log/provenance 文件 SHA、逐进程退出码、raw 与规范化样本数组及均值复算通过。没有重跑、补样、筛掉进程或拼接旧值。

**实测（实际产物）：** release DLL SHA-256 `806e74cb952bfd0d6619f2a0b7d8ab15f8260c4e14ecc9991c198705eda12274`，sourceFingerprint `2e9ff90fd40f647379d442eb61e9eb39809813be5bdb5c8e20d7bf304eac49d3`，speed、release、testProbes=false；共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，双方实际 V8 13.6.233.17，版本／产物比较资格通过。

**实测（本轮及上轮读数；不是跨轮因果估计）：** 比值为 JsBradge/GodotJS 耗时几何比，越小越好。绝对均值由五个进程各自 avgNs 直接平均，不由比值反推。

| 场景 | 上轮比值 aa8138f4 | 本轮比值 806e74cb | 本轮 upper | 本轮 JsBradge 均值 ns | 本轮 GodotJS 均值 ns |
| --- | ---: | ---: | ---: | ---: | ---: |
| method_call | 1.4164 | 1.2681 | 1.3395 | 120.562 | 95.289 |
| object_create_free | 1.2549 | 1.2863 | 1.3388 | 3221.881 | 2507.552 |
| object_identity_cache_hit | 1.2168 | 1.3036 | 1.3549 | 203.741 | 156.382 |
| signal_callback | 1.0739 | 1.1165 | 1.1484 | 434.503 | 389.025 |
| frame_mixed | 0.8542 | 0.8297 | 0.8746 | 556873.667 | 672094.083 |
| scene_churn | 1.4295 | 1.4579 | 1.5125 | 2220618.500 | 1524509.000 |
| data_pipeline | 1.0737 | 1.1506 | 1.2123 | 992530.233 | 863900.683 |

**实测（其它场景与闭合）：** property_get_set=0.9620、vector3_write=0.9495；Array/Dictionary/PackedArray 场景比值为 0.5625–0.8018，均低于 1。frame_mixed 相对／绝对预算通过。blocker 为 object_create_free、object_identity_cache_hit、method_call 的 atomic catastrophic-regression，object_lifecycle、receiver_method_signature、signal_callable 家族预算，scene_churn、data_pipeline 相对预算及缺失的 long-session evidence。八项 Closed/Allowed 标志全部 false，longSession=null。

**由实测推导：** 这次确实测到了新 DLL，普通调用点估计的差距从约 41.6% 缩至约 26.8%，但未达到对齐门槛，不能称为商业追平。JsBradge method_call 的直接绝对均值从 143.8471 降到 120.5618 ns；GodotJS 也从 101.6529 降到 95.2893 ns。各 run 的进程／环境并不相同，因此不能把全部减少量归因于 carrier，也不能根据其它场景比值上升就认定它们被此改动拖慢。第五对 GodotJS method_call 为 110.088 ns，其余四对约 90–93 ns；所有进程均保留，不能选掉分母较慢的进程重算正式成绩。

**未验证／后续边界：** carrier 的独立时间占比、剩余差距的各组件纳秒与其它场景比值变化的原因仍未验证。当前证据支持保留已验证的通用结构减法，但不支持再从总差额猜一个热点继续修改。后续需回到剩余实际调用链与参照源码的完整步骤对照，不自动追加优化或采样。本次单次正式授权已消耗。main、Runtime 源码、Host／引擎和冻结平台本轮未修改；脏工作树成果保留。

证据：[正式报告](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260916T122254Z-36172/canonical-mechanism-report.json)；[离线审计](../../.generated-checks/v8-scalar-boundary-audit/windows-v8-canonical-mechanisms-20260916T122254Z-36172-audit.json)，审计 SHA-256 `042529092f1cd9c221599ca72597561d29e7f2a8803c68665caa368a5cd2ebad`。报告内规范化完整性 SHA-256 为 `65a2bf27cc9402541ae35235ae238c3c83c721ce83922a45da94913e1a06b5d9`，其口径不同于文件字节 SHA，不应混用。

## 七十八、2026-09-17 release 空诊断调用删除与限定非计时验收

**实测（真实问题，不是汇总耗时推测）：** 三个仅在 probes 中计数的方法在旧 speed release 中为三字节 RET 0，但仍有 15 处代码引用（plan build 1、plan dispatch 8、Node token diagnostic 6）。普通零实参标量成功路径有其中两次。进一步将旧 COFF 完整函数的非重定位字节匹配到正式 `806e74cb…` DLL，证明最终两条 CALL 均仍指向 `c2 00 00`，不是只看中间产物就推断链接结果。15 是静态引用数，包含初始化及不同调用路径，不代表每个 API 调用执行 15 次。

**实测（GodotJS 对照与范围）：** GodotJS 当前普通方法通过 MethodBind::call，receiver 仍经 ObjectDB membership 校验；JsBradge 已有 generated scalar thunk / raw ptrcall，当前 speed 零 Object 实参后处理也已无 Node ownership query。两边确实有 Runtime 会话 / generation / lease 和非 Ref 对象初始强弱保活策略差异，但不能由源码差异计算各项纳秒。此次只删除没有副作用的诊断调用，不改协议、不换 identity、不取消孤儿 Node 自动回收。完整对照与五维成本见 [设计与成本模型](jsbradge-release-probe-erasure-cost-model-2026-09-17.md)。

**实测（实现）：** 仅修改 `jsbradge_typed_binding_registry.h/.cpp` 和 `v8_typed_object_arena.h/.cpp`。V8 speed、probes 关闭时，三个方法改为调用方可见的空定义；probes 保留原实现。非 V8 / compact 注册表分支不改。`note_native_slot_dispatch` 原本没有 release 代码引用，未修改；生产方法 / 属性统计未关闭。与上一正式产物的 106 项 source 清单对照，仅上述四项哈希改变，无新增或删除输入。

**实测（产物）：** release SHA `7bd7e3160aa1d07ad442380a07f68d51e7028b276a2641f581b2f9aa80e915f8`，69,692,928 bytes，较上一版减少 512 bytes；test-probes SHA `3a4865783e0bf232655c3e26a7d894ef6153f210951e38755a7dd1f0ac3a9599`，70,124,544 bytes，大小不变。共同 sourceFingerprint `245795241aa142592261d9df8aeca586bed90ade525a8a378b289b366d4695da`。

**实测（代码生成与最终链接验证）：** 新回归先在原产物上因 1 / 8 / 6 处 release 引用而失败，重建后通过。新 release 三类目标代码引用均为 0；probes 仍为 1 / 8 / 6，非空计数实现保留。标量 callback 为 1,538→1,510 bytes，probes 仍为 1,549 bytes；最终新 DLL 的对应函数完整非重定位字节匹配，原两次空调用为 0。两模式 acquire / valid / release lease、record recycle、Host raw ptrcall 和 Node_get_child_count thunk 的代码字节与重定位均与原产物一致；生产方法 / 属性统计函数体及代码引用数保持一致。probes 标量 callback 的代码字节和重定位完全一致。这些是机器码事实，不是纳秒收益。

**实测（非计时验证）：** 相关 native-call-profile、scalar-carrier（3,244 项）、call-safety、trusted scalar、invocation lease、Fast API quarantine、generator、session 静态回归通过。`test:v8-speed-correctness` 的组成项分拆执行：两版各自 safety（16 项）、session、binding-plan（28 项及原计数断言），以及 speed arena，全部退出 0，实际 DLL 哈希逐项绑定上述产物。保留 generation、释放后拒绝、同步重入、Node/Ref/GC、teardown 等原断言；未缩小夹具。有限回归不等于完整长期会话证明。

**实测（准入）：** `validate:windows-v8-canonical-admission -- --binding-profile=speed` 通过，artifactsValid / preSamplingVersionQualified / startupPreflightQualified 均 true，blockers 为空。10 次宿主启动预检成功，Runtime 未加载，正式进程和 raw sample 均为 0，timingStarted=false。正式 run 目录仍为 30；未运行 benchmark、未补样。main 仍为 c17d2846，脏树成果保留；未修改 Host / 引擎，未构建、同步、验收冻结平台。

**由实测推导：** 此次已消除被关闭的诊断功能在 release 调用边界留下的真实冗余，是框架通用减法，不是单接口特调。没有改变架构安全职责来换成绩。

**未验证／下一边界：** 删除部分的时间占比 p、新 DLL 正式性能、当前 26.8% 普通调用差距的完整归因、长期会话以及新 compact / 其它平台二进制均未验证。不能从两次 CALL 或 28 bytes 推出提速百分比，也不把它说成全部追平方案。正式采样必须等新的单次授权；最新正式结果与八项未闭合状态仍见第七十七节。

证据：[汇总验收清单](../../.generated-checks/v8-scalar-boundary-audit/acceptance-1789607183841.json)，SHA `70070f0f27dd414706a432758ecc7ffb1c5705da7ab1913493b5300c3e905d1e`；[COFF 对照](../../.generated-checks/v8-scalar-boundary-audit/objects-1789607046935/release-probe-comparison-1789607101015.json)；[最终 DLL 调用证明](../../.generated-checks/v8-scalar-boundary-audit/linked-probe-proof-1789607070002.json)，SHA `079bb28604a3d58ccce6d3f6dc049b14f61500ad7418c0e8c14ee2993dc7625c`。

## 七十九、2026-09-17 空诊断调用减法单次正式 speed 结果

**实测（执行）：** 用户单次授权后，仅调用一次 `npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed`，退出码 0。run 为 `windows-v8-canonical-mechanisms-20260917T011341Z-7536`；5 对 / 10 个独立进程均成功，25 个场景每进程各 20 个正式值，共 5,000 个值。40 份 sample / raw / log / provenance 哈希、逐进程退出码、原始数组与均值复算通过。未重试、未补样、未删进程、未拼接历史成绩。

**实测（实际输入）：** release SHA `7bd7e3160aa1d07ad442380a07f68d51e7028b276a2641f581b2f9aa80e915f8`，sourceFingerprint `245795241aa142592261d9df8aeca586bed90ade525a8a378b289b366d4695da`，speed / release / testProbes=false。共同宿主仍为 `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，双方实际 V8 13.6.233.17；版本与产物比较资格通过。与上一正式 run 的 workload contract 和 evidenceTooling 哈希集合一致。

**实测（跨轮读数对照，不是因果收益）：** 比值为 JsBradge/GodotJS 耗时几何比，越小越好；ns 为五个进程直接 avgNs 的平均，不由比值反推。

| 场景 | 上轮比值 806e74cb | 本轮比值 7bd7e316 | 本轮 upper | 上轮 JsBradge ns | 本轮 JsBradge ns | 上轮 GodotJS ns | 本轮 GodotJS ns |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| method_call | 1.2681 | 1.1633 | 1.2203 | 120.562 | 116.570 | 95.289 | 100.322 |
| object_create_free | 1.2863 | 1.3539 | 1.4482 | 3221.881 | 3531.790 | 2507.552 | 2617.008 |
| object_identity_cache_hit | 1.3036 | 1.2541 | 1.3326 | 203.741 | 210.483 | 156.382 | 168.216 |
| signal_callback | 1.1165 | 1.1019 | 1.1808 | 434.503 | 446.010 | 389.025 | 405.045 |
| frame_mixed | 0.8297 | 0.7934 | 0.8557 | 556873.667 | 563807.233 | 672094.083 | 712375.467 |
| scene_churn | 1.4579 | 1.5207 | 1.5936 | 2220618.500 | 2409785.500 | 1524509.000 | 1587980.000 |
| data_pipeline | 1.1506 | 1.1348 | 1.2413 | 992530.233 | 1051371.900 | 863900.683 | 930238.933 |

**实测（其它场景与完成边界）：** property_get_set=0.9184（upper 0.9986）、vector3_write=0.9961（upper 1.0935）；Array / Dictionary / PackedArray 点估计为 0.5325–0.7947。method_call 不再列为 atomic catastrophic-regression blocker，但 receiver_method_signature 家族预算仍失败；其余 blocker 为 object_create_free、object_identity_cache_hit、object_lifecycle、signal_callable、scene_churn、data_pipeline 和缺失的长期会话证据。八项 Closed/Allowed 标志仍全部 false，longSession=null；不存在“整体追平”结论。

**由实测推导：** 普通调用点估计差距从 26.8% 缩至 16.3%，但 JsBradge 的直接绝对均值仅下降约 3.31%（120.562→116.570 ns），同轮 GodotJS 则增加约 5.28%。因此不能把几何比的全部改善解释为这次改动的收益。identity / signal / 混合帧 / 数据管线虽然比值下降，JsBradge 绝对均值反而上升，也不能写成这些路径被此改动加速。对象创建销毁与场景周转的比值和绝对耗时均上升；不能仅据这些跨轮变化把原因归到空调用删除。

**实测（保留全部进程）：** 本轮 method_call 的第一对为 JsBradge 112.194 ns、GodotJS 111.4045 ns；其余四对 GodotJS 为 95.9265–99.7125 ns。第一对分母明显较慢仍完整保留，不选择性剔除、补样或重算正式成绩。

**未验证／下一步：** 空调用删除的独立时间占比、上述跨轮变化的完整原因仍未验证。当前结果只支持“已删除真实冗余，普通调用读数小幅改善，整体目标未完成”，不支持继续承诺此类小修能解决全部差距。后续源码审查应优先处理场景周转及对象创建 / 销毁的共同路径，对齐参照实现的实际步骤和生命周期职责；不能从本表猜一个组件成本就改 Runtime。本轮不追加实现或测试，正式授权已消耗。

本轮未修改 Runtime / Host / 引擎、未构建其它平台、未改变 main 或工作树既有成果。正式 run 目录数为 31（不是成功 run 数）。

证据：[正式报告](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260917T011341Z-7536/canonical-mechanism-report.json)；[完整 25 场景对照](../../.generated-checks/v8-scalar-boundary-audit/windows-v8-canonical-mechanisms-20260917T011341Z-7536-comparison.md)；[完整性审计](../../.generated-checks/v8-scalar-boundary-audit/windows-v8-canonical-mechanisms-20260917T011341Z-7536-audit.json)，审计 SHA `e648cd88aad2b5646c5b994020e1cde665845f88a3d74849def78c9e3f2c8c92`。正式报告内部规范化完整性 SHA `0e186ccea4f17330f70971819c6d85363f91813ae226823abf3942206c38ac1a`。

## 八十、2026-09-17 对象周转公共生命周期只读审查

**实测（源码及既有产物）：** 已对齐双方创建/挂树/摘树/free 与场景信号事务，而非由汇总差额猜热点。正常销毁确认且立即回收的源码路径会四次进入同一 record 的 identity erase；首轮撤销之后三次仍可加锁查表。分配与回收分别保留 5/8 条原子字段重置 `xchg`。带有效函数连接的成功断连事务执行查询/断连/再查询，每次重建 Callable 及其状态。上述计数均带路径条件，不是新采集的动态计数，也不是纳秒数据。六个关键函数完整非重定位字节已与第七十九节同一正式 DLL 唯一匹配。

**由实测推导：** 已找到具体的重复清理及重复准备工作，下一项应聚焦公共 record 退役职责去重，而不是继续改单个 Node 方法。GodotJS 非 Ref Node 初始强引用策略与 JsBradge 孤儿自动回收不同；引擎虽会清理信号，但不能因此删去现有取消销毁/回滚合同。保留 Host、identity map、GC、lease 和失效协议，不新增缓存或无锁变体。

**未验证：** 全部性能差距及跨轮变化的因果归属、各步骤时间占比、删除后的收益均未闭合；原子初始化尚缺完整 producer 静默期证明，禁止直接弱化内存序。未修改 Runtime、未构建或执行非计时 Runtime 测试、未采样；正式成绩与八项未闭合状态仍为第七十九节。只新增审查文档和离线证据工具/报告。

逐步骤源码、五维成本与安全边界见 [生命周期源码审查](jsbradge-lifecycle-source-audit-2026-09-17.md)。最终链接证明 SHA `5ba43bb1f0a819bec2714b4d780ff36b478aeb3111054fb1c91164b09f2dda34`，路径 `.generated-checks/v8-scalar-boundary-audit/linked-lifecycle-proof-1789611113178.json`。该离线工具不启动 Runtime 或 benchmark。

## 八十一、2026-09-17 recycle 重复 identity erase 删除与限定验收

**实测（范围与设计）：** 实施前已在[审查稿第八节](jsbradge-lifecycle-source-audit-2026-09-17.md)写明 detach 八个调用点、两个成功出口及失败后置条件。Runtime 只删除 `recycle_record_on_owner_thread` 紧随成功 detach 的那一次显式 erase，保留首次撤销、锁、pointer/runtime/generation 匹配、lease/队列 guard、全部原子内存序、取消销毁、信号事务和其它调用者。正常立即回收源码路径的四次索引删除入口变为三次；没有把尚未证明的剩余重复一并删掉。

**实测（回归与旧门禁维护）：** 新增 recycle 无重复 erase、detach 两个成功出口和失败不回收断言，在原实现上先失败，改后通过。arena、single-validation-free、invocation-lease、call-safety 静态检查通过。额外运行 single-validated-receiver 发现两个旧检查组不适配此前 helper 拆分和动态产物标签；将本次 Runtime 单行变更在读取时还原后仍同样失败，确认不是本次引入。已沿现有 snapshot impl、native validator、prepared invoker、codec 和 artifact descriptor 接线更新断言，保留 token role/epoch、receiver class、Object 参数、Ref 归还与 provenance/build 检查，未绕过这些检查；更新后通过。五项最终静态检查各自退出码均为 0，证据工具逐项断言，未用 PowerShell 后一命令的成功掩盖前一失败。

**实测（构建与产物）：** Windows V8 speed release/probes 构建均退出 0。release SHA `1f63dc9b33385b9a4002f37494b58d4074ab7967a5d3306d0ae0f55b92e69b20`，69,692,928 bytes；probes SHA `4523e8b8479ca0a06d3577d1fd0de40047332b946e6747c220cbaa7889c6b700`，70,124,544 bytes。两者包体均与上一产物相同。共同 sourceFingerprint `83da0c1c9645ca7fa19caa79170075e207b461c2548ac82063feeb5777771b62`；与上一正式产物 source 清单对照，只有 `v8_typed_object_arena.cpp` 哈希改变。

**实测（机器码）：** 两版 recycle 均为 801→761 bytes，独立 identity erase 引用 1→0，detach 调用仍为 1。各自另 17 个所选函数代码字节和重定位完全一致，含 detach、native-free callback、raw destroy、allocate、lease、signal transaction、普通 callback 和 Host ptrcall。新 release 六个生命周期函数完整非重定位字节与最终 DLL 唯一匹配。分配 5 / 回收 8 条 `xchg` 仍在；未借此暗改内存序。这些不是时间收益数据。

**实测（真实 DLL 非计时验证）：** 完整 `npm run test:v8-speed-correctness` 退出 0：两版各自 safety、session、binding-plan，以及 speed arena 均通过；六份分发诊断的实际 DLL SHA 和 arena 加载 probes SHA 全部逐项核对。使用原非计时 editor 宿主 `8544909a…`，不是将其冒充正式同库宿主。有限 Node/Ref/GC、identity、复用、重入及关闭夹具通过，不等于长期商业会话或所有并发证明。

**未验证／下一步：** 新 DLL 性能、独立耗时占比和整体追平仍未验证；compact 未重建验收，Android/微信/抖音冻结未动。本轮不申请用一次小修再次跑分，下一项先审查剩余清理链和信号事务内 Callable 准备复用的生命周期等价性，不删除回滚合同、不放宽原子序。正式 run 目录仍 31、未启动或补样；正式授权仍已消耗，八项闭合状态不变。main/HEAD 未改变，脏树成果保留。

证据：[验收清单](../../.generated-checks/v8-scalar-boundary-audit/recycle-acceptance-1789614837332.json)，SHA `101d778479667aee76a0f6718fb7612f6f0ae67f433a7225f5f306fccc9e1cf6`；[机器码及静态回归对照](../../.generated-checks/v8-scalar-boundary-audit/recycle-identity-comparison-1789614758438.json)；[最终 DLL 匹配](../../.generated-checks/v8-scalar-boundary-audit/linked-lifecycle-proof-1789614682187.json)。

## 八十二、2026-09-17 scene_churn 信号接线补正（只读）

**实测（正式归档入口及源码）：** 五份 JsBradge 和五份 GodotJS 正式入口逐份哈希核对完成。scene_churn 的 JsBradge 新节点使用 generic `connect("tree_exited", fn)`，不是 `connectTreeExited(fn)`；generic method 215627 没有调用 typed-signal 缓存登记。arena 仅在 typed-signal remember 中设置 has_signal_connections，未登记的新节点在 pre-disconnect 事务入口早返回。因此此前将该事务反复构造 Callable 排为本场景的优先优化目标，接线依据不成立；撤下该优先级，不实施尚未动手的复用方案。第八十一节 recycle 减法是公共路径上的独立修复，不受此纠正影响。

**实测（实际准备差异）：** GodotJS 的场景状态在计时外一次 Callable.create，循环中复用；JsBradge 循环每次连接传原始 JS function，通用转换每次创建 V8JsFunctionCallable/shared state/Global。相关 bindings、generated 注册及 signature entry 与正式 DLL 输入哈希一致。这是确定的路径/准备工作差异，不是测得的组件成本；64/512 节点连接信号，不把该项扩大为全部节点或无信号场景的根因。

**实测（覆盖范围纠正）：** session 的 `owner.connect("lifetime_probe", callback)` 也为 generic 路线，其取消销毁后连接可用验证不等于 typed-signal pre-disconnect/rollback 动态覆盖。后续若动 typed-signal 事务，必须单独补命中证明，不能借用该夹具宣布通过。

**未验证／下一步：** 通用 Function→Callable 适配的独立耗时、安全可删除步骤以及剩余差距均未闭合。下一步按这条实际链路对照参照，先写兼容/所有权边界；不修改 workload 获取更好成绩，不要求业务手工管理，不引入未经审查的缓存。本轮只有审计脚本、证据和文档，未改 Runtime/Host/引擎、未构建或执行测试/benchmark。当前产物仍为第八十一节，正式成绩仍为第七十九节。

证据：[十份入口与接线审计](../../.generated-checks/v8-scalar-boundary-audit/scene-signal-route-1789618251894.json)，SHA `ab0851b801e5fbe542440e2f7ec34a8dde70ce3d5404d54592f434ac87667e2b`；细节见[源码审查第九节](jsbradge-lifecycle-source-audit-2026-09-17.md)。

## 八十三、2026-09-18 对象参数生命周期差异源码闭环

**实测（双方源码与正式 workload 接线）：** 已确认当前对象周转的关键共同路径不是“每个 Node 方法调用后都 query”。JsBradge speed 对零 Object 参数的 receiver 只做 lease/generation 存活证明；但 Node `add_child`/`remove_child`（generated method id 3003/3004）各带一个 Object 参数，调用后该参数 token 进入 `refresh_js_owned_node_state`，对有效 JS-owned Node 调用 Host `query_binding_state`，必要时更新 attached/引用投影。`object_create_free` 的挂树/摘树和 `scene_churn` 的对应操作均静态命中此参数侧路径。没有运行时计数，本段的“两次/事务”是源码可达次数，不是动态样本。

**实测（GodotJS 对照）：** GodotJS 同一事务从 `_godot_object_method` 进入 `TypeConvert::js_to_gd_obj`/`js_to_gd_var`，随后直接 `MethodBind::call`。它同样通过 ObjectDB、binding handle 和 V8 Global 保证对象有效，但本次普通绑定路径没有 JsBradge 的 Runtime Host `query_binding_state` 或 JS-owned Node 状态投影步骤。两条路线的差异来自所有权合同：JsBradge 要在 Runtime 与 Host 分离下维持 attached→强/弱引用投影及孤儿自动回收；GodotJS 让引擎 ObjectDB/绑定回调承担唯一权威。

**由实测推导：** 这是能同时命中正式对象/场景负载、并由双方实际调用图证明的结构性差异；它解释了为什么对象周转类路径比零参数普通调用更容易落后，但不提供任何单独纳秒占比，也不能解释全部几何差距。Generic Function→Callable 转换、显式 create/free/record 退役和引擎绑定差异仍分别存在。

**未验证／禁止的直接结论：** 不能把参数侧 query 直接删掉：`add_child`/`remove_child` 正在改变 child 的 attached 状态，跳过它可能破坏弱引用和自动回收语义；也不能按方法 ID 特调。若要减掉这一步，必须先设计通用“native 调用报告受影响对象最终 binding state”的协议，证明同步重入、ABA/generation、Host 失败、取消销毁、GC/弱回调和线程归属，并核对包体、四平台适用性、维护成本与 Amdahl 上限。当前没有修改 Runtime、Host 或引擎，没有重跑或补样正式 benchmark；最新正式成绩仍为第七十九节，未闭合标志不变。

详细调用图与下一步协议边界见[生命周期源码审查第十节](jsbradge-lifecycle-source-audit-2026-09-17.md)。

## 八十四、2026-09-18 当前 ABI 无法无代价携带对象状态

**实测（Host/Runtime 源码）：** `JsBradgeEngineTypedHostV1::call_raw_ptrcall` 只接收 method、object、arguments、return_value，返回值只有成功/失败；Host 内部直接执行 `MethodBind::ptrcall`。Runtime 的 prepared native call 在 ptrcall 后只得到该布尔结果，再由 V8 层单独进入 `refresh_v8_typed_node_snapshots_after_native_call`。当前 ABI 没有可复用的“调用结果附带最终 binding state”通道。

**由实测推导：** 因此参数侧 `query_binding_state` 不是可以在 Runtime 内凭猜测删掉的冗余。要安全消除它，必须扩展 Host/engine ABI 返回状态、增加引擎树变更通知，或建立逐 API 状态转移白名单；前两者改变本阶段冻结的 Host/引擎协议，后者既不能覆盖 Godot 扩展方法，也无法自动证明失败、重入、跨对象副作用和 ABA/generation。当前应继续找不依赖状态观测的已证明重复工作，不把 `add_child`/`remove_child` 做成单 API 特调。

**未验证：** 没有实现 ABI 扩展、引擎通知或状态白名单，也没有把这些未来路线计入性能收益。若以后要改变边界，必须先单独完成版本兼容、报告丢失/重复、线程/回收及四平台构建设计，再做非计时验证；正式 benchmark 仍未新增授权。

## 八十五、2026-09-20 generic Function→Callable 复用设计（未实现）

**实测（参照与当前路径）：** GodotJS 的 `Environment::get_cached_function` 使用 V8 弱键与 `TStrongRef` 引用计数；正式 `scene_churn` 在计时外建立一次 `Callable`，循环内复用。JsBradge 虽已给 JS Function 写入稳定 identity token，但 generic Function→Callable 每次仍新建 `V8JsFunctionCallable`、shared state、context/function Global 和全局 weak-state 登记，且发生在循环内。

**工程提案（未实现）：** 仅对不带 typed-signal owner 的 generic Function→Callable 增加 arena 内 token→weak state 缓存；每个连接仍创建独立 `CallableCustom` wrapper，只共享仍被至少一个 Callable 持有的执行 state。缓存不强持有 V8 Function，不改对象 pointer map、Host ABI、Node ownership 或 GC 协议；带 `V8DirectSignalCallableOwner` 的 typed-signal 路径不复用该缓存。

**未验证／准入条件：** 共享 state 时最后一个 wrapper 才能 invalidate；必须验证 Callable copy/断连/GC/registry teardown/跨线程 deferred cleanup 和旧 runtime token 隔离。未完成非计时回归前不改 Runtime；未获新的单次正式授权前不跑 benchmark。五维成本与完整验收顺序见[生命周期源码审查第十一节](jsbradge-lifecycle-source-audit-2026-09-17.md)。

## 八十六、2026-09-20 Function→Callable 共享状态实施与非计时验收

**实测（源码）：** 已将第八十五节提案实施为 V8 Function→Callable 弱状态缓存。键包含 isolate、Context、registry、Function identity token；缓存不强持有 V8 Function。每个连接仍创建独立 `V8JsFunctionCallable`，typed signal owner、signal 返回值策略和断开通知不共享；仅共享 Context/Function Global 执行状态。`active_wrapper_count` 负责最后 wrapper 释放，保留原 owner-thread/deferred cleanup。未修改 Host ABI、引擎、Object identity map、Node 状态投影或 GC 协议。

**实测（TDD 与真实 DLL）：** `tests/v8-function-callable-state-cache-regression.cjs` 已先在旧实现失败，实施后通过。speed release/probes 均重建；正式 speed SHA `d0eac09da4ee1ab7f45066877275a3473fb024ec15d98a14dac89a247a7f13c0`（69,700,096 bytes），test-probes SHA `65a3b5adfe13f9948b7b171678c0501be5d424dd60bd55b9134aba4a7ba5f784`（70,135,808 bytes），共同 sourceFingerprint `e5713056726d249cd814cf1e0313d1a68f9406ec6bdfdb5c95851a36ec83dcd0`。

**实测（非计时行为）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 退出码 0。真实 fixture 返回 `sharedFunctionStateReused=true`、`sharedFunctionStateSurvivesOneWrapper=true`、`sharedFunctionStateCleansAfterLastWrapper=true`；既有 dispose、foreign-context、signal 返回值、Node/Ref/GC、Object Host arena 断言均通过。没有启动正式 benchmark，没有新增正式样本。

**由实测源码推导：** 正式 `scene_churn` 的 JsBradge generic `Object.connect` 每次传原始 Function，GodotJS 在计时外复用 Callable；当前缓存位于这条实际差异的转换入口，但每个 cycle 对每个新节点只创建一个 transient wrapper，随后立即 `free()` 节点并释放连接，源码不能证明跨 cycle 有同时存活 wrapper，当前也没有运行时命中计数。因此不能宣称正式 `scene_churn` 已命中缓存或已经获得性能收益。它不删除 Node `add_child/remove_child` 的对象状态 query，也不减少 Host 生命周期步骤；当前只能确认结构和生命周期正确，不能宣称追平 GodotJS。

**未验证／下一步：** 当前 DLL 的正式命中率、独立成本、scene_churn/object_create_free 比值和长期收益未测；旧 benchmark 成绩不继承。需要新的单次 Windows V8 speed 授权后，才可用本 DLL 做完整正式样本。compact、Android、微信/抖音仍未构建或验收。

## 八十七、2026-09-20 GodotJS Callable 持有链闭合与下一项产品路由

**实测（参照实现）：** GodotJS 的 `Callable.create(fn)` 是注入层 helper，不是普通 Godot builtin `(variant, method)` 调用。它在计时外把 Function 登记到 `Environment::function_refs_`/`function_bank_`，创建 `JSCallable`，再以持久 `Variant::CALLABLE` wrapper 传入 generic `Object.connect`；计时循环只复制已有 Callable。

**实测（JsBradge）：** 当前 generic `Object.connect(signal, fn)` 每次仍从 raw V8 Function 进入 `make_v8_function_callable`，建立独立 `V8JsFunctionCallable`/engine `CallableCustom`。第八十六节的弱状态缓存只共享 V8 Context/Function Global，不能共享 engine-owned `CallableCustom`；正式 `scene_churn` 的源码不能证明跨 cycle 有重叠 wrapper，因此不能写成已命中或已产生收益。

**实测（所有权硬边界）：** JsBradge 通过 godot-cpp GDExtension ABI 创建 `CallableCustom`，引擎私有 refcount 和最终 `free_func` 不向 Runtime 暴露。裸指针缓存存在 use-after-free/ABA；强持有一个 Callable 又没有最后副本通知，会把 callback 保活到 registry teardown。故不实施裸 `CallableCustom` 全局缓存，也不把第八十六节弱 state cache 描述成 GodotJS 的等价实现。

**工程方案（设计，尚未实现）：** 增加 Windows V8 可选的 `Callable.create(fn)` 单函数形式：一次生成正常 `Variant::CALLABLE` native wrapper，之后由业务显式复用；原 `(variant, method)` 形式不变。wrapper 仍由现有 native Variant arena/weak lifetime 回收，每条 engine Callable copy 仍走 Godot ABI。两参数 `self` 绑定先不宣称支持，避免把 GodotJS 的 ObjectID/`this` 语义偷换成全局对象。

**五维边界：** 删除的是循环内重复 Function→Callable 准备，不删除连接复制、断连、Node free、Host query 或 identity/GC 协议；不增加第二种 identity cache；Windows V8 可先验收，Android V8、微信/抖音和其它冻结平台不继承；包体、维护成本和实际 Amdahl 上限需构建/测量后填写。参照实现补齐后，JsBradge 的 generated typed 路由、可诊断 Host/Runtime 边界和可选交付模式仍是产品价值。

**验收顺序：** 先增加先红后绿的 JS facade/bridge/native-wrapper 源码回归；再构建 Windows V8 speed/probes，做非计时 wrapper 复制、跨 context/registry、GC/dispose 和 Host/identity 不绕过验证；最后才在重新取得单次授权后跑正式 benchmark。旧成绩不能继承。

**由实测推导：** 目前已能确定的一条差距来自“GodotJS 把 Callable 准备放在计时外，JsBradge 在循环内从 raw Function 自动适配”，而不是简单的代码风格差异。第八十六节的安全缓存修复了重复 V8 state 准备，但没有改变公开 API 的持有时机。

**未验证：** 单函数 factory 的独立耗时、正式 `scene_churn` 改善、两参数 self 语义、长期会话内存峰值及其它平台包体均未验证；最新正式 run 仍为第七十九节，八项闭合标志不变。

## 八十八、2026-09-20 Callable.create(Function) Windows V8 非计时实现验收

**实测（实现）：** 已实现单参数 `Callable.create(fn)` 的可选 Windows V8 路由。JS bridge 和 full API generator 增加可选 factory；生成 API 保留原 `(variant, method)` 形式，并只在单 Function 形式调用 `createCallableFromFunction`。V8 namespace callback 创建正常 `V8JsFunctionCallable`，用现有 native Variant wrapper 返回 `Variant::CALLABLE`。没有修改 Host ABI、Object identity、Node attached 投影、GC 协议或引擎 refcount。

**实测（TDD/构建）：** 新增 `tests/callable-function-factory-regression.cjs`，先失败后通过；`npm run check` 通过。Windows V8 speed release/probes 构建退出 0：release SHA `b6fc3e9f1ecac48c51fd28e93dadbc5a256e908b7995363cb011e8b70304965e`、69,701,120 bytes；test-probes SHA `2df224ec1cd63d53cf5c4d8188d8937141fc77aabd365df808a7a5abec1fa75e`、70,139,904 bytes。compact、Android、微信/抖音没有构建或验收。

**实测（真实 DLL、非计时）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 退出 0。两个 arena phase 的 factory 字段均为 true：namespace callback 已安装、返回 branded Callable、复制后两个 Callable 都可调用、释放/`dispose` 后 record 安全退役；既有 Host/Ref/GC、foreign-context、identity 和 shared state probe 同时通过。未启动 benchmark。

**由实测推导：** 这条路径把参照实现的“准备在计时外完成、循环内只复制 Callable”能力作为显式 API 提供给 JsBradge 业务；它不等于自动改变现有 workload，也不等于总性能追平。正式 `scene_churn` 仍传 raw Function，因此不能继承旧成绩或宣称收益。

**未验证／下一步：** factory 的独立纳秒成本、正式比值、两参数 `self` 语义、长期峰值及四平台包体未验证。只有在新的单次 Windows V8 speed 授权后，才可把 benchmark 入口改为显式 `Callable.create(fn)` 并采样；旧正式 run 不可继承。

## 八十九、2026-09-20 Callable factory stale callback/receiver 校验补正

**复核更正（已闭合）：** 初次补正只读取 snapshot token，不能等同于完整 receiver 存活验证；该表述已撤回。随后已在 factory 入口接入既有完整 decode，并补上实际负向测试，当前结论以下列新证据为准。

**实测（代码审查）：** 初版 factory callback 在读取 arena/registry 前缺少稳定 callback slot/epoch 与 namespace receiver generation 校验。现已补上与其它 namespace callback 一致的两道检查：`decode_v8_callback_data(...CALLABLE_FACTORY...)` 先拒绝 stale callback；`snapshot_v8_typed_object_receiver` 捕获 token 后，`decode_v8_typed_object_receiver` 再验证当前 namespace wrapper 的 arena membership、active、epoch、generation 和 record，并从 `validated_namespace.registry` 取 registry。只有两者通过后才创建 `Variant::CALLABLE`，不增加 Host/GC/identity 协议。

**实测（回归与产物）：** `node tests/callable-function-factory-regression.cjs`、`npm run check` 通过。Windows V8 speed release/probes 重建均退出 0，sourceFingerprint 均为 `87a8acd71e05cd7dd4c72465f16c5dcd3ccb1cf2b9932a6be4a38c00d9c36bde`：release SHA `06599e3ce1f6bc29275912d205a2d2db662fc880de93d1c3b98ffcb38cfb2aac`（69,701,632 bytes），probes SHA `a4eec663504aee330a00530b221120cd1dda7364d3a4c8f9406aae33738b9a11`（70,145,536 bytes）。此前 SHA 仅代表旧产物。

**实测（真实 DLL、非计时）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 退出 0，Godot host SHA 为 `8544909a1aa457fcb57490b8cfa36c2b255c34d422210838b65b184d4a5f5e0b`。两个 phase 的四个 factory 字段均为 `true`：callback 已安装、返回 branded Callable、Callable copies 可用、wrapper 释放安全；`callableFactoryBoundary` 为 `ok=true`、`checks=8`、`failures=[]`，覆盖错误 generation、旧 callback/新 namespace、新 callback/旧 namespace及新 session 合法调用；既有 Ref/GC、foreign-context、identity、Node 状态及 shared Function state 诊断未回归。

**由实测推导：** 这次补正闭合的是跨 arena/epoch 保存旧 factory 引用时的安全边界，不是性能优化；它不改变正式 workload，也不能把 `scene_churn` 或其它旧 benchmark 成绩继承给当前 DLL。

**未验证／下一步：** 正式 workload 仍传 raw Function，factory 独立成本、正式性能比值、两参数 `self` 语义、长期内存和冻结平台包体均未验证。若要量化“显式 Callable 准备在计时外”的收益，需要新的单次 Windows V8 speed benchmark 授权；在此之前不跑分、不修改冻结平台。

## 九十、2026-09-20 Callable 输入接线补正与验证边界（2026-09-21 复核）

**实测（保留失败）：** 前一次 run `windows-v8-canonical-mechanisms-20260920T093042Z-37580` 的 JsBradge slot 1 在 raw publication 前因 `JSB_TYPED_BINDING_CALLBACK_FAILED:JSB_TYPE_MISMATCH:Native container descriptors do not match this generated method signature.` 退出。原 `failure-manifest.json` 和日志完整保留；JsBradge 日志 SHA 为 `f6ff60e7fe21ed68d97d9866e1888212b65f70f04b7255e0043c5fb3d21f3178`。它没有形成一轮有效对比，不续跑、不补样、不覆盖。本节修复后的新 DLL 不继承 `06599e3c…` 的验证成绩。

**实测（源码核验与修复）：** `snapshot_v8_native_call_argument` 识别 native Variant wrapper 后，原来只形成 descriptor/view，供 generated codec 消费的普通 `JsBradgeNativeValue` 仍是 NIL。当前在验证 view.input 与 Variant 类型一致后，建立拥有值生命周期的 `Variant` snapshot；`dispatch_v8_native_method_plan` 和 `v8_signature_native_method_call` 只对 generated 签名中的 CALLABLE 输入槽接纳这种 native wrapper，其它 native container 槽和 OUTPUT/INOUT 继续拒绝。不是按 `Object.connect` 方法 ID 特判，也未移除 receiver、registry、epoch/generation、参数类型或调用后 Node 收敛校验。旧正式日志没有 JS 调用栈，不能仅凭这条共享错误文字断言当时具体在哪个 API 抛出。

**实测（当前产物）：** Windows V8 speed release SHA 为 `d0c625e72802c55934a82441a87f9d726dd4d91321d78837dfda01a74dbf9bd5`，69,744,128 bytes；test-probes SHA 为 `7c88da75065d2cc13d94a3523c28d35ed6288b30d05de5438900ed0a493e94c9`。两者 sourceFingerprint 均为 `01a735aa80cc0862c2171d6745daf1fd91f421d434b35e1d5a250f1d86fd74dc`；release/probes 的 inputFingerprint 分别为 `6af0a2eb2ada516b495d3d3b21e28f30b89d57e77300b5402af2eddc578df274`、`7fa94648fb9ea05fc84568fe024a94e9099642c8faf5e6bd709261ec03d19639`。相对第七十九节正式 release，文件增加 51,200 bytes；这是整批产物差额，不是单个函数的包体成本。未构建 compact 或冻结平台，不能把 speed 包体／性能结论推广到其它交付模式和平台。

**实测（非计时诊断）：** `tests/run-v8-native-callable-method-diagnostic.cjs` 用当前 TS 源生成隔离诊断 SDK，证据为 `.generated-checks/v8-native-callable-method-diagnostic/35340-1789902435307/evidence.json`，`timingCollected=false`、退出码 0。probes DLL 为上述 `7c88da75…`；editor host SHA 为 `8544909a1aa457fcb57490b8cfa36c2b255c34d422210838b65b184d4a5f5e0b`，与正式共同宿主不是同一文件。显式 Callable 和 raw Function 各自连接／查询／emit／断连通过；64 次 Node 连接／detach/free 无异常；Array、Dictionary、PackedByteArray、GraphEdit.connections 小规模往返通过。64 个 Node 未加入 SceneTree，所以该诊断不证明发生了 64 次 tree_exited 回调；真实场景树负载只由第九十一节正式证据覆盖。

**实测（未闭合的兼容问题）：** 同一诊断中 `parent.call(215627, signal, callable)` 仍返回 `JSB_TYPE_MISMATCH`，`genericCalls=0`。generated 方法可接收 Callable 不等于通用数字 ID 入口已兼容。不能自行把这个缺口改写成“用户必须接受的不支持能力”。临时扩展通用 numeric kernel 的尝试已撤回，当前不改变该内核、Host 或 GC 合同。

**实测（测试边界）：** 本轮 `v8-native-callable-method-regression`、`callable-function-factory-regression`、canonical workload source 回归、artifact freshness 回归、诊断脚本语法检查和 `npm run check` 通过。2026-09-21 只读复核仍有以下失败，未修改断言以获得通过：

- `v8-native-slot-kernel-regression`：转入 native-plan admission 断言后，仍要求旧的 OUTPUT 与 NATIVE_VARIANT 合并拒绝表达式。
- `v8-native-slot-generation-regression`：静态扫描器不认识 `#if defined(JSBRADGE_WITH_V8) && JSBRADGE_NATIVE_CALL_SPEED`。
- `v8-native-variant-ptrcall-view-regression`：view 安装、wrong-runtime 顺序与 frame/ptrcall 源码匹配共 3 项失败。
- `v8-native-slot-classifier-regression`：旧断言禁止 native-variant 分支含 `set_source`／抛错，与本次 snapshot 补正冲突。
- `project-doc-status-regression`：预期文档清单与工作树内保留的成本模型／审计文档不一致；未删除既有成果。

**由实测推导：** 当前可以确认 generated Callable 接线与真实正式 workload 的阻断已消失，但不能宣布完整正确性门通过。上述源码门禁中既有匹配器问题，也有输入策略发生变化的断言；在逐项核对合同前，不把它们一律视为无害的“过时测试”。

**未验证／下一项实施边界：** 先闭合 Callable 输入在 generated direct 与通用数字 ID 入口之间的合同和正负向回归，再评估是否扩展实现；不继续按 connect 单 API 调参。尚未验证 compact、两参数 self 语义、完整长期会话和冻结平台。当前正式 DLL 留作独立测量基线，未来源码或产物改变后必须重新建立正确性证据，正式采样另需单次授权。

## 九十一、2026-09-20 d0c625e7 单次正式 Windows V8 speed 结果（2026-09-21 审计）

**实测（准入与执行）：** `validate:windows-v8-canonical-admission -- --binding-profile=speed` 退出 0，报告为 `.generated-checks/windows-v8-canonical-commercial/admission/1789902685096-34544.json`，artifactsValid、preSamplingVersionQualified、startupPreflightQualified 均为 true。startup receipt SHA 为 `d5b202b5259caa189760989295c6f4076169c8114ca8b3d1b0396b8e31507be9`。随后本次单次授权只执行一次 `benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed`，run 为 `windows-v8-canonical-mechanisms-20260920T111135Z-26420`，报告生成于 `2026-09-20T11:31:50.298Z`。控制器和十个正式进程全部退出 0，没有重试、补样或拼接。

**实测（消费输入）：** 五个 JsBradge 正式进程均消费第九十节同一个 release DLL／sourceFingerprint／entry.js；十个进程的 worktree 快照相同，HEAD 为 `040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34`，dirty=true，patchSha 为 `18d0c90b2fb1c9aa84fbe57a90d57428fd94903d68641375b1ff680ca0a12d8b`。双方共享 Godot 4.6.2 template-release host，SHA `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`，各进程实际 V8 版本均为 `13.6.233.17`，亲和性 `0xfff`、优先级 High。GodotJS commit 为 `b1d8b3f4d4688d216657364ddc53db0813444411`。封存文档的后续变动不改变这些采样时输入快照。

**实测（只读审计）：** 40 份 sample/raw/provenance/log 哈希、十个不同 PID、25 场景 × 20 轮 × 十进程的 5,000 个原始值与均值复核通过。canonical 报告按原 input 和 generatedAt 精确重建一致；core 工具重新验证证据并得到 `coreEvidenceValid=true`。审计没有启动 Runtime 或产生新计时值。证据根为 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260920T111135Z-26420/`：

| 文件／口径 | SHA-256 |
| --- | --- |
| canonical-mechanism-input.json 原始文件 | `aa4cfc5a174373cc6609a49f511e9c3c26ae5d9df68b31cdb5b45d421b80f336` |
| report.inputSha256：input 解析后 JSON.stringify | `59ae1a37380c02d2d253ff8a81c5d84f89b005a2b8e02b47172a577eececb74d` |
| canonical-mechanism-report.json | `a13ac5c06bdfb72f37cc74f9a7f59ac26c7eff1df6714eb880e8aa3a37774626` |
| godotjs-core-comparison.json | `d605fdd344628a3fb8ffbb99aa9d96ff82232fc979d43b22422ccc9dfcb09456` |
| orchestration-processes.json | `e824ab122205ecdb187c5c0db8698ce1b50433ccde45c22cc27434997f516d07` |
| `.generated-checks/v8-scalar-boundary-audit/windows-v8-canonical-mechanisms-20260920T111135Z-26420-audit.json` | `0199526bd7775bedba9ab9fe61e9a86d39f0b82edd4bf8ec0f22e6002657fb6c` |

**实测（完整读数）：** ratio 为五对进程的 JsBradge/GodotJS 耗时几何比，越低越好；upper 是报告的 bootstrap 上界。两列 ns 是分别读取五个进程 avgNs 后的算术均值，不是由比值反推；组合负载单位是每逻辑 round，不能与单 API 行相减估算组件成本。

| 场景 | ratio | upper | JsBradge ns | GodotJS ns |
| --- | ---: | ---: | ---: | ---: |
| object_create_free | 1.244330 | 1.251086 | 3016.719 | 2424.444 |
| object_return_first_materialization | 1.121883 | 1.147486 | 21967.466 | 19572.654 |
| object_identity_cache_hit | 1.255194 | 1.265449 | 194.243 | 154.750 |
| object_explicit_free | 1.034757 | 1.043219 | 1102.304 | 1065.254 |
| node_parent_destroy | 1.104925 | 1.111244 | 3305.903 | 2991.897 |
| method_call | 1.144053 | 1.161480 | 105.052 | 91.844 |
| property_get_set | 0.933548 | 0.950385 | 171.229 | 183.442 |
| vector3_write | 0.945773 | 0.950995 | 748.667 | 791.612 |
| builtin_vector_method | 0.015742 | 0.015839 | 11.040 | 701.287 |
| signal_callback | 1.014008 | 1.031384 | 379.752 | 374.523 |
| array_create_push_get_mutate | 0.609647 | 0.617785 | 1699.513 | 2787.285 |
| dictionary_create_set_get_mutate | 0.768458 | 0.777524 | 2771.900 | 3606.942 |
| packed_byte_array_create_index_read_write | 0.658105 | 0.670488 | 749.042 | 1137.787 |
| packed_int32_array_create_index_read_write | 0.613135 | 0.622095 | 735.749 | 1199.813 |
| packed_int64_array_create_index_read_write | 0.662912 | 0.667126 | 899.696 | 1357.132 |
| packed_float32_array_create_index_read_write | 0.628886 | 0.634264 | 745.316 | 1185.060 |
| packed_float64_array_create_index_read_write | 0.660382 | 0.674975 | 787.637 | 1192.463 |
| packed_string_array_create_index_read_write | 0.549964 | 0.554828 | 1341.926 | 2440.044 |
| packed_vector2_array_create_index_read_write | 0.632830 | 0.644719 | 2416.121 | 3816.708 |
| packed_vector3_array_create_index_read_write | 0.726463 | 0.739549 | 2835.001 | 3901.726 |
| packed_vector4_array_create_index_read_write | 0.768846 | 0.782850 | 3019.209 | 3926.765 |
| packed_color_array_create_index_read_write | 0.765811 | 0.777537 | 3231.128 | 4218.638 |
| frame_mixed | 0.813281 | 0.819954 | 515792.533 | 634222.783 |
| scene_churn | 1.327008 | 1.332001 | 1941211.750 | 1462822.250 |
| data_pipeline | 1.151984 | 1.156549 | 937183.433 | 813539.800 |

**实测（按既定门槛判定）：** property_basic_value、builtin_utility、signal_callable、variant_container、packed_array 五族及 frame_mixed 通过；object_lifecycle、receiver_method_signature 两族及 scene_churn、data_pipeline 不通过。identity 命中项仍触发报告的 catastrophic-regression 保护，longSession=null。原始 blockers 如下：

```text
scenario:object_identity_cache_hit:catastrophic-regression
family:object_lifecycle:budget-exceeded
family:receiver_method_signature:budget-exceeded
workload:scene_churn:relative-budget-exceeded
workload:data_pipeline:relative-budget-exceeded
long-session:evidence-missing
```

canonicalMechanismMatrixClosed、commercialWorkloadsClosed、windowsCanonicalPerformanceClosed、longSessionAbsoluteMemoryClosed、windowsCanonicalCommercialClosed、runtimeModificationAllowed、finalCommercialClaimAllowed、crossPlatformSynchronizationAllowed 均为 false。报告的 Runtime 修改标志不是新的用户授权。

**实测（跨轮差异的输入限制）：** 对照第七十九节 `windows-v8-canonical-mechanisms-20260917T011341Z-7536`，scene_churn 耗时比从 1.520738 变为 1.327008，signal_callback 从 1.101876 变为 1.014008，method_call 从 1.163285 变为 1.144053；但 data_pipeline 从 1.134845 变为 1.151984，identity 从 1.254128 变为 1.255194。本批 scene_churn 已在计时外创建并持有 `Callable.create(state.signalCallback)`，计时内复用 wrapper，清理时释放；它与旧 raw Function 适配路线不是相同的实现输入。contract SHA 仍为 `15360be44ce8c8ec741532a55138dab52b0169680a49b6b2cc1ae5f7746d3ecf`，但 entry.js 从 `8935c94678458e67c4e09221b57cbcacd1708588d3e9a3287c827ab15e0230ad` 变为 `7d9433aba55d9073c9becab830e54af5a9d2a6e82299d05620fac7fb7e4ef95e`。DLL、SDK 也含多项改变，双方绝对耗时均变化，不能把跨轮比值差归因于某一个修复，更不能将其改写为 raw Function 路线的实测收益。

**由实测推导：** 当前 measured speed 配置的信号回调已经进入既定持平预算，混合帧耗时约低 18.7%；普通调用仍约高 14.4%，对象命中约高 25.5%，场景周转约高 32.7%，数据管线约高 15.2%。这是一组局部能力与明确缺口，不是整体追平或商业闭合。builtin 读数仍来自既有 generated JS 本地 fast facade，不能宣传为原生绑定快 63 倍。

**未验证：** 没有从本轮汇总数字分摊 Host query、GC、内存压力或某个 wrapper 的独立成本；也没有据此得出新的 Amdahl 上限或下一项必然收益。下一步先处理第九十节明确复现的输入合同与回归缺口，再以双方源码和调用图审查对象访问／周转公共路径，不以本轮差值指导单 API 特调。未修改 main、Host／引擎协议或冻结平台；工作树既有成果保留。本次授权已经消耗，任何下一次正式 run 仍须新的单次明确授权。

## 九十二、2026-09-21 通用数字 ID Callable 输入合同修复与真实 DLL 非计时验收

**实测（源码调用图与确定性根因）：** 通用数字 ID 入口 `v8_typed_method_call` 先用 `v8_value_to_typed_descriptor` 快照参数，再由 `resolve_v8_typed_call_objects` 把 `descriptor.value` 复制进有界 `JsBradgeTypedCallFrame`；生成 direct 入口则直接消费 `native_variant_view`。原生 Variant wrapper 在 descriptor 分支中只安装了已校验的 `native_variant_view`，没有填充普通 `descriptor.value`，所以 numeric-ID frame 中该槽位仍是 NIL；`jsbradge_invoke_native_method_frame` 随后按 `frame.data()[index]` 做 `compact_from_typed_value`，合法的 `Variant::CALLABLE` 因此确定性地变成 `JSB_TYPE_MISMATCH`。这不是 Host、Object.connect 或 GC 的猜测，而是同一参数从生成 direct 路线与 generic frame 路线的源码接线差异。

**实测（TDD 先红后绿与最小修复）：** 新增 `tests/v8-native-callable-generic-entry-regression.cjs`；旧代码先因缺少 native view→普通 Variant snapshot 断言而失败。当前只在 `v8_value_to_typed_descriptor` 的 native-wrapper 分支增加 view 指针／Variant 类型一致性校验，并用 `JsBradgeTypedValueCodec::encode_variant(*native_variant_view.input)` 填充 `descriptor.value`；保留原有 view、inout、native-plan admission、receiver、epoch/generation 和调用后生命周期校验。未改 Host ABI、引擎、GC、identity map 或 numeric kernel。该回归与 `v8-native-callable-method-regression`、`npm run check`、`git diff --check` 已通过。

**实测（当前 Windows V8 speed 产物）：** release `75dca5c84022b0793db428ed6824af913966ee0dd19da2c9f64c852a228ab75f`，69,744,640 bytes；test-probes `d4ddae8d7b2b04a03843b20b2accc8cc4595fd7bc7221b1e8c0fb4274eb92f53`，70,189,056 bytes；两者 sourceFingerprint 为 `57febcfab9293fc4a2211b657813013f7d781e1eb4a65889e50e1a66c9ff898c`。这些是源码改变后的新候选，尚未取得新的正式计时授权，上一轮 `d0c625e7…` 的性能成绩不继承。

**实测（真实 DLL、非计时 Callable 诊断）：** `node tests/run-v8-native-callable-method-diagnostic.cjs --binding-profile=speed` 退出码 0，`timingCollected=false`；证据 `.generated-checks/v8-native-callable-method-diagnostic/15424-1789951636480/evidence.json`，SHA `5A90CE971164D6534C7F64F3526C77FCF9DDBCDF67DF77D291FD9EEB63F92361`。direct 与 generic 两条入口均为 `connectResult=0`、`connected=true`、各完成一次 Callable 调用；关键的 `genericCallError=null`、`genericCalls=1`、`genericConnected=true`；64 次连接／detach/free 与容器路由也无错误。该诊断不计时，不能推出 ns 或 benchmark 比值。

**实测（对象 Host／Ref/GC 交叉回归）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 退出码 0；证据 `.generated-checks/engine-object-host-arena/speed/latest.json`，SHA `9EDF104B24265644AF7277D6373F10915BB7BF894B27AE72832A2DFFCF8094DF`。报告 `validationStatus=passed`、`failures=[]`；Callable factory boundary `ok=true`、8 checks，native kernel self-test `ok=true`（25 个输入 kind、41 个返回 kind），最终 `engineObjectHostLiveBindingCount=0`、pending GC release 为 0。该证据证明修复没有破坏既有所有权／回收合同，不是性能证据。

**由实测推导：** 本次删除的是 generic numeric-ID 路径中“native view 已有但 frame 普通值为空”的一个确定性数据复制缺口；没有删除 Host 调用、receiver proof、Callable wrapper、Node 状态查询或回收步骤。它只使两条入口的输入合同一致，不能宣称追平 GodotJS，也不能把 512-byte 左右的 release 产物差额换算成耗时收益。

**未验证／下一步：** 当前正式性能仍是第九十一节的 `windows-v8-canonical-mechanisms-20260920T111135Z-26420`；本轮没有启动、重跑或补样 benchmark。上述 Callable／native-slot／ptrcall-view／文档静态门禁已按当前源码合同通过；完整 Windows development-stage、长期会话和性能准入尚未用这份新候选重新闭合。若要量化新 DLL 对 `method_call`、`scene_churn` 或其它场景的影响，必须另行取得一次明确的 Windows V8 speed 正式测试授权。冻结平台、main、Host／引擎协议和脏工作树均未触碰。

## 九十三、2026-09-21 `75dca5c8` 单次正式 Windows V8 speed 结果

**实测（准入与执行）：** 本次先执行 `validate:windows-v8-canonical-admission -- --binding-profile=speed`，退出码 0；admission 文件为 `.generated-checks/windows-v8-canonical-commercial/admission/1789954126157-24740.json`，startup receipt 为 `.generated-checks/windows-v8-canonical-commercial/startup-preflight/check-W8UQ3Y/receipt.json`，SHA `72929dee4db142893dd1be3356dad32b9182799e4874941a2cac1865503723a`。随后在本次单次授权内只执行一次 `benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed`，run 为 `windows-v8-canonical-mechanisms-20260921T012854Z-30496`，证据根为 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260921T012854Z-30496/`。控制器、五对／十个正式进程和所有 raw sample 均退出 0；25 场景、20 轮、每轮 5,000 个原始值完整。没有重试、补样或拼接旧成绩。

**实测（消费输入与完整性）：** 双方使用同一 Godot 4.6.2 template-release 宿主，SHA `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f`；五对进程的 V8 均为 `13.6.233.17`，GodotJS 参照 commit 为 `b1d8b3f4d4688d216657364ddc53db0813444411`。JsBradge 正式进程实际消费 speed release `75dca5c84022b0793db428ed6824af913966ee0dd19da2c9f64c852a228ab75f`（69,744,640 bytes），sourceFingerprint 为 `57febcfab9293fc4a2211b657813013f7d781e1eb4a65889e50e1a66c9ff898c`，binding profile 为 `speed`、lifetime backend 为 `engine-object-host-v1`。五个进程的调度 provenance 均确认亲和性 `0xfff`、优先级 High、同机同版本、单正式进程 lineage 和 common host 均有效。

证据文件哈希如下；这些是本次 run 的原始文件哈希，不由比值反推：

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `canonical-mechanism-input.json` | 73,347 | `e2eaf88425c7cfc22a26c08d2c11308fbd41b94b36426d4f89fbd0334d416477` |
| `canonical-mechanism-report.json` | 96,761 | `bf13bc0794feea9316010103d626342e70453d60f5770ec935f8b97ce97888ed` |
| `godotjs-core-comparison.json` | 1,559,480 | `09dd2691dade8d840f2b7629bd7bcf4c78d3f8b26de474bf6dc3f3d3356d6e9f` |
| godotjs-core-comparison.md | 45,402 | `d611318d67c6680bbf3dae9482f3df2ab1343a80697046dc23acef093d3e21c3` |
| `orchestration-processes.json` | 517,727 | `861b89a376e94912bc5ee81cfb2f94af0c09510883262a5ef0147d52b487bcc4` |

**实测（GodotJS core 对照）：** `godotjs-core-comparison.json` 的 `coreEvidenceValid=true`、`coreComparisonClosed=true`，22/22 场景可比；15 项没有观察到 JsBradge 更慢，7 项观察到 JsBradge 更慢，因此 `coreComparisonNoSlowerObserved=false`。这说明本轮证据闭合且可比较，但不是“整体不慢”的通过结果。

**实测（逐场景读数）：** 下表的 ratio 是每对进程 JsBradge/GodotJS 耗时几何比，越低越好；upper 是报告的 bootstrap 上界；两列 ns 是直接读取五个进程 `avgNs` 后的算术均值，组合负载单位为每逻辑 round，不能拿来相减推导某个接口成本。

| 场景 | ratio | upper | JsBradge ns | GodotJS ns |
| --- | ---: | ---: | ---: | ---: |
| object_create_free | 1.243118 | 1.286037 | 3157.526 | 2540.139 |
| object_return_first_materialization | 1.113549 | 1.185376 | 23049.258 | 20708.460 |
| object_identity_cache_hit | 1.275842 | 1.334719 | 204.412 | 160.373 |
| object_explicit_free | 1.029003 | 1.070571 | 1156.339 | 1125.038 |
| node_parent_destroy | 1.094231 | 1.143478 | 3467.364 | 3173.416 |
| method_call | 1.162545 | 1.220920 | 112.408 | 96.829 |
| property_get_set | 0.929683 | 0.970499 | 179.201 | 193.085 |
| vector3_write | 0.921720 | 0.954606 | 773.835 | 840.671 |
| builtin_vector_method | 0.015292 | 0.015992 | 11.362 | 743.977 |
| signal_callback | 1.070824 | 1.126774 | 418.061 | 391.305 |
| array_create_push_get_mutate | 0.597454 | 0.621483 | 1738.396 | 2914.956 |
| dictionary_create_set_get_mutate | 0.759030 | 0.796766 | 2873.311 | 3790.359 |
| packed_byte_array_create_index_read_write | 0.639762 | 0.670706 | 773.020 | 1209.972 |
| packed_int32_array_create_index_read_write | 0.635483 | 0.681254 | 807.551 | 1270.013 |
| packed_int64_array_create_index_read_write | 0.641853 | 0.668576 | 926.100 | 1444.007 |
| packed_float32_array_create_index_read_write | 0.619911 | 0.656208 | 794.267 | 1282.646 |
| packed_float64_array_create_index_read_write | 0.659068 | 0.678443 | 834.037 | 1266.615 |
| packed_string_array_create_index_read_write | 0.540591 | 0.558518 | 1400.088 | 2592.423 |
| packed_vector2_array_create_index_read_write | 0.627000 | 0.655764 | 2562.554 | 4089.625 |
| packed_vector3_array_create_index_read_write | 0.723020 | 0.765621 | 3043.255 | 4210.848 |
| packed_vector4_array_create_index_read_write | 0.767237 | 0.808394 | 3183.526 | 4154.236 |
| packed_color_array_create_index_read_write | 0.757327 | 0.799350 | 3406.961 | 4503.971 |
| frame_mixed | 0.804833 | 0.839311 | 539905.383 | 671787.100 |
| scene_churn | 1.315921 | 1.365884 | 2025505.250 | 1541360.500 |
| data_pipeline | 1.143829 | 1.193382 | 994476.367 | 870525.767 |

**实测（族与商业负载门槛）：** `property_basic_value`（0.925693）、`builtin_utility`（0.015292）、`signal_callable`（1.070824）、`variant_container`（0.673413）和 `packed_array`（0.627861）五族通过；`object_lifecycle`（1.147384）和 `receiver_method_signature`（1.162545）不通过。商业负载中 `frame_mixed=0.804833`（相对和绝对均通过），`scene_churn=1.315921`（相对失败、绝对预算通过），`data_pipeline=1.143829`（相对失败、绝对预算通过）。报告 blockers 为：

```text
scenario:object_identity_cache_hit:catastrophic-regression
family:object_lifecycle:budget-exceeded
family:receiver_method_signature:budget-exceeded
workload:scene_churn:relative-budget-exceeded
workload:data_pipeline:relative-budget-exceeded
long-session:evidence-missing
```

`canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`runtimeModificationAllowed`、`finalCommercialClaimAllowed`、`crossPlatformSynchronizationAllowed` 均为 `false`。

**由源码核验推导（本次修复与本轮成绩的边界）：** 正式 workload 的 `tools/windows-v8-canonical-commercial/workload-runtime-source.cjs` 在 `connect`、`addChild`、`getParent`、容器和 `GraphEdit.connections` 等位置生成 direct API 调用；场景周转的 connect 位于第 202 行附近，data pipeline 的 typed property 往返位于第 284–293 行附近，没有调用通用 numeric-ID `v8_typed_method_call`。因此第九十二节修复的“native Variant view 没有复制到 generic frame 的普通 Variant snapshot”在本轮主要提供兼容性正确性，不是本轮计时路径的直接删除步骤；本轮任何比值变化都不能归因于这一个修复。这个判断来自 workload 源码与 generated 输入核验，不是从汇总数字猜测。

**实测（与上一轮的可比边界）：** 相对第九十一节 `d0c625e7…` 的独立 run，当前直接读数为 `method_call 1.144053→1.162545`、`object_identity_cache_hit 1.255194→1.275842`、`scene_churn 1.327008→1.315921`、`data_pipeline 1.151984→1.143829`、`signal_callback 1.014008→1.070824`、`frame_mixed 0.813281→0.804833`。两轮的 DLL、worktree 输入和运行时环境不是同一快照；这些是两轮读数的事实，不足以证明任何单个修改造成改善或退化，不能用来分摊 Host query、GC、wrapper 或调度成本。

**结论与下一步：** 本次已完成“新 DLL 不能继承旧成绩”的验证闭环，正式结果仍未追平 GodotJS，也未达到商业发布门槛。下一项工作不是再做单接口特调，而是沿源码调用图分别审查 `object_identity_cache_hit`／Node 周转、`method_call` receiver 路由和 `data_pipeline` 容器／typed-property 公共路径，逐步找出与 GodotJS 的确定性步骤差异；只有形成新的源码级证据后，才考虑下一次单次 benchmark 授权。此次未修改 main、Host／引擎协议或冻结平台，脏工作树成果保留；本次正式授权已消耗。

### 93.3、speed-only fused Host 实现后的构建与非计时验收边界

**实测（设计落地与 ABI 构建）：** 按 93.2 的设计，新增入口作为现有 `call_raw_ptrcall` 后的可选 ABI 字段；旧字段顺序保持不变。Runtime 只在 `JSBRADGE_NATIVE_CALL_SPEED` 下编译 fused 上下文，Host 同一函数内执行原始 ptrcall 后查询同一 Object Host 的 authoritative binding state；target 不跨调用保存，进入 ptrcall 前标记 TLS context consumed，嵌套调用回退旧路径。compact 路径没有接入该 speed-only 分支。`tests/v8-fused-post-call-host-regression.cjs` 先红后绿，当前退出码 0；`npm run check` 与 `git diff --check` 通过。

**实测（93.3 阶段构建输入快照）：** 新 ABI 的 Typed Host SHA-256 为 `77a62e8cc87cc34925c761be88cbc4b37aa1b60d3a6f635aa67daefe96e40994`，Object Host ABI SHA-256 为 `57005b0c86d06648f2ee9a4089fcbe7cce76b7249ef494b9f31ff3c3712e1ee1`。当时 legacy template-release Host artifact SHA-256 为 `a943ef2a55a3d817da4df8f03fecbb9a9bfdd3f4b6bb36d5680a54c24a07f675`，输入指纹为 `354a7e53de49f308a78da7170f1bdde2cbd4de74851171551644b5d24dcd2583`。editor Host artifact SHA-256 为 `fa58ec59cd0982cb3693a7becc8b3afd5d254fec167abb1c2f16259fe55d092b`，输入指纹为 `69f4be441311c17abb72f9f35e2bb40aa489597a0e32041d57a5fab47eca1c14`；template-release staged Host artifact SHA-256 为 `ba812685d73bd9d82f6b5d42b950012795fe96594a38b1228a5b28b4eb642b7e`，输入指纹为 `5545b5d651dc9a0a12e8c8954752ea7df3467c2e89e433eb92d79091fd7e1669`。speed release Runtime 为 `b31bf46de1cade1c0894781a3f2c8719bf76c6c39882c2c2fae813103a8eff43`（70,003,712 bytes），speed test-probes 为 `1bea73ee549505e07c3638c8eb978422ee8e436010fc1118ab566f44a01ecab6`（70,445,056 bytes）；两者 sourceFingerprint 均为 `197accb4295ed1765faf4a6140c2615ec5233ed5d0aa1dea2c53402fe3984084`。93.4 正式 run 使用重建后的 shared-V8 Host `fc365b61…`。

**实测（固定 compact 产物同步）：** 当前 `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll` SHA-256 为 `153fbf414bf545d9072bd2e7e5ada49538228515e61c05a228370d17486ac709`；当前 `.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/jsbradge_runtime.dll` SHA-256 为 `52f923c672bd9772fc373cdd8e989cb23e182e98cec852ee6740453d3ad7405b`。这两个固定 provenance 只用于文档状态门禁；本节的 fused 候选仍只编译在 speed profile。

**实测（非计时正确性）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 退出码 0，使用上述新 editor Host、speed release 与 speed test-probes；报告 `validationStatus=passed`、`failures=[]`，`callableFactoryBoundary.ok=true`（8 checks），native kernel self-test `ok=true`（25 input kinds、41 return kinds），关闭后 Host live binding、pending GC release 和 pending native destroy 均归零。该验证覆盖 Node attached/detached、identity、Ref/GC、session/ABA、native free 与 teardown，不测时。

**实测（隔离 Ref/GC）：** 运行 `node tests/run-v8-ref-gc-publication-diagnostic.cjs --candidate --binding-profile=speed` 退出码 0；证据根为 `.generated-checks/v8-ref-gc-publication-runs/1789963230543-7908/`，summary SHA-256 为 `38110d81efdb550a1d92af55fe9b066eeff631b01375d77f03b0daa72dd83202`，`boundaryUnchanged=true`、`formalBenchmark=false`。speed test-probes 的 JS 保留与仅 Engine Ref 两组均观察到 `retention-and-reclamation-observed-with-major-gc`；release 两组均为 `checks-passed-gc-window-not-independently-counted`，因为 release 不含 GC 计数探针。四个子进程均正常退出、未触发 1 GiB 内存阈值；该结果证明当前 candidate 的 wrapper 保活／回收诊断没有语义失败，不是性能证据。

**由实测推导：** 新 fused 入口已经通过编译、ABI 对齐、静态回归、arena/生命周期和隔离 Ref/GC 证据，删除范围仍限于重复的 Runtime→Object Host 独立边界；没有删除 Node authoritative observation、identity map、ABA/generation、weak/strong root 或 free/close 队列。Host wrapper 的第一次 freshness 检查通过；旧的 preset-source baseline 断言在 direct Host build 后拒绝旧 `jsb_project_preset.gen.cpp` 哈希，这被保留为工具输入基线问题，不能标记为完整 wrapper freshness 已闭合。

**未验证：** 本节没有启动新的正式 benchmark；93.3 的构建与非计时结果不能继承、替代或修改 93 节 `windows-v8-canonical-mechanisms-20260921T012854Z-30496` 的性能读数。因而 fused 删除段的独占 ns、Amdahl 收益、包体/加载内存变化和对 GodotJS 的追平幅度仍未验证；下一步若要回答这些问题，必须在所有新 DLL/Host provenance 对齐后另行取得一次单次 Windows V8 speed benchmark 授权。main、冻结平台和既有脏工作树未触碰。

### 93.1、源码调用图审查：已证明的差异与尚未拆分的成本

**实测／源码核验（`scene_churn` 的额外状态路径）：** 正式 workload 在 `tools/windows-v8-canonical-commercial/workload-runtime-source.cjs:184-215` 对每个新 Node 执行 `addChild`、`getParent`、`connect`、`removeChild` 和 `free`。其中 `addChild`、`removeChild` 的生成 direct method 都带有一个 Node 对象参数。V8 speed 的通用多对象收尾在 `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp:4186-4275` 对 receiver 只做 callback-local record/generation 校验，但对每个对象参数调用 `refresh_js_owned_node_state`；该函数随后在 `native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp:1949-2009` 调用 Object Host `query_binding_state`，并在附着位变化时再做 Node 状态投影。GodotJS 的同一 callback `ObjectReflectBindingUtil::_godot_object_method`（`.tools/godotjs-source/bridge/jsb_object_bindings.cpp:344-431`）只做 `js_to_gd_obj`、参数 Variant 转换和 `MethodBind::call`，源码中没有对应的调用后 `query_binding_state`／Node 投影步骤。故“JsBradge 在对象参数方法后多了一条 Host 状态收敛路径”是源码确定事实；`scene_churn` 的 1.315921 几何比中究竟有多少 ns 来自这条路径，本轮没有 per-step 计时，仍未验证，不能把整个差额都归因于它。

**实测／源码核验（`method_call` 不是同一条问题）：** 正式 `method_call` 使用生成命名 API `getChildCount()`，不是通用 numeric-ID `v8_typed_method_call`。它进入 `v8_direct_typed_zero_arg_scalar_method_call`（`v8_typed_bindings.cpp:7505-7606`）：快照 callback slot、校验 receiver record/class、取得 invocation lease、调用生成的 `jsb_typed_direct_zero_arg_int_call_Node_get_child_count`（`godot_typed_bindings_shard_000.cpp:10487-10529`），经一次静态缓存的 Host method descriptor、客户端 ABI 函数指针和 Host `MethodBind::ptrcall`（`jsbradge_engine_typed_host_client.cpp:252-261`、`engine_typed_host.cpp:348-358`），最后做 lease/generation 校验。该零参数收尾明确跳过 `query_binding_state`，只保留 ABA/生命周期校验。GodotJS 则由 `.tools/godotjs-source/bridge/jsb_object_bindings.cpp:344-431` 取得 callback `MethodBind*`，执行 `check_internal_state`、`js_to_gd_obj`、Variant 参数数组和 `MethodBind::call`。因此 `method_call=1.162545` 的确定性差异是“JsBradge 的安全路由＋独立 Typed Host ptrcall 边界”对比“GodotJS 的直接 MethodBind callback”；两边的 Variant 转换成本方向相反，单凭总 ns 不能声称哪一项占比多少。

**实测／源码核验（`object_identity_cache_hit` 的 identity 路径）：** `Node.getChild(0)` 的返回对象在 JsBradge 进入 `materialize_v8_engine_object`（`v8_typed_bindings.cpp:4736-4761`），先查 Runtime external pointer identity map；`lookup_engine_identity_record`（`v8_typed_object_arena.cpp:4181-4237`）包含 owner-thread/session 检查、`engine_identity_mutex`、哈希查找和 runtime/generation/active/native-destroyed/Host-binding 等一致性验证，命中后再返回已绑定的 V8 wrapper。GodotJS 的 `TypeConvert::gd_obj_to_js`（`jsb_type_convert.cpp:419-459`）先用 `Environment::try_get_object` 复用对象，绑定时由 `Environment::bind_pointer` 写入直接 internal fields 和 `ObjectDB` handle（`jsb_environment.cpp:812-872`）。这证明两者都维护 identity，但数据结构和校验步骤不同；JsBradge 的 map/weak-record 设计是既定的 `===` 正确性约束，不应为了跑分删除。正式 1.275842 的具体差额仍未拆成“锁、校验、V8 wrapper 读取”三项，不能继续猜测。

**实测／源码核验（`data_pipeline` 的真实计时体）：** `runCommercialDataPipeline`（`workload-runtime-source.cjs:258-332`）在计时内包含 Array/Dictionary/PackedArray 读写和 `GraphEdit.connections` setter/getter；GraphEdit 创建、Node/free 和容器 cleanup 在计时外。JsBradge 的 GraphEdit setter 首先把 native Variant wrapper 解码为 `Array`，再构造 `TypedArray<Dictionary>`，通过 `jsbradge_call_engine_typed_raw_ptrcall` 调 `GraphEdit::set_connections`（`godot_typed_bindings_shard_000.cpp:81337-81387`）；getter 经过 `get_connection_list` Host ptrcall，封装成 Variant，再由 `make_v8_native_variant_value` 分配／登记新的 native Variant wrapper（`...shard_000.cpp:81295-81335`、`v8_typed_bindings.cpp:755-790`），脚本随后显式 `typed.dispose()`。GodotJS 的 property getter/setter（`jsb_object_bindings.cpp:438-531`）通过 `MethodBind::call` 和 `TypeConvert::gd_var_to_js`／`js_to_gd_var` 处理同一属性，primitive wrapper 使用 Environment 的 Variant allocator。由此只能确定两套公共步骤不同，且 JsBradge 此处每次 getter 有 wrapper arena 分配／生命周期登记、每次 setter 有 typed-array 解包；具体哪一项主导 1.143829 仍未验证。Array/PackedArray 独立场景已实测领先，不能把组合 `data_pipeline` 差额倒推成普通容器方法成本。

**结论（由上述源码核验推导）：** 当前已找到一个对 `scene_churn` 直接成立的确定性额外步骤（对象参数调用后的 Host 状态查询），以及三条可复现的路线差异（`method_call` 的 Typed Host ptrcall 边界、identity map 的安全校验、`data_pipeline` 的 typed-property Variant wrapper 往返）。这解释了“为什么与 GodotJS 不同”，但尚未产生任何新的 Runtime 修改授权；也没有证据支持删除 Object Host、identity map、lease/ABA 或生命周期收敛协议。下一步若继续研发，应先以这三条调用图为设计约束，做离线代码级成本核算／可选 fast shape 设计，再单独请求测试；不能用本次总分或旧 benchmark 反推出某个组件的收益。

### 93.2、源码审查后的安全结论与下一候选：speed-only fused Host（设计先行）

**实测（调用时序）：** `V8Runtime::drain_pending_jobs()` 在进入和离开 `evaluate/call_function` 时调用 `refresh_js_owned_node_states_at_safepoint()`；该函数在 owner thread 遍历 `js_owned_node_head`，对每个仍列出的 JS-owned Node 调 `query_and_apply_js_owned_node_state()`。正式 benchmark 的 `runScenarioMeasurementRound()` 在同一个 JS 执行内循环场景，计时区间只包住 `scenario.run()`；没有证据表明 safepoint 全表扫描落入每个 iteration 的计时。因此“把 post-call query 移到 safepoint 就能直接删除热路径成本”不是当前源码事实。

**实测（Godot Node 语义）：** `Node::add_child`、`remove_child` 和 `reparent` 都是 `void` 方法，内部先检查 self/parent/cycle/blocked 等条件，再可能发通知并触发重入；失败时不返回成功值。故不能由方法名或 `ptrcall` 返回成功盲写 `node_attached=true/false`。同时 `set_js_owned_node_attached_on_owner_thread()` 会切换 wrapper 的 weak/strong Global；在 attach 成功但尚未投影时跳过该切换会让挂树 Node 仍可被 GC 释放，在 remove 失败时盲写 false 又会过早释放 root。这两个反例否决了“生成后置布尔值”和“只在 safepoint 扫描 dirty 节点”的直接实现。

**设计（未实现，先固定合同）：** Windows V8 `speed` 增加可选的 fused Host entry；`compact` 完全不编译／不链接该入口。生成方法仍按同一签名源和现有 callback/epoch/generation admission；当一次 owner-thread ptrcall 的对象参数与 receiver 属于同一 Object Host session 时，Runtime 构造有界的 post-call target 列表，把 `engine_object_ptr + expected binding record + state output` 一次交给 Engine Typed Host。Host 在同一函数内先执行原 `MethodBind::ptrcall`，再逐个调用同一 authoritative `query_binding_state` 写回 state；Runtime 随后只做 token/generation/`native_destroyed` 复核和已有 state projection，不再从 Runtime DLL 发起独立的 Object Host query。没有 target、跨 session、旧 Host capability 或任何 query/ABI 失败时，回退当前 portable 路径；不改变 JS 可见错误、默认参数、返回物化或 orphan Node GC。

**删除的完整步骤（设计目标，不是实测收益）：** 只删除“同一次对象参数方法完成后的 Runtime→Object Host 独立边界”及其重复的 Host/session 入口；不删除 `MethodBind::ptrcall`、Node 的真实 `get_parent/is_inside_tree` 观察、callback slot、receiver/Object generation/ABA、identity map、weak/strong root、native-free 队列或 owner-thread 关闭协议。这个减法适用于所有满足“同一 session、对象参数 target 可枚举、Host 提供 fused capability”的生成方法，不按 `scene_churn` 名单或单 API 跑分选择。

**线程／ABA／回收证明要求：** target record 页面在 entered isolate 关闭前保持地址有效；Host 在 ptrcall 返回后查询前必须通过 target 的 native-destroyed/alive 闭包，禁止对已收到 native-free 通知的 raw object 解引用。Runtime 仍以原 token 的 arena、runtime epoch、generation、registry、active 和 acquire-load `native_destroyed` 作为提交门；Host state 只在 expected binding 仍匹配时接受。query 失败、session 不同、重入导致 plan/record 变化，均不提交 projection 并走现有错误/portable fallback；不得用一次 fused success 推进 generation、删除 record 或绕过 GC/Ref 队列。fused entry 不跨线程保存指针、不新增 listener/observer、不建立第四种 identity cache。

**五维成本模型（未验证）：**

- 性能：可删段是一次独立 Host 函数指针调用及其边界内重复 session 校验；Node 状态读取本体仍存在。`method_call` 的零对象参数路径当前已经跳过 Node query，不能把 fused 设计套到它并宣称必然提速；`scene_churn` 的 `addChild/removeChild` 是首个通用对象参数候选。真实独占份额 `f`、删除比例 `r` 和 fused 分支/代码布局成本 `h` 未测，Amdahl 只能写为 `S=1/(1-f×r+h)`，不从 1.315921 或 1.162545 反推数值。
- 包体／内存：speed 只增加 ABI 函数指针、固定上限 target/state 栈数组和共享 helper；不生成逐 API 生命周期代码，不新增常驻 map。必须分别记录 speed/compact DLL、宿主模块、栈峰值、构建时间和加载内存；PC 无硬包体上限不等于零成本。
- 平台矩阵：当前只在 Windows V8、Godot 4.6.2 同构建 Host 上成立。Android V8 需另做 ABI/owner 合同验证；微信／抖音 WASM 没有此 native Host 入口，不携带该胶水；冻结平台不构建、不同步、不验收。
- 维护：每个 Godot minor/patch 需固定 Host ABI fingerprint、MethodBind hash/descriptor 和 fused state 语义；portable fallback 必须长期保留。新增的非计时门包括 query-before/after-native-free、跨 session、重入、失败 void mutator、GC/Ref、teardown 和 compact 排除证明。
- 正确性：fused 只是把同一 authoritative observation 放到 Host 内完成，不能把“方法调用返回 true”当作 Node attach 成功；不使用后置布尔预测、不延后全部 lifecycle query、不取消孤儿 Node 回收。

**参照实现补齐后的产品价值（由架构推导）：** 如果 GodotJS 也把其 callback 与状态观察融合，JsBradge 不获得不可复制的绑定算法壁垒；仍保留 TS/JS 完整 API 生成、可选 compact/speed 交付、热重载与 rollback、生命周期/ABA/GC 诊断和可审计构建证据。该设计当前是下一候选的安全合同，不是性能承诺；本节完成后才进入 Runtime 变更，正式 benchmark 仍需新的单次明确授权。

### 93.4、`b31bf46d` fused Host 首次正式 speed 结果：候选未达目标

**实测（准入与执行）：** 先修正了 shared-V8 module 的 stale generated-input manifest，再重建 canonical shared-V8 common Host；准入报告 `.generated-checks/windows-v8-canonical-commercial/admission/1789965685602-32068.json` 退出码 0，`artifactsValid=true`、`preSamplingVersionQualified=true`、`startupPreflightQualified=true`，startup receipt 为 `.generated-checks/windows-v8-canonical-commercial/startup-preflight/check-a6aYqC/receipt.json`，SHA-256 `fd481915041a3f87563b6d5f44b205f08e8b2e86eaf68e2dcbb7fdb5540111f0`。随后本次单次授权只执行一次正式 benchmark，run 为 `windows-v8-canonical-mechanisms-20260921T044133Z-23772`，10/10 正式 sample、25 场景、每场景 20 轮 × 5,000 原始值完整，退出码 0，无重试、补样或拼接。

**实测（本轮封存输入）：** canonical input SHA-256 `02aeaa5f8060a9be2362d88d4046e749c2f42ac6f0bf8ef9588f7d50175ca4b9`；canonical report SHA-256 `0424b32550f19415b76a34e998d93629c390fce284d0b25e2966ef9106c84297`；GodotJS core comparison SHA-256 `2253a8fa7d0ab00479e715cc1fbf775565f384bcb3876d78814802d2b7ac4b1f`；orchestration SHA-256 `13f39844d53982f3c61be4aa0630f5f2f00c5692a627de77af64af725c10184`。双方共享 V8 `13.6.233.17`、GodotJS commit `b1d8b3f4d4688d216657364ddc53db0813444411`、亲和性 `0xfff`、优先级 High；current common Host SHA-256 为 `fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`，Host provenance SHA-256 为 `3be7c432e587a10254f3574e1b2f5ac6e1969bf40b41688da6e7783edcceab3e`，输入指纹 `2e527a20297425bd172c7b21ef10cc9c5af830c5319a59e5840ded0c6d99d868`；Typed Host ABI `77a62e8cc87cc34925c761be88cbc4b37aa1b60d3a6f635aa67daefe96e40994`，Object Host ABI `57005b0c86d06648f2ee9a4089fcbe7cce76b7249ef494b9f31ff3c3712e1ee1`。

**实测（关键场景，ns 为五个正式进程 `avgNs` 的算术均值，ratio 为报告的几何比）：**

| 场景 | ratio | upper | JsBradge ns | GodotJS ns | 门槛 |
| --- | ---: | ---: | ---: | ---: | --- |
| object_create_free | 1.454042 | 1.474193 | 3,619.093 | 2,488.626 | 失败 |
| object_return_first_materialization | 1.109753 | 1.126571 | 22,426.682 | 20,200.028 | 通过 |
| object_identity_cache_hit | 1.490643 | 1.516806 | 231.560 | 155.326 | 失败 |
| object_explicit_free | 1.196948 | 1.238610 | 1,235.295 | 1,030.858 | 失败 |
| node_parent_destroy | 1.241004 | 1.262663 | 3,811.611 | 3,070.207 | 失败 |
| method_call | 1.146198 | 1.164685 | 109.557 | 95.599 | 失败 |
| signal_callback | 1.040859 | 1.068395 | 406.972 | 391.064 | 通过 |
| frame_mixed | 0.818976 | 0.835698 | 537,324.800 | 655,966.467 | 通过 |
| scene_churn | 1.546868 | 1.565247 | 2,338,572.000 | 1,511,523.750 | 失败 |
| data_pipeline | 1.236778 | 1.258862 | 1,044,226.300 | 844,074.133 | 失败 |

**实测（门槛）：** core evidence 有效且 22/22 场景可比，`coreComparisonNoSlowerObserved=false`。通过的族为 property/basic value、builtin utility、signal callable、Variant container、PackedArray 和 `frame_mixed`；失败项为 `object_create_free`、`object_identity_cache_hit`、object lifecycle 族、receiver method 族、`scene_churn` 和 `data_pipeline`。报告 blockers 为：

```text
scenario:object_create_free:catastrophic-regression
scenario:object_identity_cache_hit:catastrophic-regression
family:object_lifecycle:budget-exceeded
family:receiver_method_signature:budget-exceeded
workload:scene_churn:relative-budget-exceeded
workload:data_pipeline:relative-budget-exceeded
long-session:evidence-missing
```

**实测（与上一正式 run 的直接读数）：** `object_create_free` 从 `1.243118` 变为 `1.454042`，`object_identity_cache_hit` 从 `1.275842` 变为 `1.490643`，`scene_churn` 从 `1.315921` 变为 `1.546868`，`data_pipeline` 从 `1.143829` 变为 `1.236778`；`method_call` 从 `1.162545` 变为 `1.146198`，`signal_callback` 从 `1.070824` 变为 `1.040859`。这些是两轮事实，不是因果归因。

**实测（跨轮输入差异）：** 上一轮使用 Host `b5175a047c580b41110fa85ce2c996cec49fedfb2d3f19460285e250b8ca3a2f` 与 Runtime `75dca5c84022b0793db428ed6824af913966ee0dd19da2c9f64c852a228ab75f`；本轮使用新 shared-V8 Host `fc365b61…` 与 Runtime `b31bf46d…`。本轮 JsBradge 正式进程计时前物理可用内存约 7.60–8.84 GiB、committed 约 45.71–46.12 GiB；上一轮约 11.34–12.61 GiB、committed 约 37.14–38.82 GiB。因 Host、Runtime 六个源码文件和系统资源均变化，不能把回归全部归因于 fused Host；当前只可确定“这组新产物在这次完整同 run 对 GodotJS 的结果未达目标”。

**由源码核验推导：** 本轮 Runtime 与上一轮只有六个源码文件变更：`v8_typed_bindings.cpp`、`v8_typed_object_arena.cpp/.h`、`jsbradge_engine_typed_host_abi.h`、`jsbradge_engine_typed_host_client.cpp/.h`；这与 fused candidate 的实现范围一致。当前融合入口在 `ptrcall` 后仍逐 target 执行 alive callback、Object Host `query_binding_state`、状态复制和 Runtime token/generation 提交；因此“独立 Host 边界已删除”不等于“Node 状态查询本体已删除”。但具体回归来自 fused 分支、Host 代码布局、内存压力或它们组合，现有正式证据不能唯一拆分。

**结论：** fused Host 候选当前不能宣布性能成功；它没有追平 GodotJS，且对象生命周期与两个商业负载明显未过门槛。下一步不是继续盲改或再跑 benchmark，而是对 `call_raw_ptrcall_with_binding_state`、target preparation、`apply_js_owned_node_state_after_fused_query` 做离线机器码／调用计数核对，并把 Host 变化与资源环境作为独立变量记录。当前正式授权已消耗；在完成这次确定性审查前，不再启动新的正式 benchmark。

### 93.5、2026-09-21 scalar admission 与 unfused raw-ptrcall 的非计时收口

**实测（源码实现）：** Windows V8 zero-argument scalar callback 已集中到 `snapshot_v8_direct_scalar_call_admission`；在同一 callback proof 后使用 `acquire_invocation_lease_after_callback_validation`，只跳过重复的 pre-CAS ownership/epoch/active 检查，保留 lease CAS、post-CAS ABA/native-destroyed/finalization 检查、失败释放、RAII 析构和 `invocation_lease.valid`。generic method callback 仍使用完整 lease 路径。

**实测（生成路由）：** native 生成物共 3,244 个 zero-arg scalar thunk，其中 44 个默认参数 raw thunk（包括 `Node.get_child_count`）改用 `jsbradge_call_engine_typed_raw_ptrcall_unfused`。该入口仍调用同一 Host `call_raw_ptrcall` 并记账，但不读取 TLS fused context；其它 generic/object-bearing raw 路由仍使用原 `jsbradge_call_engine_typed_raw_ptrcall`。

**实测（当前固定非计时产物 provenance）：** 现有 compact release DLL SHA-256 为 `8413256e14f8ebaea1db61a3a6963eef2b02c33cbf8a2355b4e6c381e68fc30a`，test-probes DLL SHA-256 为 `bf01f22b12558dbe65a5026dd4fe328e997ac7bd73af76de7f3abadfaa37bd19`；两者 sourceFingerprint 均为 `696ab92af8c7a726a8cca012fb35db6fe5f9cbe18dc115f4be1537f4914bee09`。这些是当前文件的 provenance 同步，不是新的正式 benchmark 产物或性能证据。

**实测（非计时门禁）：** `v8-scalar-unfused-ptrcall-regression.cjs`、`v8-validated-lease-admission-regression.cjs`、`v8-fused-post-call-host-regression.cjs`、`engine-typed-host-regression.cjs`、`godot-typed-binding-generator-regression.cjs`、`v8-direct-scalar-admission-regression.cjs`、两项 invocation-lease 回归均通过；`git diff --check` 通过。

**未验证：** 本节没有构建 DLL、读取新机器码或重跑 benchmark。故不能把这两个源码级减法写成 ns/op、包体或相对 GodotJS 的收益；当前正式 run 仍按 93.4 封存，必须在新 DLL provenance 对齐后另行取得一次明确授权的 Windows V8 speed run 才能验证。

### 93.6、2026-09-21 scalar admission 与 unfused raw-ptrcall 的 speed 产物接线（非计时）

**实测（构建与 provenance）：** 按 `build-windows-v8.cjs --binding-profile=speed --jobs=1` 重建 Windows V8 release speed Runtime；构建日志显示重新编译 `core/jsbradge_engine_typed_host_client.cpp`、全部 `generated/godot_typed_bindings_shard_*.cpp`、`v8_typed_bindings.cpp` 与 `v8_typed_object_arena.cpp`，随后完成 DLL 链接。当前产物为 `.generated-checks/native-runtime-speed/windows/release-v8-speed/jsbradge_runtime.dll`，artifact SHA-256 为 `9e44c675e19f3ab791880c705c8a80c11a335837784ca97579b4963b35f65602`，sourceFingerprint 为 `7a5fc3ebc01b84230f6d9264386d99e4f0a5616113d876febba6699872e9f0c1`，`bindingProfile=speed`、`testProbes=false`。本次仅重建与离线检查，没有启动 Runtime 或 benchmark。

**实测（当前 COFF 接线）：** 当前 speed 编译输入 `core/jsbradge_engine_typed_host_client.cpp` 的对象 SHA-256 为 `b485826b862e53ef389a6fbf8cd4b7f4469d7b2689bc5217aff7a37295cb0315`；`generated/godot_typed_bindings_shard_000.cpp` 的对象 SHA-256 为 `ea45ed21ed611ff77cfc846c61b1c94c3edeb3a3f43fdf3eee9f34762930b802`。`jsbradge_call_engine_typed_raw_ptrcall_unfused` 目标代码为 173 bytes，重定位表没有 `g_post_call_context`；对照的 fused helper 为 325 bytes并引用该 TLS 上下文。`jsb_typed_direct_zero_arg_int_call_Node_get_child_count` 目标代码为 444 bytes，其重定位明确指向 `jsbradge_call_engine_typed_raw_ptrcall_unfused`。这证明新路由已进入 speed 编译/链接输入，不证明运行时调用比例或 ns/op。

**结论（由实测推导）：** 93.5 的 scalar admission 与 44 条 unfused raw 路由不是只停留在生成源码；当前 speed DLL 已包含它们。**性能仍未验证**，旧 benchmark 成绩不能继承到该 DLL；在新的明确授权前不启动正式 benchmark。线程、ABA、回收、包体和跨平台边界仍以 93.5 及对应设计文档为准，没有因本次重建而扩大声明。

**实测（非计时运行）：** 使用上述 DLL 的 `run-v8-fast-api-dispatch-diagnostic.cjs --mode=safety --runtime=release --binding-profile=speed` 通过，20,000 次安全预热及释放后、错误 receiver、重入、generation、Node/Ref/GC、teardown 断言均通过；报告 `.generated-checks/v8-call-safety/speed/release.json` 的 `runtimeSha256` 与本节 DLL SHA 一致，`timingClaim=null`。该运行只证明新产物可加载且安全夹具通过，不提供性能结论。

### 93.7、2026-09-21 scalar admission 与 unfused raw-ptrcall 的唯一正式 speed run

**实测（准入与执行）：** 先发现 speed test-probes 仍是旧 sourceFingerprint `197acc…`，因此第一次准入在计时前拒绝；按合同以同一源码重建 test-probes，产物 SHA-256 为 `edf69086d84e905bbaac6232240b885c65fe040ad8764ae5a34309253a44b3c4`。随后 `validate-admission.cjs --binding-profile=speed` 通过：四个 Windows 产物与共同 Host provenance 有效，V8 双方均为 `13.6.233.17`，10 次 startup preflight 成功，`timingStarted=false`。用户单次授权后只执行一次 `npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed`，5 对／10 个独立正式进程、22 个机制场景加 3 个商业负载、每场景 20 轮预热加 20 轮采样，共 5,000 个原始耗时值；退出码 0，无重试、补样、筛样或历史拼接。

**实测（本轮结果）：** run 为 `windows-v8-canonical-mechanisms-20260921T121440Z-24908`。正式 speed Runtime SHA-256 为 `9e44c675e19f3ab791880c705c8a80c11a335837784ca97579b4963b35f65602`，sourceFingerprint 为 `7a5fc3ebc01b84230f6d9264386d99e4f0a5616113d876febba6699872e9f0c1`；共同 Host 与 GodotJS 均为 `fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`，GodotJS commit 为 `b1d8b3f4d4688d216657364ddc53db0813444411`。报告文件 SHA-256 为 `eb2b4259502a4afe41f2d54398e0e28b2cb0b291138598251c19acc303df5bd7`，输入文件 SHA-256 为 `da1d19d38b8625a62803fc7558544dcddd177c2bc0c7750ed13dde205fa8437b`。

**实测（与 GodotJS 的直接几何均值比）：** `method_call=1.213289`（bootstrap upper `1.244588`，预算 1.05／1.10，未过）；`signal_callback=1.048133`（1.077592，通过）；`frame_mixed=0.837487`（0.858001，通过）；`property_get_set=0.946459`（通过）；`builtin_vector_method=0.015712`；Variant 容器族 `0.715716`；PackedArray 族 `0.654376`。未通过项为 `object_create_free=1.412436`、`object_identity_cache_hit=1.501942`、object_lifecycle family `1.272762`、`scene_churn=1.559674`、`data_pipeline=1.243320`。这些是本轮直接样本统计，不从其它汇总数字推导。

**结论（由实测推导）：** 这次新 DLL 的 scalar admission 与 unfused raw-ptrcall 已被正式样本消费；它改善了可比的 `method_call`，但没有把该项带入预算，也没有解决 object lifecycle、identity、scene churn 或 data pipeline。因此本轮仍不能声称追平 GodotJS，`canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`finalCommercialClaimAllowed` 全部为 `false`；剩余 blocker 为 object_create_free／identity catastrophic regression、object_lifecycle／receiver_method_signature 超预算、scene_churn／data_pipeline 超相对预算和 long-session evidence missing。该结果验证了“新路由已真实进入 benchmark”，但不能单独证明其因果收益；下一步应回到源码调用图审查上述未过路径，不再对 scalar 路由做单接口特调。
### 93.8、2026-09-21 对照 GodotJS 的源码调用图：三类确定性额外步骤

审查范围：本节只读对比当前 Windows V8 speed 源码、GodotJS b1d8b3f4d4688d216657364ddc53db0813444411 源码和正式 workload source；没有改 Runtime、Host、GC、identity map，也没有启动新的 benchmark。结论按“实测（源码核验）／由实测推导／未验证”区分。

**实测（object_create_free 的完整创建事务）：** JsBradge V8TypedObjectArena::construct_typed_object 先分配并保留 V8TypedObjectRecord，再调用 Object Host construct_attached。后者依次执行 ClassDB::instantiate、RefCount 初始化、Object::get_instance_binding attach、write_binding_state（ObjectID、RefCounted 状态、Node 类型及 parent/tree 状态），返回后 Runtime 还要写入 host key／ownership／Node 投影、发布受 mutex 保护的 pointer identity map，最后由 V8 构造器写 token 和 weak watcher。GodotJS 对应构造器是 ClassDB::instantiate 后直接 Environment::bind_godot_object；后者执行 ObjectDB add_object、写两个 V8 internal fields、保存 Global，并调用 get_instance_binding，没有 JsBradge 的 arena reservation、binding-state snapshot、Node projection、generation/runtime tuple 或独立 Host session accounting。这是调用图逐步对齐得到的确定差异，不是由耗时比反推。

**实测（释放事务）：** benchmark 的 node.free() 在 JsBradge 先进入 v8_free_direct_typed_godot_object，经过 receiver token、arena、ownership、runtime epoch/generation、active/native-destroyed 等检查，再进入 dispose_validated_receiver。销毁函数仍执行 signal-cache 事务入口、Host destroy、native-free callback 观察／identity erase、取消 PREDELETE 的 ObjectDB 存活复核、binding detach 或确认、handle release、token/Global 清理和 record recycle。GodotJS 的 _godot_object_free 只做 js_to_gd_obj 的 internal-field/verify_object 检查，然后调用 gd_object->callp("free") 并检查 CallError；其 ObjectDB 清理由 native binding free callback/GC finalizer 路径处理。两者都正确，但 JsBradge 把安全回收证明放在每次显式 free 的同步路径上。

**实测（为什么 JsBradge 需要 Node 状态投影而 GodotJS 通常没有）：** GodotJS Environment::bind_godot_object 对非 RefCounted Object 固定传入 external_rc=1，bind_pointer 因而保持 strong Global；只有 native free callback 或显式 free 后才从 ObjectDB 移除。JsBradge 对 JS-owned Node 则按 parent/is_inside_tree 状态在 weak/strong Global 间切换，并允许 detached orphan Node 由 V8 weak GC 自动释放，所以 add_child/remove_child/reparent 后必须观察真实 Node 状态才能决定 root。由此可确定：GodotJS 没有同一条每次 Node 方法后的 query_binding_state，不是因为它“漏做了安全检查”，而是它选择了“非 Ref Object 强持有、显式 free/引擎销毁负责收口”的 ownership 语义；JsBradge 选择了“孤儿 Node 可自动 GC、挂树 Node 强根”的不同语义。两者若要完全共用这条成本，必须先改变 ownership/GC 合同，不能只删 query 调用。

**由实测推导（生命周期结果）：** 当前正式 run 的 object_create_free=1.412436、object_identity_cache_hit=1.501942、object_lifecycle=1.272762 和 scene_churn=1.559674，与上面的逐步骤差异方向一致；但这些比值不能分摊“创建、add/remove、free”各自的时间，也不能证明某一个检查占了多少 ns。可以确定的是，若不减少生命周期事务中的完整步骤，单独继续调普通 method thunk 不可能闭合 object lifecycle 族。

**实测（object_identity_cache_hit 的命中事务）：** JsBradge materialize_v8_engine_object 首先在 Runtime pointer map 上获取 std::mutex，然后验证 record 地址/active/finalization/disposal、runtime epoch、generation、arena/registry、native-destroyed、Host binding active、engine pointer 和 host key，命中后再 Global::Get。GodotJS gd_obj_to_js 的命中是 Environment::try_get_object：ObjectDB RWLock、pointer→NativeObjectID 查找、取出 handle 后返回 Global；未命中才分配新 wrapper。JsBradge 的额外条件是 ABA/Host binding 失效不能被地址复用穿透的安全证明；identity map 本身已经是既定结构，不能以第四种 cache 替代。

**由实测推导（identity 结果）：** object_identity_cache_hit 的差距来自“同一对象返回后仍需证明 record 没有在 native re-entry/free 窗口失效”，而不是“没有缓存”。因此不能通过删除 pointer map、改成裸指针或只信 JS === 来优化；那会直接破坏已锁定的 identity 与回收合同。

**实测（method_call 的公共调用边界）：** GodotJS _godot_object_method 每次调用执行 check_internal_state、js_to_gd_obj、MethodBind 参数计数/Variant 参数数组、MethodBind::call、Variant 析构和返回转换。JsBradge direct route 执行 callback dispatch slot snapshot、receiver token/record admission、invocation lease、生成 raw ptrcall；无对象参数的当前 scalar 路由已经使用 unfused raw-ptrcall 并跳过 fused TLS context，但仍保留 receiver/epoch/generation/lease 的安全校验。Node.get_child_count 的当前 COFF 确认调用的是 unfused helper，不是旧 fused helper。

**由实测推导（method 结果）：** JsBradge 已用 typed raw ptrcall 删除了 GodotJS 的 Variant 参数数组和 MethodBind 反射步骤，所以 scalar/builtin 路线可以领先；剩余 method_call=1.213289 说明安全 admission、callback slot 和 Host 边界的固定成本仍高于该场景节省的 Variant 成本。它不是“再删一个 post-call Node query”就能解决：该零参路径本来就没有对象 target 的调用后状态查询。

**实测（data_pipeline 的容器/属性路径）：** GraphEdit connections getter 生成函数通过 Host ptrcall 得到 TypedArray<Dictionary>，复制为 Variant 后进入 make_v8_native_variant_value；该函数创建 V8 native-container instance、分配 JsBradgeNativeVariantRecord、安装 lifetime token/weak watcher。setter 先把 JS wrapper 转回 Variant::ARRAY，再构造 TypedArray<Dictionary> 后 Host ptrcall。每次 JsBradge timed round 还显式调用 typed.dispose()，该调用回收 native Variant record。GodotJS 对应 property getter/setter 走 MethodBind::call 与 gd_var_to_js；ARRAY/typed-array 返回值是 Godot primitive wrapper，由 primitive binding/GC 管理，合同中没有对应的每轮显式 dispose()。

**由实测推导（data pipeline 结果）：** data_pipeline=1.243320 的确定性差异包括“每次 typed property getter 都创建 native record + weak lifetime token + wrapper，并在同一计时体内显式 dispose”，以及 setter 的 wrapper→Variant→TypedArray 解码；Node 创建/free 不在该计时体内，不能把生命周期创建成本算到这里。该 workload 合同目前是语义等价但资源管理步骤不对称，不能把这项结果归因于 18.21/18.22 的普通 Node 后处理。

**设计边界（未实现，先固定再动 Runtime）：**

1. 不能改 identity map、取消 owner-thread/ABA/generation/native-free 证明，也不能把 free() 改成语义不同的 queueFree()。这些是正确性合同，不是可选特调。
2. 第一候选应是 Windows V8 speed 专用的对象生命周期批处理合同：在同一 owner-thread JS turn 内收集“新建→短期调用→显式 free”的 record 操作，保留每个 record 的 generation、Host binding 和 native-free tombstone，但把可证明的重复提交（record reservation 的回收写、无 signal 时的空事务入口、已知 owner-thread 的重复 token 写）合并到一次 record commit。不能只按 object_create_free 名称特判；必须对所有满足同一 session、无跨线程、无 signal/Ref 外部引用、无 native re-entry 的 JS-owned record 通用，并在任一条件不满足时逐步回退当前路径。
3. 第二候选是 native Variant borrowed wrapper：在 getter→消费→dispose 位于同一 JS turn 且没有逃逸时，使用现有 record/lifetime token 但把 dispose 延迟到 scope 结束；wrapper 逃逸、跨 turn、GC 或异常都回退现有显式回收。该方案不能改变 JS 可见 container 类型，也不能取消弱引用和 record 回收。

**五维成本与证明要求（未验证）：** 批处理候选的性能收益只能写成 S=1/(1-f×r+h)，其中 f 是生命周期/包装步骤在 workload 中的真实独占份额，r 是可合并比例，h 是新提交分支和代码布局开销；当前没有合法数据求出三者。包体方面只进入 speed profile，compact 不编译；必须记录 DLL、Host 模块、栈峰值和加载内存。平台方面只对 Windows V8 设计，Android V8 需单独 ABI/线程证明，WASM 小游戏不携带该 native 胶水，冻结平台不构建。维护方面需要 generated metadata、异常/逃逸边界、GC/Ref/native-free/teardown 回归夹具；正确性方面必须证明 record 不跨线程保存、ABA tuple 不重用、native-free 先 tombstone 再回收，且任何 Host/query/commit 失败都回到旧路径。

**结论：** 现在已经有源码级真实原因：JsBradge 不是“同一条 GodotJS 路线写慢了”，而是把对象生命周期安全、identity ABA 和 native Variant 生命周期做成了同步可审计协议；GodotJS 把其中一部分留给 V8 weak finalizer、ObjectDB 和 Godot 原生 binding。当前差距主要集中在这三类协议，不是继续修改 builtin scalar 就能解决。下一步应先按上面的两个通用候选写成本模型和失败回退证明，再决定是否实施；本节没有声称任何未验证收益，也没有启动新的 benchmark。

### 93.9、2026-09-21 speed-only Node state journal：非计时实现与验收边界

**实测（实现范围）：** 在 Windows V8 `speed` 下，`V8Runtime::evaluate/call_function` 进入有界 JS turn；对象参数的 Node 状态收尾在 token/arena/epoch/generation/Host binding 证明通过后，将记录加入 owner-thread intrusive journal，弱 wrapper 临时转强；已有 `V8Runtime::drain_pending_jobs()` safepoint 执行 authoritative `query_binding_state`，随后恢复既有 weak/strong 投影。journal 上限为 64；满载、无 turn、跨 session、失效/native-free、显式终结或查询失败均保留原同步回退。identity pointer map、ABA/generation、native-free 队列、GC/Ref 协议、显式 `free()` 语义和 compact 路径未改。为避免新路径把查询做两次，flush 使用 speed-only safepoint serial，当前 safepoint 的全表扫描跳过刚刚完成 authoritative query 的记录；下一 safepoint仍会扫描。

**实测（构建与 provenance）：** 三个当前 Windows V8 产物均由同一源码指纹 `f2b06c97bfe16e59f5efae76215f1c8269c9ac8188820ca7f4c4a77bd9b191a0` 构建：speed release `5c50c5d6d392a3c00a8a53a6ec0e5d4db7b5fdf432474641891ad91cf6b03623`，70,010,880 bytes；speed test-probes `afcb8189192b4e2316346dbc90c66fc46ef736d3fb53e3fa0f129d165542fe3b`，70,452,736 bytes；compact release `72f24775a16e352fee9058aa37ce53d19b9b1ca42e118e41c6c7d647aef2b2eb`，65,442,304 bytes。speed 与 compact 构建均退出 0；未构建、同步或验收冻结平台。

**实测（speed test-probes 诊断）：** `tests/run-v8-node-state-journal-diagnostic.cjs` 退出 0，证据为 `.generated-checks/v8-node-state-journal/speed/test-probes.json`（SHA-256 `dbc612b3ccaeb0bd4167c982c53b5fb5aea209e1b2636b4e1c0e62eec447e87c`），`formalBenchmark=false`、`timingClaim=null`。同一 JS turn 创建 65 个不同 Node3D：入队 64、flush 64、容量回退 2；首次 safepoint 的 `nodeStateQueryCount` 为 68（旧实现重复扫描时为 131），`nodeStateQueryFailureCount=0`；清理后 `nodeStateJournalCount=0`、Host live binding 为 0，teardown active record 为 0。一个 Node 在 safepoint 前已显式 native free，未产生 query failure；这证明 stale/native-free entry 不会被错误提交。该 fixture 没有动态制造 generation-reuse 或 journal-cancel 计数，不能把这两项写成已验证。

**实测（compact 与 release safety）：** compact release 同一诊断退出 0，证据 `.generated-checks/v8-node-state-journal/release.json`（SHA-256 `253a933e79ea5d29e0303e2fd202c111802273a0fdaea18fbf353a01d3bbdd52`），`compactSynchronousPath=true`，没有 speed-only journal 字段，清理后 Host binding 为 0。另运行 `run-v8-fast-api-dispatch-diagnostic.cjs --mode=safety --runtime=release --binding-profile=speed` 退出 0，20,000 次安全预热、异常 receiver、重入、generation、Node/Ref/GC 和 teardown 断言通过；该运行不计时。

**实测（现有 arena 回归边界）：** 针对当前新 DLL 执行 `run-engine-object-host-arena-validation.cjs --binding-profile=speed`，fixture 仍在既有 injected Ref-retirement failure case 处退出非零，报告失败名为 `first.ok`、`first.refRetirementCasesPassed`、`second.ok`、`second.refRetirementCasesPassed`；同一报告中的 `callableFactoryBoundary`、native kernel、Node attached/detached、identity、GC/teardown 相关字段未显示 journal 残留，journal counters 为零（该 fixture 不经过 V8Runtime turn scope）。因此不能把这个既有 ref-retirement 失败归因于本次 journal，也不能宣称完整 arena 回归已通过；它是当前验收 blocker，需单独修复/复核。

**由实测推导（删除与保留）：** 新实现实际删除的完整步骤只是在同一 JS turn 内、同一 owner-thread、同一 Host session 的对象参数收尾中，重复的 Runtime→Object Host 独立状态查询边界及其立即 wrapper 投影；保留了 ptrcall、authoritative Host observation、receiver/argument token、epoch/generation/ABA、identity map、weak/strong root、native-free/GC/Ref 队列和失败回退。该规则按通用 record/Host 合同适用，不按 `scene_churn` 或单一 API 特调。serial 计数直接证明同一 safepoint 不再重复 query，但没有耗时数据。

**五维成本边界：** 性能：`performance: unverified; formal benchmark not run`，不能把 query 计数下降换算为 ns 或 GodotJS 几何比；包体：本轮 speed release/probes 约 70.01/70.45 MB、compact 65.44 MB，journal 只进入 speed，增量需以新旧同输入机器码／加载内存再测；平台：仅 Windows V8，Android V8、微信/抖音 WASM 及其它冻结平台不成立且未构建；维护：新增有界 intrusive list、turn scope、serial skip、同步 fallback 与 generation/native-free/teardown 回归面；正确性：已有 ABA/identity/GC/Ref 合同保留，动态 generation-reuse 与 cancel 计数尚未闭合。

**结论（由实测推导）：** 当前候选已经完成“代码实现—speed/compact 编译—非计时 journal 计数—不重复 safepoint query—清理归零”的闭环，但不是性能验收版本。最新正式 benchmark `windows-v8-canonical-mechanisms-20260921T121440Z-24908` 的成绩和所有闭合标志保持不变，不能继承到以上新 DLL；只有在现有 arena ref-retirement blocker 被单独处理、provenance 与 common Host 再次对齐并取得新的单次授权后，才可做一次正式 Windows V8 speed 对比 GodotJS。本节没有修改 main、Host/引擎协议或冻结平台。

### 93.10、2026-09-22 direct-engine-call 正式对照与源码边界

**实测（正式样本）：** 用户授权的唯一有效正式 run 为 `windows-v8-direct-route-20260922T-formal2`，5 对／10 个独立进程。direct speed Runtime SHA-256 为 `d2557e4a86c127e26ec5d3c3e5fcaf3252cae4ba54ea78e99ef939824ec238cc`，sourceFingerprint 为 `85189557a83294fe3ef57f502877bfc9f0a02e2572f5519eb8f3350b222ffde8`；共同 Host SHA-256 为 `fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`。`frame_mixed=0.847836`、Variant 容器族 `0.685706`、PackedArray 族 `0.631225`、builtin utility `0.015134`、property basic `1.024322`、signal callable `1.039529` 通过；object lifecycle `1.20`、receiver method signature `1.24`、scene churn `1.420679`、data pipeline `1.142788` 未通过。所有商业闭合标志仍为 false，不能把该 run 写成追平 GodotJS。

**实测（源码调用图）：** direct scalar thunk 在生成代码中关闭 `engine_host_available`，经 `require_validated_receiver_native_ptr` 直接调用 godot-cpp `Node::get_child_count`；它仍经过 wrapper token、callback slot/plan、record epoch/generation/active/native-destroyed、invocation lease 和调用后验证。零参数 refresh 路径的 argument count 为 0，不执行 `query_binding_state`。因此 method_call 的剩余成本来自 receiver admission、lease、post-call validation 与 V8 返回封装，不能归因于 Node 状态查询。

### 93.11、2026-09-22 speed-only JS-turn receiver pin：非计时实现

**实测（实现与安全合同）：** 在 speed profile 增加独立的 receiver turn-pin 链表；同一 owner-thread JS turn 中首次通过完整 record admission 的 receiver 建立 pin，后续同一 token/generation 复用该 pin，跳过每次 `V8InvocationLease` 原子 acquire/release 和完整 post-call lease validation。pin 不替代 identity map、generation/ABA、native-free tombstone、native-destroy 队列或 recycle gate；turn 结束后释放，native-destroyed 仍使 pin validation 失败并回到错误路径。compact 没有该字段或路径。

**实现范围限定：** 当前代码只在 Windows V8 zero-argument scalar callback 接入 turn-pin；generic/object-bearing method、属性和对象返回路径仍使用原 lease/state 收敛路径，不能把本节计数外推到其它调用族。

**实测（构建与非计时诊断）：** speed release DLL SHA-256 为 `53198665d14ae22c1758928eba2ed1e507820f85e72676ed89e404d9a35d82a6`，70,013,952 bytes；speed test-probes DLL SHA-256 为 `56bfe7754868098befd970a141d064b9d36ea13f65c62188c883e31dea065f70`，70,457,344 bytes；两者 sourceFingerprint 均为 `f4b0f91674eda2dd49d59d4f1fe00d984437deccad1e643082350fd048dc8b53`。`run-v8-fast-api-dispatch-diagnostic.cjs --mode=binding-plan --runtime=test-probes --binding-profile=speed` 通过：10,240 JS calls、`v8DirectZeroArgScalarDispatchCount=3120`、`receiverTurnPinAcquireCount=8`、`receiverTurnPinReuseCount=3124`、`receiverTurnPinReleaseCount=8`、`receiverTurnPinPeakCount=6`、`receiverTurnPinFallbackCount=0`、turn 结束后 pin count 为 0；identity、Ref、转换、teardown 断言均通过。speed release safety 20,000 次安全调用、重入、错误 receiver、generation、Node/Ref/GC 和 teardown 断言通过。上述运行均无计时声明。

**结论（由实测推导）：** turn-pin 已从源码设计进入 Windows V8 speed 产物，并在非计时调用计划中真实复用；它还没有新的正式 benchmark 成绩，不能继承 93.10 或更早结果。下一次性能授权前仍需补齐 pin 溢出回退、跨线程 native-free、generation recycle、嵌套 turn 与 teardown 清零的专门夹具；本节没有构建、同步或验收冻结平台，也没有修改 main。

### 93.12、2026-09-22 receiver turn-pin 容量回退与 release 语义闭环

**实测（speed test-probes 非计时诊断）：** `receiver-turn-pin` 夹具在同一 JS turn 先 pin 64 个对象并 free，再创建 64 个替代对象，最后创建 16 个容量溢出对象并全部释放；总计 144 个不同 `Node3D`、144 次 `getChildCount()`。speed test-probes 结果为 `pinAcquire=64`、`pinFallback=80`、`pinPeak=64`、`pinRelease=64`、turn 返回后 `receiverTurnPinCount=0`；`recordReuseCount` 增量为 16，恰好等于未 pin 的 16 个 overflow record，说明前 64 个 pinned record 在 outermost turn 前未回收。teardown 的 active record、pending native destroy、pending GC release 均为 0；证据 `.generated-checks/v8-receiver-turn-pin/speed/test-probes.json`（SHA-256 `f72c95d6475db89503d8ff50fb8f796a3f6957505bb3649583ef49f69a074639`），`formalBenchmark=false`、`timingClaim=null`。

**实测（speed release 非计时诊断）：** 相同 144-object fixture 使用 speed release DLL 退出码 0，所有对象均完成显式释放，teardown active record 为 0；release 产物不暴露 probe 字段，诊断明确按“字段缺失不可解释为零”处理。证据 `.generated-checks/v8-receiver-turn-pin/speed/release.json`（SHA-256 `16b416e7b71bdd08a9d004142be09f90cdccf45b62dca0e920f79b4b1bfc56be`），无计时声明。

**由实测推导（安全边界）：** 64 是有界 pin 容量而不是无界缓存；超限调用保留原 per-call lease 路径，未观察到记录泄漏或错误复用。当前已闭合的是容量回退、outermost-turn 释放和 teardown 清零；跨线程 native-free、generation recycle 与嵌套 turn 仍未有专门动态夹具，不能宣称这些边界已验证。

**结论：** receiver turn-pin 的非计时安全闭环已比 93.11 多出容量回退和 release 产物验证，但仍没有新的性能数字。它只允许进入下一次受控 Windows V8 speed benchmark 的候选变更列表；不继承旧正式 run，也不声称已追平 GodotJS。

### 93.13、2026-09-22 receiver turn-pin 唯一正式 speed run

**实测（准入与产物）：** 用户本次授权只执行一次 `npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed`。5 对／10 个独立进程完成，22 个机制场景与 3 个商业负载均有原始样本；共同 Host SHA-256 为 `fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`，speed Runtime SHA-256 为 `53198665d14ae22c1758928eba2ed1e507820f85e72676ed89e404d9a35d82a6`，sourceFingerprint 为 `f4b0f91674eda2dd49d59d4f1fe00d984437deccad1e643082350fd048dc8b53`，双方 V8 均为 `13.6.233.17`。准入启动预检 10 次通过，正式 report 的 `processPairCount=5`、`comparisonQualification.passed=true`。

**实测（本次直接结果）：** run 为 `windows-v8-canonical-mechanisms-20260922T073302Z-15472`。关键几何均值 ratio：`object_create_free=1.447343`、`object_identity_cache_hit=1.509650`、`method_call=1.284147`、`object_lifecycle=1.278746`、`receiver_method_signature=1.284147`、`signal_callable=1.149033`、`frame_mixed=0.887859`、`scene_churn=1.506928`、`data_pipeline=1.235451`。通过项包括 property/basic value、builtin utility、Variant container、PackedArray 和 frame_mixed；object lifecycle、receiver method、signal callable、scene churn、data pipeline 仍未过门槛。

**实测（闭合标志）：** `canonicalMechanismMatrixClosed=false`、`commercialWorkloadsClosed=false`、`windowsCanonicalPerformanceClosed=false`、`longSessionAbsoluteMemoryClosed=false`、`windowsCanonicalCommercialClosed=false`、`finalCommercialClaimAllowed=false`。blocker 为 object_create_free／object_identity_cache_hit／method_call catastrophic、object_lifecycle／receiver_method_signature／signal_callable budget、scene_churn／data_pipeline relative budget 和 long-session evidence missing。

**实测（负向对照）：** 同一新 run 中 GodotJS 绝对耗时也比上一正式 run 上升，例如 `data_pipeline` 的 GodotJS 平均约从 `860321 ns` 变为 `927693 ns`，而本轮采样前可用物理内存约 `2.5–6.2 GiB`、committed 约 `57.9–59.0 GiB`；上一轮可用物理内存约 `9.3–13.0 GiB`、committed 约 `32.2–37.4 GiB`。这证明跨轮环境不同，不能把本轮所有回归归因于 turn-pin；也不能把 pin 写成已带来收益。

**结论（由实测推导）：** 该 DLL 已完成一次有效、不可继承旧成绩的正式对照，但 receiver turn-pin 没有把当前版本带入 GodotJS parity；`method_call` 本轮为 `1.284147`，对象生命周期与商业负载仍明显超预算。下一步应回到“当前正式 run 的绝对路径 + 资源环境 + 源码调用图”联合审查，不再声称 pin 已解决性能问题；在新的受控变量或新方案前，不再自动启动 benchmark。

证据：`.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260922T073302Z-15472/canonical-mechanism-report.json`（SHA-256 `737138a7d1096c72aaf572b3132fe39473a285b0ab94582d505d6829b3193c21`），输入 SHA-256 `92ee39b5dab05e8aa58f2f5ab32c0d43e596dd9c255c9d9d99951a8f91bdc3d`。
