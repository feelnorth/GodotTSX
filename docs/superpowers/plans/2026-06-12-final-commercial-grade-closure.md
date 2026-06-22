# 最终商业级闭合实施计划

> 给执行者：必须按 Superpowers 流程执行；每个任务都要有当前命令输出、目标证据或报告文件支撑，不能用阶段性通过替代最终闭合。

## 商业目标

本计划把 JsBradge 重新收束到一个目标：做成对标 Puerts/GodotJS 的最终商业级方案。

唯一完成定义：

- 最终报告必须显示 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]`。
- `validate:commercial-final-closure` 必须真实通过。
- 当前平台通过、篮球场景通过、目标采集器通过、静态扫描通过、`headless` 验证通过、临时包能启动，都只能作为阶段证据，不能触发最终验收通知。
- 不允许新增一次性演示链路、业务绕过链路、静默降级链路或只服务单个场景的特判链路。

目标边界如下：

- TypeScript 是游戏业务主语言，可以挂载到 Godot 节点并驱动生命周期、输入、触发器、资源、场景和调试事件。
- Godot 持有渲染、物理、输入、场景和资源生命周期；平台层只做宿主适配、资源装载、生命周期转发、日志诊断和发布包契约。
- 微信、抖音走宿主 JS 引擎与 Godot WebGL direct，不允许小游戏侧接管游戏业务绘制或输入业务状态。
- 编辑器、Windows、Android、iOS、macOS 走内嵌 JS 引擎；QuickJS-ng 是当前默认原生后端，V8 与 JavaScriptCore 只有在目标运行证据闭合后才能作为商业可选后端声明。
- 原生与编辑器商业主路径为 `TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall`。
- 最终验收通知只允许在 `validate:commercial-final-closure` 通过且最终报告显示 `finalFullPlatformCommercialClosed=true` 后发出。

## 执行顺序

当前按以下顺序继续执行，过程中只提交阶段增量，不通知最终验收：

1. 闭合 JavaScriptCore iOS/macOS 目标证据。
2. 闭合 iOS/macOS 默认 QuickJS-ng 原生目标证据。
3. 刷新最终商业报告、阻断诊断和证据交接包。
4. 执行最终闭合门禁并确认没有阻断项。

## 架构口径

当前微信、抖音、Godot 编辑器、Windows、Android 已属于本轮除 iOS/macOS 范围内的最终商业闭合范围。Apple 目标平台证据作为后续扩展继续闭合：

- JavaScriptCore iOS/macOS 目标构建、启动日志、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。
- QuickJS-ng iOS/macOS 默认原生目标构建、启动日志、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。
- iOS 真实设备或受控 runner 的人工复核记录。
- macOS 目标机或 runner 的人工复核记录。

## 执行任务

- [x] 任务 1：重置中文商业目标与门禁
  - 新增 `docs/project/final-commercial-goal.md`，明确最终商业目标、当前基线和阻断项。
  - 新增 `tests/final-commercial-goal-regression.cjs`，禁止最终目标文档出现英文模板、临时完成口径或过早最终验收声明。
  - 将 `npm.cmd run test:final-commercial-goal` 接入 `npm.cmd run test:commercial`。
  - 本任务完成后必须运行：

```powershell
npm.cmd run test:final-commercial-goal
npm.cmd run test:commercial-final-current-state
```

- [x] 任务 2：补齐 Apple 目标证据采集准备
  - 检查 `tools/native-jsc-target-evidence/collect-ios-target-evidence.cjs`、`tools/native-jsc-target-evidence/collect-macos-target-evidence.cjs`、`tools/native-target-platform-evidence/collect-ios-target-evidence.cjs`、`tools/native-target-platform-evidence/collect-macos-target-evidence.cjs` 是否能拒绝错误 artifact、错误后端、错误架构和缺失 TS dispatch smoke。
  - 检查 `docs/project/commercial-final-evidence-runbook.md` 是否能让 macOS/iOS 执行者按命令采集证据。
  - 本任务完成后必须运行：

```powershell
npm.cmd run test:native-jsc-target-evidence
npm.cmd run test:native-target-platform-evidence
npm.cmd run test:commercial-final-evidence-runbook
```

  - 2026-06-12 已在 Windows 工作区执行以上三组门禁；结果均通过。该结论只说明采集器、严格校验器和中文执行手册可复验，不代表 iOS/macOS 目标证据已经存在。

- [x] 任务 2.1：补齐 Apple 目标证据的 typed binding smoke 门禁
  - 新增共享合同 `tools/commercial-final-acceptance-report/typed-binding-smoke-contract.cjs`，固定 typed binding smoke 的目标对象、dispatcher contract、object store 与结果字段。
  - `native-jsc-target-evidence` 与 `native-target-platform-evidence` 的采集器、校验器、模板和报告必须同时写入并验证 `typedBindingSmoke`。
  - 中文目标文档、最终证据包清单和 runner 诊断必须明确 typed binding smoke 是最终商业证据，不得只用 `dispatcherBackend=native-typed-binding` 字段替代真实调用证明。
  - 本任务完成后必须运行：

```powershell
npm.cmd run test:native-jsc-target-evidence
npm.cmd run test:native-target-platform-evidence
npm.cmd run test:final-commercial-goal
npm.cmd run test:commercial-final-evidence-package-checklist
```

- [x] 任务 2.2：补齐微信/抖音 Web/WASM typed ABI 后端证据
  - `commercialManifest.godot.dispatcher.requiredSmoke` 必须固定为 typed method call，目标为 `BasketballController`，`dispatcherBackend=web-wasm-typed-abi`，结果为 `typed-abi-smoke-passed`。
  - 微信包的 typed ABI smoke 必须在启动时断言返回结果来自 `web-wasm-typed-abi`，并写入 runtime-observed 证据。
  - 抖音包的 typed ABI 调用必须在返回后断言 `dispatcherBackend=web-wasm-typed-abi`，防止回退到 GDScript 对照实现或小游戏侧业务实现。
  - 本任务完成后必须运行：

```powershell
npm.cmd run test:minigame-commercial-manifest-contract
npm.cmd run test:minigame-typed-abi
npm.cmd run test:minigame-typed-abi-performance-report
npm.cmd run test:commercial-high-performance-path-gates
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
```

- [x] 任务 2.3：闭合微信/抖音商业边界包证据新鲜度
  - `test:commercial-acceptance-boundary` 必须先执行 `test:wechat-minigame-package` 和 `test:douyin-minigame-package`，再读取 `jsbradge.package.json`。
  - 边界门禁读取的微信/抖音 `tsBundle` 必须来自当前 TypeScript 源重新生成的包，不能读取旧 `build` 目录残留。
  - 微信包默认远程资源发布目录必须位于仓库内的 `.generated-checks` 证据目录，避免自动门禁写入工作区外路径。
  - 本任务只修商业门禁证据链，不新增演示链路、不放宽微信/抖音 TS 业务一致性断言。
  - 本任务完成后必须运行：
```powershell
npm.cmd run test:commercial-acceptance-boundary
npm.cmd run test:commercial-source-chinese-readability
```

- [ ] 后续扩展 3：闭合 JavaScriptCore iOS/macOS 目标证据
  - 在 Apple 目标环境构建 JavaScriptCore 后端产物。
  - 采集 iOS 与 macOS 启动日志，日志必须包含 `runtimeBackend=javascriptcore`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding` 和 typed binding smoke。
  - 采集 TS dispatch smoke，必须证明 `basketball-shoot` 进入 `BasketballController.onPointerPressed`。
  - 采集 typed binding smoke，必须证明 typed binding 经由 `native-typed-binding` 访问 `BasketballController` 且结果为通过。
  - 本任务完成后必须运行：

```powershell
npm.cmd run collect:native-jsc-ios-target-evidence
npm.cmd run collect:native-jsc-macos-target-evidence
npm.cmd run collect:native-jsc-target-evidence
npm.cmd run validate:native-jsc-target-evidence-closed
```

- [ ] 后续扩展 4：闭合 iOS/macOS 默认原生目标证据
  - 在 Apple 目标环境构建默认 QuickJS-ng 原生 runtime 产物。
  - 采集 iOS 与 macOS 启动日志，日志必须包含 `runtimeBackend=quickjs-ng`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding` 和 typed binding smoke。
  - 采集 TS dispatch smoke，必须证明 `basketball-shoot` 进入 `BasketballController.onPointerPressed`。
  - 采集 typed binding smoke，必须证明 typed binding 经由 `native-typed-binding` 访问 `BasketballController` 且结果为通过。
  - 本任务完成后必须运行：

```powershell
npm.cmd run collect:native-target-ios-evidence
npm.cmd run collect:native-target-macos-evidence
npm.cmd run collect:native-target-platform-evidence
npm.cmd run validate:native-target-platform-evidence-closed
```

- [ ] 任务 5：最终闭合门禁、提交与验收通知
  - 重新生成最终商业报告、阻断诊断和证据交接包。
  - 确认最终报告中的 `git.commit` 等于当前 `HEAD`。
  - 确认 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]`。
  - 本任务完成后必须运行：

```powershell
npm.cmd run test:commercial
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-evidence-package
npm.cmd run validate:commercial-final-closure
git status --short --branch
```

只有任务 5 的全部命令通过后，才允许通知最终验收。
