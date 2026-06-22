# JsBradge 小游戏导出

## 微信小游戏

微信导出使用 Godot WebGL direct，适配层负责平台启动、资源路径、触摸输入、日志、manifest 和宿主 JSVM 运行时声明。游戏业务逻辑保留在 Godot/TypeScript 包中。

## 抖音小游戏

抖音导出同样使用 Godot WebGL direct，适配层负责抖音平台入口、资源加载、输入桥接和运行证据导入。抖音侧不维护单独游戏业务逻辑。

## 验收证据

每个平台都需要导出包校验、manifest 校验、runtime-observed 日志、`web-wasm-typed-abi` smoke 证据和篮球场景人工验收记录。微信与抖音必须独立构建，互不删除对方构建目录。运行时证据必须包含 `dispatcherBackend=web-wasm-typed-abi` 与 `typed-abi-smoke-passed`，不能用旧 PAPI 证据或小游戏侧业务重写替代。
