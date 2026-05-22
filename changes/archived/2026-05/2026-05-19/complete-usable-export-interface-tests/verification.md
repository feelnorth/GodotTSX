---
feature: complete-usable-export-interface-tests
created: 2026-05-19
status: verifying
optional_steps: []
passed_optional_steps: []
---

# 验证记录

## 自动验证

- [x] `npm run check` 通过。
- [x] `npm run test:exports` 通过。
- [x] `npm test` 通过。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\complete-usable-export-interface-tests` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\complete-usable-export-interface-tests --check` 通过。

## 项目联动检查

- [x] README：[README.md](../../../../../README.md)
- [x] 项目概览：[docs/project/overview.md](../../../../../docs/project/overview.md)
- [x] 技术栈：[docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- [x] 架构说明：[docs/project/architecture.md](../../../../../docs/project/architecture.md)
- [x] 模块地图：[docs/project/module-map.md](../../../../../docs/project/module-map.md)
- [x] API 总览：[docs/project/api-overview.md](../../../../../docs/project/api-overview.md)
- [x] 商业化计划：[docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)
- [x] 根技能说明：[SKILL.md](../../../../../SKILL.md)
- [x] 测试技能说明：[tests/SKILL.md](../../../../../tests/SKILL.md)

## 需求验收

- [x] 先完成商业功能面，再开始导出接口测试。
- [x] JS SDK 支持场景、节点、资源、信号、单例、生命周期、平台能力和稳定错误。
- [x] GDScript dispatcher 支持 SDK 新增操作。
- [x] 微信 host/platform adapter 隔离生命周期、存储、触摸、音频、资源路径和能力检测。
- [x] 生成器支持继承、类型映射、返回值包装、单例、可选参数和 coverage report。
- [x] `js-core/index.ts` 每个运行时导出接口都有自动化测试。
- [x] 类型/interface 导出有静态编译断言。

## 结果

- [x] 可以归档。
