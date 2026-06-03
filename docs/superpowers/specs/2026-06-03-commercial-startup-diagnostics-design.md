# 商业启动诊断与验收闭环设计

## 背景

当前 JsBradge 的主链路已经在可用平台上完成阶段性验收：

- 微信小游戏：已通过人工验收。
- 抖音小游戏：已通过人工验收。
- Windows：已通过导出与运行链路验收。
- Android：已通过 APK 导出与真机运行验收。
- iOS/macOS：因设备与 runner 条件暂缓，不能计入最终商业闭合。

项目已经具备若干分散的诊断能力：

- `tools/commercial-diagnostics` 可以生成商业诊断报告。
- 微信与抖音各有 runtime report、release report 和包结构校验。
- Godot 侧已有 `push_error`、headless validation 和 TS authoring 诊断。
- 小游戏包中已经出现部分 `jsbradge-startup-summary` 类启动信息。

但这些能力还没有形成统一商业启动诊断闭环。当前问题不是“日志不够多”，而是日志入口、字段、平台状态和验收文档没有统一。商业项目需要开发者在编辑器、Windows、Android、微信、抖音中看到一致的启动摘要；发生异常时也要能快速定位是 Godot、GDExtension、JS runtime、TS bundle、PAPI、平台宿主还是渲染路径的问题。

## 目标

1. 建立统一的启动诊断日志模型，覆盖编辑器、Windows、Android、微信和抖音。
2. 所有平台输出同一类 `jsbradge-startup-summary`，包含 runtime backend、平台、TS bundle、Godot 版本、渲染策略、资源包、诊断状态和错误摘要。
3. 统一错误上报结构，至少包含 `code`、`phase`、`severity`、`message`、`detail`、`platform`、`runtimeBackend` 和 `timestamp`。
4. 复用并升级现有 `tools/commercial-diagnostics`，让它成为跨平台商业诊断报告的公共模块。
5. 更新平台商业矩阵，把微信、抖音、Windows、Android 真机状态写清楚；iOS/macOS 保持待验收。
6. 更新 TS 开发链路人工验收文档，补充启动日志检查、异常采集方式和各平台期望输出。
7. 增加自动门禁，保证微信/抖音包、原生导出检查和商业诊断报告都包含关键启动诊断字段。
8. 保持 Puerts-like 路线：Godot 负责场景、渲染、物理和对象；TS 负责业务；平台侧只做宿主适配、日志、资源和生命周期。

## 非目标

- 不把日志做成线上监控 SaaS 或远程埋点平台。
- 不接入微信或抖音私有内部错误上报接口。
- 不把小游戏侧日志变成新的业务逻辑入口。
- 不在这一阶段实现完整 IDE 调试器、断点、source map 调试和热更新系统。
- 不宣称 iOS/macOS 最终商业闭合；它们仍需要真实目标平台验收。
- 不因为 Android 真机通过就声明“全平台完整商业级闭合”。

## 设计方案

采用“统一诊断模型 + 平台适配采集 + 文档门禁”的方案。

```text
平台启动入口
  - Godot 编辑器 / Windows / Android
  - 微信小游戏 / 抖音小游戏
        |
        v
StartupDiagnostics
  - startup summary
  - runtime backend
  - TS bundle manifest
  - platform info
  - render strategy
  - resource/package info
  - errors
        |
        v
CommercialDiagnosticsReport
  - JSON 机器可读报告
  - Markdown 中文验收报告
  - package manifest 摘要
  - 人工验收记录模板
        |
        v
自动门禁 + 人工验收文档
```

核心判断：

- 启动日志应是产品能力，不只是调试输出。
- 同一问题在不同平台上必须使用一致的错误 code 和 phase。
- 自动门禁只检查结构、字段和可重复证据；真机表现仍由人工验收记录闭合。
- 报告必须中文可读，并且不能出现乱码模板。

## 启动摘要字段

`jsbradge-startup-summary` 应至少包含：

```json
{
  "event": "jsbradge-startup-summary",
  "schemaVersion": 1,
  "status": "ok",
  "platform": {
    "id": "android",
    "kind": "native",
    "device": "manual-device"
  },
  "runtimeBackend": {
    "id": "quickjs-ng",
    "kind": "embedded-js",
    "engine": "quickjs-ng"
  },
  "godot": {
    "version": "4.6.2.stable",
    "project": "godot-js-bridge-demo"
  },
  "typescript": {
    "bundleManifest": "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
    "scriptSlots": true
  },
  "render": {
    "strategy": "godot-webgl-direct"
  },
  "package": {
    "profile": "basketball",
    "resources": "packed-or-expanded"
  },
  "diagnostics": {
    "errorCount": 0,
    "warningCount": 0
  }
}
```

平台差异通过字段表达，不通过不同日志格式表达：

- 编辑器、Windows、Android：`runtimeBackend.kind = embedded-js`，`engine = quickjs-ng`。
- 微信：`runtimeBackend.kind = minigame-host`，`engine = wechat-jsvm`。
- 抖音：`runtimeBackend.kind = minigame-host`，`engine = douyin-jsvm`。
- iOS/macOS：文档和矩阵中保持 `pending`，没有真机/runner 证据前不写成通过。

## 错误模型

统一错误结构：

```json
{
  "code": "ts_bundle_manifest_missing",
  "phase": "typescript.bundle.load",
  "severity": "error",
  "message": "TS bundle manifest is missing.",
  "detail": {
    "path": "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json"
  },
  "platform": "android",
  "runtimeBackend": "quickjs-ng",
  "timestamp": "2026-06-03T00:00:00.000Z"
}
```

推荐 phase 枚举：

- `platform.bootstrap`
- `godot.project.load`
- `runtime.backend.init`
- `typescript.bundle.load`
- `typescript.script.slot`
- `papi.dispatch`
- `render.strategy`
- `resource.package`
- `platform.lifecycle`

错误模型要进入：

- Node 工具生成的商业诊断报告。
- 微信/抖音包校验与 release report。
- Godot headless validation 输出。
- 人工验收文档的故障采集步骤。

## 平台输出要求

### Godot 编辑器

编辑器运行 TS 脚本槽位或商业 TS Authoring 场景时，控制台应能看到启动摘要。摘要要说明当前使用内嵌 JS runtime，TS bundle 已加载，脚本槽位已绑定。

### Windows

Windows 导出检查应确认：

- exe 和 pck 可以生成。
- 原生 runtime DLL 存在。
- 启动诊断中 runtime backend 是 `quickjs-ng`。
- 资源打进 `JsBradge.pck` 或导出包，不要求展开到小游戏目录结构。

### Android

Android 导出检查和人工验收记录应确认：

- APK 可以生成。
- 真机运行通过。
- runtime backend 是 `quickjs-ng`。
- 真机验收记录写入平台矩阵或人工验收文档，不冒充自动化真机测试。

### 微信小游戏

微信包与运行检查应确认：

- runtime backend 是 `wechat-jsvm`。
- 不包含 Windows DLL、Android SO、iOS framework 等原生内嵌 JS runtime artifact。
- `godot.renderStrategy.mode` 使用已验收的 Godot WebGL direct 路线。
- 日志中能看到 `jsbradge-startup-summary` 和 Godot/TS 启动状态。

### 抖音小游戏

抖音包与运行检查应确认：

- runtime backend 是 `douyin-jsvm`。
- 不包含原生内嵌 JS runtime artifact。
- 篮球 profile 的渲染和触摸输入已由人工 evidence 闭合。
- 日志中能看到 `jsbradge-startup-summary` 和 Godot/TS 启动状态。

## 文档与矩阵

需要更新两类文档。

第一类是平台商业矩阵：

- 微信：已通过。
- 抖音：已通过。
- Windows：已通过。
- Android：导出通过，真机运行通过。
- iOS/macOS：待验收，不计入最终闭合。
- 启动诊断商业化：新增能力行，标记为本阶段目标。

第二类是人工验收文档：

- 增加“启动日志验收”章节。
- 明确每个平台应该看到的 runtime backend。
- 明确异常时复制哪些日志：控制台最后 50 行、`.generated-checks` 报告、包内 `jsbradge.package.json`、截图或真机录屏。
- 增加 Android 真机通过记录项。
- 保留“不允许声明完整最终商业级闭合”的约束，除非 iOS/macOS 和启动诊断也完成验收。

## 自动门禁

需要新增或升级以下门禁：

1. 商业诊断报告回归：校验 JSON 和 Markdown 均包含启动摘要、错误模型和中文标题。
2. 微信包回归：校验 `game.js`、adapter 或 package manifest 中包含 `jsbradge-startup-summary` 结构和 `wechat-jsvm`。
3. 抖音包回归：校验 `game.js`、adapter 或 package manifest 中包含 `jsbradge-startup-summary` 结构和 `douyin-jsvm`。
4. 原生导出回归：校验 Windows/Android 对应 manifest 或 validation 输出包含 `quickjs-ng` 启动后端。
5. 平台矩阵回归：校验 Android 真机状态、微信/抖音/Windows 状态和 iOS/macOS pending 状态。
6. 文档回归：避免商业诊断 Markdown 输出乱码标题；必要时直接检查关键中文短语。

## 验收标准

本阶段完成后，可以声明：

```text
商业启动诊断与 TS 开发链路验收闭环已在编辑器、Windows、Android、微信、抖音范围内完成；iOS/macOS 保留后续目标平台验收。
```

不能声明：

```text
完整最终商业级全平台闭合。
```

除非后续满足：

- iOS/macOS 有真实 runner 或目标设备验收。
- 启动诊断在所有目标平台都有实际运行证据。
- 平台矩阵、人工验收文档和自动门禁全部同步更新。

## 实施顺序建议

1. 先升级 `tools/commercial-diagnostics`，修正中文报告模板并加入启动摘要/错误模型。
2. 再让微信和抖音包校验强制检查统一启动摘要。
3. 再让 Windows/Android 导出检查暴露并验证 `quickjs-ng` 后端信息。
4. 最后更新平台矩阵和人工验收文档，把用户已经完成的 Android 真机验收记录进去。

这个顺序能先稳定公共模型，再推进平台适配，避免每个平台各写一套日志。
