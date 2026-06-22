# JsBradge Godot 编辑器开发流程

## 创建脚本

开发者通过编辑器工具创建 `.ts` 或 `.js` 脚本资源。脚本资源可以挂载到 Godot 节点的 `script` 槽位，保持接近 Godot 原生脚本的编辑体验。

## 节点挂载

挂载后的脚本由 JsBradge ScriptLanguage 与 ScriptInstance 接管生命周期。商业业务调用链路是 `TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall`。旧 PAPI dispatcher 只允许作为历史基线和迁移对照，不属于编辑器商业热路径。

## Inspector 导出

TypeScript 侧声明的导出字段会进入 Godot Inspector，用于商业项目常见的参数调试、Prefab 配置和场景协作。

## REPL 与热重载

编辑器调试面板提供 REPL 入口，热重载用于开发期脚本更新验证。热重载不得替代发布包构建，最终发布仍以打包产物和自动门禁为准。
