# JsBradge

JsBradge 是面向 Godot 的商业化 TypeScript 运行时与跨平台小游戏导出方案。目标是让游戏业务保持 Godot 工程形态，业务逻辑用 TypeScript 编写，编辑器、Windows、Android 使用内嵌 JS 引擎，微信和抖音小游戏使用平台自带 JS VM，并通过统一的 typed binding 操作 Godot 节点、资源、信号、场景对象和平台能力。

```text
TypeScript 游戏逻辑
  -> generated typed binding API
  -> GodotTypedApi / TypedGodotObject
  -> native-typed-binding 或 web-wasm-typed-abi
  -> Godot MethodBind / ptrcall / WebGL direct
  -> Godot Node / Resource / Signal / Scene
```

当前商业主链路不是手写字符串命令，也不是小游戏侧重写游戏逻辑。业务代码应通过生成的 Godot typed class、`GodotTypedApi`、`TypedGodotObject`、`Vector2/Vector3/Color` 等值类型和 TS 脚本挂载能力开发。

## 当前能力

- Godot 示例工程：`godot-js-bridge-demo/`
- TypeScript SDK：`js-core/`
- 全量 Godot API registry 与 generated typed binding：`tools/generate-godot-typed-bindings/`
- 原生运行时：`native/jsbradge_runtime/`
- 微信小游戏宿主与 typed ABI：`wechat-host/`
- 抖音小游戏宿主与 typed ABI：`douyin-host/`
- 商业示例脚本：`sample-game/commercial-mini-game.mjs`
- 篮球示例 TS 业务与四端验收场景：`godot-js-bridge-demo/native-js/puerts-basketball/`
- 编辑器 TS 脚本挂载、资源收集、bundle manifest、调试和热更新观测门禁
- Windows / Android QuickJS 与 V8 runtime 选择、目标证据和包体积报告
- 微信 / 抖音小游戏包构建、远程资源、启动日志、输入、渲染和 typed ABI 自动门禁
- 高性能路径：generated typed binding、typed call frame、typed return ABI、method bind resolver、当前 profile 的 ptrcall dispatch 闭合门禁

## 业务开发方式

业务层直接使用生成类和 typed API：

```ts
import { GodotTypedApi, Node, RigidBody3D, Vector3 } from "./jsbradge/index.js";

const api = new GodotTypedApi();
const root = api.wrapObject(Node, 100);
const ball = new RigidBody3D();

root.addChild(ball);
ball.position = new Vector3(0, 1.2, 3);
ball.applyCentralImpulse(new Vector3(0, 7.5, -12));
```

在 Godot 编辑器中，商业项目应把 `.ts/.js` 脚本作为 JsBradge 脚本资源挂载到节点 Script 槽位，由 `JsBradgeScriptLanguage`、`JsBradgeRuntime` 和 bundle manifest 管理生命周期。小游戏导出仍使用同一份 TS bundle，不在微信或抖音侧复制业务逻辑。

## 主要门禁

```powershell
npm run build
npm test
npm run test:commercial
npm run test:full-commercial-framework-v2
npm run test:high-performance-commercial-next
npm run test:godot-ts-commercial-dev-workflow
npm run test:commercial-no-papi-hotpath
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
npm run test:godot-windows-embedded-export
npm run test:godot-android-embedded-export
```

常用专项门禁：

```powershell
npm run test:godot-typed-api
npm run test:real-godot-api
npm run test:godot-methodbind-ptrcall-dispatch
npm run test:godotjs-direct-benchmark
npm run test:commercial-package-size-report
npm run test:commercial-source-chinese-readability
```

## 发布边界

当前商业验收范围以 Windows、Android、微信小游戏、抖音小游戏为主。macOS、iOS、JavaScriptCore 和 NodeJS 后端仍属于后续目标平台证据范围，不能用当前门禁替代最终平台验收。

对外描述时应区分三类事实：

- 已闭合：typed binding 主链路、四端篮球场景、编辑器 TS 开发链路、Windows/Android QuickJS 与 V8 目标证据、微信/抖音小游戏 typed ABI 主链路。
- 已建立门禁但仍需持续扩展：全量 Godot API typed facade、复杂 Variant、utility function、ptrcall profile 扩展、性能预算和 GodotJS/C# 对照。
- 未纳入当前最终验收：macOS、iOS、JavaScriptCore、NodeJS 后端、真实商店发布审核。

所有提交前至少运行与改动范围匹配的门禁。涉及商业主链路、生成器、原生 runtime 或小游戏包时，必须补充 `npm test`、`npm run test:commercial` 和对应平台构建验证。
