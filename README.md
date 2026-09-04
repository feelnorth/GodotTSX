# JsBradge

JsBradge 的目标是为大型 Godot 商业项目提供 Windows V8 高性能 TypeScript Runtime。当前阶段只构建和验证 Windows V8；Android、微信和抖音只在 Windows 全面冻结后同步。

## 唯一入口

- 当前仓库事实、进度、边界和执行顺序：`docs/project/windows-v8-runtime-status.md`
- 对象生命周期源码审计和架构决策：`docs/project/windows-v8-object-lifecycle-architecture.md`
- 正式性能准入：`docs/project/windows-v8-performance-acceptance.md`
- 活动文档索引：`docs/SKILL.md`

```powershell
npm run verify:godot-cpp-patch
npm run build:native-runtime-windows-release-v8
npm run build:native-runtime-windows-release-v8-test-probes
npm run test:windows-v8-development-stage
```

当前工作树不是发布树。是否达到 Windows 冻结或完整商业级，只能以当前状态文档中的完成定义判断。

当前 Windows V8 正确性尚未闭合；不得因已有构建产物或历史测试通过而启动正式性能准入。
