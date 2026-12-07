# 多平台打包、裁剪与热更新

本文介绍如何将 GodotTSX 项目导出为 Windows、Android、iOS、Web 及微信/抖音小游戏生产包，以及包体按需裁剪与热更新接入流程。

---

## 1. 原生平台正式导出

### 1.1 Windows 桌面端导出
支持直接在 Godot 编辑器点击 **项目 -> 导出 -> Windows Desktop**（取消勾选调试模式），或通过命令行一键无头构建：

```bash
npm run godottsx -- export-windows \
  --project E:/my_godot_game \
  --trim-bindings \
  --out build/windows \
  --name MyGame
```

正式导出会自动完成以下构建步骤：
- 将纯数值模块编译为原生机器码，其余业务脚本经混淆后预编译为无源码 V8 字节码；
- 使用每项目独立的 256 位密钥（首次导出自动生成并保存在项目 `.godottsx/` 目录下）将全部脚本与元数据加密封装，剥离包内所有 `.ts` / `.js` / `.map` 明文文件；
- 附加 `--trim-bindings` 参数时，构建器会静态扫描项目实际引用的 Godot 类继承闭包，按需重编裁剪 C++ 绑定动态库（常规项目可将原生运行时库由约 `62 MB` 缩减至 `21 ~ 24 MB`，幅度超过 `60%`）。

### 1.2 Android APK 导出
```bash
npm run godottsx -- export-android \
  --project E:/my_godot_game \
  --archs arm64 \
  --trim-bindings \
  --package-name com.example.mygame \
  --out build/android/MyGame.apk
```

### 1.3 iOS / macOS 交付包准备
即使在 Windows 开发机上，也可预先生成用于 Xcode 构建的 JavaScriptCore 加密脚本包与桥接配置：
```bash
npm run godottsx -- prepare-ios --project E:/my_godot_game --out build/ios-kit
```

---

## 2. Web 与微信 / 抖音小游戏打包与引擎裁剪

小游戏平台对主包体积有严格限制。可在 Godot 编辑器底部打开 **`GodotTSX Studio -> 引擎裁剪与导出`** 面板（生成 `res://godottsx.trim.json`），先运行静态体检确认没有误裁正在使用的引擎类：

```bash
# 静态扫描全项目场景 (.tscn)、资源 (.tres) 与脚本 (.ts)，防止误裁被引用的引擎模块
npm run godottsx -- trim-scan --project E:/my_godot_game --fail-on-error
```

---

## 3. 全平台热更新（`HotUpdate`）

针对小游戏（禁止 `eval` 动态执行源码、iOS 禁用 JIT）及原生端热修复需求，GodotTSX 提供了带 **A/B 双槽原子切换**、**连续启动失败自动回滚** 与 **第三方依赖分包缓存（`vendor.jse` + `logic.jse`）** 的热更新方案。

### 3.1 构建热更新产物
```bash
npm run godottsx -- hotupdate-build \
  --project E:/my_godot_game \
  --version 1.1.0 \
  --target all
```

构建完成后：
- `build/hotupdate/1.1.0/` 目录下会生成待上传 CDN 的清单文件（`hotupdate.*.manifest.json`）、第三方依赖包（`godottsx.vendor.jse`）与业务逻辑包（`godottsx.logic.jse`）。只要 `node_modules` 未变动，后续版本更新时客户端会自动跳过 `vendor.jse` 下载，仅拉取几十 KB 的 `logic.jse`。
- 离线符号映射表会自动归档至本地 `.godottsx/symbols/hotupdate-1.1.0.jse.sym.json`（请勿上传至公开 CDN，留作线上崩溃堆栈还原）。

> [!TIP]
> 在小游戏热更新项目中，可为高频计算方法添加 `@fast`（或 `@hotpath`）装饰器。`hotupdate-build` 会校验被标注的方法是否成功编译进高速寄存器字节码，若包含阻碍优化的动态语法会在构建阶段提示。

### 3.2 客户端启动页接入代码
```ts
import { HotUpdate } from "godottsx/godot";

export async function checkGameHotUpdate(): Promise<void> {
  // 1. 启动前记录尝试：若新热更槽位连续启动崩溃达到阈值，会自动回退至上一稳定版本
  HotUpdate.beginBootAttempt();

  // 2. 拉取远端清单并按需增量下载激活
  const result = await HotUpdate.checkAndUpdate({
    manifestUrl: "https://cdn.example.com/hotupdate/hotupdate.minigame.manifest.json",
    fetchJson: async (url) => (await fetch(url)).json(),
    fetchBytes: async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()),
    onProgress(info) {
      console.log(`[${info.phase}] ${info.percent}%`);
    },
  });

  // 3. 首屏加载稳定后标记健康状态，清零失败计数
  HotUpdate.markBootHealthy();
  console.log("当前运行版本:", result.activeVersion);
}
```

### 3.3 线上热更异常堆栈还原
当线上收集到热更字节码运行异常码（如 `JB_TVM_TRAP:...`）时，使用本地保存的 `.jse.sym.json` 即可还原回对应的 TypeScript 源文件路径与行号：

```bash
npm run godottsx -- symbolicate \
  --sym E:/my_godot_game/.godottsx/symbols/hotupdate-1.1.0.jse.sym.json \
  --error "JB_TVM_TRAP:..."
```

---

上一篇：[多线程与零拷贝并发](./07_multithreading.md) ｜ 下一篇：[常见问题（FAQ）与 CLI 命令参考](./09_faq_and_cli.md)
