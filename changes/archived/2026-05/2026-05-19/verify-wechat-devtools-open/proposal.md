---
name: verify-wechat-devtools-open
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - tools
  - tests
  - package.json
  - docs/project
flags:
  - multi_file_change
---

# 微信开发者工具打开验证

## 背景

上一轮已经能从 Godot 4.6.2 Web/WASM 导出产物生成微信小游戏工程包，并通过静态合同验证。但商业方案不能只停在“目录长得像小游戏包”，还需要证明本机微信开发者工具 CLI 能识别并打开该包。

本机已探测到微信开发者工具：

- CLI：`D:\soft\微信开发工具\微信web开发者工具\cli.bat`
- 版本：`1.06.2402040`
- 登录状态：`islogin` 返回 `{"login":false}`，因此本 change 不把预览码、上传和真机扫码作为验收。

## 目标

- 新增微信开发者工具 CLI 路径解析工具，支持 `WECHAT_DEVTOOLS_CLI` 覆盖和本机常见安装路径。
- 新增自动化烟测：生成微信小游戏包后，调用微信开发者工具 `open --project <build/wechatgame>`，确认 CLI 成功打开项目，再调用 `close --project` 关闭项目。
- 记录 CLI 输出和边界，明确当前只证明“开发者工具可打开包”，不证明真机运行、预览码或上传。

## 范围

**涉及：**

- `tools/wechat-devtools/`
- `tests/run-wechat-devtools-open.cjs`
- `package.json`
- README、模块地图、测试说明和项目计划文档

**不涉及：**

- 微信登录自动化。
- `preview`、`upload`、真机扫码和性能验收。
- Godot WebGL/Audio/Input 在微信 DevTools 模拟器中的完整运行修复。

## 验收标准

- [ ] `npm run test:wechat-devtools-open` 会先完成真实 Godot Web 导出和微信小游戏包生成。
- [ ] 测试能解析本机微信开发者工具 CLI 或通过 `WECHAT_DEVTOOLS_CLI` 指定。
- [ ] 测试能调用 `open --project godot-js-bridge-demo/build/wechatgame` 并得到成功退出码。
- [ ] 测试能调用 `close --project godot-js-bridge-demo/build/wechatgame` 并得到成功退出码。
- [ ] 文档明确未覆盖预览码、上传和真机运行。
