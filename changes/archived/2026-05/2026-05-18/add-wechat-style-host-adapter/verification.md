---
feature: add-wechat-style-host-adapter
created: 2026-05-18
status: verifying
optional_steps:
  - code_review
  - api_change_doc
passed_optional_steps:
  - code_review
  - api_change_doc
---

## 自动验证

- [x] `npm run test:wechat-host` 通过，输出 `WeChat-style host regression passed.`
- [x] `npm test` 通过。
- [x] `ospec index build` 通过。
- [x] `ospec verify` 通过。

## 需求验收

- [x] 微信风格 host 示例已创建。
- [x] host 能向 bridge 发送 JSON 命令。
- [x] 文档已说明能力边界。

## 结果

- [x] 可以归档。
