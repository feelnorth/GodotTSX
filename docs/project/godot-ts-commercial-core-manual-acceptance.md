# Godot TS Commercial Core 人工验收指南

当前验收范围：编辑器、Windows、Android、微信、抖音。iOS/macOS 不纳入本轮验收闭环。

## 1. 自动门禁

```powershell
npm.cmd run test:godot-ts-commercial-core-final
```

通过标准：命令退出码为 0，并输出 `Godot TS commercial core final regression passed.`。

## 2. 编辑器

1. 打开 `godot-js-bridge-demo/project.godot`。
2. 打开篮球样例或商业 TS authoring 场景。
3. 确认节点可以挂载 `.ts` 脚本。
4. 用编辑器创建 JsBradge 脚本，确认生成脚本包含 `import { Node3D } from "jsbradge/godot";`。
5. 运行场景，控制台不应出现 `jsbradge_runtime_bridge_not_initialized` 或脚本模板错误。

## 3. Windows

```powershell
npm.cmd run test:godot-windows-embedded-export
```

通过标准：导出命令退出码为 0，打开生成的 Windows 包后画面正常，篮球点击可发射，启动日志显示 embedded JS runtime。

## 4. Android

```powershell
npm.cmd run test:godot-android-embedded-export
```

通过标准：APK 导出命令退出码为 0，真机或模拟器运行画面正常，篮球点击可发射，启动诊断显示 embedded JS runtime。

## 5. 微信

```powershell
npm.cmd run test:wechat-minigame-package
```

用微信开发者工具打开 `godot-js-bridge-demo/build/wechatgame`。

通过标准：控制台无红色错误，篮球点击可发射，包内存在 `puerts_minigame_js_resources/jsbradge/godot.js` 和 generated typed object model，远程资源 manifest 已发布到配置的 hotupdate 目录。

## 6. 抖音

```powershell
npm.cmd run test:douyin-minigame-package
```

用抖音开发工具打开 `godot-js-bridge-demo/build/douyingame`。

通过标准：控制台无红色错误，篮球点击可发射，包内存在 `puerts_minigame_js_resources/jsbradge/godot.js` 和 generated typed object model。

## 7. GodotJS 性能证据

```powershell
npm.cmd run test:godotjs-direct-benchmark
```

通过标准：命令退出码为 0，报告生成到 `.generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json`。如果没有导入真实 JsBradge/GodotJS 同机样本，报告必须保持 `finalGodotJsPerformanceClaimAllowed=false`，不能作外部性能结论。
