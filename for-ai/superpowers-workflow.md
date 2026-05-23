# Superpowers 工作流

## 需求到实现

1. 使用 brainstorming 澄清目标、边界和验收标准。
2. 将设计写入 `docs/superpowers/specs/`。
3. 用户 review 设计通过后，使用 writing-plans 写入 `docs/superpowers/plans/`。
4. 执行计划时按任务提交，保持验证记录和代码提交对应。

## 验证要求

- 声称完成前必须运行能证明该结论的命令。
- 关键命令包括 `npm run check`、`npm test`、`npm run test:godot-basketball`、`npm run test:wechat-basketball-final-acceptance`。
- 涉及流程迁移时必须运行 `npm run test:superpowers-workflow`。

## 项目原则

- Puerts 方案是小游戏平台迁移的参考主线。
- 最终渲染验收必须坚持 Godot Renderer 直出。
- 不能用小游戏 JS/canvas 重绘冒充 Godot Renderer 输出。
