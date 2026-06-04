# 小游戏输入主链路收敛计划

## 背景

微信小游戏点击无响应的直接原因曾经被远程 `.pck` 未同步掩盖：代码已重新构建，但微信开发工具仍加载 `http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo/godot/index.pck` 上的旧包。

本次收敛目标不是继续增加临时 fallback，而是把输入链路拉回 Puerts 类似方向：平台适配层提供宿主环境和标准事件，Godot Web/WASM 自己消费输入，TS 业务只通过 Godot API 读取输入状态。

## 当前结论

- 微信主链路走 `wx.onTouch* -> adapter 标准 touch event -> Godot Web 输入处理 -> Godot Input -> TS`。
- 抖音主链路走 `tt.onTouch* -> adapter 标准 touch event -> Godot Web 输入处理 -> Godot Input -> TS`。
- 已移除 `minigame_input` 命令、`__jsbradgeMiniGameInputDispatch` 全局入口和 GDScript 侧 `Input.parse_input_event()` 直注路径。
- `BridgeRuntime` 只保留 TS/PAPI 所需的 `Input`、`Engine` 内建单例和输入边沿队列。
- 微信篮球包构建脚本会发布远程 `.pck`，并校验 package manifest、publish manifest、实际文件的 size/sha256 一致。

## 已固化的回归约束

- `tests/validate-gdscript-bridge-runtime.cjs`
  - 断言只保留 `api_call`、`api_batch`。
  - 断言不存在 `minigame_input`、`__jsbradgeMiniGameInputDispatch`、`__jsbradge_minigame_input`。
  - 断言 `Input`、`Engine` 单例可解析。
  - 断言输入边沿使用队列消费，避免 TS 异步 Update 漏点击。

- `tests/douyin-host-regression.cjs`
  - 断言 `tt.onTouchStart` 派发标准 `touchstart` 到 canvas/window。
  - 断言不会向 `__jsbradgeDispatchJson` 发送 `minigame_input`。
  - 断言 adapter 不包含篮球业务逻辑。

- `tests/validate-wechat-minigame-package.cjs`
  - 断言微信 adapter 提供 touch 环境能力。
  - 断言微信主链路不发送 `minigame_input`。

- `tests/run-wechat-basketball-package.cjs`
  - 构建 Godot Web 篮球导出。
  - 生成微信小游戏包。
  - 发布远程 `.pck` 到 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR`。
  - 校验远程发布 manifest 与实际 `.pck` 的 size/sha256。

## 后续商业级方向

当前实现已经清理掉业务绕过和临时输入命令，但仍应继续对齐 Puerts 的更底层形态：

1. 自定义 Godot Web template 输入 glue，减少对 DOM 兼容层假设的依赖。
2. 用真实微信/抖音运行时日志持续验证 `touch -> Godot Input -> TS`。
3. 平台 adapter 继续只做宿主 API、文件系统、网络、音频、触摸等平台能力适配，不写游戏业务逻辑。
4. 所有构建脚本必须保证产物与远程资源同步，禁止只生成指向远程 URL 的包但不发布资源。
