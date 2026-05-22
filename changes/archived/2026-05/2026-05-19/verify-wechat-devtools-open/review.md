---
feature: verify-wechat-devtools-open
created: 2026-05-19
status: passed
---

# Code Review

## Checklist

- [x] CLI 解析优先使用 `WECHAT_DEVTOOLS_CLI`，并兼容本机安装路径。
- [x] 命令调用使用参数数组，不拼接 shell 字符串。
- [x] `open` 和 `close` 均检查退出码与输出。
- [x] 测试不会要求微信登录、预览码或上传。
- [x] 文档没有声称已经通过真机运行。

## Findings

- [x] P1：Node 直接 `spawnSync(cli.bat)` 在 Windows 中文路径下返回 `EINVAL`；已改为解析同目录 `node.exe cli.js` 入口，避免 bat 调用问题。
- [x] P2：烟测会默认执行 `quit` 清理微信开发者工具进程；如需保持 IDE 打开，可设置 `WECHAT_DEVTOOLS_KEEP_OPEN=1`。

## Decision

- [x] 可以进入验证 / 归档流程。
