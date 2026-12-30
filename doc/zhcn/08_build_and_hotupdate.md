# 多平台打包、裁剪与热更新

[English](../en/08_build_and_hotupdate.md) | **简体中文**

本文介绍如何通过 **GodotTSX 构建与全平台发布中心** 或 `godottsx-cli` 命令行导出桌面、移动、Web 与小游戏产物。以下说明同步区分独立工具链交付能力与完整源码仓库路线（`v0.1.0` 起生效）。

## 0. 独立工具链与源码仓库的交付边界

- Windows 独立导出需要官方 Godot 4.6.2 编辑器、官方 Windows x86_64 导出模板和有效主场景（`run/main_scene`），默认输出 `MyGame.exe`、`MyGame.pck` 和 `gd_native_core.dll`（加 `--write-report` 时额外输出 `distribution.json`）。compact 与 speed 必须使用各自同批、带来源记录的四变体运行库。
- 独立工具链默认交付签名混淆 V8 字节码，不包含本机 C++20 重链。`--gdclass-aot`、`--trim-bindings`、显式 `*.aot.ts` 与自定义原生绑定属于完整源码仓库路线。
- Windows 补丁（`hotupdate-build --target windows`）只生成 `patch.windows.pck` 与 `hotupdate.windows.manifest.json`，不生成 `.sym.json`，导出的 EXE 也不会在启动时自动下载或加载补丁 PCK。验证时在首版目录的**副本**中保留原 EXE 与 DLL，仅按原 PCK 文件名（例如 `MyGame.pck`）替换为 `patch.windows.pck` 后重启。它与小游戏热更新（`vendor.jse` / `logic.jse` / `hotupdate.minigame.manifest.json` + 隔离的 `.sym.json`）是两条独立路径。
- Web 先用 `install-runtime --platforms web --version $releaseTag` 安装定制静态模板并准备受管 `"Web"` 预设，再显式创建 `build\web` 目录、等待 Godot `--import --quit` 完成导入并用 `"Web"` 预设导出 `build/web/index.js`、`index.wasm` 和 `index.pck`，最后运行 `export-web-h5`（`--zip` 位于 `<out>\dist\godottsx-web-h5-<channel>.zip`）和 `export-minigame`（`--platform wechat` / `--platform douyin`）。标准 Godot Web 模板本身不足以完成本页面的静态集成。
- 本地离线验收覆盖 Windows x86_64 V8（compact/speed）与 Web/H5/微信/抖音项目生成；真实微信或抖音开发者工具、真机及线上 CDN 请结合对应平台宿主实测。

---

## 1. 可视化构建与全平台发布中心（推荐）

GodotTSX 在编辑器内提供了按平台分栏配置的独立构建与发布窗口：

- **打开方式**：
  1. 顶部菜单栏点击 **`项目 (Project) -> 工具 (Tools) -> GodotTSX: 打开构建与全平台发布中心...`**（弹出 `1060 × 700` 可自由缩放独立窗口）；
  2. 或在底部 **`GodotTSX Studio -> 构建与全平台发布`** 页签右上角点击 **`[↗ 独立大窗]`**。
- **核心能力**：
  - **左侧分类导航树 + 实时搜索**：按“桌面与主机端”、“原生移动与鸿蒙”、“海外 WebGL2 / 出海 H5”、“国内小游戏 (8 平台)”、“硬件快游戏 (.rpk, 5 平台)”、“批量与引擎管线”清晰分组，输入 `qq`、`rpk`、`h5`、`telegram`、`鸿蒙` 等即可即时筛选。
  - **多平台配置独立持久化**：所有平台的 `AppID`、包名、横竖屏、版本号、远程 CDN 地址、`.rpk` 正式签名设置与开发者工具路径自动保存在项目 `.godottsx/export-profiles.json` 中，切换平台或重启编辑器自动回填。
  - **顶部快捷工具栏**：支持一键执行 **`[包体与贴图体检]`**、**`[开发者工具预览]`**（自动唤起微信/抖音/支付宝/快手开发者工具或鸿蒙 DevEco Studio）与 **`[打开目录]`**。

---

## 2. 桌面、移动原生与 HarmonyOS NEXT 导出

### 2.1 Windows 桌面端加固导出

#### 独立预览工具链（首版导出）

先按第 01 章安装同一版本的 Windows 运行库，并确认本机已安装官方 Godot 4.6.2 控制台版与官方 Windows x86_64 导出模板，且项目已按第 02 章设置了主场景（例如 `res://scenes/main.tscn`）。独立工具链使用 V8 签名字节码，不要传 `--gdclass-aot` 或 `--trim-bindings`：

```powershell
$project = "D:\Projects\Godot TSX Demo"
$godot = "D:\Tools\Godot\Godot_v4.6.2-stable_win64_console.exe"
$winTemplate = Join-Path $env:APPDATA "Godot\export_templates\4.6.2.stable\windows_release_x86_64.exe"

Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

node $cli export-windows --project "$project" --profile compact `
  --godot "$godot" --template "$winTemplate" `
  --out "build\windows-compact" --name MyGame
```

如果要导出速度档位，先执行 `node $cli install-runtime --project "$project" --platforms host --profile speed --version $releaseTag` 激活 `speed` 运行库，再把 `--profile compact` 改为 `--profile speed` 并使用独立输出目录（例如 `build\windows-speed`）。导出成功后检查输出目录中的 `MyGame.exe`、`MyGame.pck` 和 `gd_native_core.dll`（加 `--write-report` 时才会额外写入 `distribution.json`）。如果目标目录中已存在旧版 `godottsx_aot.dll` 或 `godottsx_runtime.dll`，CLI 会在提交前直接拒绝并保持原目录不变；请改用全新空目录，或先备份并手工清理冲突项后再导出。

#### Windows 补丁构建与本地副本替换验证

只要保持同一套项目签名与发布密钥（`.godottsx/windows-release.key` 或环境变量 `GODOTTSX_RELEASE_KEY`，以及 `.godottsx/ed25519-signing.key`）、相同的 `--profile` 和 `--template`，就可以针对修改后的业务脚本重新生成 Windows 补丁 PCK：

1. 修改业务 `.ts` 脚本（例如把 `scripts/HelloSpinner.ts` 中 `_ready()` 的 `new Vector3(0, 1, 0)` 改为 `new Vector3(0, 2, 0)` 并更新问候语）；
2. 在项目根目录运行 `hotupdate-build --target windows`（**注意**：`--target windows` 仅输出 `patch.windows.pck` 与 `hotupdate.windows.manifest.json`，不生成小游戏符号文件，因此**不要**传 `--out-sym`）：

```powershell
node $cli hotupdate-build --project "$project" --version 1.1.0 --target windows `
  --profile compact --godot "$godot" --template "$winTemplate" `
  --out "build\hotupdate\1.1.0"
```

3. 在首版目录的**独立副本**中，保留首版 `MyGame.exe` 与 `gd_native_core.dll` 逐字节不变，**仅将原 `MyGame.pck` 替换为 `patch.windows.pck`**，然后重启程序验证新版行为（无头自动化场景可追加 `--headless`）：

```powershell
$v1Dir = Join-Path $project "build\windows-compact"
$patchedDir = Join-Path $project "build\windows-compact-patched"
if (Test-Path -LiteralPath $patchedDir) { throw "Choose a new test directory: $patchedDir" }
Copy-Item -LiteralPath $v1Dir -Destination $patchedDir -Recurse -ErrorAction Stop
Copy-Item -LiteralPath (Join-Path $project "build\hotupdate\1.1.0\patch.windows.pck") `
  -Destination (Join-Path $patchedDir "MyGame.pck") -Force -ErrorAction Stop

& (Join-Path $patchedDir "MyGame.exe")
```

- **路径与能力边界区分**：
  - `--target windows` 只产出 `patch.windows.pck` 和 `hotupdate.windows.manifest.json`（记录 `version`、`target`、`pckUrl`、`pckSha256`、`pckBytes`）；导出的 `MyGame.exe` **不会**在启动时自动联网下载或自动挂载 `patch.windows.pck`，需要手工替换（或由外部启动器在拉起 EXE 前校验并按原 PCK 文件名替换）。
  - `--target minigame`（或 `--target all` 中的小游戏部分）才会生成 `godottsx.minigame.jse`、`godottsx.vendor.jse`、`godottsx.logic.jse`、`godottsx_hotupdate_vm.wasm.br`、`hotupdate.minigame.manifest.json` 以及隔离存放的离线符号表（默认 `.godottsx/symbols/hotupdate-<version>.jse.sym.json`，可用 `--out-sym` 改到发布目录外的路径）。切勿把私钥或离线符号表放进发布目录。

#### 完整源码仓库路线

需要 C++20 AOT、绑定裁剪或显式 `.aot.ts` 时，使用完整源码仓库并准备 MSVC/SCons、原生对象输入和对应运行库：

```bash
npm run godottsx -- export-windows \
  --project E:/my_godot_game \
  --gdclass-aot \
  --trim-bindings \
  --out build/windows \
  --name MyGame
```
- `--gdclass-aot`：启用 [`TS2CPP v2`](./10_ts2cpp_v2_gdclass_guide.md) 将符合强类型规范的 `@gdclass` 与辅助模块直接编译为 C++20 机器码并执行链接期 `/ORDER` 函数地址洗牌；其余动态脚本自动混淆后预编译为 ChaCha20-Poly1305 AEAD 加密无源码字节码（`.jse`）并附带离线 Ed25519 签名校验。
- `--trim-bindings`：静态扫描项目实际引用的 Godot 类继承闭包，物理裁掉未引用的引擎绑定代码（常规项目可将原生运行时库缩减 `60%` 以上）。

### 2.2 Android 原生加固 APK 导出
```bash
npm run godottsx -- export-android \
  --project E:/my_godot_game \
  --archs arm64 \
  --gdclass-aot \
  --trim-bindings \
  --package-name com.example.mygame \
  --out build/android/MyGame.apk
```

### 2.3 华为 HarmonyOS NEXT（鸿蒙原生 `.hap` 工程）导出
面向纯血鸿蒙 AppGallery 严格的 **`0 RUN_DYN_CODE`（禁止动态分配可执行 JIT 内存）** 审核红线，GodotTSX 采用 **官方系统 `libjsvm.so`（C-ABI `jitless` 模式）+ `TS2CPP v2` 全量强类型机器码编译 + 裸 `ptrcall` 槽洗牌 + Ed25519 `.pak` 签名** 架构：

```bash
npm run godottsx -- prepare-ohos \
  --project E:/my_godot_game \
  --bundle-name com.studio.mygame \
  --archs arm64-v8a
```
执行后在 `build/harmonyos-next/` 下生成可直接用华为 **DevEco Studio** 打开编译签名的完整 Stage 模型 `hvigor` 工程（也可点击发布中心顶部的 **`[开发者工具预览]`** 直接拉起 DevEco Studio）。

### 2.4 iOS 静态合规交付包准备
```bash
npm run godottsx -- prepare-ios --project E:/my_godot_game --out build/ios-jsc-aot
```
自动提取静态计算模块生成 `godottsx_ios_static_aot.cpp`，配合系统内置 `JavaScriptCore` 多线程 `ContextGroup` 运行，满足 Apple App Store `W^X` 合规要求。

### 2.5 macOS Universal（`.dylib` / `JavaScriptCore`）与 Linux x64（`.so`）桌面端导出
macOS 通用版（`arm64` + `x86_64`，直连系统内置 `JavaScriptCore.framework`）与 Linux x64 便携版（`QuickJS-ng`，兼容 Ubuntu / Arch / Steam Deck）的预编译动态库由 `.github/workflows/release-binaries.yml` 自动在云端构建并发布至 GitHub Releases；运行 `npm run download:runtime-binaries` 会按当前宿主操作系统自动拉取匹配二进制（传 `--platforms=all` 可拉取全部 5 平台）：

```bash
# macOS Universal (Apple Silicon + Intel)
npm run godottsx -- export-macos --project E:/my_godot_game --arch universal --out build/macos

# Linux x86_64 / Steam Deck
npm run godottsx -- export-linux --project E:/my_godot_game --arch x86_64 --out build/linux
```

### 2.6 全平台原生 `EditorExportPlugin` 自动同步与防泄漏保护
在 Godot 编辑器原生 **`项目 -> 导出`** 中导出 **Windows / macOS / Linux / Android / iOS / Web** 时，`GodotTSXUniversalExporter` 自动接管：
- 桌面与移动原生导出前自动同步最新 TS 编译产物（`bundle --release` / `--sourcemap`）；
- 全平台自动拦截开发期冗余与敏感文件（`res://libs/`、`addons/godottsx_editor/`、`.godottsx/`、`tests/`、`node_modules/`、`*.d.ts`、`*.map`、`*.key`、`*.pem`、`*.keystore`），按目标平台剔除其他操作系统的动态库，并在 Web 导出时剥离重复的 `bundle/` 与 `native-js/`，彻底杜绝 `.pck` 虚胖与私钥误打入。

---

## 3. 国内 13 大小游戏与硬件快游戏（`.rpk`）全矩阵发布

GodotTSX 原生支持与 Cocos Creator 3.8 对齐的国内全部 **13 大主流小游戏与快游戏平台**：

| 平台类别 | 支持的目标 `--platform` 标识 | 产物形态与特性 |
| :--- | :--- | :--- |
| **国内小游戏（8 平台）** | `wechat`（微信）、`douyin`（抖音）、`qq`（QQ）、`alipay`（支付宝）、`taobao`（淘宝创意互动）、`meituan`（美团，自动全小写路径合规）、`bilibili`（B 站 HighPerformance+）、`kuaishou`（快手） | 平台标准工程目录 + Wasm Brotli 分包 + 首屏零 2D 上下文污染原生加载进度条 |
| **硬件厂商快游戏（5 平台）** | `huawei`（华为）、`oppo`（OPPO）、`vivo`（vivo）、`xiaomi`（小米）、`honor`（荣耀） | 标准快游戏工程 + `dist/<package>.debug.rpk` 或正式上架签名 `dist/<package>.release.rpk` |
| **矩阵批量导出** | `all`（全部 13 大平台）、`domestic-extended`（除微信/抖音外的 11 大平台） | 单条命令批量构建；附加 `--use-saved-profile` 时自动套用各平台独立保存的 `AppID` 与正式证书 |

### 3.1 本地分包模式 vs 远程 CDN 模式（带磁盘 LRU 持久化缓存）
```bash
# 模式 A：本地分包模式（主 PCK 自动压缩打入 godot-pack 分包，免配服务器直接提审）
npm run godottsx -- export-minigame --project E:/my_godot_game --platform qq --app-id 1108100302

# 模式 B：远程 CDN 模式（首包剥离 PCK，首次下载后按 SHA-256 缓存至本地磁盘，后续启动直接读取本地缓存）
npm run godottsx -- export-minigame \
  --project E:/my_godot_game \
  --platform wechat \
  --remote-url https://cdn.example.com/mygame/v1
```

### 3.2 硬件快游戏（`.rpk`）25 年期正式版 RSA-2048 证书生成与签名
华为、OPPO、vivo、小米、荣耀快游戏上架应用市场时，禁止使用调试自签名证书，必须使用有效期 `>= 25 年` 的正式版 RSA X.509 证书签名：

```bash
# 1. 一键生成项目专属 25 年期正式版签名证书对（默认安全存放于 .godottsx/quickgame-sign/release/，带防误覆盖保护）
npm run godottsx -- quickgame-cert --project E:/my_godot_game --cn com.studio.mygame --org "MyGame Studio"

# 2. 使用正式证书导出上架级 .release.rpk
npm run godottsx -- export-minigame \
  --project E:/my_godot_game \
  --platform huawei \
  --package-name com.studio.mygame.huawei \
  --rpk-sign release
```

### 3.3 包体配额门禁、`.pck` 大文件归因与移动端贴图防黑块体检
发包提审前，可通过发布中心顶部的 **`[包体与贴图体检]`** 或 CLI `audit-minigame` 一键排查常见线上事故：

```bash
npm run godottsx -- audit-minigame --project E:/my_godot_game --platform wechat --fail-on-error
```
体检器会自动完成三项深度扫描：
1. **主包（4 MB）与全部分包（20~30 MB）平台配额红线校验**，并核查 `.rpk` 是否已切换为 `release` 正式证书；
2. **Godot 4 `GDPC` `.pck` 二进制目录解包归因**：直接列出 `.pck` 内体积排名前 10 的资源文件与分类占比，自动识别误打入的开发期 `.d.ts` 文件；
3. **移动端 / WebGL2 贴图防黑块检测**：自动拦截开启 `VRAM Compressed` 却未开启 `import_etc2_astc`（仅含桌面 `S3TC/BPTC` 变体）的真机黑块风险，并对 `> 2048×2048` 未压缩大图给出精确 RGBA8 显存峰值预警。

### 3.4 Web Wasm 引擎模块裁剪（`godottsx.trim.json`）
在发布中心左侧树选择 **`批量与引擎管线 -> Web 引擎模块裁剪`**，可勾选裁剪未使用的 3D 物理、寻路、XR、Theora 视频等子系统，一键运行静态防裁坏扫描并导出自定义编译模板所需的 `custom.py`：
```bash
npm run godottsx -- trim-scan --project E:/my_godot_game --fail-on-error
npm run godottsx -- trim-generate-custom-py --project E:/my_godot_game --out custom.py
```

---

## 4. 海外 WebGL2 / 出海 H5 轻游戏流式发行（`export-web-h5`）

### 4.0 预览包的 Web、H5 与微信/抖音实际路线

先按第 01 章校验 `godottsx-runtime-web-wasm.tar.gz` 并复制到 `%USERPROFILE%\.godottsx\cache\$releaseTag\`，同时确认项目已设置主场景（例如 `res://scenes/main.tscn`，并与 `godottsx.minigame.json` 中的 `mainScene` 一致）。下面从项目根目录顺序执行 Web 运行库安装、TS 打包、创建 `build\web` 输出目录、Godot 导入与静态 Web 导出、H5 打包以及微信/抖音独立工程生成：

```powershell
$project = "D:\Projects\Godot TSX Demo"
$godot = "D:\Tools\Godot\Godot_v4.6.2-stable_win64_console.exe"
$releaseTag = "<tag>" # 替换为与第 01 章一致的预览版本标签
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

# 1. 从离线缓存安装 Web 静态模板与运行库，并自动写入/升级受管 "Web" 导出预设
node $cli install-runtime --project "$project" --platforms web --version $releaseTag
node $cli bundle --project "$project" --sourcemap

# 2. 显式创建 build\web 输出目录，等待 Godot 完成导入，再使用已安装的 "Web" 预设导出
New-Item -ItemType Directory -Force -Path (Join-Path $project "build\web") | Out-Null
& "$godot" --headless --path "$project" --import --quit
& "$godot" --headless --path "$project" --export-release "Web" (Join-Path $project "build\web\index.html")

# 3. 打包标准 H5 静态目录与单文件 ZIP（ZIP 生成在 <out>\dist\ 下，即 build\web-h5\dist\godottsx-web-h5-standard.zip）
node $cli export-web-h5 --project "$project" --channel standard `
  --compression br-gz --scale-mode responsive --max-dpr 2 `
  --out "build\web-h5" --zip

# 4. 使用同一份 build\web 产物分别生成微信小游戏与抖音小游戏工程目录
node $cli export-minigame --project "$project" --platform wechat --out "build\wechatgame"
node $cli export-minigame --project "$project" --platform douyin --out "build\douyingame"
```

- **产物核对**：
  - 静态 Web 模板默认按 `module_gdscript_enabled=no` 裁剪构建，不包含 GDScript 加载器，无法加载 `.gd` / `.gdc` 脚本；导出 Web、H5 或小游戏时请将场景与业务逻辑统一改为 TypeScript（`.ts`），避免混合挂载 `.gd` 导致导出后启动加载失败。
  - Godot 静态 Web 导出会在 `build\web\` 下产出 `index.html`、`index.js`、`index.wasm` 与 `index.pck`（`export-web-h5` 和 `export-minigame` 读取这组文件，不会替代 Godot 的 Web 导出）；
  - `export-web-h5 --out "build\web-h5" --zip` 会在 `build\web-h5\` 生成 `index.html`、`godottsx-h5-manifest.json`、`_headers`、`vercel.json`、`nginx-brotli.conf`、`godot\index.wasm.br` / `.pck.br`，并把单文件上传 ZIP 输出在 **`build\web-h5\dist\godottsx-web-h5-standard.zip`**（即 `<out>\dist\godottsx-web-h5-<channel>.zip`，不是项目根的 `dist\`）；
  - `export-minigame --platform wechat` 与 `--platform douyin` 会分别在 `build\wechatgame\` 与 `build\douyingame\` 生成 `game.js`、`game.json`、`project.config.json`、`godottsx.package.json`、`godot\index.wasm.br` 与 `godot-pack\index.pck.deflate.bin.txt`。本预览只做了离线项目生成与包体校验，未把真实开发者工具或真机运行写成已验收。
- **同名自备模板与预设冲突说明**：
  - 若项目内已存在非 GodotTSX 受管或被手动修改过的 `export_templates/web_nothreads_release.zip` 且内容与本次发行静态模板不同，`install-runtime --platforms web` 会拒绝覆盖并原样保留现有模板、项目运行库和 `export_presets.cfg`。如需保留自备模板，请将其改名并在 `export_presets.cfg` 中指向新路径；如需改用官方静态模板，请先备份并移除原 `export_templates/web_nothreads_release.zip` 后重试。
  - 若 `export_presets.cfg` 中已有非 Web 平台预设占用了 `"Web"` 名称，或存在多个同名 `"Web"` 预设，工具会原样保留配置文件并提示冲突；请先重命名冲突预设再重新执行。

对齐 Cocos Creator 3.8 出海 Web 端发布体验，同时恪守 **纯框架层零业务耦合**（不绑死任何广告、支付、登录业务 SDK），`export-web-h5` 可将 Godot Web 导出产物一键打包为符合严格 CSP 规范的流式压缩发行包，覆盖 5 大海外容器：

| `--channel` 标识 | 目标出海容器 | 默认输出目录、压缩与 ZIP 位置 | 容器级框架能力 |
| :--- | :--- | :--- | :--- |
| **`standard`** | 自托管 H5 / Cloudflare Pages / Vercel / Nginx | `build/web-h5`，`br-gz`（加 `--zip` 时输出 `<out>/dist/godottsx-web-h5-standard.zip`） | 自动生成 `_headers`、`vercel.json`、`nginx-brotli.conf` 与 PWA `manifest.webmanifest` |
| **`itch`** | Itch.io HTML5 容器 | `build/web-h5-itch`，`gz` + `<out>/dist/godottsx-web-h5-itch.zip` | 100% 相对 `./` 路径，零服务器配置，浏览器原生 `DecompressionStream('gzip')` 流式解压 |
| **`poki`** | Poki / CrazyGames 门户 iframe | `build/web-h5-poki`，`gz` + `<out>/dist/godottsx-web-h5-poki.zip` | 方向键/空格防父页面滚动穿透 + 严格 CSP 零内联启动壳 |
| **`discord`** | Discord Activities 容器 | `build/web-h5-discord`，`gz` + `<out>/dist/godottsx-web-h5-discord.zip` | 100% 严格 CSP（`script-src 'self' 'wasm-unsafe-eval'`、零内联 `<script>`、零 `eval()` / `new Function()`） |
| **`telegram`** | Telegram Mini Apps WebView | `build/web-h5-telegram`，`gz` + `<out>/dist/godottsx-web-h5-telegram.zip` | `100dvh` Safe-Area 刘海安全区适配 + 自动调用 `Telegram.WebApp.ready()` / `expand()` 展开视口 |

```bash
# 1. 自托管 CDN / Cloudflare Pages / Nginx：输出 Brotli + Gzip 双流式包与服务端压缩头模板
npm run godottsx -- export-web-h5 \
  --project E:/my_godot_game \
  --channel standard \
  --compression br-gz \
  --max-dpr 2 \
  --scale-mode responsive

# 2. Itch.io / Poki / Discord / Telegram 渠道一键生成免解压单文件上传 ZIP
npm run godottsx -- export-web-h5 \
  --project E:/my_godot_game \
  --channel telegram \
  --orientation landscape \
  --max-dpr 1.5 \
  --zip
```

### 框架内置底层运行时能力（`boot-h5.js`）
- **Brotli + Gzip 双流式解压 + IndexedDB SHA-256 持久化缓存**：CDN 返回 `Content-Encoding: br` 时直接流式读取（Wasm + PCK 体积平均缩减约 `66%`）；纯静态托管无自定义响应头时自动回退浏览器原生 `DecompressionStream('gzip')` 并校验 `\0asm` / `GDPC` 魔数。首次解压产物按 `rawSha256` 写入 `IndexedDB`，二次访问复用本地缓存、免重复下载（版本升级自动失效、无痕模式/配额不足自动回退）。
- **移动端首屏触摸音频自动解锁 + 切后台静音**：自动接管追踪 `AudioContext` / `webkitAudioContext`，首屏任意触摸/点击/按键立即解锁 iOS Safari / Android WebView 音频输出，切后台（`visibilitychange` / `pagehide`）自动暂停音频，切回前台自动恢复。
- **自适应 DPR 画布与零耦合宿主事件总线**：通过 `--max-dpr` 限制渲染像素倍率（防止 3× 高分屏移动 GPU 降频掉帧），支持 `responsive` / `fit-landscape` / `fit-portrait` 缩放与横竖屏旋转提示；并暴露纯技术生命周期总线 `window.GodotTSXWebHost`（`on` / `off` / `getState` / `unlockAudio` / `suspendAudio` / `resumeAudio` / `resize` / `setMaxDpr`），方便业务层自行外挂渠道统计或状态回调。

---

## 5. 全平台双核加密热更新（`HotUpdate`）

针对 13 大小游戏（禁止 `eval` 动态执行源码、iOS 禁用 JIT）及原生端热修复需求，GodotTSX 提供了带 **A/B 双槽原子落盘**、**纯 TS `SHA-256` 完整性门禁**、**连续启动崩溃自动回滚** 与 **`vendor.jse` + `logic.jse` 双核分包缓存** 的热更新方案。

### 5.1 构建热更新补丁包
```bash
npm run godottsx -- hotupdate-build \
  --project E:/my_godot_game \
  --version 1.1.0 \
  --target all
```
- `build/hotupdate/1.1.0/` 下产出清单文件（`hotupdate.*.manifest.json`）、框架与第三方库包（`godottsx.vendor.jse`）及纯业务逻辑增量包（`godottsx.logic.jse`）。只要底层依赖未变，客户端会自动命中本地缓存的 `vendor.jse`，每次热更仅下载几十 KB 的 `logic.jse`。
- 离线崩溃还原符号表自动隔离保存在 `.godottsx/symbols/hotupdate-1.1.0.jse.sym.json`（不会暴露在 CDN 输出目录中）。

### 5.2 客户端启动接入代码
```ts
import { HotUpdate } from "godottsx/godot";

export async function checkGameHotUpdate(): Promise<void> {
  // 1. 启动前登记槽位尝试：若新热更版本连续启动崩溃达阈值（默认 2 次），自动原子回滚至上一健康版本或首包内置版本
  HotUpdate.beginBootAttempt();

  // 2. 拉取远端清单并校验 SHA-256 增量下载激活（底层在小游戏端自动对接 wx/tt/qq/my/mt/bl/ks/qg 本地持久化文件系统）
  const result = await HotUpdate.checkAndUpdate({
    manifestUrl: "https://cdn.example.com/hotupdate/hotupdate.minigame.manifest.json",
    fetchJson: async (url) => (await fetch(url)).json(),
    fetchBytes: async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()),
    onProgress(info) {
      console.log(`[${info.phase}] ${info.percent}%`);
    },
  });

  if (result.updated) {
    console.log(`已热更至版本 ${result.version}，准备重载进入游戏`);
  }
}

// 3. 首屏主场景稳定渲染后调用，清零崩溃计数并将当前槽位锁定为已知健康版本
export function onMainSceneEnteredSafely(): void {
  HotUpdate.markBootHealthy();
}
```

---

## 6. 跨平台按需资源分包与安全卸载（`AssetBundle`）

当中大型游戏包含数百 MB 的贴图、模型、场景与关卡资源时，单 PCK 首包下载体积与 Web/小游戏内存占用会成为瓶颈。GodotTSX 内置了**对编辑器与官方原生模板零侵入、单 PCK 默认零配置兼容**的跨平台资源分包系统（`AssetBundle`）：

- **编译期确定性分包编译器**：读取项目根目录 `godottsx.bundles.json`，自动解析 `.tscn` / `.tres` / `.import` / `.uid` / `uid://` 完整依赖图，执行**共享资源零重复自动抽包（`autoExtractShared`）**与拓扑环拆解，按目标平台裁剪桌面/移动端 VRAM 贴图变体（`.astc/.etc2` vs `.s3tc/.bptc`），自动剔除子包中的全局 `uid_cache.bin` 避免覆盖宿主索引，生成确定性 Godot 4 `GDPC` v3 `.pck` 及支持 Ed25519 签名的 `asset-bundles.catalog.json`。
- **小游戏 2A 零 MEMFS 磁盘偏移直读**：静态 Web WASM 模板内置 `PackSourceHostDisk` 与 64 KiB 预读窗口，配合 `minigame-bundle-disk-bridge.js` 的 LRU `fd` 池，经宿主 `openSync` / `readSync` 直接从 `USER_DATA_PATH` 磁盘按偏移读取分包字节，**0 字节进入 Emscripten MEMFS**，彻底突破小游戏 120 MB+ 资源 OOM 限制。
- **海外浏览器 H5 2B 分层安全卸载**：在静态 Web WASM 模板中扩展 `PackedData` 分层挂载/卸载、句柄活跃引用保护（文件仍被打开时返回 `ERR_BUSY` 延迟卸载）与覆盖回退；`GodotTSXWebHost.bundles` 结合 `IndexedDB` 持久化缓存，卸载分包时自动执行 `_godottsx_pack_unmount` + `FS.unlink`，立即 100% 回收 MEMFS 内存。
- **原生端与编辑器零侵入**：Windows / Android / iOS / macOS / Linux / 鸿蒙直接复刻官方 Godot 模板，将分包落盘至 `user://godottsx_bundles/` 后调用 `ProjectSettings.load_resource_pack` 走操作系统磁盘寻道（0 正文 RAM）；编辑器开发期自动跳过分包挂载，直接读 `res://` 源资源。

### 6.1 初始化、编译与合规体检
```bash
# 1. 生成默认 godottsx.bundles.json 分包规则模板
npm run godottsx -- bundles-init --project E:/my_godot_game

# 2. 编译分包（支持 --platform all|minigame|web-h5|android|ios|windows、--compression none|br|gz|br-gz、--sign）
npm run godottsx -- bundles-build \
  --project E:/my_godot_game \
  --platform minigame \
  --version 1.0.0 \
  --sign

# 3. 执行分包合规体检（校验依赖无环、零重复资源、无 uid_cache 泄漏、SHA-256 与 Ed25519 签名）
npm run godottsx -- bundles-audit \
  --project E:/my_godot_game \
  --fail-on-error

# 4. 可选：将分包目录摘要协同写入热更新清单，实现代码热更与资源分包同版本发布
npm run godottsx -- hotupdate-build \
  --project E:/my_godot_game \
  --version 1.1.0 \
  --target minigame \
  --bundle-catalog build/asset-bundles/asset-bundles.catalog.json
```
你也可以在 Godot 编辑器 **「发布中心 -> 批量与引擎管线 -> 跨平台资源分包 (.pck)」** 中可视化初始化、编译与体检。

### 6.2 TypeScript 运行时接入（`AssetBundle`）
```ts
import { AssetBundle } from "godottsx/godot";

export async function enterChapter1(): Promise<void> {
  // 1. 初始化清单（编辑器内自动进入 skip 模式，无需先编译分包即可运行）
  await AssetBundle.init({
    catalogUrl: "https://cdn.example.com/bundles/asset-bundles.catalog.json",
    baseUrl: "https://cdn.example.com/bundles",
    unusedGraceMs: 15_000,
  });

  // 2. 自动按拓扑顺序下载校验并挂载目标分包及其全部共享依赖包，返回带引用计数的句柄
  const sceneHandle = await AssetBundle.load("res://levels/chapter_01/main.tscn");
  console.log("已加载关卡资源:", sceneHandle.path, "所属分包:", sceneHandle.bundleName);

  // 3. 切关卡时释放句柄并执行安全卸载与 MEMFS 内存回收（若有打开中流文件则自动延迟不崩溃）
  sceneHandle.release();
  await AssetBundle.gcUnused({ force: true });
}
```

---

上一篇：[多线程与零拷贝并发](./07_multithreading.md) ｜ 下一篇：[常见问题（FAQ）与 CLI 命令参考](./09_faq_and_cli.md)
