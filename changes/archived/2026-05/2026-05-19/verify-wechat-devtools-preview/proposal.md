---
name: verify-wechat-devtools-preview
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

# 微信开发者工具预览验证

## 背景

当前项目已经能生成微信小游戏包，并已通过微信开发者工具 CLI `open --project` / `close --project` 烟测。下一步应继续验证 `preview`，让 DevTools 完成编译并生成预览二维码或预览信息。

实际执行 `preview` 时，DevTools 已进入编译阶段，但失败在 AppID 类型检查：

```text
project.type 是 miniGame, 但 appid(touristappid) 是 小程序
```

这说明包结构已经被 DevTools 接收，但当前 `project.config.json` 使用的 `touristappid` 不是小游戏 AppID。尝试本机缓存里的 `wxcc352b72f22bf061` 也被 DevTools 判定为“小程序”。因此本 change 需要一个真实的微信小游戏 AppID 才能继续。

## 目标

- 支持通过 `WECHAT_MINIGAME_APPID` 写入生成包的 `project.config.json`。
- 新增微信开发者工具 `preview` 验证脚本，输出二维码和 preview info 到 `.generated-checks/`。
- 当未提供小游戏 AppID 时，清晰阻塞并说明原因，不把 `touristappid` 的失败误判为引擎或 adapter 失败。

## 范围

**涉及：**

- `tools/package-wechat-minigame/`
- `tests/run-wechat-devtools-preview.cjs`
- `package.json`
- README、模块地图、测试说明和商业化计划文档

**不涉及：**

- 申请或托管微信小游戏 AppID。
- 上传发布、审核、真机性能和线上资源分包。
- 修复进入模拟器后可能出现的 WebGL/音频/输入运行时问题。

## 阻塞状态

- 已收到微信小游戏 AppID：`wxddc7f3a7f1c5a60e`。
- 后续验证仍要求当前登录的微信开发者工具账号有该 AppID 的开发权限。

## 验收标准

- [ ] 设置 `WECHAT_MINIGAME_APPID=<小游戏 AppID>` 后，`npm run test:wechat-devtools-preview` 能完成包生成和 DevTools `preview`。
- [ ] 预览二维码或 preview info 写入 `.generated-checks/`。
- [ ] 未提供小游戏 AppID 时，测试给出明确阻塞原因。
- [ ] 文档明确 `preview` 通过仍不等于真机性能和完整运行时兼容通过。
