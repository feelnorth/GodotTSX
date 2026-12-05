# JsBradge Windows V8 商业发布代码保护源码审计与架构决策（2026-12-04）

**决策日期：2026-12-04。前置约束：** 严格遵守 `SKILL.md` 与 `windows-v8-runtime-status.md` 确立的路线边界——**100% 基于官方原版 Godot `4.6.2` 编辑器、官方导出模板（`windows_release_x86_64.exe`）及公开 `GDExtension` 接口（`public-gdextension-v1`）**，零引擎重编、零导出模板定制；同时完整保留开发期编辑器体验（CDP `9229` 断点调试、VS Code 一键 `F5`、单模块原子 `HMR`）与既有性能/生命周期门禁兼容性。

---

## 1. 现状暴露面源码逐项审计

针对当前仓库 Windows 交付链路的逐文件核查，识别出四处代码暴露面：

1. **原始 `.ts` 源码与内嵌源码的 `.js.map` 随 `.pck` 明文落盘：**
   - 场景 `.tscn` 通过 `[ext_resource type="Script" path="res://scripts/.../*.ts"]` 挂载脚本，运行期由 `godot/jsbradge_script_resource_loader.cpp` 读取文件并调用 `parse_jsbradge_script_metadata` 提取 `@gdclass`、`@gdexport`、`@gdsignal` 与生命周期钩子元数据。因历史流程直接依赖读取 `.ts` 文本，导出脚本被迫将完整 `.ts` 业务源码打入 `Game.pck`。
   - `tools/jsbradge-cli/jsbradge-cli.cjs` 在 `--release` 模式下默认仍开启 `sourcemap: true` 与 `sourcesContent: true`，导致完整 TypeScript 原文写入 `.js.map` 并随包分发。
2. **官方导出模板下 `.pck` 未加密，明文 `.js` 可秒级解包：**
   - 官方 `windows_release_x86_64.exe` 不含自定义 `SCRIPT_AES256_ENCRYPTION_KEY`，无法启用 Godot 内置 `encrypt_pck`；使用开源 `GDRE Tools` 可直接提取 `res://bundle/*.js` 明文。
3. **运行期直接编译明文 JS，内存常驻可读脚本源码：**
   - `core/jsbradge_runtime.cpp` 与 `backends/v8/v8_runtime.cpp` 直接从 `FileAccess` 读取 UTF-8 字符串交由 `v8::Script::Compile` 及 `(0, eval)` 编译，V8 堆内存与 `Function.prototype.toString()` 均保留完整源码文本。
4. **发布库未物理剥离 CDP 调试服务与环境变量触发入口：**
   - `core/jsbradge_runtime.cpp` 的 `maybe_auto_start_cdp_inspector()` 未在发布二进制编译期剔除；外部用户通过注入环境变量 `JSBRADGE_INSPECTOR_PORT=9229` 启动 `Game.exe` 即可拉起 `backends/v8/v8_cdp_server.cpp` WebSocket 调试器导出脚本或篡改内存，且 `ClassDB` 仍公开绑定了 `start_cdp_inspector`、`evaluate_debug_expression`、`poll_hot_reload` 等调试入口。

---

## 2. 四层商业加固架构裁决

基于用户确认的三项核心决策（**V8 无源码字节码 + AEAD 加密包 `.jse` + `.ts` 零源码元数据桩**、**独立 `shipping` 编译变体物理剥离调试机器码**、**同时接入 Godot `EditorExportPlugin` 与 `jsbradge` CLI**），确定如下工程架构：

### 2.1 独立 `shipping` 原生构建变体（`JSBRADGE_SHIPPING=1`）

1. **构建与产物路径隔离：**
   - 在 `native/jsbradge_runtime/SConstruct`、`build/scons/output_paths.py`、`tools/native-runtime-build-toolchain/build-windows-v8.cjs` 与 `native-runtime-artifact-freshness.cjs` 新增可选布尔构建轴 `shipping`（默认 `false`；默认描述符在 `shipping=false` 时不附加额外字段，保持与既有 `.provenance.json` 及新鲜度回归 100% 兼容）。
   - 编译中间目标隔离于 `.tools/o/windows/template_release/x86_64/{v8-shipping,v8-speed-shipping}/`；输出 DLL 与 provenance 隔离于 `.generated-checks/native-runtime-shipping/windows/{release-v8-shipping,release-v8-speed-shipping}/jsbradge_runtime.dll`，并同步至插件套件 `bin/windows/shipping/{compact,speed}/jsbradge_runtime.dll`。
2. **机器码级攻击面擦除（`#if !JSBRADGE_SHIPPING`）：**
   - 整文件编译期剥离 `backends/v8/v8_cdp_server.cpp` WebSocket/TCP 监听逻辑与 `backends/v8/v8_inspector_debug.cpp` Inspector 会话挂载；
   - 彻底关闭 `JSBRADGE_INSPECTOR_*`、`JSBRADGE_HOT_RELOAD`、`JSBRADGE_NATIVE_TRACE` 环境变量读取；
   - 从 `JsBradgeRuntime::_bind_methods()` 物理移除 `start_cdp_inspector`、`stop_cdp_inspector`、`get_cdp_inspector_status`、`set_hot_reload_watch_enabled`、`poll_hot_reload`、`set_debug_breakpoint`、`pause_debugger`、`inspect_debug_variables`、`evaluate_debug_expression`、`debug_snapshot` 等全部调试/REPL 方法绑定（即使攻击者将 `Game.exe` 替换为官方 Debug 模板也无法唤起任何调试能力）；
   - **强制受保护包门禁**：`JSBRADGE_SHIPPING=1` 下 `prepare_bundle_source_image` 仅接受通过 AEAD 认证校验的 `.jse` 加密字节码容器，严禁回退加载外部明文 `jsbradge.bundle.json` 或明文 `.js` 模块，阻断旁路脚本替换注入。

### 2.2 免重编 C++ 的“一项目一密钥”二进制烙印与 `ChaCha20-Poly1305` 认证加密容器（`.jse`）

1. **解决预编译 GDExtension 分发密钥共享问题：**
   - 下游业务工程直接使用预编译 `jsbradge_runtime.dll`，不要求本地安装 MSVC / SCons。
   - 在 `core/jsbradge_bundle_crypto.{h,cpp}` 内置对齐的 96 字节掩码密钥槽结构 `JsBradgeShippingKeySlot`（含定位头、16 字节随机掩码种子、32 字节异或流掩码密文主密钥、32 字节 SHA-256 槽位校验摘要；运行期通过 SHA-256 派生掩码流动态还原 256 位项目主密钥，静态 `strings` 零明文暴露）。
   - 导出阶段由 CLI 或 `EditorExportPlugin` 读取（或首次自动生成并保存于 `.jsbradge/windows-release.key`，严禁进入 `.pck`）项目专属 256 位随机密钥，在导出的 `jsbradge_runtime.dll` 副本上完成**二进制密钥槽覆写烙印**，同时将定位魔数头覆写为随机噪声字节（消除特征码定位），并重算更新 Windows PE `OptionalHeader.CheckSum`。
2. **`jsbradge.bundle.jse` 二进制容器格式（`JSBPK001`）：**
   - 采用标准 **RFC 5869 `HKDF-SHA256`**（16 字节每包随机盐 `bundle_salt`，上下文标签 `"jsbradge-jse-v1-aead"`）派生单包内容密钥，配合 **RFC 8439 `ChaCha20-Poly1305` AEAD**（12 字节随机 Nonce，52 字节明文头部全量纳入 AAD 附加认证数据，尾部 16 字节 Poly1305 认证标签）：
     - `[0..7]`：魔数 `"JSBPK001"`
     - `[8..11]`：格式版本 `uint32_le = 1`
     - `[12..15]`：特性标志 `uint32_le`（Bit 0 = V8 无源码字节码，Bit 1 = `speed` 档案，Bit 2 = `compact` 档案）
     - `[16..19]`：目标 V8 `ScriptCompiler::CachedDataVersionTag()`（`uint32_le`）
     - `[20..35]`：16 字节随机 `bundle_salt`
     - `[36..47]`：12 字节随机 `nonce`
     - `[48..51]`：密文载荷字节长度 `uint32_le`
     - `[52 .. 52+N-1]`：`ChaCha20` 密文载荷（内含脱敏 Manifest JSON、预编译 V8 模块字节码表、`.ts` 脚本运行期元数据字典）
     - `[52+N .. 68+N-1]`：16 字节 `Poly1305` 认证标签
   - Node 打包侧直接使用内置 `node:crypto`（零第三方依赖），C++ 运行时内置自包含常量时间 `SHA-256` + `HKDF` + `ChaCha20-Poly1305` 实现，解密并向 V8 反序列化完成后立即对明文缓冲区执行安全清零。

### 2.3 V8 `13.6.233.17` 无源码字节码编译与防 GC 驱逐运行契约

1. **同引擎同标志离线预编译：**
   - 在非 `shipping` 开发态 `JsBradgeRuntime` / `V8Runtime` 提供构建专用离线字节码生成能力（仅在显式设置 `JSBRADGE_V8_BYTECODE_MODE=1` 时启用），使开发态编译字节码与 `JSBRADGE_SHIPPING=1` 运行态共享完全一致的 `make_v8_startup_flags()`（固定追加 `--no-lazy --no-flush-bytecode`），从根源保证 `CachedDataVersionTag()` 与内部 `kFlagHashOffset` 100% 精确匹配。
   - `esbuild` 生产打包统一开启 `minify: true`、`sourcemap: false`、`legalComments: "none"`、`charset: "ascii"`，将每个 CommonJS 模块封装为 `(function(require, module, exports) { ... \n});`，调用 `v8::ScriptCompiler::CompileUnboundScript(..., v8::ScriptCompiler::kEagerCompile)` 与 `v8::ScriptCompiler::CreateCodeCache` 生成 Ignition 字节码，并在构建期当场使用等长单字节空白占位符 `' '` 执行 `kConsumeCodeCache` 反序列化自检（断言 `rejected == false`），杜绝无效缓存出包。
2. **运行期零源码反序列化与防冷函数崩溃：**
   - 运行期 `V8Runtime::install_bytecode_module_factories` 使用等长 `' '` 空白占位符配合 `kConsumeCodeCache` 直接产出模块工厂函数对象注入 `__jsbradgeNativeModuleFactories`，全程零 `(0, eval)`、零源码字符串驻留；`--no-flush-bytecode` 确保长时运行下 GC 绝不驱逐冷函数 `BytecodeArray`。

### 2.4 `.ts` 零源码元数据桩（`JSBPSTUB1`）与双通道无感导出

1. **场景挂载脚本零源码化：**
   - 导出 `.pck` 时，所有业务 `res://**/*.ts` 在包内仅写入 9 字节标识头 `JSBPSTUB1`（开发工作区磁盘原文件保持分毫不改），`Game.pck` 内彻底剔除全部 `bundle/*.js`、`*.map`、`jsbradge.bundle.json`。
   - `JsBradgeScriptResourceLoader::_load` 与 `JsBradgeScriptLanguage::_get_global_class_name` 识别到 `JSBPSTUB1`（或在 `JSBRADGE_SHIPPING=1` 下）直接从已认证解密的 `res://bundle/jsbradge.bundle.jse` 元数据索引表还原 `JsBradgeScriptMetadata`（完整保留类名、基类、`@gdexport` 属性列表、`@gdsignal` 信号与自定义公开方法签名），确保 `.tscn` 实例化、Inspector 导出值注入与信号连线零损运行。
2. **双通道自动化导出入口：**
   - **CLI 入口**：`jsbradge` CLI 新增 `protect-bundle` 与 `export-windows` 命令，一键产出 `Game.exe` + 烙印独立密钥的 `shipping` `jsbradge_runtime.dll` + 仅含 `.jse` 与 `JSBPSTUB1` 桩的 `Game.pck`。
   - **编辑器原生导出入口**：`addons/jsbradge_editor/` 新增并注册 `EditorExportPlugin`（`jsbradge_export_plugin.gd`），并在 `JsBradge Studio`「引擎裁剪与导出」面板提供 Windows 加密字节码一键导出开关与状态面板；当用户在官方 Godot 编辑器执行 Windows 非 Debug 正式导出时自动完成字节码编译、`.jse` 加密、`.ts`/`.js`/`.map` 过滤替换与 `shipping` DLL 密钥烙印替换。

---

## 3. 针对 IDA / Frida + AI 辅助逆向的二阶纵深防御裁决（`v2`：路线 1 破坏性 AST 混淆 + 路线 2 核心 TS 转 C++ 机器码 AOT + 原生反调试/反 Hook）

### 3.1 红队自审发现的 `v1` 残余逆向攻击面

以“逆向工程师配合 IDA Pro / Ghidra / Frida 及大语言模型”为假想敌对 `v1` 实施源码复盘，定位出三项残余薄弱面：

1. **原生库明文路标与固定文件头特征：**
   - `jsbradge_bundle_crypto.cpp` 在 `.rdata` 段保留了 `"JSBPK001"`、`"JBP1"`、`"jsbradge-jse-v1-aead"` 及可读英文错误码，静态反汇编搜字符串即可快速定位密钥槽读取函数；同时动态挂载 `x64dbg` 或 `Frida` Hook `v8::ScriptCompiler::CompileUnboundScript` 可在启动瞬间截获内存中的字节码载荷。
2. **未混淆 V8 Ignition 字节码与 JS 语法树（AST）同构：**
   - V8 落盘 `CachedData` 为解释器层寄存器字节码（未经跨函数机器码内联），其控制流基本块与原始 `if/else/for` 高度同构，且 `SharedFunctionInfo` 常量池与模块表仍保留明文字符串字面量、业务魔数、私有成员名及模块文件树路径（`scripts/**/*.js`），若攻击者定制同版本 V8 `13.6.233.17` 反汇编器并结合 AI 逐函数翻译，仍存在逆向还原出高可读近似 JS 的风险。
3. **高价值核心公式缺乏类似 Unity IL2CPP 的物理机器码降维：**
   - 对于战斗数值公式、掉落结算、协议签名、离线校验等核心机密逻辑，仅停留在虚拟机字节码层无法获得 C++ `-O2` 跨函数内联、寄存器分配与指令拍平带来的不可逆语法降维。

### 3.2 `v2` 三位一体终极加固架构裁决（坚持官方原版 Godot `4.6.2` 零引擎重编）

针对用户明确要求“采用最安全的方式且保持 Godot + TS 技术栈”，裁决落地 **`路线 1 + 路线 2 + 原生隐匿反调试/反 Hook`** 组合纵深架构：

1. **原生 `shipping` 库零路标隐匿、无魔数 `.jse v2` 容器与静默密钥毒化反调试/反 Hook：**
   - **编译期字符串异或隐匿（`JSB_OBF_STR`）**：`core/jsbradge_bundle_crypto.cpp` 与字节码挂载链路中的全部协议上下文串、全局桥接符号名、默认资源路径统一采用编译期 `constexpr` 异或加密存储于栈上瞬时还原并在用毕立即 `jsbradge_secure_zero_memory` 擦除；`JSBRADGE_SHIPPING=1` 下统一收敛为不透明数字状态码，使 DLL `.rdata` 段对 `JSBPK`、`jse`、`aead`、`hkdf` 等关键字实现 **0 命中**。
   - **无固定文件头高熵 `.jse v2` 容器**：废除明文 `"JSBPK001"` 与 `"JBP1"` 魔数；`52` 字节外层头部由 `16` 字节随机盐、`12` 字节随机 Nonce、`8` 字节基于项目主密钥的 `HMAC-SHA256` 动态头标签及 `16` 字节 `SHA-256` 流掩码元数据组成，使 `.jse` 从第 `0` 字节至文件末尾呈现均匀随机熵。
   - **反调试与反 Frida/Inline-Hook 静默密钥毒化（零显式报错分支）**：在 Windows `JSBRADGE_SHIPPING=1` 密钥派生路径中，直接通过 `x64` `GS:[0x60]` 读取 `PEB->BeingDebugged`、动态解析 `NtQueryInformationProcess(ProcessDebugPort)`、读取当前线程硬件调试寄存器 `Dr0..Dr3`，并校验 `jsbradge_load_protected_bundle` 与 `&v8::ScriptCompiler::CompileUnboundScript` 函数序言机器码是否被写入 `0xCC`（`INT3` 断点）或 `0xE9`（Frida / MinHook 内联跳转跳板）。一旦检出异常，**不抛显式调试警告、不设易被 NOP 的单点跳转**，而是将异常熵直接混入主密钥掩码流，使后续 `Poly1305` 认证自然失败。
2. **路线 1：全自动打包期破坏性 AST 编译器混淆与多态常量池（`tools/jsbradge-obfuscator/ast-obfuscator.cjs`）：**
   - 基于项目内置 TypeScript `5.6.3` 官方 Compiler AST API，无需依赖外部 `esbuild` 即可将全部业务 `.ts` 模块合并至单一匿名整数索引包（彻底抹除 `scripts/**/*.js` 目录与文件名），并自动执行三项不可逆变换（严格保护 `@gdclass`、`@gdexport`、`@gdsignal`、Godot 生命周期钩子与信号回调公开入口）：
     - **控制流平坦化（Control Flow Flattening）+ 不透明谓词死分支注入**：将业务函数与方法的顺序语句及 `if/else` 语法树切碎重排为随机状态编号的 `while-switch` 状态机分发器，混入恒假数论谓词诱饵分支，物理摧毁字节码与原始 JS AST 的同构性；
     - **多态加密常量池（Polymorphic Constant Vault）**：抽离全部业务字符串字面量与敏感数值常量至每包随机密钥流加密的字节池，清空 V8 `SharedFunctionInfo` 明文常量池；
     - **局部变量与类私有成员单向混淆**：全量重命名局部变量、形参、内部辅助函数及类 `private` 字段/方法，并在加载完成后立即销毁 `globalThis.__jsbradgeNativeModuleFactories`。
3. **路线 2：核心 TS 模块真编译为 MSVC `-O2` 原生机器码（`*.aot.ts` -> `jsbradge_aot.dll` + 双向 HMAC 验签绑定）：**
   - 任何命名为 `scripts/**/*.aot.ts`（或标注 `// @jsbradge-aot`）的核心数值/算法/校验模块：开发期与小游戏端直接作为标准 TypeScript 执行并享受 `0.8s` 保状态热重载；Windows 正式加固导出时，由 `tools/jsbradge-aot/compile-ts-aot.cjs` 经 `ts.TypeChecker` 静态类型校验翻译为纯独立 C++20 源码，调用本机 MSVC `cl.exe /O2 /Ob2 /Oi /GL /LTCG /DEBUG:NONE` 编译为无符号名、随机整数槽位调度的原生 x64 机器码伴生库 `jsbradge_aot.dll`。
   - 原 `*.aot.ts` 从 `.jse` 字节码包中**100% 物理剔除**（仅保留整数槽位转发桩 `__jsb_a(slotId, ...)`），做到**零 V8 字节码残留、零函数符号名残留（防护密度高于保留 `global-metadata.dat` 的默认 Unity IL2CPP）**。
   - **双向密码学防替换验签**：导出时计算 `HMAC-SHA256(master_key, "jsbradge-aot-dll-v2" || bytes(jsbradge_aot.dll))` 封入 `.jse` AEAD 加密清单；运行期 `jsbradge_runtime.dll` 在 `LoadLibraryW` 加载 `jsbradge_aot.dll` 前强制执行全文件字节级 HMAC 校验，任何替换、脱钩或篡改 `jsbradge_aot.dll` 的行为均被立即阻断。

---

## 4. 针对三轮白盒源码审计的五项纵深闭环加固裁决（`v3`）

针对白盒源码级安全审计检出的五项绕过风险，在严格遵守**官方原版 Godot `4.6.2` 导出模板零重编**且**不影响开发态增量构建 / HMR / CDP 调试与 `js-core` 新增桥接 API** 的前提下，裁决实施如下五项闭环修复：

1. **消除 `PackedByteArray` 写时复制（CoW）字节码内存残留并物理移除引导全局属性：**
   - 将 `JsBradgeProtectedModuleEntry::bytecode` 由引用计数的 `godot::PackedByteArray` 改为独占堆所有权的 `std::vector<uint8_t>`，废除通过 `Dictionary source_image["bytecodeModules"]` 的跨层拷贝传递，改由 `JsBradgeRuntime` 私有成员 `staged_protected_modules_` 单一所有权直传 `V8Runtime::install_bytecode_module_factories`。
   - 每个模块完成 `CompileUnboundScript(..., kConsumeCodeCache)` 反序列化后（以及任何异常早返路径的 RAII 守卫中），立即对唯一物理缓冲区执行 `jsbradge_secure_zero_memory` 原地清零并 `shrink_to_fit()` 释放；文件读取侧同步改用独立 `std::vector<uint8_t>` 并在解密后清零。
   - 引导执行完毕后，除 JS 层清理外，由 C++ 侧显式调用 `v8::Object::Delete` 从 `globalThis` 物理删除 `__jsbradgeNativeModuleFactories` 与 `__jsbradgeNativeBundleManifest`；同时修正 `jsbradge_bundle_crypto.cpp` 错误码 `CharString` 临时对象生命周期。
2. **去特征码动态轮常数、四分片非线性白盒密钥槽与 PE `.text` 代码段只读摘要绑定：**
   - 编译期对 `SHA-256` 初始向量与 64 个轮常数 `SHA256_K` 执行非线性掩码变换并通过 `volatile` 种子在运行期还原，对 `ChaCha20` `"expand 32-byte k"` 常数采用运行期算术合成，彻底消除 IDA `FindCrypt` 静态密码学特征码。
   - 将原单一连续 96 字节密钥槽拆分为 4 个独立 64 字节分片（4-of-4 秘密共享），通过 12 轮非线性 ARX + S-Box 白盒轮函数派生掩码流，并将导出烙印前计算的 **PE `.text` 可执行代码段全量（ASLR 重定位归一化）SHA-256 摘要** 纳入掩码派生输入：既阻断脱离 PE 机器码上下文的脚本提钥，又使对 `.text` 任意偏移（含函数中部 `+16` 字节以后）的 `0xCC` 断点或 Inline Hook 自动毒化主密钥。
3. **收紧 `JSBRADGE_SHIPPING` `ClassDB` 暴露面 + `.pck` 场景/脚本防篡改与反 GDScript 注入校验：**
   - `JSBRADGE_SHIPPING=1` 下清空 `JsBradgeScriptLanguage` 与 `JsBradgeScript` 的自定义 `ClassDB::bind_method`，并将 `JsBradgeRuntime` 的 `ClassDB` 绑定收敛至内部信号回调必需的最小集合，彻底关闭外部 GDScript 对快照、日志、重载、事件派发与实例调用的侧信道访问。
   - 打包 `.jse` 时计算并封入 `.pck` 关键资源完整性清单（`mainScene`、`autoload` 白名单、合法 `.tscn` 集合与 `SHA-256` 摘要、合法 `.gd` 白名单与 `SHA-256` 摘要）；`JSBRADGE_SHIPPING=1` 启动时拒绝外部 `override.cfg` 与危险命令行参数（`--script` 等），递归扫描 `res://` 拦截任何未授权新增的 `.gd`/`.gdc`/`.tscn` 并核验关键文件 `SHA-256`。
4. **全函数体完整性与运行期低频周期性反调试巡检：**
   - 补充 `NtQueryInformationProcess` 对 `ProcessDebugObjectHandle (0x1e)` 与 `ProcessDebugFlags (0x1f)` 的内核态调试检测及 `.text` 扫描耗时异常检测；在 `JsBradgeScriptLanguage::_frame()`（及 `JsBradgeRuntime` 帧循环）以每 `256` 帧一次的超低频分片复核反调试标志与 `.text` 滚动分块 / `jsbradge_aot.dll` `.text` 哈希，检出运行中途挂载调试器或 Mid-function Hook 时立即熔断运行时分派。
5. **调用点绑定多态字符串流算子、SDK 字节码前脱敏与 `/DEBUG:NONE` 最小导出表：**
   - `ast-obfuscator.cjs` 废除固定 LCG 常数，改为每次构建随机合成多态 ARX + S-Box 解密算子，并将每个字符串的独立 32 位密钥仅分散内联于各自 AST 调用点的第二混淆实参中（静态提取 `__jb_s` 函数无法批量遍历跑出明文）；同步对 `jsbradge/*.js` SDK 模块执行去注释空白压缩。
   - `SConstruct` 在 `shipping=yes` 下强制开启 `/DEBUG:NONE /OPT:REF /OPT:ICF /NOCOFFGRPINFO`，确保 `jsbradge_runtime.dll` 与 `jsbradge_aot.dll` 零 `.pdb` 路径残留且仅分别保留唯一入口导出符号 `jsbradge_runtime_library_init` 与 `jb_k0`。

---

## 5. 针对黑盒静态反汇编审计的原生 AOT 二阶硬化裁决（`v4`：零落盘 `.jse` 密文内存映射 + 外部密钥绑定常量白盒 + MBA/CFG 状态机平坦化）

针对外部黑盒审计在不打开 `.jse` 的情况下直接对落盘 `jsbradge_aot.dll` 实施静态反汇编、利用 `.rdata` 明文 IEEE-754 浮点常量与单基本块线性指令流还原出纯算术公式的问题，在继续遵守**官方原版 Godot `4.6.2` 零重编**前提下，实施如下两层根治改造：

1. **物理消灭独立落盘 `jsbradge_aot.dll`，将无 CRT 零导出 AOT 机器码密文封入 `.jse` 并实施无头 `W^X` 纯内存映射：**
   - **无 CRT 独立机器码编译（`/NODEFAULTLIB /Zl /Gs9999999 /EHs-c- /GR-`）与零导出剥离**：`tools/jsbradge-aot/compile-ts-aot.cjs` 移除对 MSVC CRT、`std::string`/`std::vector` 及外部 OS 导入表的依赖，统一通过宿主运行期传入的回调表 `JsBradgeAotHostApi` 访问数学原语与堆内存；链接提取入口 RVA 后当场擦除整个 PE 导出表（`IMAGE_DIRECTORY_ENTRY_EXPORT` 归零、抹除 `"jb_k0"` 字符串）、时间戳与 Rich 头，产出**零导入、零导出**的纯净机器码镜像。
   - **全密文封入 `.jse` 与自定义无头 `W^X` 内存加载器**：Windows 发布目录收敛为仅剩 `[Game.exe, Game.pck, jsbradge_runtime.dll]` 三个文件（彻底移除外部 `jsbradge_aot.dll`）。AOT 镜像与入口 RVA、会话槽位掩码、64 位常量解掩码密钥一并封入 `.jse` 的 `ChaCha20-Poly1305` AEAD 密文载荷；运行期 `jsbradge_bundle_crypto.cpp` 在内存直接分配虚拟页、仅映射各节内容（跳过 PE 头并设为 `PAGE_NOACCESS`，进程内存零 `MZ`/`PE` 标志）、应用 `IMAGE_REL_BASED_DIR64` 基址重定位、擦除 `.reloc` 节并按严格 `W^X` 设置 `.text` 为 `PAGE_EXECUTE_READ`，同时纳入 256 帧周期性全量 `SHA-256` 完整性巡检。
2. **AOT C++ 代码生成层：外部会话密钥绑定的 IEEE-754 常量白盒、三地址码微步拆解与 C++ 状态机平坦化 + MBA：**
   - **64 位 IEEE-754 / 整数常量白盒拆分**：废除在 AOT C++ 源码中直接生成字面量浮点与业务整数常量；构建期将每个数值的 64 位 IEEE-754 位模式经每常量独立 64 位非线性 T-函数 ARX 掩码并与**仅存于 `.jse` 密文内的 64 位随机密钥 `const_unmask_key`** 异或后存入 `volatile` 载荷，使脱离 `.jse` 静态分析原始 AOT 机器码时具备信息论级常量不可恢复性，同时阻断 MSVC `/O2` 常量折叠（含 `% 7` 魔数乘法折叠）。
   - **表达式微步拆解 + C++ `while-switch` 控制流平坦化 + MBA 算子 + 诱饵函数**：自动将纯算术函数内的二元运算、三目条件与数学调用拆解为独立微状态，混入恒偶不透明谓词（`((u * (u + 1)) & 1)` 结合运行期不透明零值 `rt_zero` 阻断编译器跳转线程化）与高仿真诱饵算术状态，确保每个导出业务函数的静态控制流图（CFG）均具备 **$\ge 12$ 个基本块**；分派入口改用混入诱饵函数的线性掩码函数指针表取代连续 `switch (slot_id)` 跳转表。

---

## 6. 面向全通用工程交付的零特调收敛（`v4.1`：100% 标准 `.ts` 编译器自动 AOT 分流 + 发布态遗留调试对象剔除 + 插值模板字符串保险箱统一）

经外部 10 轮黑盒/开卷 AI 持续攻防实测（4 项核心公式与防篡改密钥 **0 / 4** 还原、TS 源码与 V8 字节码 **0** 提取、6 类 `.pck`/`override.cfg`/GDScript 注入向量全拦截）验证后，为彻底杜绝“要求业务研发手动挑选核心文件改名 `*.aot.ts`”或“按单次报告打零碎补丁”的特调模式，实施三项通用编译器与运行时收敛并封版：

1. **废除人工 `*.aot.ts` 特判，100% 标准 `.ts` 编写 + 编译器静态类型自动分流（`canAutoCompileNormalTsModuleAsAot`）：**
   - 业务项目全量使用标准 `.ts` 文件（无需任何特殊后缀或手工标注，开发期增量编译、HMR 热更新与 VS Code `F5` 调试体验 100% 原样保留）。
   - Windows 加固打包时，`tools/jsbradge-aot/compile-ts-aot.cjs` 自动借助 TypeScript 官方 `AST + TypeChecker` 对每个标准 `.ts` 模块实施静态可编译性判定：凡不依赖 `godot`/`jsbradge` 宿主绑定且导出函数满足数值/布尔/字符串值类型纯计算子集的模块，**全自动静默晋升编译为 `.jse` 内嵌无头 `W^X` 原生 x64 机器码**并从 V8 字节码中物理剥离；其余含 Godot 节点/动态特性的标准 `.ts` 模块则统一进入破坏性 AST 控制流平坦化 + 多态常量保险箱 + V8 无源码字节码管线。
2. **修复 `JSBRADGE_SHIPPING=1` 遗留调试快照写入（物理剔除 `__jsbradgeNativeDebugState`）：**
   - 在 `core/jsbradge_runtime.cpp`、`backends/v8/v8_lifecycle_dispatch.cpp` 与 `backends/v8/kernel/v8_fast_suite_kernel.ts` 中，将引导期 `__jsbradgeNativeDebugState` / `__jsbradgeNativeDebugInspect` / `__jsbradgeNativeDebugEvaluate` / `__jsbradgeNativeDebugProbe` 初始化、`compact` 每帧 `set_runtime_global_json_at_safepoint` 以及 `speed` 内核分派时的 `root.__jsbradgeNativeDebugState` 同步严格纳入 `JSBRADGE_SHIPPING` 隔离，既彻底消除发布态 V8 堆内存中的脚本路径快照残留，又省去每帧无谓的调试对象更新开销。
3. **统一插值模板字符串（`TemplateExpression`）多态保险箱加密：**
   - 在 `tools/jsbradge-obfuscator/ast-obfuscator.cjs` 中将非标签插值模板字面量（`` `prefix ${expr} suffix` ``）的 `head` / `middle` / `tail` 静态文本分片统一接入与普通 `StringLiteral` 完全相同的调用点独立密钥多态解密算子（首段为空串时锚定空串字面量以严格保持 ECMAScript 字符串拼接隐式转换语义），消除插值模板文本落入 V8 明文常量池的语法漏网口。

---

## 7. JsBradge 框架自身桥接架构与内核源码隐匿裁决（`v4.2`：零 `.rdata` 内嵌 JS 源码 + 无源码 `kConsumeCodeCache` 瞬态自举 + SDK 模块全匿名化）

针对“防止竞争对手通过静态 `strings` 或进程堆取证逆向抄袭 JsBradge 自身 Godot-V8 桥接架构代码”的核心诉求，对框架内嵌 JS 内核与 `jsbradge/*` SDK 层实施零性能损耗闭环加固：

1. **物理剔除 `shipping` DLL `.rdata` 内嵌明文 JS 内核并实施 V8 零源码瞬态自举（`v8_shipping_kernels_enc.inc`）：**
   - 新增构建期生成器 `tools/v8-kernel-bootstrap/generate-v8-shipping-kernels.cjs`（随 `generate-v8-kernel-bootstrap.cjs` 自动执行并纳入构建新鲜度校验），在 `JSBRADGE_SHIPPING=1` 下物理剔除热重载依赖图（`__jsbradgeNativeHotRequireModules`）、明文 `(0, eval)` 分支与脚手架模板，对 `bootstrap`、`puerts_host_bootstrap`（`compact`/`speed`）、`v8_fast_suite_kernel.ts`、`v8_console_capture_kernel.ts`、`kWorkerCommonJsBootstrapJs` 及 `kTypedFlatHelper` 共 7 组内嵌 JS 内核执行 TypeScript AST 词法标识符单向混淆与 `HMAC-SHA256` 流加密，以高熵 `uint8_t[]` 数组存入二进制，使 `strings jsbradge_runtime.dll` 对框架 JS 源码实现 **0 命中**。
   - 运行期 `v8_compile_and_run_encrypted_kernel`（`backends/v8/v8_protected_bytecode.cpp`）在瞬态局部 `HandleScope` 中完成字节码生成后立即清零明文缓冲并触发 `LowMemoryNotification()` 回收临时源码串，再通过全空白 `' '` 占位串执行 `kConsumeCodeCache` 反序列化运行，使存活 V8 堆中的 `Script::source` 同样为 **100% 空白字符（进程内存扫描框架引导源码 0 命中）**。
2. **`.jse` 内 `jsbradge/*` 框架 SDK 模块全路径匿名化与手写架构模块 AST 混淆（`obfuscateAndAnonymizeSdkModules`）：**
   - 打包期自动将全部 `jsbradge/*.js` 框架模块重映射为每次构建随机打乱的匿名模块 ID（`_1.js`..`_N.js`），重写业务包 `_0.js` 与 SDK 内部全部 `require(...)` 引用，彻底抹除 `.jse` 内的 `jsbradge/behaviour-runtime`、`jsbradge/worker-runtime` 等架构目录路标，并将内部辅助符号 `__jb_s`/`__jb_m`/`__jb_r` 改为每次构建随机标识符。
   - 在不改动工作区 `js-core/` 与 `dist/js-core/` 原文件的前提下，打包期在内存对全部手写框架核心模块执行词法作用域标识符单向混淆，并将 `JSB_*` 内部诊断码与架构特征串抽入调用点独立掩码多态字符串保险箱（严格保留 `typeof` 原语字面量与高频事件常量，确保 V8 TurboFan 内联缓存 **0 性能损耗**）。
