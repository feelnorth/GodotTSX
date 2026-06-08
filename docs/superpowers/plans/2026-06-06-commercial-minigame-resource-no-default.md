# 商业小游戏资源禁止默认兜底计划

> 状态：已完成并纳入商业门禁。
> 范围：只闭合微信/抖音商业小游戏包的 TS 业务资源构建边界，不代表最终全平台商业级闭合。

## 目标

商业微信/抖音小游戏打包时，TS 业务资源缺失、源目录不存在，或编译后没有任何 JS 输出，必须硬失败；不能生成默认 visual 资源，也不能把默认 visual resource 当作商业结果。

## 架构

`buildMiniGameJsResources` 保留非商业开发模式的默认资源行为。商业模式通过 `commercial: true` 显式进入严格路径：

- 源目录不存在：抛出 `Commercial mini-game JS resources source directory is missing`。
- 编译或复制后没有 JS 资源：抛出 `Commercial mini-game JS resources build produced no JavaScript files`。
- 微信/抖音打包工具必须传入 `commercial: true`。
- `jsbradge.minigame-resources.json` 必须写入 `commercial: true` 和 `defaultResourceGenerated: false`。

## Task 1：商业资源构建器门禁

**文件：**

- `tests/commercial-package-boundary-regression.cjs`
- `tools/build-minigame-js-resources/build-minigame-js-resources.cjs`

- [x] **Step 1：写失败测试**

已在 `tests/commercial-package-boundary-regression.cjs` 中覆盖缺失商业资源源目录的硬失败断言。

- [x] **Step 2：确认 RED**

该计划执行时已按 TDD 确认原实现会落入默认 visual resource 路径。

- [x] **Step 3：实现严格商业模式**

`buildMiniGameJsResources({ commercial: true })` 现在在源目录缺失或 JS 输出为空时直接抛错；非商业模式仍保留默认资源生成。

- [x] **Step 4：确认 GREEN**

验证命令：

```powershell
npm run test:commercial-boundary
```

## Task 2：微信/抖音打包接入商业模式

**文件：**

- `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- `tests/validate-wechat-minigame-package.cjs`
- `tests/validate-douyin-minigame-package.cjs`

- [x] **Step 1：写包校验断言**

微信和抖音包校验均断言资源 manifest 包含：

```js
commercial: true
defaultResourceGenerated: false
```

- [x] **Step 2：确认包校验 RED**

该计划执行时已确认旧 manifest 缺少商业字段会失败。

- [x] **Step 3：打包器显式传入商业模式**

微信/抖音打包器调用 `buildMiniGameJsResources({ ..., commercial: true })`，资源 manifest 固化商业模式字段。

- [x] **Step 4：重建并验证包**

验证命令：

```powershell
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

## Task 3：总门禁

- [x] **Step 1：商业门禁**

验证命令：

```powershell
npm run test:commercial
```

- [x] **Step 2：当前状态门禁与推送**

本计划对应实现已进入主线。当前最终状态仍由更高层门禁判断：

```powershell
npm run test:commercial-final-current-state
npm run validate:commercial-final-closure
```

其中 `validate:commercial-final-closure` 只有在 V8/JSC 依赖、V8 target evidence、JSC target evidence、iOS/macOS native target evidence 全部闭合后才允许通过。

## 验收边界

本计划证明微信/抖音商业包不会在 TS 业务资源缺失时生成默认 visual resource。它不证明以下事项：

- V8/JSC 原生后端依赖已闭合。
- iOS/macOS 目标机 evidence 已闭合。
- 最终全平台商业级已完成。
