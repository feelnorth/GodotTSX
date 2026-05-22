---
name: fix-wechat-readonly-navigator
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - wechat-host
  - tests
  - docs
flags:
  - multi_file_change
---

# 修复微信只读 navigator 运行时报错

## 背景

用户在微信开发者工具模拟器中打开生成的小游戏包后，Console 报错：

```text
TypeError: Cannot set property navigator of #<Window> which has only a getter
at installNavigator (wechat-godot-adapter.js:111)
```

这说明前一个 `preview` 验证只证明了 DevTools 能接收、编译并生成二维码，不能证明模拟器内 runtime 已经启动成功。当前 adapter 在安装浏览器兼容对象时直接给 `root.navigator` 赋值，遇到微信环境里只读 getter 形式的 `window.navigator` 会中断启动。

## 项目上下文

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)

**关联模块技能：**
- 待补充

**关联 API 文档：**
- 待补充

**关联设计 / 计划文档：**
- 待补充

## 目标

- `installNavigator()` 不再直接覆盖只读 `window.navigator`，而是在已有对象上安全补齐缺失字段。
- `location`、`screen`、`isSecureContext`、`devicePixelRatio` 等全局兼容字段使用安全写入，减少同类只读 getter 问题。
- 包验证增加“只读 navigator / 只读全局属性”的沙箱回归，防止再次只靠普通 Node sandbox 漏掉微信模拟器差异。

## 范围

**涉及：**
- `wechat-host/wechat-godot-adapter.js`
- `tests/validate-wechat-minigame-package.cjs`
- `README.md`、`tests/SKILL.md`、`docs/project/module-map.md`

**不涉及：**
- 解决后续 Godot Web runtime 在模拟器内可能出现的 WebGL、AudioWorklet、WASM 远程下载、合法域名或文件系统问题。
- 声明真机运行已经通过。
- 修改 Godot Web 导出模板本身。

## 验收标准

- [ ] 包验证沙箱能复现只读 `navigator` getter，并证明 adapter 不再抛错。
- [ ] `npm run test:wechat-minigame-package` 通过。
- [ ] `npm run check` 和 `npm test` 通过。
- [ ] 文档明确 preview 通过和模拟器运行通过是两层验证。
