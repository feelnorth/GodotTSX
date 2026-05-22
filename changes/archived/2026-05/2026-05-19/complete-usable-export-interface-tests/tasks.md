---
feature: complete-usable-export-interface-tests
created: 2026-05-19
optional_steps: []
---

# 任务清单

## 上下文引用

- 项目概览：[docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈：[docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明：[docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图：[docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览：[docs/project/api-overview.md](../../../../../docs/project/api-overview.md)
- 商业化计划：[docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

## 阶段一：商业功能面实现

- [x] 扩展桥接协议、错误、事件、超时和批量调用合同。
- [x] 扩展 Godot Variant、对象句柄、引用生命周期和信号管理。
- [x] 扩展节点、场景、资源、PackedScene、单例和 SceneTree API。
- [x] 扩展 GDScript dispatcher，覆盖 SDK 新增操作。
- [x] 实现微信小游戏 platform adapter：生命周期、存储、触摸、音频、资源路径和能力检测。
- [x] 实现商业运行时入口，统一创建 host、api、generated api、platform 和资源路径适配。
- [x] 增强 API 生成器：继承、可选参数、返回值包装、单例代理、coverage report。
- [x] 升级商业示例，覆盖 UI、场景、资源、输入、生命周期和平台能力。

## 阶段二：功能回归与文档

- [x] 运行既有回归，修复功能实现阶段暴露的问题。
- [x] 更新 README、项目文档、API 文档和商业化计划。
- [x] 更新涉及模块的 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。

## 阶段三：导出接口自动化测试

- [x] 盘点 `js-core/index.ts` 所有运行时导出接口。
- [x] 为每一个导出的函数、类、工厂和常量写自动化接口测试。
- [x] 为类型导出补静态编译断言或导出面检查。
- [x] 将接口测试加入 `npm test`。

## 阶段四：最终验收

- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 执行 `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\complete-usable-export-interface-tests`。
- [x] 执行 `ospec archive ... --check`。
- [x] 全部通过后通知用户验收。
