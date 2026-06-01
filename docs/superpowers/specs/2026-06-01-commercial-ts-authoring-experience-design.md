# 商业 TS 开发体验闭环设计

## 背景

项目已经完成两条关键主线：

1. 微信、抖音小游戏侧已经形成 Puerts-like 平台 SDK、包体结构、发布报告和商业边界门禁。
2. Godot 原生 `.ts/.js` 脚本槽位已经可以作为 `Script` 资源挂到节点上，并在编辑器/headless 运行时通过内嵌 JS 引擎转发生命周期；小游戏导出则继续使用宿主 JS VM。

但这还不是完整的商业开发体验。当前能力更像“底层可跑通”，开发者仍缺少一套稳定的日常工作流：如何新建 TS 脚本、如何声明脚本所属 bundle、如何在 Godot 编辑器和小游戏包之间保持同源、错误如何定位、发布时如何证明业务逻辑仍由 TS 承载。这一阶段要补齐这些工程化缺口，让 Godot 开发者能以 TS-first 的方式写游戏逻辑，而不是依赖临时 fixture 或旧 `JsScriptComponent` 兼容路径。

## 目标

本阶段目标是完成“商业 TS 开发体验闭环”：

1. 开发者可以在 Godot 工程内按稳定约定创建 `.ts/.js` 脚本，并直接挂到节点 `script` 槽位。
2. 每个 TS 脚本都能声明清晰的 `@jsbradge` metadata，包括 class、manifest、runtime、lifecycle、exports 等商业所需信息。
3. 编辑器/headless/Windows/Android/iOS 内嵌 JS 运行时与微信/抖音小游戏宿主 JS VM 使用同一份 TS 源与 bundle manifest。
4. 缺失 metadata、缺失 bundle、错误 runtime path、重复业务入口、小游戏包资源缺失等问题必须硬失败，并输出可诊断错误码。
5. 商业验收必须证明 TS-first 工作流成立：Godot 原生脚本槽位触发生命周期，TS bundle 接收事件，小游戏包携带同源资源，平台侧不写游戏业务逻辑。
6. 旧 `JsScriptComponent` 继续作为兼容层存在，但商业验收不得再依赖它证明 TS 开发体验。

## 非目标

本阶段不做以下事情：

1. 不实现完整 TypeScript 语言服务器、自动补全、断点调试、Inspector 自动导出属性面板。
2. 不实现 macOS/iOS runner 的最终闭合；iOS 仍保持独立平台验收项。
3. 不扩展 QQ、快手等新小游戏平台。
4. 不把微信/抖音侧 canvas 业务重绘、marker、DirectVisual 或 validation fallback 当作商业成果。
5. 不把游戏业务逻辑迁回 GDScript。GDScript 只保留场景、引擎服务、本地测试宿主和兼容胶水职责。

## 设计原则

- **TS-first**：商业游戏逻辑以 TS/JS 为第一入口，Godot 负责场景、资源、物理、渲染和引擎对象。
- **同源运行**：编辑器、Windows、Android、iOS、微信、抖音必须消费同一份业务 TS 源和同一份 bundle manifest，不维护两套游戏逻辑。
- **硬失败优先**：开发期错误必须尽早暴露，不能静默降级到 GDScript、组件 fallback 或平台侧业务模拟。
- **机器可验收**：每个商业声明必须有 Node/Godot/package validator 门禁，不靠肉眼判断或口头约定。
- **兼容但不倒退**：保留 `JsScriptComponent` 不破坏历史场景，但新的商业样板和验收只接受原生 `script` 槽位。

## 核心能力

### 1. 脚本模板与脚手架

新增一个项目内脚手架，用于生成商业 TS 脚本模板。模板应包含：

```ts
// @jsbradge class PlayerController
// @jsbradge manifest res://../sample-game/player/jsbradge.bundle.json
// @jsbradge runtime ../../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript

export class PlayerController {
  start(context) {}
  update(context) {}
  physicsUpdate(context) {}
  input(context) {}
  dispose(context) {}
}
```

脚手架不需要成为 Godot 编辑器按钮；本阶段先提供稳定命令行工具和可复制模板。后续可把同一套模板接入 Godot EditorPlugin。

### 2. Metadata 规范升级

现有 parser 已支持 `class`、`manifest`、`runtime`、`autoProcess`。本阶段扩展为商业 metadata：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `class` | 是 | TS/JS 导出的行为类名 |
| `manifest` | 是 | bundle manifest 路径，商业验收必须存在 |
| `runtime` | 否 | 相对节点的 `JsBradgeRuntime` 路径，缺省时走默认查找 |
| `lifecycle` | 否 | 显式声明启用的生命周期事件 |
| `owner` | 是 | 必须为 `typescript`，用于阻止 GDScript 或平台侧业务冒充 |
| `exports` | 否 | 后续 Inspector 属性映射预留，本阶段只解析和保留 |

错误码必须稳定：

| 错误码 | 触发条件 |
| --- | --- |
| `jsbradge_class_missing` | 缺少 `class` |
| `jsbradge_manifest_missing` | 商业脚本缺少 `manifest` |
| `jsbradge_owner_invalid` | `owner` 不是 `typescript` |
| `jsbradge_lifecycle_invalid` | `lifecycle` 包含未知事件 |
| `jsbradge_manifest_not_found` | manifest 路径无法解析 |
| `jsbradge_runtime_missing` | 运行时节点查找失败 |

### 3. 同源 Bundle Manifest

商业脚本的 `manifest` 指向统一 bundle manifest。manifest 至少包含：

```json
{
  "name": "player",
  "entry": "entry.js",
  "owner": "typescript",
  "scripts": [
    {
      "className": "PlayerController",
      "source": "res://scripts/ts/PlayerController.ts"
    }
  ],
  "platforms": ["editor", "windows", "android", "ios", "wechat", "douyin"]
}
```

编辑器/headless 使用该 manifest 验证 TS class 和 bundle 关系；小游戏打包使用同一 manifest 收集资源；微信/抖音 package manifest 记录脚本槽位资源摘要。manifest 不允许声明平台侧业务入口。

### 4. 运行时事件契约

原生脚本槽位继续把 Godot 生命周期转为统一事件：

| Godot | TS 事件 |
| --- | --- |
| `_ready` | `godot.behaviour.start` |
| `_process(delta)` | `godot.behaviour.update` |
| `_physics_process(delta)` | `godot.behaviour.physics_update` |
| `_input(event)` | `godot.behaviour.input` |
| `_exit_tree` | `godot.behaviour.dispose` |

本阶段要补齐事件 payload 规范：

- `sourcePath`：TS 源路径。
- `className`：metadata 中的类名。
- `manifestPath`：bundle manifest 路径。
- `nodePath`：挂载节点路径。
- `delta`：update/physics_update 事件的帧间隔。
- `input`：输入事件的可序列化摘要，不能携带不可跨 VM 的原生指针。

### 5. 商业诊断

新增统一诊断输出，用于回答三个问题：

1. 当前节点挂载的是不是原生 TS/JS `Script` 资源。
2. 当前业务 owner 是否为 `typescript`。
3. 当前包体是否使用宿主 JS VM，而不是内嵌 JS 引擎 artifact。

诊断来源包括：

- Godot headless runtime snapshot。
- 小游戏 package manifest。
- `puerts_minigame_js_resources/godot-script-slots.json`。
- 商业矩阵文档生成器。

诊断报告必须中文，且不得出现“整个商业级最终完成”之类越界表述。

## 验收标准

### 编辑器/headless 验收

新增商业 TS authoring 场景：

- 场景中至少有一个 `Node3D` 直接挂 `.ts` 到 `script` 槽位。
- 场景中不允许给同一节点添加 `JsScriptComponent`。
- TS metadata 包含 `class`、`manifest`、`owner typescript`。
- Headless 运行必须观测到 start/update/physics_update/input/dispose 中至少 start/update/dispose。
- runtime snapshot 必须包含 className、sourcePath、manifestPath、owner、recentEvents。

### 资源与包体验收

微信和抖音 package validator 必须断言：

- `godot-script-slots.json` 包含商业 TS authoring 场景脚本。
- 对应 `.ts` 源文件和 bundle manifest 被复制进 `puerts_minigame_js_resources/godot-script-slots/`。
- 包内不存在 QuickJS、Windows DLL、Android SO、iOS framework 等内嵌 JS 引擎 artifact。
- package manifest 标记 `scriptBusinessOwner=typescript`。

### 错误门禁

新增负向测试：

- 缺 `manifest` 的商业脚本失败。
- `owner gdscript` 或缺 owner 失败。
- `lifecycle` 包含未知值失败。
- manifest 路径不存在失败。
- 场景同时使用原生 TS `script` 和 `JsScriptComponent` 的商业验收失败。

### 文档与矩阵

更新中文文档：

- 商业 TS authoring 指南。
- metadata 字段说明。
- 错误码说明。
- 商业矩阵新增“TS authoring 闭环”能力行。

## 风险与处理

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| Godot GDExtension 对 ScriptLanguage 的编辑器体验仍有限 | 开发者体验不如 GDScript 完整 | 本阶段只承诺挂载、保存、运行、诊断，不承诺 LSP/断点/属性面板 |
| Manifest 与 TS 源产生漂移 | 小游戏包和编辑器行为不一致 | parser、collector、package validator 三处共同验证 |
| 旧 `JsScriptComponent` 被误用为商业证据 | 退回 demo/兼容路径 | 商业 authoring 场景和验收显式拒绝同节点组件 fallback |
| 平台包重复收集资源 | 包体冗余或路径冲突 | collector 输出去重，并在 manifest 中记录 source 到 package path 映射 |
| iOS 未在 macOS runner 跑通 | 不能宣称最终商业闭合 | 文档和矩阵继续标注 iOS 待 macOS runner 验收 |

## 完成定义

本阶段完成后，可以声明：

> Godot 项目已经具备商业 TS authoring 闭环：开发者可以把 `.ts/.js` 作为原生脚本挂到 Godot 节点上，通过统一 metadata 和 bundle manifest 在编辑器/headless/小游戏包之间保持同源，并由自动化门禁验证 TS-first 生命周期、资源打包、错误诊断和平台侧无业务逻辑。

不能声明：

> 整个 Puerts 级商业方案最终完成。

除非后续 macOS/iOS runner、真实平台人工验收、以及完整商业项目验收链路都闭合。
