# 小游戏跨平台商业矩阵

> 本文档由 `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs` 生成。

| 平台 | 能力组 | 状态 | 验收命令 |
| --- | --- | --- | --- |
| Godot 编辑器 | 内嵌 JS 引擎 | 已通过门禁，等待最终闭合 | `npm run test:godot-embedded-js-runtime`、`npm run test:embedded-js-runtime-commercial-acceptance` |
| .ts/.js 原生脚本槽位 | .ts/.js Script 资源 | 已通过门禁，等待平台人工验收 | `npm run test:native-ts-script-slot-commercial-acceptance`、`npm run test:godot-native-ts-script-slot`、`npm run test:collect-godot-script-slot-resources` |
| 商业 TS Authoring 闭环 | 模板、metadata、bundle manifest、诊断、包体验收 | 已通过门禁，等待人工项目验收 | `npm run test:commercial-ts-authoring-acceptance` |
| Windows | 内嵌 JS 引擎导出 | 已通过导出与运行链路验收 | `npm run test:windows-embedded-runtime`、`npm run test:godot-windows-embedded-export` |
| Android | 内嵌 JS 引擎导出 | 已通过 APK 导出与真机运行验收 | `npm run test:godot-android-embedded-export` |
| iOS/macOS | 内嵌 JS 引擎导出 | 待目标设备或 macOS runner 验收 | `npm run test:godot-ios-embedded-export` |
| 商业启动诊断 | 启动摘要、错误模型、平台验收闭环 | 商业启动诊断已通过自动门禁与目标平台人工采样 | `npm run test:commercial-startup-diagnostics` |
| 微信 | 商业包结构 | 已通过人工验收 | `npm run test:wechat-minigame-package` |
| 抖音 | 商业包结构 | 已通过人工验收 | `npm run test:douyin-minigame-package` |
| 微信 | 宿主入口 | 已通过门禁 | `npm run test:wechat-commercial-final-acceptance` |
| 微信 | 商业发布报告 | 已通过门禁 | `npm run test:wechat-commercial-release` |
| 微信 | Puerts WX API 面 | 已通过门禁 | `npm run test:wechat-commercial-final-acceptance` |
| 抖音 | 平台契约 | 已通过门禁 | `npm run test:mini-game-platform-contract` |
| 抖音 | 宿主入口 | 已通过门禁 | `npm run test:douyin-host` |
| 抖音 | SDK 基线 | 已通过门禁 | `npm run test:godot-douyin-sdk` |
| 抖音 | Stage B 核心 API | 已通过门禁 | `npm run test:douyin-core-api-stage-b` |
| 抖音 | Stage C 媒体资源 | 已通过门禁 | `npm run test:douyin-media-resource-stage-c` |
| 抖音 | Stage D 平台扩展 | 已通过门禁 | `npm run test:douyin-platform-extensions-stage-d` |
| 抖音 | Stage E 发布/边界门禁 | 已通过门禁，finalCommercialClosed=false | `npm run test:douyin-commercial-final-acceptance` |
| 抖音 | 商业发布报告 | 已通过门禁 | `npm run test:douyin-commercial-release` |
| 抖音 | 开发者工具解析 | 已通过门禁 | `npm run test:douyin-devtools-resolver` |
| 抖音 | Renderer runtime 证据入口 | 已接入门禁并归档抖音开发者工具人工验收 evidence | `npm run test:douyin-renderer-runtime-evidence` |
| 抖音 | Renderer runtime 最终证据 | 已闭合：真实抖音运行证据包含 runtime-observed `typed-abi-smoke-passed` | `npm run test:douyin-renderer-runtime-evidence-final` |
| 抖音 | 开放能力失败路径 | 平台不支持明确失败 | `npm run test:godot-douyin-sdk` |

## 商业状态模型

| 状态 | 含义 |
| --- | --- |
| `真实实现` | 存在真实平台或 Godot SDK 实现，并有成功、失败、生命周期或资源释放语义测试覆盖。 |
| `Godot 替代` | Puerts/Unity 专属能力不按 Unity 内部实现复制，而由 Godot 等价能力或 Godot 资源、渲染、音频路径替代。 |
| `平台不支持明确失败` | 目标平台无对应能力或本项目商业边界不支持，调用必须稳定返回不可用/不支持错误，不能静默成功。 |
| `方法表覆盖` | 仅证明入口、方法名或签名表存在，不能单独作为商业闭合或真实实现证据。 |
| `待实现` | 还缺真实实现、替代路径或明确失败语义，商业闭合必须阻断。 |
| `platform-sdk-closed` | 平台 API/SDK 能力矩阵闭合，例如微信 `WX_*` 接口和抖音平台契约。 |
| `authoring-closed` | TS 脚本、bundle manifest、Godot headless、小游戏包资源闭环通过。 |
| `renderer-investigating` | Godot Renderer 路线仍在探针或裁剪阶段，不能作为最终商业发布依据。 |
| `renderer-blocked` | 某条 Renderer 路线已有明确阻断原因。 |
| `renderer-closed` | Godot 游戏画面由 Godot 导出产物在目标小程序环境中呈现，不依赖业务重绘、marker 或 fallback。 |
| `final-commercial-closed` | 平台 SDK、TS Authoring、Renderer、包体、报告、目标平台证据全部闭合。 |

## Renderer 状态

| 平台 | 能力组 | 状态 | 说明 |
| --- | --- | --- | --- |
| 微信 | Renderer | renderer-closed | `godot-webgl-direct` 已在篮球 profile 的微信开发者工具 final acceptance 中通过：Godot Web/WASM 启动、产生 WebGL draw calls、拒绝 fallback、消除 Web 误加载原生 GDExtension 红错，并完成 Puerts reference parity 对比。 |
| 抖音 | Renderer | renderer-closed | 抖音 Renderer 当前保留 Godot WebGL direct 基线证据，`test:douyin-renderer-runtime-evidence-final` 必须读取真实 evidence 文件并包含 `typed-abi-smoke-passed`，否则只能输出 blocked，不能声明最终 runtime evidence 闭合。 |

## Renderer 路线矩阵

| 路线 | 状态 | 用途 | 证据或阻断原因 |
| --- | --- | --- | --- |
| `godot-webgl-direct` | renderer-closed | 直接使用 Godot Web/WASM WebGL 渲染路径。 | 微信篮球 runtime 证据和抖音开发者工具人工验收 evidence 均显示 Godot 直出在目标小程序 canvas 中运行。 |
| `godot-webgl-shader-trimmed` | renderer-investigating | 通过 Godot engine build、导出模板或 shader 裁剪让更大 Godot WebGL 场景进入小程序限制。 | 作为后续性能/兼容性优化路线保留；必须用可复现构建、DevTools 或真机非空截图、输入事件到 Godot 场景闭环日志、无红错来证明。 |
| `minigame-renderer` | renderer-investigating | 实现引擎级或渲染层适配，让 Godot 场景数据驱动画面输出。 | 必须证明数据来自 Godot 场景或导出资源，禁止在小程序侧重写篮球、角色、关卡等业务逻辑。 |

当前结论：微信、抖音、Windows、Android 已在当前可用环境内完成验收；商业启动诊断已通过自动门禁与目标平台人工采样；iOS/macOS 待目标设备或 macOS runner 验收。最终商业闭合：未闭合。
