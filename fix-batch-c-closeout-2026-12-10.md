# C 批收尾报告 · 2026-12-10

本报告对应工单第 12 节。审核基点为 `fe86cae4`，其上的 R3 商业安全门禁由审核者运行，退出 0，耗时 13 分 18 秒。收尾在 `main` 上完成，运行时源码和原生构建输入均无变更，沿用已审核的 13 份产物。本次原生重编次数为 0。

## 收尾提交与门禁

R11 为 `9803d2ef`，R12 为 `d2676431`，R13 为 `b3d1471c`，E6 的审前清单为 `3ca405be`，执行提交为 `ccc5e857`。R12 用固定迭代数推导计数，并用 28 个负例检查缺失或错误的报告。R13 在移除 PATH 中的 rg 后检查了 22 个入口和 3,244 个回调，两项各拒绝 10 个反例。审核者已复核这两个提交。

| 本次验收 | 结果 |
| --- | --- |
| `npm test` | 退出 0，包含官方宿主下的七个迁移入口与对象区阶段。最后的压力验证完成 100 个采样、50,000 次派发 |
| `npm run test:v8-speed-correctness` | 退出 0，包含新入口 `test:v8-compile-fixtures`，干净原生源码 27/27 |
| 四份文件末尾加注释后运行 `test:v8-compile-fixtures` | 退出 0，27/27 |
| 注释副本逐个运行 C 批的默认模式回归 | 84/84，退出码均为 0 |
| 篮球场景与 P4 | 篮球 4/4，P4 两个变体各 25 场景 × 40 轮 |

## E6 删除、保留和迁移

完整清单按文件列出了调用方、依据和可重现的 git grep 命令。[审核清单](fix-e6-inventory-2026-12-10.md)

| 处置 | 本次结果 |
| --- | --- |
| 删除 | 删除私有编辑器和模板的两个 Windows 构建脚本、两份 gettext 启动文件、配套补丁加载器和 0001 翻译补丁，以及恢复旧宿主回执的工具、旧 Windows 构建回归、私有模板导出器、要求官方编辑器拒绝初始化的回归，共 10 个受版本管理的文件。从 npm 移除六个对应入口。 |
| 保留 | 公开 GDExtension 的 Host ABI、client、typed/object provider，运行时与生成器的条件分支，签名分析工具，运行时暂存、来源和新鲜度检查均保留。保留明确选择的 GodotJS 对比入口和 0002 补丁。 |
| 保留的重建输入 | `native/godottsx_engine_typed_host/` 的八个文件留作以后获 E1 授权时重建对比宿主的输入。审核者运行 `build-common-host.cjs --check` 退出 1，诊断为 `windows_v8_canonical_common_host_stale`。现有回执仍记录改名前的模块路径。 |
| 修改 | 产品入口统一使用核验过的官方编辑器和公开模式，Windows Embedded JS 使用已安装的官方 release 模板。stage 门禁继续校验 release/probes 的来源和 ABI。历史 ZIP 的逐字节断言移除，公开 provider 的方法、参数、错误、销毁和变参行为在活跃门禁中检查。 |
| 导出与交付包 | 独立核对官方模板归档条目和编辑器归档回执。检查导出目录根部、GDExtension 暂存位置的 DLL 与选定产物相符，并核对 PCK 内对应条目的长度和摘要。包纯度、过期产物拒绝和启动检查保留。 |

删除的受管理文件按目录如下。

- `tools/engine-typed-host-build/` 下的 `build-windows-editor.cjs`、`build-windows-template-release.cjs`、`registered-godot-patch.cjs`、`gettext/msgfmt.cjs`、`gettext/msgfmt.cmd`。
- `tools/recover-windows-v8-stage-host-records.cjs`、`tools/native-runtime-variant/export-windows-runtime-variant.cjs`。
- `tests/engine-typed-host-windows-build-regression.cjs`、`tests/run-engine-typed-host-runtime-validation.cjs`。
- `third_party/godot-engine-patches/0001-split-editor-translation-sources.patch` 及其注册表条目。

产品继续使用 `native/godottsx_runtime/core/` 中的两份 Host ABI、两个 client、`godottsx_public_typed_api.cpp` 与 `godottsx_public_object_api.cpp`。产品宿主选择和 P4 的主要改动在 `tests/helpers/v8-validation-host.cjs`、`tests/helpers/v8-public-nontiming.cjs` 以及 `tools/windows-v8-runtime-validation/`。

对十个删除文件的文件名与六个删除的 npm 名称运行 `git grep -lIF`，覆盖现行代码、npm、README、项目操作说明和用户文档，匹配数为 0，退出 1。

默认编辑器为 `.tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe`。显式选择的官方编辑器也须通过 EXE SHA256、对应归档的已知 SHA512 和条目回执核对。找不到指定文件时，诊断包含完整路径。模板使用官方 Windows x86_64 release 条目的校验回执。

可由用户自行清理的本机文件如下，本批保留了这些文件。

- `.tools/godot-4.6.2-src/bin/` 中的自建编辑器和模板。
- `godot-js-bridge-demo/export_templates/windows_engine_typed_host_release.exe` 及其回执。
- `.generated-checks/engine-typed-host-build/`。

### 真实篮球场景

官方 Godot 4.6.2 Standard 编辑器 SHA256 为 `975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0`。官方 Windows x86_64 release 模板 SHA256 为 `3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1`，与官方归档中 `templates/windows_release_x86_64.exe` 的条目相符。

`node tests/basketball-area-scoring-regression.cjs` 在临时副本重建 `sample-game/basketball` 的 bundle，由主场景 `basketball_demo.tscn` 的 `BasketballGameManager.ts` 加载。四组都通过游戏自己的 `shootBall(0.66)` 出手，观察场景两个 Area3D 的 `body_entered` 和游戏计分记录。发版使用 Godot 的 `--export-release "Windows Embedded JS"`。`JSGameManager.recordScore` 要求球已登记在 `prescoreBalls` 中，移除该球后执行 `score += 1`。

| 实际运行 | 球 | 第一个区域 | 第二个区域 | 本球 | 累计 |
| --- | ---: | --- | --- | ---: | ---: |
| 开发，30 FPS | 1 | PrescoreTrigger | ScoredTrigger | 1 | 1 |
| 开发，30 FPS | 2 | PrescoreTrigger | ScoredTrigger | 1 | 2 |
| 开发，30 FPS | 3 | PrescoreTrigger | ScoredTrigger | 1 | 3 |
| 开发，120 FPS | 1 | PrescoreTrigger | ScoredTrigger | 1 | 1 |
| 开发，120 FPS | 2 | PrescoreTrigger | ScoredTrigger | 1 | 2 |
| 开发，120 FPS | 3 | PrescoreTrigger | ScoredTrigger | 1 | 3 |
| 发版，30 FPS | 1 | PrescoreTrigger | ScoredTrigger | 1 | 1 |
| 发版，30 FPS | 2 | PrescoreTrigger | ScoredTrigger | 1 | 2 |
| 发版，30 FPS | 3 | PrescoreTrigger | ScoredTrigger | 1 | 3 |
| 发版，120 FPS | 1 | PrescoreTrigger | ScoredTrigger | 1 | 1 |
| 发版，120 FPS | 2 | PrescoreTrigger | ScoredTrigger | 1 | 2 |
| 发版，120 FPS | 3 | PrescoreTrigger | ScoredTrigger | 1 | 3 |

四组均检查了最后一次计分早于第四次出手，并收到第四次出手完成的标记。现有篮球计分断言和场景碰撞形状均沿用。官方编辑器单独运行 `headless_basketball_validation.gd` 也通过。

### 迁移后的产品门禁

| 入口 | 保留的行为与实测 |
| --- | --- |
| `test:engine-typed-host-full-property` | 官方 V8 初始化、公开模式、ABI 有效和能力掩码 511。验证七类属性读写、合法对象句柄和拒绝计数。实测 13 次属性派发、0 次属性 ptrcall、582 次 Host 解析和 12 次 Host 调用。 |
| `test:engine-object-host-runtime` | 验证初始化、对象 ABI、能力位、身份和重复绑定，检查引擎所有对象的拒绝及显式销毁返回值。在官方编辑器上通过。 |
| `test:windows-v8-runtime-reload-transaction` | 正式库不暴露测试方法。探针库从 3 个实例出发，覆盖 8 个回滚用例、manifest 预检原子性、缓存源码恢复、旧记录和 payload 回收、exit-tree 身份以及后端完整关闭。 |
| `test:windows-v8-commonjs-script-instance-lifecycle` | 两个实例在脱离、重入和重载中保持身份，重载恢复两个实例，销毁钩子被观察到。结束时活动数和记录数为 0，两个实例占用的 payload 均已释放。 |
| `test:windows-v8-runtime-stability` | 检查正常派发、GC、重载计数和重载后的派发结果，以及清理后的运行时状态。官方 V8 和 native-typed-binding 标记通过。 |
| `test:windows-v8-runtime-soak` | 保留压力派发、重载后的业务结果、采样量和内存上限。实测 100 个采样、50,000 次派发。 |
| `test:windows-v8-runtime-long-session` | 3 个独立进程逐一运行，每个 12 个周期，每周期派发 250 次。每个进程至少观察 5.5 秒并收集至少 20 个 OS 样本。保留 600 秒看门狗、工作集和私有内存两个 32 MiB 窗口上限，以及最终记录、payload 和会话清理。 |
| `test:engine-object-host-arena` | 另行检查产物来源、RefCounted 引用升降和显式释放拒绝，Node 挂载和脱离后的身份、外部销毁收敛、Callable 工厂八个边界用例，以及会话结束时的引用和队列。 |
| `test:windows-v8-public-nontiming` 及 `run-windows-v8-public-gdextension-bounded-nontiming.cjs` | release 与 test-probes 分别完成 25 个场景各 40 轮，另跑单轮。逐轮核对业务结果和两个变体的一致性，检查记录、队列、Host 存活绑定、pin、导出实例缓存及节点状态查询。宿主更换后，本次记录与此前共同模板上的结果不可直接比较。 |

P4 在执行提交 `ccc5e857` 上复跑完整入口，退出 0。本机的 `.generated-checks/windows-v8-public-gdextension-full-nontiming/routes-9ZCVJe/summary.json` 记录两个变体的 DLL 哈希、退出计数和节点状态查询，旁边的两个 `route-results.json` 保留逐轮业务输出。

### 产品诊断

| 入口（位于 tests） | 保留的断言 |
| --- | --- |
| `run-godot-methodbind-ptrcall-resolver-validation.cjs` | MethodBind 解析、退出标记和引擎错误检查，暂存 DLL 与 provenance 哈希匹配。本次解析 17,202 项。 |
| `run-godot-v8-backend-payload-singleton-validation.cjs` | 后端选择、对象引用及 singleton 身份，引用数恢复到基线，退出时活跃记录和 GC 队列为 0。 |
| `run-v8-fast-api-dispatch-diagnostic.cjs` | 保留安全、会话、binding-plan 的派发计数与错误检查，以及 release/probes 的计数可见性。speed 两个变体均纳入聚合门禁。 |
| `run-v8-native-callable-method-diagnostic.cjs` | 函数到原生 Callable、信号连接、回调与清理，核对端到端结果标记。 |
| `run-v8-ref-gc-publication-diagnostic.cjs` | 官方宿主上的 `--candidate` 运行 release/probes 和 JS 持有/仅引擎持有四种组合，核对运行前后输入、引用结果、清理和看门狗。该夹具未独立计数 GC 窗口。 |
| `run-windows-v8-native-cost-profile.cjs` | 使用 `--no-etw --case=value-lifetime` 验证三个周期、两次重载、返回值与最终分配和释放平衡。保留原诊断的超时、时长及可选 ETW 参数。 |
| `run-v8-container-receiver-validation.cjs` | 检查原生态容器 receiver、数据读写和错误边界，compact release 实测 117 项检查。 |
| `run-v8-invocation-lease-native-free-validation.cjs` | 显式销毁合同见下节。另跑 release/probes 的 `--native-destroy-boundary`，128 轮 × 8 个子节点，1,024 次旧子节点访问及 1,152 次保留 wrapper 访问均被拒绝，新对象正常工作。核对周期性快照、队列、容量与 teardown。 |
| `run-v8-typed-return-carrier-validation.cjs` | 检查返回及名称转换、方法和拒绝计数、Callable 输入和失效 wrapper。两次重载及最终 teardown 均检查原生记录和 GC 队列。 |
| `run-v8-method-route-reachability.cjs` | 保留封存输入的哈希合同、60 秒及 1 GiB 看门狗。另用 `--current` 在官方编辑器上核验本次非计时的 compact SDK 和产物。8 次调用累计 8，SDK facade 命中 0 次，显式 facade 正对照命中 1 次并返回 1。 |

### 显式销毁合同

`notifyPropertyListChanged()` 已进入原生调用，且返回 void。2026-10-26 的独立值完成合同取代夹具在 09-22 所写的外层抛错断言。无 Object 实参与 receiver 构成别名时，调用返回阶段仍核对会话 epoch。需要 receiver 身份的返回类型继续由 `v8-zero-argument-completion-regression.cjs --compile` 用例 1 检查。

| speed 变体 | 信号回调次数 | 回调 free() | outerError | 随后 getChildCount() 的错误码 | 退出 |
| --- | ---: | --- | --- | --- | --- |
| release | 1 | 成功 | 空字符串 | JSB_OBJECT_DISPOSED | 会话关闭，活跃记录和待销毁队列均为 0 |
| test-probes | 1 | 成功 | 空字符串 | JSB_OBJECT_DISPOSED | 同上，receiverTurnPinCount 为 0 |

用例从绑定异常 `JSB_TYPED_BINDING_CALLBACK_FAILED:<code>:<message>` 中提取并比较完整错误码。官方 Godot 会对同步释放信号发送者输出一次引擎诊断，测试逐字核对这条诊断，继续检查额外错误和泄漏告警。两个变体均验证 `teardownCompleted=true` 和 `sessionStarted=false`。speed 的 teardown 会检查所有记录的 invocation lease 和回合 pin，任一仍占用就不能完成。test-probes 还直接断言 pin 计数为 0。

## R11 编译回归

第 12 节复核的基线是 27 项中 14 项通过、13 项失败。10 个原先读取对比宿主构建设置的夹具改从本项目 Windows V8 构建配置取得头文件目录、宏和编译选项，实际使用 V8 的程序链接项目的 wee8。缺少 SDK 时直接显示所缺头文件或库的完整路径。测试在独立临时目录中编译当前生产函数。

下表左列省略了统一的 `tests/` 前缀与 `-regression.cjs --compile` 后缀。干净源码和四份文件末尾加注释的副本均使用相同入口。

| 入口 | 修复或复核的合同 |
| --- | --- |
| engine-typed-host-vararg | 从公开 provider 提取变参解析和参数准备，保留旧 ABI 表大小、错误签名、参数适配和负对照。 |
| generated-object-variant | 检查 Object 到 Variant 的完整生产转换及两种配置的输入边界。 |
| v8-callable-nil-completion | 保留 Callable/NIL 返回、释放与线程准入的 2,560 个用例。 |
| v8-callback-address-proof | 改用项目编译配置，提取当前地址字段、模板及其 wrapper，给受控记录补齐当前页字段。 |
| v8-callback-handle-scope | 在项目真实 V8 SDK 上编译和链接，保留普通及 jitless 调用、作用域边界和故障对照。 |
| v8-callback-scope-completion | 从当前源码检查 3,244 个回调、5 条调用链和 10 个负例，运行真实 V8 作用域夹具。 |
| v8-container-input-kernel | 改用项目编译配置，compact、speed 的输入核各执行 18 项检查。 |
| v8-fused-post-call-host | 补齐对当前非引用对象强保活策略的替身查询，编译当前 fused context，保留重入及 TLS 的策略对照。 |
| v8-identity-delete | 复核 speed 的后移删除与 compact 的墓碑删除、锁内操作及破坏反例。 |
| v8-identity-publication | 复核同锁单次探测和 compact 对照，保留 10 个负例。 |
| v8-independent-call-retention | 记录替身补上 arena_runtime_id。当前回调重新执行 21 类返回、3,702 个用例，6 个破坏反例均被拒绝。保留首用 lease=1、已 pin 峰值=0、出错和提前返回后归零。 |
| v8-journal-strategy | 复核五个原生调用方和 journal 策略的 720 个路由与资源事件对照。 |
| v8-module-source-data | 移除 checked.restored，直接提取当前模块安装、转换和执行函数。实测 88 项字符串比较、50 项字节比较和 4 项边界检查。 |
| v8-module-source-read | 替身的 String::append_utf8 保留真实 Error 返回类型，重新编译正常读取及负例。 |
| v8-name-immediate-copy | 复核两个同步消费方和最后一次 Host 读取，保留 14 个破坏对照。 |
| v8-native-callback-data | 去掉基线夹具自身的固定 SHA256，保留当前实现与夹具的行为差分。 |
| v8-native-container-return-frame | 使用实际 godot-cpp 与 ABI 头编译容器返回帧，保留错误类型拒绝。 |
| v8-native-value-ownership | 复核输入准备、转换和存储所有权，以及 10 个负例。 |
| v8-node-state-journal-pressure | 原夹具漏选了产品的公开 V8 编译分支。引入实际构建配置头后，“先登记记录、再恢复普通根”原断言在 release 和 test-probes 各通过 3,801 项检查。 |
| v8-node-state-projection | 创建 mkdtemp 的上级目录，按当前配置编译并验证投影路由。 |
| v8-owned-value-completion | 共用的记录替身补齐 arena_runtime_id，重新执行独立标量、void、别名和借用返回用例。 |
| v8-raw-destroy-once | 编译当前显式销毁路径，保留准入、回滚和 wrapper 退役检查。 |
| v8-required-object-admission | 改用项目编译配置，给受控对象调用补齐当前可选地址证明参数，两个变体各做 57 项初始化差分。 |
| v8-static-required-object | 复核 57 条路由、7 种签名及 4 个负例。 |
| v8-unary-object-completion | 对两个完整生产算法执行 425,600 个用例，保留故障注入。 |
| v8-wrapper-publication | 移除基线夹具自身的固定 SHA256，补齐当前页与引用状态，保留发布差分和 18 个破坏反例。 |
| v8-zero-argument-completion | 共用当前记录替身，去掉重复声明。失效 receiver 返回非独立值时仍拒绝写回。 |

默认模式的 84 项来自 `git diff --name-only --diff-filter=AM cd2fefbd fe86cae4 -- 'tests/*-regression.cjs'`。本次在独立目录实体化 native 源码树，在四份指定文件末尾各加同一行注释，保留工作区原件，并逐一核对原件哈希。第一次使用目录联接时，Node 的目录遍历漏扫了生成的 `godot_v8_fast_bindings.cpp`。最终副本使用真实目录项呈现整个 native 源码树，重新运行全部入口。

注释副本中的 84 个默认模式入口全部退出 0，27 个编译模式也全部退出 0。此前「84/84」只能描述默认模式。本次保留两个独立的分母，并在状态文档 93.347 更正原先的「79 个」。
