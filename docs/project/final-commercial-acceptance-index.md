# 最终商业验收索引

> 本文档由 `tools/commercial-acceptance-index/generate-commercial-acceptance-index.cjs` 生成。
> 权威数据源：`docs/project/commercial-acceptance-boundary.json`。
> 如需更新，请执行 `npm run generate:commercial-acceptance-index`。

## 当前结论

当前范围最终商业级闭合范围：Godot 编辑器、微信、抖音、Windows、Android。

当前范围最终商业级闭合：微信、抖音、Godot 编辑器、Windows、Android 已具备自动门禁与人工验收边界证据；V8 Windows/Android 目标运行证据已闭合。iOS/macOS 以及依赖 Apple 目标运行环境的 JavaScriptCore 不纳入本轮最终商业级验证范围，后续有设备或 runner 后作为扩展闭合。

## 当前基线证据复核范围

| 范围 | 当前状态 | 关键边界 |
| --- | --- | --- |
| Godot 编辑器 | 当前商业基线已通过 | `.ts/.js` 可作为 Godot Script 资源挂载，Inspector exports、调试面板和 Profile/Session 工作流已纳入门禁 |
| 微信 | 当前商业基线已通过 | Godot WebGL direct，小游戏侧不承载游戏业务逻辑，业务在 Godot/TS 业务逻辑中执行 |
| 抖音 | 当前商业基线已通过 | Godot WebGL direct，输入链路进入 Godot，小游戏侧不做业务重绘 |
| Windows | 当前商业基线已通过 | 编辑器、Windows、Android 使用内嵌 QuickJS-ng，Windows 导出包含原生 runtime 产物 |
| Android | 当前商业基线已通过 | APK 导出与真机验收边界已记录，原生 backend 为 QuickJS-ng |

微信、抖音小游戏使用宿主 JS VM；不把 QuickJS/V8/JSC 原生 JS 引擎 artifact 打入小游戏包。

## 自动门禁

复核前建议顺序执行以下命令，避免多个 Godot 导出并行造成 APK 或工程文件锁。

```powershell
npm run test:commercial
npm run test:cross-platform-commercial-acceptance
npm run test:godot-ts-commercial-dev-workflow
npm run test:high-performance-commercial-next
npm run test:gdscript-runtime-convergence
```

GDScript 运行时收敛门禁要求发布场景业务逻辑不写 GDScript。商业篮球场景的输入、蓄力、发球、重生、计分必须由 TypeScript behaviour 链路驱动，并通过 native/typed binding 操作真实 Godot 对象；GDScript 仅允许作为测试、工具、编辑器插件或非发布辅助脚本，高频商业路径不得依赖 GDScript PAPI 字符串分发。

该聚合门禁包含以下子项：

```powershell
npm run test:commercial-gdscript-boundary
npm run test:basketball-business-ts-owned
npm run test:no-papi-hotpath-commercial-scenes
npm run test:web-commercial-gdscript-free-runtime
```

提交并推送后，通知最终验收前必须额外执行当前状态门禁。该命令会要求工作区干净，重新生成 `.generated-checks/commercial-final-acceptance` 下的最终报告、阻断诊断和证据交接包，并确认这些报告中的 `git.commit` 等于当前 `HEAD`：

```powershell
npm run test:commercial-final-current-state
```

严格判断是否可以声明当前范围最终商业级闭合时，必须执行以下命令。iOS/macOS 与 JavaScriptCore 作为延期扩展项，不进入本轮 current final 阻断链路：

```powershell
npm run generate:commercial-final-evidence-package-checklist
npm run test:commercial-final-evidence-package-checklist
npm run preflight:commercial-final-evidence-package
npm run report:commercial-final-evidence-handoff
npm run test:commercial-final-evidence-handoff
npm run validate:commercial-final-evidence-package
npm run validate:native-runtime-backend-dependencies-closed
npm run validate:native-v8-target-evidence-closed
npm run validate:commercial-final-closure
```

最终证据交接包用于查看自动门禁与人工/外部证据边界：

```powershell
npm run report:commercial-final-evidence-handoff
npm run test:commercial-final-evidence-handoff
```

按平台拆分验收时可执行：

```powershell
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
npm run test:godot-windows-embedded-export
npm run test:godot-android-embedded-export
```

## 边界数据自动门禁

| 命令 | 来源 |
| --- | --- |
| `npm run test:cross-platform-commercial-acceptance` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:js-runtime-backend-contract` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:godot-ts-commercial-dev-workflow` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-script-language-commercial-report` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:node-toolchain-dependencies` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:godot-ts-editor-debugger-commercial` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:godot-ts-debugger-editor-panel` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:commercial-startup-diagnostics` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-runtime-backend-dependencies` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:godot-export-lock` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-typed-binding-runtime` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:godot-typed-api` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:minigame-typed-abi` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:web-minigame-native-runtime-isolation` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-typed-binding-performance-report` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:minigame-typed-abi-performance-report` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:high-performance-commercial-next` | 下一阶段高性能 Runtime 聚合门禁 |
| `npm run test:high-performance-benchmark-external-comparison` | GodotJS/Puerts 同机 benchmark 导入边界 |
| `npm run test:commercial-no-papi-hotpath` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-v8-target-evidence` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-jsc-target-evidence` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-runtime-backend-implementation` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-runtime-build-toolchain` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:macos-embedded-runtime` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:native-target-platform-evidence` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:godot-native-runtime-stability` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |
| `npm run test:godot-native-runtime-soak` | `docs/project/commercial-acceptance-boundary.json#/automaticGates` |

## 人工验收建议

1. 微信：打开 `godot-js-bridge-demo/build/wechatgame`，确认篮球场景画面、点击投篮、启动日志和 manifest 中 `runtimeBackend.engine=wechat-jsvm`。
2. 抖音：打开 `godot-js-bridge-demo/build/douyingame`，确认篮球场景画面、触摸投篮、启动日志和 manifest 中 `runtimeBackend.engine=douyin-jsvm`。
3. Godot 编辑器：打开 Godot 工程，检查 TS 脚本可挂到节点 `script` 槽位，Inspector exports 可见，调试面板可生成 snapshot/Profile/Session。
4. Windows：运行 Windows 导出产物，确认篮球场景可运行，原生 runtime 为 `quickjs-ng`。
5. Android：安装 APK 真机运行，确认篮球场景可运行，原生 runtime 为 `quickjs-ng`。

## 最终阻断项

| 阻断项 | 当前状态 | 需要的证据 |
| --- | --- | --- |

平台粒度阻断仅作为来源边界说明，不额外增加最终阻断项数量。最终通知口径以 `final-evidence-handoff.json` 的 `blockerIds` 和 `canNotifyFinalAcceptance` 为准。

## 证据门禁状态（含延期项）

| 证据门禁 | 当前状态 | 严格闭合命令 |
| --- | --- | --- |
| `native-runtime-backend-dependencies` | 已闭合 | `npm run validate:native-runtime-backend-dependencies-closed` |
| `native-v8-target-evidence` | 已闭合 | `npm run validate:native-v8-target-evidence-closed` |
| `native-jsc-target-evidence` | 延期（不阻断当前范围）：ios, macos | `npm run validate:native-jsc-target-evidence-closed` |
| `native-target-platform-evidence` | 延期（不阻断当前范围）：ios, macos | `npm run validate:native-target-platform-evidence-closed` |

## 权威证据文件

- `docs/project/commercial-acceptance-boundary.json`
- `docs/project/commercial-acceptance-boundary.md`
- `docs/project/commercial-final-evidence-package-checklist.json`
- `docs/project/commercial-final-evidence-package-checklist.md`
- `docs/project/godot-side-commercial-readiness-audit.md`
- `docs/project/puerts-commercial-parity-verification-report.md`
- `docs/project/final-puerts-godotjs-commercial-audit-report.md`
- `docs/project/final-commercial-manual-acceptance-guide.md`
- `docs/project/high-performance-runtime-commercial-acceptance.md`
- `docs/project/high-performance-benchmark-runbook.md`
- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`
- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md`
- `.generated-checks/commercial-final-acceptance/final-evidence-handoff.json`
- `.generated-checks/commercial-final-acceptance/final-evidence-handoff.md`

## 声明规则

- 可以说：微信、抖音、Godot 编辑器、Windows、Android 当前范围最终商业级闭合，可以进入最终验收通知。
- 可以说：小游戏平台走宿主 JS VM，原生平台当前走 QuickJS-ng。
- 可以说：V8 Windows/Android 目标证据已闭合；JavaScriptCore 已有真实后端适配类、selector、能力矩阵、no-fallback 和实现门禁，仍需 iOS/macOS 目标运行证据。
- 不可以说：iOS/macOS 已经纳入本轮最终商业级验证范围。
- 不可以说：JavaScriptCore 已经作为商业可选后端完成。
- 不可以说：iOS/macOS 已经完成目标机验收。
- 不可以说：没有同机 GodotJS/Puerts benchmark 输入时，JsBradge 性能已经超过 GodotJS 或 Puerts。
