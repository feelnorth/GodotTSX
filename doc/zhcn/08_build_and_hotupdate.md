# 多平台打包、裁剪与热更新

[English](../en/08_build_and_hotupdate.md) | **简体中文**

本文介绍如何通过 **GodotTSX 构建与全平台发布中心** 或 `godottsx-cli` 命令行，将项目一键导出为 **Windows、Android、iOS/macOS、华为 HarmonyOS NEXT（鸿蒙原生）**、**海外 WebGL2 轻游戏 H5 容器（自托管 CDN / Itch.io / Poki / Discord / Telegram）** 以及 **国内全部 13 大小游戏与硬件快游戏（`.rpk`）** 生产包，并完成引擎裁剪、包体与贴图防黑块体检及双核防回滚热更新接入。

---

## 1. 可视化构建与全平台发布中心（推荐）

参照商业引擎（Unity `Build Profiles` / Cocos Creator `构建发布`）的分栏交互设计，GodotTSX 在编辑器内提供了独立的构建发布中心：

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

# 模式 B：远程 CDN 模式（首包彻底剥离 PCK，真机首次下载后按 SHA-256 持久化缓存至本地磁盘，二次启动秒开）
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

对齐 Cocos Creator 3.8 出海 Web 端发布体验，同时恪守 **纯框架层零业务耦合**（不绑死任何广告、支付、登录业务 SDK），`export-web-h5` 可将 Godot Web 导出产物一键打包为符合严格 CSP 规范的流式压缩发行包，覆盖 5 大海外容器：

| `--channel` 标识 | 目标出海容器 | 默认压缩与打包形态 | 容器级框架能力 |
| :--- | :--- | :--- | :--- |
| **`standard`** | 自托管 H5 / Cloudflare Pages / Vercel / Nginx | `br-gz`（Brotli `.wasm.br`/`.pck.br` + Gzip 回退），目录输出 | 自动生成 `_headers`、`vercel.json`、`nginx-brotli.conf` 与 PWA `manifest.webmanifest` |
| **`itch`** | Itch.io HTML5 容器 | `gz` + 单文件 `dist/godottsx-web-h5-itch.zip` | 100% 相对 `./` 路径，零服务器配置，浏览器原生 `DecompressionStream('gzip')` 流式解压 |
| **`poki`** | Poki / CrazyGames 门户 iframe | `gz` + 单文件 `dist/godottsx-web-h5-poki.zip` | 方向键/空格防父页面滚动穿透 + 严格 CSP 零内联启动壳 |
| **`discord`** | Discord Activities 容器 | `gz` + 单文件 `dist/godottsx-web-h5-discord.zip` | 100% 严格 CSP（`script-src 'self' 'wasm-unsafe-eval'`、零内联 `<script>`、零 `eval()` / `new Function()`） |
| **`telegram`** | Telegram Mini Apps WebView | `gz` + 单文件 `dist/godottsx-web-h5-telegram.zip` | `100dvh` Safe-Area 刘海安全区适配 + 自动调用 `Telegram.WebApp.ready()` / `expand()` 展开视口 |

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
- **Brotli + Gzip 双流式解压 + IndexedDB SHA-256 持久化缓存（二次秒开）**：CDN 返回 `Content-Encoding: br` 时原生零拷贝直通（Wasm + PCK 体积平均缩减约 `66%`）；纯静态托管无自定义头时自动回退浏览器 C++ 原生 `DecompressionStream('gzip')` 并校验 `\0asm` / `GDPC` 魔数。首次解压产物按 `rawSha256` 写入 `IndexedDB`，二次访问直接 **`0 KB` 网络流量秒开**（版本升级自动失效、无痕模式/配额不足自动平滑降级）。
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

上一篇：[多线程与零拷贝并发](./07_multithreading.md) ｜ 下一篇：[常见问题（FAQ）与 CLI 命令参考](./09_faq_and_cli.md)
