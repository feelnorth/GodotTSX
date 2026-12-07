# GodotTSX 非 Apple 跨端同步源码审计与架构决策（Android V8 + Web / 微信小游戏 / 抖音小游戏）

**决策日期：2026-11-30。前置里程碑：** Windows V8 公开 `GDExtension` 版（`d6662409`）已完成 25 场景 `125/125` 全胜、3D 篮球实际项目 `7/7` 全胜及 30 分钟三并发官方导出模板长稳闭合（`windowsCanonicalCommercialClosed = true`，`blockers = []`，详见 `windows-v8-runtime-status.md` `93.289`—`93.290`）。按项目主线与用户明确指示，除 macOS / iOS 外开启跨端同步推进。

---

## 1. 推进范围与双轨跨端架构裁决

基于 `godottsx-platform-assumption-verification-2026-09-04.md` 与 `godottsx-final-architecture-and-handoff-2026-09-04.md` 已核验的平台边界，非 Apple 目标平台分为两条正交但共享同一上层 TypeScript API / 生成绑定语义的交付轨道：

| 目标端 | 运行时形态 | JS 引擎与版本 | 引擎接入边界 | 构建 Profile 策略 |
| :--- | :--- | :--- | :--- | :--- |
| **Windows x86_64**（已封版基准） | 原生 `GDExtension`（`godottsx_runtime.dll`） | 嵌入式 `V8 13.6.233.17`（`wee8.lib`） | 官方 Godot `4.6.2` 公开 `GDExtension`（`public-gdextension-v1`） | `speed`（默认交付）+ `compact` |
| **Android（`arm64-v8a` + `x86_64`）** | 原生 `GDExtension`（`libgodottsx_runtime.so`） | 嵌入式 `V8 13.6.233.17`（`libwee8.a`） | 官方 Godot `4.6.2` 公开 `GDExtension`（`public-gdextension-v1`，零重编引擎） | 同时提供 `speed`（64 类快槽 + 高性能直调）与 `compact`（紧凑小包体默认）双模式 |
| **Web（HTML5 `wasm32`）** | Emscripten `SIDE_MODULE=2`（`godottsx_runtime.wasm`） | 浏览器原生宿主 JS 引擎（不重复打包 V8 到 WASM） | 官方 Godot `4.6.2` `web_dlink_nothreads_release` + 线性内存 `Typed ABI v2` | 单一紧凑 WASM 侧模块 + 共享 Typed ABI 桥接 |
| **微信小游戏 / 抖音小游戏** | `wasm32` 侧模块 + `wechat-host` / `douyin-host` | 微信 / 抖音宿主原生 JS 引擎（无 `eval` / 动态 `Function` 依赖） | 线性内存 `Typed ABI v2`（`dispatch_v2` / `resume_v2` / 容器批量读写） | 与 Web 共用 `godottsx_runtime.wasm` + 平台专用宿主适配层 |

**明确排除范围：** macOS、iOS、`JavaScriptCore` 及桌面 `Node.js` 原生后端不在本阶段范围内。

---

## 2. 源码逐层审计结论（实测代码核对）

### 2.1 `native/godottsx_runtime` 中的 `#if defined(_WIN32)` 历史冻结宏分类

在 Windows 单端攻坚期，源码树中共存在约 185 处 `#if defined(_WIN32)` 条件编译，经逐文件源码审计分为两类：

1. **真正依赖 Win32 / Win64 OS 原语的底层分支（保留 `#if defined(_WIN32)` 并补齐 Android / POSIX 等价实现，共 12 处）：**
   - `core/godottsx_public_object_api.cpp`：`AcquireSRWLockExclusive` / `ReleaseSRWLockExclusive` 轻量排他锁（非 Win32 已具备 `std::mutex` 分支）；Win64 `__readgsdword(0x48)` 线程 ID 快读（Android Bionic 可使用单指令 TLS 读取的 `static_cast<uint32_t>(gettid())` 实现同等级别的零系统调用主线程快检 `GodotTSXPublicMtTreeFastState`）；
   - `core/godottsx_native_variant_arena.cpp`、 `core/godottsx_variant_cell_store.h`、 `backends/v8/v8_typed_object_arena.h`、 `backends/v8/v8_typed_bindings.cpp`：`__readgsdword(0x48)` / `GetCurrentThreadId()` / `_InterlockedExchange64`（已有 `std::this_thread::get_id()` 与 `std::atomic` 跨平台分支，Android 64 位可同步启用 `gettid()` 标量线程 ID 快检）。
2. **仅因历史“阶段性只开放 Windows V8”而写的特性门禁宏（抽离为统一能力宏 `GODOTTSX_V8_PUBLIC_TARGET`，共约 173 处）：**
   - `core/godottsx_build_config.h` 与 `core/godottsx_public_gdextension.h`：此前 `#if defined(_WIN32) && GODOTTSX_RUNTIME_VARIANT_V8` 才启用 `GODOTTSX_PUBLIC_GDEXTENSION = 1` 与 `public-gdextension-v1`，导致 Android V8 错误落入已退役的 `engine-object-host-v1` 分支；
   - `core/godottsx_runtime.{h,cpp}`、`godot/godottsx_script.cpp`、`godot/godottsx_script_instance.cpp`、`core/godottsx_typed_binding_registry.{h,cpp}`、`backends/v8/v8_runtime.{h,cpp}`、`backends/v8/v8_lifecycle_dispatch.cpp`、`backends/v8/v8_fast_console.cpp`、`backends/v8/v8_typed_bindings.cpp`、`backends/v8/v8_typed_object_arena.{h,cpp}`：64 类单态 `ScriptInstance` 分发表、动态扩容热槽位表、V8 Arena 代际回收与 `speed` 高性能直调路径均完全基于标准 C++20、公开 `GDExtension` C 接口与 V8 64 位 API，无任何 Win32 API 依赖；
   - **架构决策：** 在 `godottsx_build_config.h` 中定义 `#define GODOTTSX_V8_PUBLIC_TARGET ((defined(_WIN32) || defined(__ANDROID__)) && GODOTTSX_RUNTIME_VARIANT_V8)`（64 位小端目标静态断言 `sizeof(void *) == 8` 保护）。在 Windows x64 上所有宏展开结果与修改前 100% 等价，同时将完整的 `public-gdextension-v1` 生命周期安全契约与 `speed` / `compact` 双模式零损赋能给 Android `arm64-v8a` 与 `x86_64`。

### 2.2 Android NDK 与 `puerts-backend-v8`（`13.6.233.17`）ABI 核验

经本机工具链与静态库符号实测核对：
- **NDK 与 SDK**：本机 `D:\soft\androidSDK\ndk\28.1.13356709` 与 `.tools/godot-cpp/tools/android.py` 默认 `ndk_version = "28.1.13356709"` 完全匹配，`minSdk = 24`，`JDK 17` 位于 `D:\soft\java17`；
- **V8 指针压缩与 RTTI 一致性**：经 `llvm-nm` 检查 `.third_party_cache/puerts-backend-v8/v8_13.6.233.17/Lib/Android/{arm64-v8a,x64}/libwee8.a`，确认未启用 `PtrComprCageBase`（无指针压缩、无 V8 Sandbox），且 V8 静态库以 `-fno-rtti` 构建；因此 Android V8 构建保持 `-std=c++20 -fexceptions -fno-rtti`（避免 `v8_inspector::V8InspectorClient` 的 `typeinfo` 未定义符号），链接 `wee8` 与 `log`；
- **Android 15+ 16KB 页对齐与包体裁剪**：链接阶段显式注入 `-Wl,-z,max-page-size=16384`、`-Wl,--gc-sections` 及 Release 符号裁剪 `-Wl,--strip-debug`（配合 `-ffunction-sections -fdata-sections`），确保产出的 `libgodottsx_runtime.so` 原生满足 Android 15+ 16KB 内存页要求并最小化 APK 包体体积。

### 2.3 Web（`wasm32`）与微信 / 抖音小游戏链路核验

- **C++ / WASM 侧**：`native/godottsx_runtime/SConstruct` 与 `web/godottsx_typed_abi_v2.cpp` 通过 `.tools/emsdk` 构建 `SIDE_MODULE=2` 动态侧模块 `godottsx_runtime.wasm`（`threads=no`，适配小游戏与免 `SharedArrayBuffer` 托管环境），导出 `_godottsx_runtime_library_init` 与 `_godottsx_typed_abi_*_v2` 11 个符号，并由 `canonicalize-side-module-wasm.cjs` 规范化侧模块自定义段；
- **JS 宿主桥接侧**：`mini-game-host/shared-sdk`、`wechat-host`、`douyin-host` 通过线性内存字节流协议驱动全部 Godot Typed API 与容器批量读写，全程无 `eval` / `new Function`，严格满足微信与抖音真机审核要求。

---

## 3. 工程化隔离与验收门禁设计

1. **Windows 封版基线归档保护**：先将已通过 30 分钟长稳与综合商业闭合的 `d6662409` / `27a0f00c` 二进制及 provenance 完整归档备份至 `.generated-checks/sealed-baseline-d6662409-20261130/`；宏解耦后同步刷新 Windows `release` / `test-probes` 新鲜度证明并验证零行为退化。
2. **构建产物目录严格隔离**：
   - Android `speed`：`.generated-checks/native-runtime-speed/android/release-v8-speed/{arm64,x86_64}/libgodottsx_runtime.so`（附 `.provenance.json`）
   - Android `compact`：`godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/{arm64,x86_64}/libgodottsx_runtime.so`（附 `.provenance.json`，并同步导出测试工程所需的默认架构路径）
   - Web `wasm32`：`godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm`（附 `.provenance.json`）
3. **跨端自动化验收门禁（`npm run test:cross-platform-stage`）**：
   - 默认 `npm test` 保持指向 `test:windows-v8-development-stage` 不混入跨端耗时构建；
   - 新增独立跨端构建脚本与 `test:cross-platform-stage` 门禁，覆盖：
     1. Android `arm64` + `x86_64` × `speed` + `compact` 四份 `.so` 的 ELF 头、导出入口符号 `godottsx_runtime_library_init`、无未解析 `godottsx_*` 私有引擎符号、`16384` 字节页对齐及包体对比核验；
     2. 官方原版 Godot `4.6.2` `--headless --export-release` 导出签名 Android APK（分别验证 `compact` 与 `speed` 打入 `lib/arm64-v8a/libgodottsx_runtime.so` / `lib/x86_64/libgodottsx_runtime.so`，且 `assets/` 零冗余二进制泄漏）；
     3. Web `godottsx_runtime.wasm` 侧模块构建、官方 Godot `4.6.2` Web 导出、WASM 线性内存 `Typed ABI v2` 会话回归，以及微信小游戏（`validate-wechat-minigame-package.cjs`）与抖音小游戏（`validate-douyin-minigame-package.cjs`）完整分包结构与零 `eval` 合规校验。

## 5. 实测落盘结果（2026-11-30）

- **统一 V8 来源指纹：** `sourceFingerprint = 927eac99fe9d3fb4ce029d59b1b80528e095744c572f8d9732545660ef37b7a4`（`121` 项编译源码 / `1,274` 项构建输入），同时产出 Windows `speed`（`release` `414d169e…`、`test-probes` `044bc78b…`）与 Android `arm64-v8a` / `x86_64` 的 `compact`（`a9fd6e76…` / `9fad72ca…`）及 `speed`（`e82c8bd8…` / `f68452c3…`）共 6 份公开 `GDExtension` 原生库；
- **Web 侧模块与小游戏双端包：** `godottsx_runtime.wasm` SHA256 `f8bf050eafc467139cf9b4d46f6d37bb83d24289ff5097fb74cd8f88594b37f5`（`46,036,236` 字节），完成官方 Godot `4.6.2-stable` Web 导出、Chrome Headless 真实 WASM `Typed ABI v2` 会话验证，以及微信小游戏包与抖音小游戏包全量契约验收（详见 `docs/project/windows-v8-runtime-status.md` `93.291`）。
