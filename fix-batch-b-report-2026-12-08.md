# B 批交付报告

## 第 10 节复审（R9、R10）

本轮复审范围为 `68a4266c..HEAD`。四个代码、回归与产物提交依次为 `73634b8b`（R9 夹具和导出诊断）、`31f9a661`（R10 缓存释放）、`70daf6cc`（重载和 P4 回归）、`4112da01`（原生产物及 provenance）。

审核者在 `68a4266c` 上运行 R3，品牌字符串检查通过，整套命令退出 1。第 1714 行缺少 `[VAULT_RESULT]`，原因是夹具在发出信号前取了已经删除的 `this.Start`。审核者的临时副本修正该引用后跑至第 12 步，其中一次编辑器导出超过 180 秒，另一次在放宽超时的运行中用时 75 秒并通过整套门禁。正式 **R3 待审核者在本轮交审提交上重跑**。

**R9**（`73634b8b`）。`tests/windows-v8-commercial-security-regression.cjs` 现在取 `this._ready`。提取夹具中的原表达式，在仅定义 `_ready` 的对象上执行，旧提交得到 `TypeError`，修复后取得该方法的源文本。第 12 步继续使用 180 秒超时，失败输出补充了实际耗时、退出状态和 `expRes.error.code`。

已检查 `tests/`、`sample-game/`、`godot-js-bridge-demo/`、`tools/` 中受 Git 跟踪的代码和场景资源，涵盖点号、方括号字符串（含转义）、绑定及反射形式。另订正了小游戏篮球测试注释中的 `JSGameManager.Update`。余下两处直接调用属于生命周期迁移测试的原始输入，`node tests/gdclass-lifecycle-migration-regression.cjs` 退出 0。

**R10**（`31f9a661`）。speed 快速注销共用的清理分支先查询 V8 导出实例缓存的大小，有条目时才调用 `resolve_caller_handle()`。调用方只传 ASCII handle 时也能删除对应的 `v8::Global`。空缓存的清理不会为此构造 Godot String。`V8Runtime::get_runtime_stats` 在 test-probes 下公开 `exportedInstanceCacheCount`。

使用 MSVC 分别编译 `68a4266c` 和 `31f9a661` 中 `unregister_native_ts_instance` 的 handle 解析与释放分支，使用集合记录实际删除的键，并统计 ASCII 转 String 次数。缓存有 `Cache_42`、`Other_41` 两个键，只传前者的 ASCII handle 时，旧分支留下两个键、转换 0 次，断言退出 1。新分支仅保留 `Other_41`、转换 1 次，断言退出 0。空缓存与传入现成 String 两种对照都执行了 0 次转换。

Godot 开发模式的回归先注册节点，再给脚本增加第一个导出字段，通过属性事件保存字段，然后调用 `reload_bundle()` 恢复一份实例，最后调用 `free()`。探针在重载前、恢复后和释放后分别计数。使用旧释放条件并单独补上计数器的 speed 探针也能在这个完整场景中归零；上面的 C++ 对照单独覆盖了只传 ASCII handle 的条件。QuickJS 和 JSC 的 Godot `get()` 仍可能读到 TS 赋值前的旧值。

回归提交 `70daf6cc` 在 compact 和 speed 的开发模式中均得到 `CACHE_RELOAD=true/1/0/1/0`（属性事件成功、恢复 1 个实例、缓存条数 0 → 1 → 0）。`npm run test:windows-v8-public-nontiming` 退出 0。release 和 test-probes 各跑 25 个场景 × 40 轮，逐轮业务结果相同。探针退出时 `exportedInstanceCacheCount=0`、`receiverTurnPinCount=0`，其余队列、活跃记录及 Host 绑定也为 0。release 未暴露这两个探针字段。1000 个在树节点、100 个启用处理的专门用例中，`nodeStateQueryCount` 从 25960 增至 37960，实际查询计数 `nodeStateUncachedQueryCount` 在七个采样帧均为 4960。原始结果保存在 `.generated-checks/windows-v8-public-gdextension-full-nontiming/routes-lFS8gJ/summary.json`。

### 第 10 节复跑结果

| 命令 | 退出码 | 本次结果 |
| --- | ---: | --- |
| `npm run test:full-stack-performance-optimizations` | 0 | 两配置的开发与 C++20 导出字段用例通过。输入回归八组各收到 40000 次动画切换信号。真实篮球场景在开发运行与 Windows Embedded JS、30 和 120 FPS 下均累计 1、2、3 分。 |
| `npm run test:windows-v8-public-nontiming` | 0 | 两变体各 1000 个场景轮次，业务结果逐轮一致，退出清理见上文。 |
| `node tests/gdclass-runtime-benchmark.cjs` | 0 | 1000 个 TS 节点，100 个启用处理。每组 10 万次 `Object.get`，均做五组，中位数 compact 118.849 ms、speed 101.260 ms，十组校验和均为 283333.333333547。 |
| `npm run test:high-performance-path-gates` | 0 | 包含生命周期迁移回归和四份 Windows、Android 发版库的品牌字符串扫描。 |
| `npm run test:mobile-shipping-and-jsc`、`npm run test:hotupdate-dual-vm` | 各 0 | Android 导出、iOS Mach-O、JSC 工作线程与热更新回归通过。 |
| `npm run test:v8-multithreading` | 0 | compact、speed 两种配置的开发和发版模式均通过工作线程与零复制数据传输检查。 |
| `npm run package:wechat-minigame`、`npm run package:douyin-minigame`、`npm run test:cross-platform-stage` | 各 0 | 在产物提交 `4112da01` 同步 SDK 并重新打包。Android APK 导出及内容校验通过。门禁记录 `deviceSmokeStatus=deferred-until-adb-device-connected`，本机未连接 ADB 设备。Web 和小游戏验证通过，WebGL2 篮球实际生成两个球并完成一次投篮。 |
| `npm run` 分别执行 `check`、`test:zero-constraint-optimizations`、`test:breakthrough-trifecta`、`test:developer-guide-patterns`、`test:cross-platform-multithreading`、`test:windows-v8-active-route`、`test:project-doc-status`、`test:source-chinese-readability` | 各 0 | 各命令均独立执行。 |
| Godot 无头运行 `res://tests/headless_basketball_validation.gd` | 0 | 末行 `Godot Puerts Basketball migration headless validation passed.` |
| `npm test`、`npm run test:v8-speed-correctness` | 各 1 | 分别停在 `v8_typed_object_arena.h`、`v8_typed_bindings.cpp` 的整份源码哈希断言，与工单第 10 节记录相同。锁值保留，处理方式由用户另行决定。 |
| `npm run test:windows-v8-commercial-security`（R3） | 待审核者重跑 | 上次正式记录为 `68a4266c`、退出 1。本轮未运行整套 R3。 |

早期重编与门禁重叠时，Windows 链接器占用目标文件，Android x86_64 的 SCons 构建记录也出现写入冲突。全栈门禁第一次初始化项目时遇到正在替换的 Android SO，多线程门禁第一次读到了尚待同步的 provenance。这两处冲突均经串行重编解决。两条受影响的门禁取同步后的整条命令复跑结果。P4 使用工单规定的新非计时启动器。本轮未运行 E1 正式 GodotJS 计时。

### R10 重编产物（`4112da01`）

按演示工程 selection 文件的 speed 配置同步后，分别计算了 13 份来源产物和 6 份安装副本的 SHA256，并核对构建配置、输入指纹与 provenance。Windows 的 debug、release 和 Android 的 arm64、x86_64 加载副本均命中 speed 来源；两个 Windows shipping 副本分别命中对应配置。两个平台的 `release-v8` 保存 compact。演示工程的 22 份 SDK 声明与 `dist/js-core` 逐字节相同。

`bin/` 表示 `godot-js-bridge-demo/addons/godottsx_runtime/bin/`，`checks/` 表示 `.generated-checks/`。各行来源文件旁的同名 `.provenance.json` 记录了下表对应的 `artifactSha256`。Windows 状态文档已增加 93.345。

| 构建 | 来源 | SHA256 |
| --- | --- | --- |
| Windows compact | `bin/windows/release-v8/godottsx_runtime.dll` | `9a80ce7856d84cf6e2f1a8b0765fad94a807edbdb48f4cb4d3e03ac8a1e9a015` |
| Windows speed | `checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll` | `e724ccc57087a34aaeacc2638ca7afe3b07e18cd877512c7489e22cb2f653293` |
| Windows compact probes | `checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll` | `2931fabfdd94d71fae619210aa33defbbb53563a394a7a59159cc562d2200460` |
| Windows speed probes | `checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll` | `293862e61a79af920d8471e66d37a8e5932518d1291766c086855ceca4b74568` |
| Windows compact shipping | `checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll` | `cce51bd3a07940c9134ff3602cb5fbe5ed4011075f80017c9d761eb26ec1eb4e` |
| Windows speed shipping | `checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll` | `1dc4b7354861f862bb25aa1c631f46b0648f0be9adf7504a458779ff4eefa065` |
| Android arm64 compact | `bin/android/release-v8/arm64/libgodottsx_runtime.so` | `e0c5e6837e1fa39b0f084eb0c3d0f556056f74a35aafd7c0fd76a2d29783b14e` |
| Android arm64 speed | `checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so` | `9e1f3086024e8a562f4fb2b0436b0dcf0120d3501664bf41284f84cd2131a763` |
| Android x86_64 compact | `bin/android/release-v8/x86_64/libgodottsx_runtime.so` | `89a339ee851e20c436ee57b765d046cd0fe1412c6eea849becd70a32f1172279` |
| Android x86_64 speed | `checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so` | `93a9a8eb6ad98921279b5f99a99841430b6f9ff49320d03c4cea4af874abcb06` |
| Android arm64 compact shipping | `checks/native-runtime-shipping/android/release-v8-shipping/arm64/libgodottsx_runtime.so` | `4c9f5ce9450be500da37b26b1d34fe4b4424a1d5174f51c1db92061e8acabe08` |
| Android arm64 speed shipping | `checks/native-runtime-shipping/android/release-v8-speed-shipping/arm64/libgodottsx_runtime.so` | `d730165dee808c726383ff5ab8163e5dc27fb45e6a84adfdb475cd0c11c20220` |
| Web | `bin/web/release/godottsx_runtime.wasm` | `77841d57ba84e5858523b9d0547eb768fb4dec7e7e2f596be5741622c99e2c07` |

## B 批复审（2026-12-09）

首次交审提交为 `e0215c11`。审核者在该提交运行 R3，退出码为 1，停在 `tests/windows-v8-commercial-security-regression.cjs:1553`。末尾断言为 `AssertionError: [compact] Shipping gd_native_core.dll leaked 'godottsx' brand/architectural string!`。本次 R3 状态为 **待审核者重跑**。

| 项目 | 实现提交 | 核验方式 |
| --- | --- | --- |
| R5 发版明文 | `fd8e6c3c`、`17ad6ff3`、`cc53b384`、`a3bab91b` | 发版绑定按现有宏构造内部名。V8 同时处理实例宿主、旧实例表与 SDK 编号调用；QuickJS 和 JSC 处理新增的 SDK 编号调用名。`test:high-performance-path-gates` 直接扫描库文件。 |
| R6 同步信号 | `7ef343a4`、`6b21c5ac` | 核对标量化器登记的方法、生成模块里的 `.csn1_v(`、探针记录的实际 CFunction 指针和 TS 监听器收到的信号数。 |
| R7 导出字段 | `d5a6266a`、`09615ae2`、`6ef51e9e` | V8 注册带导出字段的实例时持有 `v8::Global<Object>`，按 `StringName` 缓存字段键。注销释放实例，销毁 isolate 前释放缓存。复用同一节点更换脚本的回归同时检查新旧实例的值。 |
| R8 封存夹具 | `c6c902ac`、`0b9ae4a3` | 逐份反向改名验证旧锁值和 Git 原件后更新 14 个读取器。整份 C++ 生产源码的锁值保留。 |
| P4 可选入口 | `651afbd0`、`ca6d5504` | `npm run test:windows-v8-public-nontiming` 运行 release 和 test-probes 的全量非计时检查，供单独调用。Windows 主线入口清单已同步。 |

R5 在 `v8_runtime.cpp`、`v8_typed_bindings.cpp`、`quickjs_typed_bindings.cpp`、`javascriptcore_typed_bindings.cpp` 处理内部名。`tests/shipping-brand-strings-regression.cjs` 扫描 ASCII、UTF-16LE 和 UTF-16BE，按完整可打印字符串对照 `tests/fixtures/shipping-brand-strings.json`，Windows 的两个配置都必须存在。替换旧 DLL 前，compact 和 speed 均检出新增的 `__godottsxCallById`、`__godottsxNativeBehaviourHost`、`__godottsxNativeInstances`。Windows 基线取自 `e29590f1` 的两个发版 DLL。Android 同时检查本机已有的发版 SO，基线取自初次交审前留存的 compact 和 speed arm64 发版库，两者的源码指纹均为 `fdf3c7d6ef42a72a8445487eeccd37e324fc3b4f950d37c03063e065cbbf5833`。其中一个已有的 RTTI 名在基线中紧邻一个可打印字节，新构建的 ELF 重定位指向该名字的首字节；基线也记录了该完整名字。

R6 依据演示工程的 `extension_api.json` 和标量化器实际登记结果核对。单个 StringName 的 void、bool、int、float 选择器分别覆盖 87、51、6、7 个方法，包括可发信号的播放操作及可转入脚本虚方法的查询，四个共享选择器统一采用普通回调。保留 CFunction 的多 StringName 路径覆盖 `AnimationPlayer.get_blend_time`、`Input.get_axis` 和 `Input.get_vector`，回归逐项锁定这三个查询。修复前 `v8_fast_vector_bridge.cpp` 给 `csn1_v` 传入 `&cf_csn1_v`。修复后，在最终 speed 探针产物运行 `node tests/gdclass-input-regression.cjs speed probes`，六个入口的实参依次为 `false/false/false/false/true/true`。动画用例向两个有效动画交替调用 `play`，每轮两次，共 20000 轮，输出 `animation_changed=40000`。

R7 的主线程读取从实例缓存直接取得对象，读取 JS 字段并按导出声明转换为 Variant，进入 JS 安全点及回调重入时的上下文恢复仍然执行。非主线程继续读取加锁的 Variant 快照。**C9 后端限制**：QuickJS 和 JavaScriptCore 的 `read_exported_field` 返回 false，这两个后端的 Godot `get()` 仍可能读到 TS 赋值前的旧值。

`gdclass-input-regression.cjs` 的 compact、speed 各跑开发包、发版包、C++20 导出及探针四种模式。八次均得到 `key/65/true mouse/2/true animation_changed=40000`，并验证了动态按名称调用、混淆后的 SDK 按编号调用、Godot 缺失方法错误及同步 setter 信号。两个探针均输出 `FRAME_JS=0/4`。

### R7 属性读取复测

沿用首次交审的 `node tests/gdclass-runtime-benchmark.cjs`。同一场景有 1000 个 TS 节点，其中 100 个启用 `_process`。在 90 个采样帧后，GDScript 连续做五组 10 万次 `Object.get("value")`。表中使用五组的中位数，每组校验和均为 `283333.333333547`。

| 配置 | 返回旧缓存值时的中位（ms） | 首次交审 C9 中位（ms） | 本次五个样本（ms） | 本次中位（ms） |
| --- | ---: | ---: | --- | ---: |
| speed | 74.873 | 453.074 | 108.991、111.631、112.948、106.319、121.720 | **111.631** |
| compact | 72.979 | 566.621 | 168.592、143.551、142.442、148.056、140.367 | **143.551** |

speed 达到 150 ms 目标，五个样本均低于该值。最终产物核验前另做过一次 speed 采样，当时有并行构建，五组中位为 148.622 ms。主线程从 TS 读取当前值后发布快照；新增回归让 Godot 工作线程在刷新前后各读一次，分别得到旧快照和新值。

### R8 夹具证明与后续断言

在仓库根目录用 PowerShell 执行以下命令。它会打印每份夹具改名前、后的 SHA256，并逐份校验改名前的 Git 内容、旧读取器锁值以及当前锁值。

```powershell
@'
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const sha = text => createHash("sha256").update(text).digest("hex");
const helpers = git("diff", "--name-only", "e0215c11..0b9ae4a3", "--", "tests/helpers/*-source.cjs").trim().split(/\r?\n/);
assert.equal(helpers.length, 14);
for (const helper of helpers) {
  const fixture = helper.replace("tests/helpers/", "tests/fixtures/").replace(/\.cjs$/, ".json");
  const current = fs.readFileSync(fixture, "utf8").replace(/\r\n/g, "\n");
  const reversed = current.replaceAll("godottsx", "jsbradge").replaceAll("GODOTTSX", "JSBRADGE").replaceAll("GodotTSX", "JsBradge");
  assert.equal(reversed, git("show", "98910bff^:" + fixture), fixture);
  assert.ok(git("show", "e0215c11:" + helper).includes(sha(reversed)), helper);
  assert.ok(fs.readFileSync(helper, "utf8").includes(sha(current)), helper);
  console.log(fixture, sha(reversed), sha(current));
}
'@ | node
```

| 工单指定夹具 | 反向改名后的 SHA256（等于原锁值） | 当前 LF 文本的 SHA256 |
| --- | --- | --- |
| `v8-object-token-index-source.json` | `3837c2b615878ccb41836c882b7c06c0884082428935b799bf6993f63732276d` | `21fbd1a58380d0ab39af3a12a26424c42ef1c272fc14eeca8fb26b7974fbdd2d` |
| `v8-static-required-object-source.json` | `1d2f77f6557a6a71f6b2220082dbb9da7c2477b9afd4cb64d231f421c7a960ca` | `3155350b5b28c125d08ed29bb6dc00ad70fcaff98c45bf14880b3d2fa6cbedf5` |

这两份夹具通过后，两个入口还会加载 12 个依赖读取器，它们的夹具均通过了同一证明。`readSealedJsonText` 在计算哈希前将 CRLF 转成 LF，使 Windows 检出和 Git 对象使用同一文本表示；字面量中的转义、其他空白、成员顺序和夹具文件本身都保留。

最终产物安装后，`npm test` 和 `npm run test:v8-speed-correctness` 均越过夹具校验，分别停在下表第一项、第二项，退出码均为 **1**。这些后续断言锁定整份生产源码。下表的实际值是各读取器依次逆向已知改动后用于断言的文本摘要。复现基线时保留修正后的夹具读取器，在运行各自的回归脚本前，将 `fs.readFileSync` 对 `native/godottsx_runtime/` 下 `.h`、`.cpp` 的读取替换为 `git show e29590f1:<仓库相对路径>`，按原调用的编码返回。两个脚本在这一对照下同样退出 1，并到达同一行。

| 回归与首个失败的源码 | 断言锁值 | 使用 e29590f1 源码 | 使用复审源码 |
| --- | --- | --- | --- |
| `v8-typed-object-arena-regression.cjs` → `v8-turn-pin-capacity-source.cjs:4`，`v8_typed_object_arena.h` | `313efcd16bd77a85fda994b97900c4e5f3b109aec2d54ec46f518abecd81137f` | `f9ca7ef5c36484b537490ac049a551ac020becd809091ad2d058e8641237f43a` | `e7d0ac4c38e69d36fea8db6b2d6af56d475617f3b7b6fd351241407cccb607e1` |
| `v8-native-call-profile-regression.cjs` → `v8-engine-return-materialization-source.cjs:6`，`v8_typed_bindings.cpp` | `8e53d00ff99a8811661e831e6d11f6ba6a927fab7d19b35ae9dd9df748c2d359` | `9439056cd1a726ce1262a3c015dbf439fee44dd126405bf839352dc98dc20ab3` | `7e398936968928277a283f928fb884f8dd9299c3b740c6fe19fded05ac25c3fd` |

### 复审门禁

- `npm run check`、`test:zero-constraint-optimizations`、`test:breakthrough-trifecta`、`test:developer-guide-patterns`、`test:windows-v8-active-route`、`test:project-doc-status`、`test:source-chinese-readability` 均退出 0。下列以 `test:` 开头的名称均用 `npm run` 执行。
- `test:high-performance-path-gates` 退出 0，末行是 `[PASS] 4 份 Windows 和 Android 发版库的明文品牌字符串与基线相符`。Windows 两个 DLL 中含该品牌的完整可打印串均只有 `godottsx_runtime.dll` 和 `godottsx_runtime_library_init`。
- `npm run test:full-stack-performance-optimizations`，退出 0。V8 与 C++20 差分、真实篮球场景四种运行组合、输入与动画信号八种组合均通过。导出字段在 compact、speed 的开发包与 C++20 混合导出中四次通过，覆盖字段类型、引擎与 TS 双向读写、重入、Tween、节点复制、工作线程快照及同节点重新注册。开发运行还检验热重载后的属性列表。
- `npm run test:windows-v8-public-nontiming`，退出 0。release、test-probes 各完成 25 个场景 × 40 轮，业务输出逐轮一致，退出清理断言通过。1000 个节点、100 个活动节点的七个采样帧中，`node_state_query_count` 均为 3960。本次使用仓库中重建的非计时启动器。
- `test:cross-platform-multithreading` 和 `test:cross-platform-stage` 均退出 0。用演示工程分别运行 `package:wechat-minigame`、`package:douyin-minigame` 后，微信、抖音包、Android 产物及 WebGL2 篮球检查通过。
- 用 Godot 4.6.2 运行 `--headless --path godot-js-bridge-demo --script res://tests/headless_basketball_validation.gd`，退出 0，末行是 `Godot Puerts Basketball migration headless validation passed.`。
- `test:v8-multithreading`、`test:mobile-shipping-and-jsc`、`test:hotupdate-dual-vm` 均退出 0。Windows 两个配置的开发、发版 WorkerPool 用例均通过。移动门禁核验了 Android 导出、iOS Mach-O 和 JSC WorkerPool 的 C++20 实现；本轮没有 iOS 真机执行记录。

两次并行执行干扰了早期验证：P4 在两个变体跑完后，读取构建输入计算哈希时遇到内存分配失败；Web 侧模块门禁与 Web 原生重编同时访问中间对象时缺少一个 `.o`。上列结果取自原生重编完成后的整条命令复跑。R3 仍交由审核者，E1 正式 GodotJS 对比未运行。

### 本次原生产物与 H1（957d49c7）

下表由最终重编产物逐一计算。每个文件旁的 `<原文件名>.provenance.json` 均核对了构建配置、源码指纹、输入指纹以及 `artifactSha256`。`bin/` 代表 `godot-js-bridge-demo/addons/godottsx_runtime/bin/`，`checks/` 代表 `.generated-checks/`。

| 构建 | 来源（同目录有 provenance） | SHA256 |
| --- | --- | --- |
| Windows compact | `bin/windows/release-v8/godottsx_runtime.dll` | `190e561fbbc1671d1d55bef3e81dc2c4f2d7f551ceaf189ba000b5036f382b79` |
| Windows speed | `checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll` | `1a423ef10ff5defa5b9a63dca8fae3981702dff1f52723d3aaa617e82a90e56e` |
| Windows compact probes | `checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll` | `84737cf2ec8ef2337a22603fc0074e1af5616d51fdf4c6ee0bb0b19535539803` |
| Windows speed probes | `checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll` | `ca07521b716fb1c0bc1a8e6dc8641456475c537a09143adb1a86575b6702fa58` |
| Windows compact shipping | `checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll` | `840f2cb884955b6bd1dae8e8b893fdfeafbd1258f617bf74f22e71c9851d5991` |
| Windows speed shipping | `checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll` | `e65168591647a1a57a63b025326e28cdfb363b4fa184489c11ba7e27781eb783` |
| Android arm64 compact | `bin/android/release-v8/arm64/libgodottsx_runtime.so` | `84b4d31dac6d87dea243fa1532f84b4c62f8b928433a8c546c9a785c2d777bcd` |
| Android arm64 speed | `checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so` | `b7a55227720f2ed15172e2a1a97da671e32c836aa401677b1529cd911426977b` |
| Android x86_64 compact | `bin/android/release-v8/x86_64/libgodottsx_runtime.so` | `fc962d769a20bdf3623efa73d0322fa7f14fa6d479610573d900f4b20bc29932` |
| Android x86_64 speed | `checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so` | `5c1c73d4f2baf7e5fef2e4bcd3b1ee69716db61a52bfd2684a3d8eac474b9c38` |
| Android arm64 compact shipping | `checks/native-runtime-shipping/android/release-v8-shipping/arm64/libgodottsx_runtime.so` | `0cfea9f74f76bce179ec374025dc19f447732a0b4dee432a4786c398e084d923` |
| Android arm64 speed shipping | `checks/native-runtime-shipping/android/release-v8-speed-shipping/arm64/libgodottsx_runtime.so` | `c817e67d1fcbfc394b698ae97d8976c6af19f70e4771cc7d8d9fb09c380d8384` |
| Web | `bin/web/release/godottsx_runtime.wasm` | `a1934eb73ce59ffa03cee62e0c85b2160d7f26e25c981593edc2f4a757089e00` |

按照演示工程 `native-runtime-selection.json` 的 `bindingProfile=speed` 执行 `syncBinariesAndEditor`。Windows 的 debug、release 以及 Android 的 release/arm64、release/x86_64 共四个实际加载副本逐个命中 speed 来源哈希；Windows 两个发版安装副本及其 provenance 也与各自构建来源逐字节相同。compact 来源继续保存在 `release-v8`。22 份重新同步的 SDK 声明与 `dist/js-core` 逐字节相同。

## 首次交审记录（截至 e0215c11）

以下各项记录首次交审使用的提交、产物和测量结果。原生重编、R3 与 R5–R8 的最新状态见上文。

### A 批审核跟进

| 项目 | 提交 | 实现和验证 |
| --- | --- | --- |
| R1 | `468f5208` | README 与中文指南第 06 章改用批处理内核举例，并说明每次短调用的跨界成本。 |
| R2 | `646b69f5` | 纯函数 AOT 在生成代码时拒绝字符串关系运算。Web 与小游戏按模块记录失败，其余模块继续编译。 |
| R3 商业安全门禁 | `e0215c11` | 首次审核退出 1，compact 发版 DLL 新增明文触发断言。 |
| R4 | `3ef48f56` | `project-typescript.cjs` 优先解析工程随附的 SDK。工程缺少类型时，使用 Git 跟踪的 `dist/js-core`。 |

R2 的原始用例 `return a < b` 在两个参数均为字符串时生成了对 `AotStr` 的 C++ 比较，直到编译才报 `invalid operands to binary expression`。`compile-ts-aot.cjs` 现在在生成阶段拒绝字符串关系运算，`wasm-module-fallback.cjs` 为 Web 和小游戏按模块记录回退。覆盖这两处的用例位于 `pure-aot-semantics-regression.cjs` 和 `auto-aot-vector-struct-and-trim-regression.cjs`。

R4 回归在独立临时目录放置本版本的 22 个 SDK 声明文件，模拟干净检出。旧逻辑在该目录无法识别由 SDK 调度的内核。新逻辑在此处和在工程内提供 SDK 类型时，对四个内核的晋升以及继承的物理帧钩子给出相同结果。`node tests/aot-promotion-policy-regression.cjs` 通过。使用 CLI 的正常同步流程重新生成了演示 SDK，22 个本地声明逐个与 `dist/js-core` 的 SHA256 相等。`behaviour-runtime.d.ts` 的 SHA256 为 `95849bd49de19ed80be3e48f6535b5d115849965dd339e1c50115d64e005c9f3`。

### 生命周期、输入与属性

- C2、C6、C11、C13 由 `73591601`、`e277f028` 等提交实现。构建工具通过 TypeScript 类型检查器识别继承方法和箭头函数字段。编辑器开发运行会读取 `.godottsx/dev-lifecycle/<脚本路径>.json`，并校验脚本和基类源文件摘要。缺少有效元数据时使用 C++ 源码解析。统一名单含 `_ready`、`_process`、`_physics_process`、`_input`、`_exit_tree` 和 `_notification`。定义通知钩子的类保留在 V8，`OnPropertyChanged` 和 `OnReload` 仍按独立事件处理。
- `tests/gdclass-input-regression.cjs` 用真正的按键和鼠标事件验证 `_input`，可观察到 `key/65/true mouse/2/true`。它还验证基类继承、箭头函数、方法手动调用、退树与释放的先后顺序。没有通知钩子的样例在 speed 探针下记录到 `FRAME_JS=0/4`。迁移回归 `tests/gdclass-lifecycle-migration-regression.cjs` 覆盖构建报错和 `upgrade --dry-run`，热更新回归 `test:hotupdate-dual-vm` 通过。
- C4、C10 分别见 `ad8a5f1c`、`e036179f`。原生 AOT 数值字符串格式覆盖小数、负零和指数分界，GDScript 调用 TS 方法时能取得返回值。`tests/gdclass-aot-semantics-regression.cjs` 对比真实 V8 与 C++20 输出，包含 `0.30000000000000004`、`1e-7`、`0.000001`、`100000000000000000000` 和 `1e+21`。
- C7 在 `45cb6dd2` 将公开的按名称调用与 SDK 的 `__godottsxCallById` 分开，并更新 V8、QuickJS、JavaScriptCore、小游戏 SDK 及混淆保留名。`fb3ffa82` 记录原生库和 SDK 配套升级、重新导出旧包和重建热更新补丁的要求。
- C9、P5 在 `6d15e33e` 改为由脚本持有按 StringName 建索引的导出描述及可借用的属性列表。V8 在主线程的引擎读取发生时获取当前字段，按声明转换 Variant 并刷新缓存。非主线程读取返回缓存或默认值。TS 普通赋值仍由 JS 处理。`tests/gdclass-exported-properties-regression.cjs` 覆盖字段读写、信号重入、Tween 起点、节点复制、重新加载属性名单和六种声明类型。

C9 修复前，C++20 导出的整数字段返回 `9.0`，Godot 输出 `PROPERTY_TYPES=false`。重编后，compact 与 speed 的 C++20 导出测试均通过 `PROPERTY_TYPES=true`、`TWEEN=8.25`、`DUPLICATE=9` 和 `REENTER=37`。两次导出均核对审计，含 int、float、String 的 Counter 晋升 C++20，含 Vector3、NodePath、PackedScene 及 OnPropertyChanged 的 RichFields 按事件回调规则回退 V8。回归分别验证这两条实际执行路径。

C13 通过 `this.getScriptInstance(node, Class)` 取得挂在指定节点上的 TS 实例。一次性延迟使用 `this.context.setTimeout` 或 `wait()`，重复触发使用 Timer 节点的 `timeout` 信号。迁移说明位于 `doc/zhcn/03_component_and_lifecycle.md`。普通 `@gdclass` 中的小写 `update`、`physicsUpdate`、`input` 按普通方法处理。带 manifest 的旧式 bundle 仍通过自己的宿主派发。

C7 原始 compact 用例调用 `parent.call("add_one", 41)` 时收到 `Typed Godot method id must be numeric`。修复后的回归验证按名称调用返回 42，SDK 按编号取得的子节点数与按名称调用一致，缺失方法产生 Godot 自身的 `Invalid call. Nonexistent function 'absent_c7_method (via call)' in base 'Window'.`。`tests/gdclass-input-regression.cjs` 同时验证 C8，向 `Sprite2D.offset` 写入 `new Vector2(3, 0)` 时，TS 的 `item_rect_changed` 监听器在 setter 返回前读到 3。

### C14 商业导出预检

提交 `cb814056` 修改 `tools/godottsx-cli/godottsx-cli.cjs` 和 `tests/aot-export-fallback-regression.cjs`。修复前，导出真实演示工程所得 EXE 启动时找不到 `BasketballGameManager.ts`。新回归中，主场景引用 manifest 脚本时，`export-windows`、`export-android` 和 `protect-bundle` 均在调用外部工具或生成工作目录前以非零状态退出。错误包含场景、脚本、`external_bundle_manifest` 及两种处理方式。

移除场景引用并将同一 manifest 脚本留在工程后，Windows 和 Android 都导出成功。`node tests/aot-export-fallback-regression.cjs` 启动了 Windows 发版程序，验证回退后其他模块的晋升与实际运行结果。追加 `--android` 后生成 arm64 APK，审计记录了三个模块各自的回退原因和其余模块的晋升。两条命令均退出 0。

### C12 真实篮球场景

验收使用 `scenes/basketball/basketball_demo.tscn`。场景中的 `BasketballGameManager.ts` 和球上的 `BasketballBall.ts` 加载 `native-js/basketball/godottsx.bundle.json`，该 bundle 由 `sample-game/basketball/` 重新生成。测试给游戏处理松手时调用的 `shootBall(power)` 传入固定力度 `0.66`，由游戏实例化篮球并施加冲量。GDScript 观察器记录场景中两个 Area3D 的 `body_entered`，每球得分从游戏发出的 `basketball-ts-score-recorded` 读取。第四球离手后结束采样。

| 出手 | 进入 PrescoreTrigger | 进入 ScoredTrigger | 本球得分 | 累计 | 连续命中次数 |
| --- | --- | --- | ---: | ---: | ---: |
| 第一球 | 是 | 是 | 1 | 1 | 1 |
| 第二球 | 是 | 是 | 1 | 2 | 2 |
| 第三球 | 是 | 是 | 1 | 3 | 3 |

`JSGameManager.recordPrescore` 把球加入待计分集合。`recordScore` 只有在集合中找到同一球才移除它并执行 `score += 1`。第一球从 0 加到 1，第二球从 1 加到 2，第三球从 2 加到 3。表中连续命中次数由出手与计分事件计算，游戏自身只维护累计比分。开发包在 `--fixed-fps 30` 和 `120` 下均得到表中的序列，三球都先进入预判区，再进入得分区。

旧版对照使用提交 `35190ea1` 的 Windows compact DLL、selection 文件、场景、脚本、SDK 和资源生成器。在临时目录解出该提交的 `sample-game/basketball`、`js-core`、`dist/js-core` 和对应的构建工具，用该提交的 `tools/godot-native-js-resources/build-godot-native-js-resources.cjs --out <临时项目>/native-js/basketball` 生成完整资源。生成步骤会创建 Git 未跟踪的 `node_modules/godottsx/godot.js` 转发模块。临时工程按当前测试的 `prepareProject` 配置同一个观察器，把旧 DLL 放入 Windows 的 debug 和 release 加载目录，再用 Godot 4.6.2 运行 `--headless --fixed-fps 30`。四次出手均执行，前三球各自依次触发两个区域，游戏计分事件数为零。该运行验证了这个提交的行为，未测量更早版本。

发版测试在临时副本中使用演示工程的 `export_presets.cfg` 和自定义模板。Godot 执行 `--headless --export-release "Windows Embedded JS"` 后，测试按已有发版流程把 DLL 安装到 `.gdextension` 声明的相对路径，从导出目录启动 EXE。在 30 和 120 FPS 下均记录到表中六次进区、三次加分和第四次出手，与两次开发运行一致。独立的无头场景验收输出 `Godot Puerts Basketball migration headless validation passed.`。

一次门禁运行中，第一球结算后又进入一次 ScoredTrigger，累计比分仍为 1。回归按球核对两个区域的首次进入顺序，并核对整场全部计分事件，因此额外加分仍会使测试失败。

### 原生调用与节点生命周期

- P1、H1（`70b5b889`、`021663d3`、`6f7393b8`）。CLI 安装和 SCons 的 Windows、Android V8 默认使用 speed。两种配置均可显式选择。compact 也按元数据启用帧钩子。控制台排空和堆采样移到按帧汇总的路径。正常安装流程按 selection 为 Windows debug、release 和 Android 两个 ABI 安装加载副本，并保留仓库中其他工程会读取的 compact 来源。`test:v8-multithreading` 覆盖两个配置的安装、开发与发版运行，四组均通过。
- P2（`0fc80805`）。`v8_worker_pool.cpp` 只为实际出现的字符串参数准备字符串存储。`godottsx_bundle_crypto.cpp` 在有卸载方等待时才唤醒等待者。自动晋升的规则沿用 A 批的 `256b633f` 和 `c3428ba2`。微基准分别比较保留在 V8 的短函数、显式 AOT 短函数和自动晋升的数值循环。
- C8、P6（`63eca0b4`）。`v8_fast_vector_bridge.cpp` 中使用普通 V8 回调执行向量 setter，使原生 setter 可以按 Godot 的语义发信号。桥按类和方法缓存无法使用的绑定计划。`scalarize-ts-vectors.cjs` 从写入候选中排除有可选参数的 setter。`tests/gdclass-node-state-regression.cjs` 读取探针的绑定查找数和 Local 句柄数，最后检查 100 万次 `Control.position` 写入后的值。
- P4（`117efd5c`、`a3c553ad`）。`v8_typed_object_arena.cpp` 每批最多核对 32 个节点，按场景树变动和解绑世代使缓存失效。`godottsx_runtime.cpp` 在主循环就绪后连接场景树监听器。原探针 `nodeStateQueryCount` 继续累计逻辑查询，新探针 `nodeStateUncachedQueryCount` 只累计需要实际检查的节点。回归中 TS 创建 1000 个节点，其中 100 个启用帧回调。修复前连续七次采样的实际查询从 25960 增至 37960，每帧增加 2000。

P4 的旧控制器及汇总脚本已丢失。按修订工单，`1273a5a6` 改用受版本管理的场景定义、准备函数、实际调用和清理函数。单轮入口为 `node tests/run-windows-v8-public-gdextension-bounded-nontiming.cjs`，全量入口为 `node tests/run-windows-v8-public-gdextension-current-full-nontiming.cjs`。新入口不依赖旧机制运行目录。它核对定制 Host 文件及 SHA256，并从当前源码生成 SDK。每轮记录场景名、调用次数和业务结果，分别校验两个变体的退出队列、活跃记录和 Host 绑定。pin 计数按原有接口只在 test-probes 暴露。新启动器的结果不可与 93.283 等历史结果直接比较。单独对生成器输出做了字节比较，原有正式测量入口默认生成的 JS 与修改前完全相同。

在 `a3c553ad` 的构建上，探针显示每批 32 条记录全部通过校验，但未取得场景树观察器，实际查询仍每帧增加 2000。运行时头文件在引入公共 GDExtension 的宏定义之前便判断该宏，编译结果缺少 `_on_scene_tree_node_removed`。`fcd4087e` 修正宏的可见性，所有引用运行时类型的翻译单元都能看到同一份声明。

重编 speed 探针后，1000 个已入树节点中 100 个开启帧处理。第 12 至 18 帧，逻辑查询依次为 25960、27960、29960、31960、33960、35960、37960，实际检查七次均为 3960。`node tests/gdclass-node-state-regression.cjs` 同时输出 `VECTOR_WRITES=1/0/0`，分别是最后一次 Control.position 写入后的 x 值、额外绑定查找数、存活 Local 句柄增量。

H1 的三个历史目标文件 `dbg.obj`、`rfc.obj` 和 `test.obj` 在基线和最终工作区均已不存在。`git check-ignore -v -- dbg.obj rfc.obj test.obj` 三项均匹配根目录规则 `/*.obj`。

P4 的两个变体都必须返回 `teardownCompleted=true`、`sessionStarted=false`。`270cd78f` 在排空 receiver pin 链表后检查原生计数，非零时清理直接失败。release 由此通过完成状态断言 pin 归零，test-probes 还逐项检查 `receiverTurnPinCount=0`。节点回归只安装经过 provenance 校验的 Windows speed 探针 DLL。用进程内的文件查询替身模拟缺失定制 Host，两个变体开始前即报错并列出完整的 `.tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe` 路径。

`270cd78f` 上的全量非计时入口退出码为 0。release 与 test-probes 各跑 25 个场景 × 40 轮。将各自 `route-results.json` 的 `rounds` 用 `JSON.stringify` 序列化，两份 SHA256 均为 `fdee478079d281cb201b4a497746e552861a4c1befaac449f2bd75022ee9931d`。两边的 `activeRecordCount`、`callbackSlotActiveCount`、原生销毁/GC/引用转换/信号释放队列、`engineObjectHostLiveBindingCount`、Variant 记录和队列均为 0，探针的 `receiverTurnPinCount` 为 0。原始双变体记录和七帧节点结果保存在本机 `.generated-checks/windows-v8-public-gdextension-full-nontiming/routes-9eF8XS/`，可用全量入口重新生成。

### 门禁范围和基线复现

首次交审时，`package.json` 的 npm 入口名称与 `e29590f1` 一致。篮球计分、生命周期输入、导出字段等回归接在 `test:full-stack-performance-optimizations`，C14 复用已有的 AOT 导出回归。

- 完成 H1 安装后再次运行 P4 全量入口，退出码为 0。双变体结果在本机 `.generated-checks/windows-v8-public-gdextension-full-nontiming/routes-qEq32n/`。两次完整运行、每个变体各 1000 条业务记录的 SHA256 均与上文相同。
- `npm run test:full-stack-performance-optimizations` 在最终安装后退出 0。篮球四组均输出 `scores 1, 2, 3`，compact 和 speed 都通过开发、发版、C++20 和探针输入测试，探针均输出 `FRAME_JS=0/4`。导出字段的两种配置各自通过开发和 C++20 验证。
- 在 `95dc14fb` 上，`npm run test:cross-platform-stage` 退出 0。Android compact 和 speed 各导出一份双架构 APK，包内两份库的哈希均与对应构建相等。微信、抖音包验证及真实 WebGL2 投篮回归均通过。复验前，把 `GODOTTSX_GODOT_PROJECT_PATH` 指向演示工程，依次执行 `npm run package:wechat-minigame`、`npm run package:douyin-minigame` 生成当前提交的小游戏包，再清除此变量并运行跨平台门禁。校验器会核对包内的源码提交号。
- `npm run check`、`test:zero-constraint-optimizations`、`test:breakthrough-trifecta`、`test:developer-guide-patterns`、`test:cross-platform-multithreading`、`test:v8-multithreading`、`test:high-performance-path-gates`、`test:windows-v8-active-route`、`test:project-doc-status`、`test:source-chinese-readability` 退出码均为 0。项目文档门禁已用 `270cd78f` 重编的 speed 和 test-probes 哈希复跑。
- `test:mobile-shipping-and-jsc` 在最终安装后退出 0。Android APK 为 50.80 MiB，保留 29 个类。iOS 检查返回 `iosMachOVerified=true`、`jscWorkerPoolCpp20Verified=true`。本机 `adb devices -l` 设备列表为空，本批未在 Android 或 iOS 真机上运行。
- `test:v8-speed-correctness` 退出码为 1。在启动运行期子测试前，`tests/helpers/v8-static-required-object-source.cjs` 校验历史夹具 SHA256 失败。单独用 `git show e29590f1:<路径>` 提取当时的入口、第一项回归、该 helper 和 `tests/fixtures/v8-static-required-object-source.json` 到空目录，执行当时的入口，同处退出 1。基线 Git 文件的 SHA256 为 `3155350b5b28c125d08ed29bb6dc00ad70fcaff98c45bf14880b3d2fa6cbedf5`；门禁固定值为 `1d2f77f6557a6a71f6b2220082dbb9da7c2477b9afd4cb64d231f421c7a960ca`。Windows 工作区使用 CRLF 时实测为 `d92d1b2b8df113b19a61af7b282252f7a1395d12a15580c86d76af2dacf86466`。封存校验维持原值。
- E1 正式 GodotJS 对比未获授权。`projects/basketball-comparison/` 维持原有 SDK 和原生库。该次交审后的 R3 结果见本报告首段。

`62ddc24b` 上重新运行 `npm test`，退出码为 1。当前工作区实际哈希为 `72dfae5c1a5ad619d29b6ea4fbfed2e2a4d101d9f5733a5298c7d4b5ed5a3fdd`。`godot-cpp` 补丁链已通过，下一项 `v8-typed-object-arena-regression.cjs` 在读取 `v8-object-token-index-source.json` 时退出。复现方法是在空目录用 `git show e29590f1:<路径>` 按原始字节写入该测试、`tests/helpers/v8-object-token-index-source.cjs` 和 `tests/fixtures/v8-object-token-index-source.json`，再用 Node 运行该测试。基线夹具 SHA256 为 `21fbd1a58380d0ab39af3a12a26424c42ef1c272fc14eeca8fb26b7974fbdd2d`，测试锁定值为 `3837c2b615878ccb41836c882b7c06c0884082428935b799bf6993f63732276d`。基线子测试也以 1 退出。两个汇总门禁在各自第一处错误之后的步骤没有随汇总命令执行。

### B 批提交索引

审核基线为 `e29590f1`，A 批首次交付为 `80fd7275`。表内按功能归集 B 批的提交，`git show --stat <提交>` 可查看每次改动的文件。

| 工单项 | 状态 | 提交 |
| --- | --- | --- |
| R1、R2、R4 | 已修复 | `468f5208`、`646b69f5`、`3ef48f56` |
| C2、C6、C11、C13 | 已修复 | `73591601`、`e277f028` |
| C4、C10 | 已修复 | `ad8a5f1c`、`e036179f` |
| C7 | 已修复 | `fb3ffa82`、`45cb6dd2` |
| C8、P6 | 已修复 | `63eca0b4`、`9a247f35`、`8c4b0d0d` |
| C9、P5 | 已修复 | `6d15e33e` |
| C12 | 已修复 | `35190ea1`（原验收撤回）、`e277f028`、`85151f02`、`4b61aad7`、`8ad335d9` |
| C14 | 已修复 | `cb814056` |
| P1、H1 | 已修复 | `70b5b889`、`021663d3`、`6f7393b8`、`4ded3510`、`62ddc24b`（运行库和 provenance）、`95dc14fb`（Android 门禁） |
| P2 | 已修复 | `0fc80805` |
| P4 | 已修复 | `117efd5c`、`a3c553ad`、`1273a5a6`、`fcd4087e`、`479e3e8d`、`f2136758`、`270cd78f` |

### P1、P2、P5 的测量方法

`node tests/gdclass-runtime-benchmark.cjs` 在同一无头场景挂载 1000 个脚本节点，其中 100 个实现 `_process`。以固定 60 FPS 驱动逻辑，预热后用 Godot 的单调时钟采 90 个实际帧间隔，取中位数和第 95 百分位。随后做五组 10 万次 `Object.get("value")`，记录每组耗时及读取值之和。被读取的节点在每次 `_process` 中执行 `value += dt`。旧 V8 五组校验和均为 100000，对应缓存的初值 1。C9 修正后读到运行中的字段值。修复前留存的 compact DLL 的 SHA256 为 `67559161287671b89860cb06caf18e830dfdf2233d37b074ca20898370f7cd2d`，speed 为 `e231282ec3c612cd234b7e4ebc11a3d5f1729c50356156283664051fc1c50065`，两者均与留存的 provenance 相符。

| 配置 | 测量 | 开启 `_process` 的节点数 | 实际帧间隔 P50（µs） | P95（µs） | 10 万次 `Object.get` 中位（µs） |
| --- | --- | ---: | ---: | ---: | ---: |
| compact | 修复前 | 1000 | 901277 | 2094031 | 72979 |
| compact | 修复后 | 100 | 38563 | 67416 | 566621 |
| speed | 修复前 | 100 | 45210 | 86397 | 74873 |
| speed | 修复后 | 100 | 47206 | 66956 | 453074 |

复测命令退出 0。两种配置现在都只有 100 个活动节点。旧采样时本机有其他负载，这组帧间隔只描述两次实测。C9 修复后，五组读取的和均为 `283333.333333547`，符合 110 次固定帧更新后的字段值约 `2.8333333333`。尽管 P5 按 `StringName` 建了索引，包含获取当前 JS 值在内的读取总成本，compact 达到旧值的 7.76 倍，speed 达到 6.05 倍。

`node tests/aot-promotion-benchmark.cjs` 比较 100 万次短函数调用，并分别在 V8 和自动晋升的 AOT 内核中对 32768 个数求平方和，重复 1024 次。测试核对两条路径的结果及审计报告实际晋升的模块。A 批时，短函数的 V8 中位为 13 ms，显式 AOT 为 276 ms。

| 最终 speed 发版包的工作量 | V8 五次（ms） | AOT 五次（ms） | 两者中位（ms） |
| --- | --- | --- | --- |
| `computeHitDamage`，100 万次短调用 | 63、48、65、56、56 | 517、490、473、511、496 | 56 / 496 |
| `Float64Array` 平方和，1024 × 32768 | 129、133、123、105、116 | 107、103、107、105、106 | 123 / 106 |

两条路径的短函数校验和均为 `153478809.13001734`。审计确认普通短函数保留在 V8，显式 `.aot.ts` 版本进入原生，循环内核自动晋升。自动晋升内核的中位耗时断言通过，命令退出 0。

### 原生构建和 H1 安装核验

Windows 六个变体、Android 两个 ABI 各两种配置及 Web 共 11 个构建均已完成。逐个计算文件 SHA256，核对同目录 provenance 的 `artifactSha256`，并通过仓库的 `assertNativeRuntimeArtifactProvenance` 校验当前构建输入。Windows 与 Android 的 `sourceFingerprint` 为 `3531442114f810d04874e7828f98cab81596c2657d28b19fa9b2b675f17e0056`，Web 为 `0697e6e050a1ae60c761810e863e7fbe569840defdbbeab005a6dae06743c1c3`。

| 产物 | SHA256 | 构建文件与 provenance |
| --- | --- | --- |
| Windows compact | `ba42a6167ef61dd439871f91a09c3ed4d64077a123c4f705526e859043a4ab53` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll` · [provenance](godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll.provenance.json) |
| Windows speed | `4beefdaa87222fb1649b1bf1edcc7f5d0702122243f098a2db1abe00d1b5f8f2` | `.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll` · [provenance](.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json) |
| Windows compact probes | `5c7f6003f88a92753e5f6d4ef4fba6a2df038774cd15454538ebf25eb35cfaed` | `.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll` · [provenance](.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll.provenance.json) |
| Windows speed probes | `12c9f17c1726544f3f5b850db4efc9e40eab36d074dcf34a4312f55c0c29a8f5` | `.generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll` · [provenance](.generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll.provenance.json) |
| Windows compact shipping | `3b6897b2cb7d71e05326dbdbf01b42940a484517f9acf2af4e72a0f8bb2d2196` | `.generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll` · [provenance](.generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll.provenance.json) |
| Windows speed shipping | `885ba8dd30c74d68d93c043adb6cc5c9ce4be8ee1fad42ca64948a1b47804111` | `.generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll` · [provenance](.generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll.provenance.json) |
| Android arm64 compact | `4749bd6b1ffe982e86b13ffd155380df251e7075290ddc2f0b103ed7400d2333` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/arm64/libgodottsx_runtime.so` · [provenance](godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/arm64/libgodottsx_runtime.so.provenance.json) |
| Android arm64 speed | `a835362e02f6a2bc166e167d9072cda9db9f4cffd3284a9ad65902c0bbe0a2c6` | `.generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so` · [provenance](.generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so.provenance.json) |
| Android x86_64 compact | `ec821f7152bf551f164cfe7fcf07db989643fa75e510aa65de61e1111e447f1e` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/x86_64/libgodottsx_runtime.so` · [provenance](godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/x86_64/libgodottsx_runtime.so.provenance.json) |
| Android x86_64 speed | `c06f278c185141aaed6c1de1a32945196f8cb585401a85390f685cf35587b4c2` | `.generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so` · [provenance](.generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so.provenance.json) |
| Web | `ce4fc2aac752e2492a5d0948d04861331ca1ee3daa3a1f9d4fe27505c6611504` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm` · [provenance](godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm.provenance.json) |

最后一次原生重编结束后，正常的 `syncBinariesAndEditor` 按演示工程 selection 的 `speed` 安装。Windows `bin/windows/debug` 和 `release` 中的 DLL 均与 Windows speed 构建相同。Android `bin/android/release/arm64` 和 `x86_64` 分别与上表同 ABI 的 speed 构建相同。四个实际加载副本的 SHA256 均等于其 provenance 记录，`bin/windows/release-v8` 与 `bin/android/release-v8` 保留 compact 构建。Windows 发版库安装在 `bin/windows/shipping/{compact,speed}`，两份 DLL 及各自的 provenance 都逐字节核对了构建来源。上述 `bin` 目录位于 `godot-js-bridge-demo/addons/godottsx_runtime/`。

最后复跑跨平台门禁时，旧 Android 验证脚本把两个已安装的 speed 库覆盖成 compact。`95dc14fb` 移除这两次写入，改为读取演示工程 selection，逐个比较实际加载库的哈希和配套 provenance。使用已被旧脚本覆盖的安装，新的校验在 arm64 上退出 1，实得 `4749bd6b…`，应为 `a835362e…`。随后按原 selection 执行 `syncBinariesAndEditor`，重新核对了 11 个构建来源及所有安装副本。

源码级里程碑位于 `docs/project/windows-v8-runtime-status.md` 末尾的 93.343。`.generated-checks/` 下的原始记录保存在构建机，可通过表中的来源和工单第 5 节的命令重新生成。
