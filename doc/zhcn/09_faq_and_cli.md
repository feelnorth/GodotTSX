# 常见问题（FAQ）与 CLI 命令参考

[English](../en/09_faq_and_cli.md) | **简体中文**

---

## 常见问题（FAQ）

### Q0：正式版（如 `v0.1.2`）应该下载哪些文件？
从 GitHub Releases 选择同一正式发行条目并记录其发布标签（`$releaseTag`，例如 `v0.1.2`），按需下载 `godottsx-addon.zip`（或 `godottsx-assetlib.zip`）、`godottsx-toolchain.tar.gz`、所需平台运行时归档（如 `godottsx-runtime-windows-x86_64.tar.gz`、`godottsx-runtime-web-wasm.tar.gz` 或 `godottsx-runtime-all-platforms.tar.gz`）以及 `SHA256SUMS.txt` 到独立下载目录。切勿混用不同版本的文件。

### Q0.1：独立工具链和源码仓库的 CLI 入口有什么区别？
独立工程在项目根目录使用 `node .\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs`。源码仓库路线需将**整段 `node $cli` 命令前缀**替换为 `npm run godottsx --`（不要只替换 `$cli`，否则会生成无效的 `node npm ...` 命令）。独立工具链的 Windows 导出默认交付签名混淆 V8 字节码，不支持 `--gdclass-aot`、`--trim-bindings` 或显式 `.aot.ts`；这些能力需要完整源码仓库、原生链接输入和对应宿主工具。

### Q0.2：`install-runtime` 如何做离线安装？已有工程如何离线换版？
新工程或首次接入时，先按[安装与项目初始化](./01_install.md)在独立下载目录用 `SHA256SUMS.txt` 校验所选归档，解压 `godottsx-addon.zip` 与 `godottsx-toolchain.tar.gz` 到项目根目录，再把已校验的 `godottsx-runtime-windows-x86_64.tar.gz`（按需附带 `godottsx-runtime-web-wasm.tar.gz`）和 `SHA256SUMS.txt` 复制到 `%USERPROFILE%\.godottsx\cache\$releaseTag\`，然后在项目根运行：

```powershell
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.2"
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

node $cli install-runtime --project "$project" --platforms host `
  --profile compact --version $releaseTag --with-starter
node $cli doctor --project "$project" --profile compact --version $releaseTag
```

已有工程需要**离线换版**（例如从旧预览标签升级到新标签）时，需特别注意以下 CLI 语义：
- **已装同档优先复用**：当工程中已存在目标平台且档位相同的运行库时，`install-runtime` 默认直接复用并返回 `binaries.skipped: true`；`--version` 只决定从哪个缓存目录或发布标签读取，不会直接覆盖已装同档运行库。
- **离线不要使用 `--force`**：`--force` 会跳过本地全局缓存并尝试发起网络下载，离线环境不应使用。
- **独立包 `upgrade` 不切换运行库**：在独立工具链模式下，`upgrade` 只执行脚本迁移、受管配置与声明刷新，不会替换已安装的 `addons/godottsx_runtime/bin/windows`、`bin/web` 或受管 Web 模板。
- **正确换版顺序**：关闭编辑器并完整备份工程 -> 按[第 2.0 节](./01_install.md#20-校验所选归档在解压和复制之前)校验同批新归档 -> 先将旧 `addons/godottsx_editor`、`libs/godottsx` 及需切换的 `addons/godottsx_runtime/bin/windows` 及/或 `bin/web` 安全移到工程外的新建备份目录（拒绝覆盖既有备份，避免旧工具残留混入新件）-> 解压新插件与新工具链并准备新标签缓存 -> **保留** `export_templates/web_nothreads_release.zip` 与 `.godottsx/managed-web-template.json` 供受管归属校验（不覆盖自备用户模板）-> 按实际平台和原档位重新运行 `install-runtime`（不传 `--with-starter`、不传 `--force`，确认 `binaries.skipped` 为 `false`）-> `upgrade --dry-run` 确认后执行 `upgrade` -> `doctor`。完整可执行脚本见[安装与项目初始化 §5](./01_install.md#5-升级已有项目)。

注意：`doctor` 只检查工程文件、`Node.js >= v20`、运行库文件、Web 模板和目标缓存目录是否存在归档（`installedRuntimes.<platform>.cachedArchiveExists`），**不会**校验已装文件是否与 `--version` 同版本或同批次（已安装工程传入不存在的缓存标签时 `ready` 仍为 `true` 且 `issues` 为空）。遇到离线安装失败（如缓存缺失、向导默认留成 `latest`）、Node.js 缺失或版本低于 `v20.0.0`，或怀疑版本/档位混用时，请另行核对 `SHA256SUMS.txt`、缓存目录标签、`addons/godottsx_editor/installer_manifest.json`、`libs/godottsx/prebuilt/toolchain-manifest.json` 以及 `node -v`。不要只复制单个 DLL，也不要把另一版本或另一档位的归档改名冒充。

### Q0.3：安装 Web 运行库或导出时遇到“同名自备模板冲突”或 `export_presets.cfg` 预设冲突怎么办？
- 如果项目里已存在非 GodotTSX 受管或已被手动改写的 `export_templates/web_nothreads_release.zip` 且内容与本次发行静态模板不同，`install-runtime --platforms web` 会拒绝覆盖并原样保留现有模板、项目运行库和 `export_presets.cfg`。需要保留自备模板时，请改用自定义文件名并在 `export_presets.cfg` 中指向该路径；需要改用官方静态模板时，请先备份并移除原同名文件后重试。
- 如果 `export_presets.cfg` 中已有非 Web 预设占用了 `"Web"` 名称或存在多个同名 `"Web"` 预设，工具会原样保留配置文件并提示冲突；请先重命名冲突预设。
- 导出 `build\web\index.html` 前必须先创建 `build\web` 目录，并确认 `project.godot` 中的主场景（`run/main_scene`）与 `godottsx.minigame.json` 的 `mainScene` 一致。

### Q0.4：Windows 导出遇到遗留文件冲突、`compact`/`speed` 不匹配或补丁未生效怎么办？
- 目标目录已存在旧版 `godottsx_aot.dll` 或 `godottsx_runtime.dll` 时，`export-windows` 会在提交前中止并保留原目录不变；请换用全新空目录，或先备份并清理冲突项后再导出。
- 切换到 `--profile speed`（或 `--profile compact`）前，请先执行同档位的 `install-runtime --platforms host --profile <档位> --version $releaseTag`。
- `hotupdate-build --target windows` 只产出 `patch.windows.pck` 与 `hotupdate.windows.manifest.json`，导出的 EXE 不会自动加载补丁文件；需保留首版 EXE 与 `gd_native_core.dll` 不变，在副本目录中仅按原 PCK 文件名替换为 `patch.windows.pck` 后重启。

### Q0.5：`new-script` 生成的脚本在哪里？为什么 `--with-starter` 有时不生成示例脚本？
- `new-script` 未传 `--dir` 时默认输出到 **`scripts/ts/<ClassName>.ts`**；传入 `--dir scripts` 时输出到 **`scripts/<ClassName>.ts`**。
- `install-runtime --with-starter` 仅在项目当前还没有任何 `.ts` 文件时才会生成 `scripts/HelloGodotTSX.ts`；若项目里已有 `.ts` 脚本，则跳过生成。

### Q1：使用 GodotTSX 需要下载 Godot C++ 源码自己编译编辑器或导出模板吗？
**不需要。** GodotTSX 基于 Godot 4.6 官方标准 `GDExtension` 接口开发，直接去 Godot 官网下载标准版编辑器（Standard Version）与官方导出模板即可直接使用。

---

### Q2：正式打包导出的代码会被轻易还原成原始 JS 源码吗？
**不会。** 传统部分引擎的 `.jsc` 只是对明文 `.js` 源码做固定密钥对称加密，提取密钥即可无损还原。而在 GodotTSX 的正式发布流程中：
1. 纯数值模块已直接转译为 C++ 并编译成了目标平台的二进制机器码；
2. 常规脚本在编译为无源码二进制字节码之前，会先经过语法树控制流打散与常量抽离，原始源码在构建机上即已丢弃，包体与运行内存中均不存在源码文本；
3. 归档容器采用每项目独立随机密钥与二进制完整性绑定校验。

---

### Q3：为什么我的 `.aot.ts` 文件报错提示“顶层仅允许函数，不支持 class”？
`ts2cpp` 静态编译器需要将导出的函数直接映射为无隐式 `this` 状态的原生 C 函数指针（同时供多核 `parallelFor` 跨线程直接调用），因此文件顶层不支持包裹 `export class`。

如果你希望在业务调用处保留 `MathUtil.calc(...)` 这样的类名点号调用风格，只需在 `.aot.ts` 内直接编写 `export function calc(...)`，并在调用方使用 TypeScript 命名空间导入：
```ts
import * as MathUtil from "./kernels/math_util.aot";

MathUtil.calc(10, 20);
```
详见[性能优化与 `ts2cpp` 原生编译](./06_performance_and_aot.md)。

---

### Q4：在 `_process` 里每帧写 `this.owner.position.add(new Vector3(...))` 会导致频繁 GC 卡顿吗？
**只要中间结果不向函数外部逃逸，就不会产生 GC。** 构建管线内置了静态逃逸分析器，会自动将局部的 `Vector2` / `Vector3` 链式运算与节点坐标读写展开为局部 `double` 标量计算；只有当你把向量存入数组、类成员属性或 `return` 返回时，才会真正分配独立的 `Vector` 实例以保证引用安全。

---

### Q5：调用 `WorkerPool.run` 时报错 `JSB_WORKER_GODOT_HANDLE_FORBIDDEN` 是什么原因？
后台线程运行在独立的虚拟机实例中，直接并发读写主线程的 Godot 场景树节点会导致引擎状态竞争。因此 SDK 禁止将存活的 `Node` 或引擎对象包装直接传入 `WorkerPool.run`。正确做法是将坐标或数值放入 `SharedArrayBuffer` / `Float32Array` 交由后台线程计算，待 `await` 回到主线程后再批量更新节点。

---

### Q6：哪些第三方 `npm` 库可以在项目中直接使用？
所有遵循标准 ECMAScript 规范的纯逻辑库（如数学库、状态机、行为树、配置表解析、二进制协议编解码等）均可直接安装并 `import`。依赖 Node.js 专有原生模块（如 `fs`、`net`、`child_process`）或浏览器 DOM 对象（`window`、`document`）的库无法在游戏运行时中直接运行，文件读写与网络请求请优先使用 Godot 内置的 `FileAccess`、`HTTPRequest`、`WebSocketPeer` 等跨平台 API。

---

### Q7：小游戏导出的“引擎包（`.wasm.br`）”和“项目资源包（`index.pck`）”分别有多大？为什么有时 `.pck` 会突然变大？
- **引擎二进制分包（`godot/index.wasm.br`）**：全量 3D+2D 标准版压缩后仅约 **`4.8 MB`**，使用 `2d-ultra` 裁剪预设后可进一步降至 **`< 3 MB`**。
- **项目资源包（`index.pck`）**：只包含你项目的场景、模型、贴图与音效。注意开发期项目目录下的 `libs/godottsx/`（供 VS Code 智能提示的 `.d.ts` 类型声明与桌面 SDK，约 `29 MB`）仅用于本地开发与编译，绝不应打入 Web `.pck`。`godottsx init` 与 `upgrade` 会自动将 `libs/godottsx/**, *.d.ts, *.map, .godottsx/**, node_modules/**` 写入 `export_presets.cfg` 的 Web 排除列表，你也可以随时运行 `npm run godottsx -- audit-minigame` 解包检查 `.pck` 内的 Top-10 文件体积构成。

---

## CLI 命令行参数参考

独立工程语法（在项目根目录执行）：`node .\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs <command> [options]`

源码仓库语法（在仓库根目录执行，替换整段 `node $cli` 前缀）：`npm run godottsx -- <command> [options]`

| 子命令 | 常用参数 | 功能说明 |
| :--- | :--- | :--- |
| **`init`** | `--project <dir>` `[--profile compact\|speed]` `[--with-starter]` `[--no-enable-plugin]` | 初始化 Godot 项目，自动部署 `addons/`、`libs/godottsx/`、`tsconfig.json`、排除开发期目录的 Web 导出预设、`godottsx.minigame.json` 与 `.gitignore` 私钥保护 |
| **`upgrade`** | `--project <dir>` `[--profile compact\|speed]` `[--dry-run]` | 预览或执行脚本迁移并刷新受管配置与 SDK 声明（保留业务脚本不变；独立包模式下不会切换已安装的运行库，需按 [01_install.md §5](./01_install.md#5-升级已有项目) 先移出待换版运行库再重跑 `install-runtime`） |
| **`new-script`** | `--project <dir> --name <ClassName>` `[--base Node3D]` `[--dir scripts/ts]` | 生成带标准 `@gdclass` 装饰器模板的 TypeScript 组件脚本（默认目录为 `scripts/ts`） |
| **`bundle`** | `--project <dir>` `[--profile compact\|speed]` `[--sourcemap]` `[--watch]` `[--release]` `[--minify]` | 编译项目 TypeScript 脚本；开发期配合 `--sourcemap --watch` 开启单文件增量编译与 HMR |
| **`codegen`** | `--project <dir>` | 扫描工程场景与脚本结构，刷新项目级路径与节点辅助类型声明 |
| **`install-runtime`** | `--project <dir>` `[--platforms host\|windows,android,web\|all]` `[--profile compact\|speed]` `[--version <tag>]` `[--cache-dir <dir>]` `[--with-starter]` `[--binaries-only]` `[--force]` | 安装或复用指定版本的运行库（已装同档优先复用 `skipped: true`，`--version` 仅选缓存/下载标签；离线从 `%USERPROFILE%\.godottsx\cache\<tag>` 读取已校验归档且不要传 `--force`） |
| **`doctor`** | `--project <dir>` `[--profile compact\|speed]` `[--version <tag>]` `[--cache-dir <dir>]` | 检查 Node、工程文件、SDK、运行库与 Web 模板状态，并报告目标缓存归档是否存在（不做版本/同批一致校验，需另核对清单与 `SHA256SUMS.txt`） |
| **`export-windows`** | `--project <dir>` `[--profile compact\|speed]` `[--godot <exe>]` `[--template <exe>]` `[--out <dir>]` `[--name <Exe>]` `[--write-report]` `[--key <secret>]` | 独立工具链输出签名混淆 V8 字节码的 EXE/PCK/DLL。`--gdclass-aot` 与 `--trim-bindings` 只适用于完整源码仓库 |
| **`export-macos`** | `--project <dir>` `[--arch universal\|arm64\|x86_64]` `[--out <dir>]` `[--name <App>]` | 导出 macOS Universal（`JavaScriptCore.framework` `.dylib`）桌面发行包 |
| **`export-linux`** | `--project <dir>` `[--arch x86_64\|arm64]` `[--out <dir>]` `[--name <App>]` | 导出 Linux x64 / Steam Deck 桌面发行包（`.so`） |
| **`export-android`** | `--project <dir>` `[--out <apk>]` `[--archs arm64]` `[--gdclass-aot]` `[--trim-bindings]` | 一键导出加固版 Android APK 安装包 |
| **`prepare-ios`** | `--project <dir>` `[--out <dir>]` `[--profile compact\|speed]` | 生成 iOS / macOS JavaScriptCore W^X 合规静态 AOT 集成包 |
| **`prepare-ohos`** | `--project <dir>` `[--bundle-name <id>]` `[--archs arm64-v8a]` `[--out <dir>]` | 生成华为 HarmonyOS NEXT 鸿蒙原生工程（`0 RUN_DYN_CODE`，`libjsvm.so` jitless + `TS2CPP v2` + Ed25519 `.pak`） |
| **`export-web-h5`** | `--project <dir>` `[--channel standard\|itch\|poki\|discord\|telegram]` `[--compression br-gz\|gz\|br\|none]` `[--max-dpr 2]` `[--scale-mode responsive\|fit-landscape\|fit-portrait]` `[--orientation auto\|landscape\|portrait]` `[--out <dir>]` `[--zip\|--no-zip]` | 导出零业务耦合海外 WebGL2 H5 流式压缩包（Brotli/Gzip 解压、严格 CSP 零 `eval`、首屏触摸音频解锁、自适应 DPR 与位于 `<out>/dist/` 的可选单文件 ZIP） |
| **`export-minigame`** | `--project <dir> --platform <wechat\|...\|honor\|all>` `[--out <dir>]` `[--orientation landscape\|portrait]` `[--app-id <id>]` `[--remote-url <url>]` `[--rpk-sign debug\|release]` `[--use-saved-profile]` | 导出国内 13 大小游戏或硬件厂商签名快游戏（`.rpk`），支持单平台或全矩阵一键批量构建 |
| **`quickgame-cert`** | `--project <dir>` `[--cn <pkg>]` `[--org <Studio>]` `[--years 25]` `[--overwrite]` | 生成快游戏提审上架必需的 25 年期 RSA-2048 X.509 正式版签名证书对 |
| **`audit-minigame`** | `--project <dir>` `[--platform wechat]` `[--out <dir>]` `[--fail-on-error]` | 执行 4MB/30MB 包体红线校验、`GDPC` `.pck` 二进制解包归因、资源分包目录合规校验与移动端 ETC2/ASTC 贴图防黑块体检 |
| **`bundles-init`** | `--project <dir>` `[--out godottsx.bundles.json]` `[--force]` | 在项目根目录初始化跨平台资源分包规则模板 `godottsx.bundles.json` |
| **`bundles-build`** | `--project <dir>` `[--config godottsx.bundles.json]` `[--out build/asset-bundles]` `[--platform all\|minigame\|web-h5\|android\|ios\|windows]` `[--version 1.0.0]` `[--compression none\|br\|gz\|br-gz]` `[--sign]` | 扫描项目资源依赖图、自动抽取共享包、裁剪目标平台 VRAM 贴图变体并输出确定性 Godot 4 PCK v3 分包与 `asset-bundles.catalog.json` |
| **`bundles-audit`** | `--project <dir>` `[--catalog build/asset-bundles/asset-bundles.catalog.json]` `[--public-key <hex>]` `[--fail-on-error]` | 校验资源分包的依赖无环、零重复资源、无 `uid_cache.bin` 泄漏、文件 SHA-256 与可选 Ed25519 签名 |
| **`open-devtools`** | `--project <dir> --platform <wechat\|...\|ohos>` `[--ide <exe>]` `[--dry-run]` | 自动寻址并拉起对应平台的官方开发者工具或鸿蒙 DevEco Studio 打开导出工程 |
| **`hotupdate-build`** | `--project <dir>` `[--version <ver>]` `[--target minigame\|windows\|all]` `[--profile compact\|speed]` `[--godot <exe>]` `[--template <exe>]` `[--out <dir>]` `[--out-sym <file>]` `[--bundle-catalog <path>]` | 构建热更新产物：`--target windows` 产出 `patch.windows.pck` 与 `hotupdate.windows.manifest.json`；`--target minigame` 产出 `vendor.jse` / `logic.jse`、`hotupdate.minigame.manifest.json` 与位于发布目录外的离线符号表（`--out-sym`）；传 `--bundle-catalog` 可写入协同分包目录摘要 |
| **`symbolicate`** | `--sym <sym.json>` `--error <trapString>` | 将线上小游戏热更包异常码离线还原为原始 `.ts` 文件名与行号 |
| **`trim-native`** | `--project <dir>` `[--platform windows\|android]` `[--arch x86_64\|arm64]` `[--shipping]` | 单独扫描工程依赖并按需编译裁剪后的精简版原生运行时动态库 |
| **`trim-scan`** | `--project <dir>` `[--trim-config <path>]` `[--fail-on-error]` | 校验 `godottsx.trim.json` 引擎模块裁剪配置是否与现有场景或脚本引用冲突 |
| **`trim-generate-custom-py`** | `--project <dir>` `[--out custom.py]` | 根据 `godottsx.trim.json` 导出 Godot Web Wasm 自定义编译所需的 SCons `custom.py` |

---

上一篇：[多平台打包、裁剪与热更新](./08_build_and_hotupdate.md) ｜ 下一篇：[`TS2CPP v2` 业务类与跨模块机器码编译规范](./10_ts2cpp_v2_gdclass_guide.md) ｜ 返回首页：[文档总目录](../README.md)
