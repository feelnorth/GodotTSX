# 常见问题（FAQ）与 CLI 命令参考

[English](../en/09_faq_and_cli.md) | **简体中文**

---

## 常见问题（FAQ）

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

语法：`npm run godottsx -- <command> [options]`（或 `node tools/godottsx-cli/godottsx-cli.cjs <command> [options]`）

| 子命令 | 常用参数 | 功能说明 |
| :--- | :--- | :--- |
| **`init`** | `--project <dir>` `[--profile compact\|speed]` | 初始化 Godot 项目，自动部署 `addons/`、`libs/godottsx/`、`tsconfig.json`、防虚胖 Web 导出预设、`godottsx.minigame.json` 与 `.gitignore` 私钥保护 |
| **`upgrade`** | `--project <dir>` `[--profile compact\|speed]` `[--dry-run]` | 安全更新已有项目的运行时动态库、编辑器发布中心插件与 SDK 类型声明（保留业务脚本不变） |
| **`new-script`** | `--project <dir> --name <ClassName>` `[--base Node3D]` `[--dir scripts/ts]` | 生成带标准 `@gdclass` 装饰器模板的 TypeScript 组件脚本 |
| **`bundle`** | `--project <dir>` `[--sourcemap]` `[--watch]` `[--release]` `[--minify]` | 编译项目 TypeScript 脚本；开发期配合 `--sourcemap --watch` 开启毫秒级单文件增量编译与 HMR |
| **`codegen`** | `--project <dir>` | 扫描工程场景与脚本结构，刷新项目级路径与节点辅助类型声明 |
| **`export-windows`** | `--project <dir>` `[--out <dir>]` `[--name <Exe>]` `[--gdclass-aot]` `[--trim-bindings]` | 一键导出加固版 Windows 发行包（支持 `TS2CPP v2` 类级机器码、`/ORDER` 地址洗牌、无源码字节码 AEAD 加密与绑定裁剪） |
| **`export-macos`** | `--project <dir>` `[--arch universal\|arm64\|x86_64]` `[--out <dir>]` `[--name <App>]` | 导出 macOS Universal（`JavaScriptCore.framework` `.dylib`）桌面发行包 |
| **`export-linux`** | `--project <dir>` `[--arch x86_64\|arm64]` `[--out <dir>]` `[--name <App>]` | 导出 Linux x64 / Steam Deck 桌面发行包（`.so`） |
| **`export-android`** | `--project <dir>` `[--out <apk>]` `[--archs arm64]` `[--gdclass-aot]` `[--trim-bindings]` | 一键导出加固版 Android APK 安装包 |
| **`prepare-ios`** | `--project <dir>` `[--out <dir>]` `[--profile compact\|speed]` | 生成 iOS / macOS JavaScriptCore W^X 合规静态 AOT 集成包 |
| **`prepare-ohos`** | `--project <dir>` `[--bundle-name <id>]` `[--archs arm64-v8a]` `[--out <dir>]` | 生成华为 HarmonyOS NEXT 鸿蒙原生工程（`0 RUN_DYN_CODE`，`libjsvm.so` jitless + `TS2CPP v2` + Ed25519 `.pak`） |
| **`export-web-h5`** | `--project <dir>` `[--channel standard\|itch\|poki\|discord\|telegram]` `[--compression br-gz\|gz\|br\|none]` `[--max-dpr 2]` `[--scale-mode responsive\|fit-landscape\|fit-portrait]` `[--zip]` | 导出零业务耦合海外 WebGL2 H5 流式压缩包（Brotli/Gzip 解压、严格 CSP 零 `eval`、首屏触摸音频解锁、自适应 DPR 与可选单文件 ZIP） |
| **`export-minigame`** | `--project <dir> --platform <wechat\|...\|honor\|all>` `[--app-id <id>]` `[--remote-url <url>]` `[--rpk-sign debug\|release]` `[--use-saved-profile]` | 导出国内 13 大小游戏或硬件厂商签名快游戏（`.rpk`），支持单平台或全矩阵一键批量构建 |
| **`quickgame-cert`** | `--project <dir>` `[--cn <pkg>]` `[--org <Studio>]` `[--years 25]` `[--overwrite]` | 生成快游戏提审上架必需的 25 年期 RSA-2048 X.509 正式版签名证书对 |
| **`audit-minigame`** | `--project <dir>` `[--platform wechat]` `[--out <dir>]` `[--fail-on-error]` | 执行 4MB/30MB 包体红线校验、`GDPC` `.pck` 二进制解包归因与移动端 ETC2/ASTC 贴图防黑块体检 |
| **`open-devtools`** | `--project <dir> --platform <wechat\|...\|ohos>` `[--ide <exe>]` `[--dry-run]` | 自动寻址并拉起对应平台的官方开发者工具或鸿蒙 DevEco Studio 打开导出工程 |
| **`hotupdate-build`** | `--project <dir>` `[--version <ver>]` `[--target minigame\|windows\|all]` | 构建双核加密热更新补丁包（自动拆分 `vendor.jse` 与 `logic.jse` 并隔离归档离线符号表） |
| **`symbolicate`** | `--sym <sym.json>` `--error <trapString>` | 将线上热更包异常码离线还原为原始 `.ts` 文件名与行号 |
| **`trim-native`** | `--project <dir>` `[--platform windows\|android]` `[--arch x86_64\|arm64]` `[--shipping]` | 单独扫描工程依赖并按需编译裁剪后的精简版原生运行时动态库 |
| **`trim-scan`** | `--project <dir>` `[--trim-config <path>]` `[--fail-on-error]` | 校验 `godottsx.trim.json` 引擎模块裁剪配置是否与现有场景或脚本引用冲突 |
| **`trim-generate-custom-py`** | `--project <dir>` `[--out custom.py]` | 根据 `godottsx.trim.json` 导出 Godot Web Wasm 自定义编译所需的 SCons `custom.py` |

---

上一篇：[多平台打包、裁剪与热更新](./08_build_and_hotupdate.md) ｜ 下一篇：[`TS2CPP v2` 业务类与跨模块机器码编译规范](./10_ts2cpp_v2_gdclass_guide.md) ｜ 返回首页：[文档总目录](../README.md)
