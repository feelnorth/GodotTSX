# 最终商业证据准备

`doctor:commercial-final-evidence` 用于在最终商业验收前准备外部证据输入。它只做发现、提示和环境变量生成，不会把缺失的 SDK、设备、目标机或启动日志伪造成闭合证据。

执行：

```powershell
npm run doctor:commercial-final-evidence
. .generated-checks/commercial-final-acceptance/final-evidence-env.ps1
```

生成文件：

- `.generated-checks/commercial-final-acceptance/final-evidence-bootstrap.json`
- `.generated-checks/commercial-final-acceptance/final-evidence-bootstrap.md`
- `.generated-checks/commercial-final-acceptance/final-evidence-env.ps1`
- `.generated-checks/commercial-final-acceptance/final-evidence-next-actions.json`
- `.generated-checks/commercial-final-acceptance/final-evidence-next-actions.md`
- `.generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1`

如需指定外部 SDK 搜索根目录：

```powershell
$env:JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS="D:\path\to\v8-or-jsc-sdk"
npm run doctor:commercial-final-evidence
```

自动发现规则：
- `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS`：手动指定真实 V8/JSC SDK 根目录，优先作为依赖证据输入。
- `JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS`：显式搜索根。可以指向 SDK 根，也可以指向包含 SDK 的父目录；doctor 会在有限深度内自动收敛到带有 V8/JSC 标记的真实 SDK 根。
- `JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_AUTO_ROOTS`：没有显式搜索根时使用的自动搜索根；未设置时，doctor 只扫描仓库及有限父级候选。
- `JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_DEPTH`：自动发现最大目录深度，默认 `6`。
- `JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES`：每个搜索根自动发现最多访问目录数，默认 `5000`。

生成的 `final-evidence-bootstrap.json` 会记录：
- `dependencyRoots`：最终传给原生 JS Runtime 依赖扫描器的真实候选根。
- `dependencyRootSources`：每个依赖根来自手动环境变量、显式搜索根还是自动发现，并记录识别到的标记。
- `discoveryLimits`：本次搜索根、最大深度、每个搜索根最大目录数、每个搜索根实际访问目录数、合计访问目录数和是否触达上限。
- `discoveryGuidance`：SDK 自动发现是否触达目录预算上限，以及是否需要设置 `JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS` 指向真实 V8/JSC SDK 根目录或直接父目录。
- `evidenceIntakeScaffold`：最终外部证据投递脚手架，列出每组证据的输入环境变量、投递目录、期望文件、严格闭合命令和必须出现的运行信号。

生成的 `final-evidence-next-actions.*` 会记录同一份下一步执行计划：
- `final-evidence-next-actions.json`：结构化证据组、步骤、必须信号和严格闭合命令，供自动门禁或外部脚本读取。
- `final-evidence-next-actions.md`：中文人工执行说明，明确哪些步骤必须由真实 SDK、授权 Android 设备、iOS 真机或 macOS 目标机提供。
- `final-evidence-next-actions.ps1`：PowerShell 执行脚本，默认只打印诊断、人工证据要求和命令；显式传入 `-RunChecks` 才会执行确定性检查。它不会创建或伪造 SDK、设备、目标机或启动日志证据。

查看下一步计划：

```powershell
. .generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1
```

执行其中的确定性检查：

```powershell
. .generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1 -RunChecks
```

证据投递脚手架：
- 默认根目录为 `.generated-checks`，可通过 `JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT` 重定向到独立目录。
- `native-v8-target-evidence/input`：投递 `windows.json`、`android.json`，顶层只放真实证据 JSON；README 和 manifest 放在 `_intake/`，避免被 validator 当作真实证据读取。
- `native-jsc-target-evidence/input`：投递 `ios.json`、`macos.json`，要求 `runtimeBackend=javascriptcore`、`runtimeKind=embedded-js`、TS dispatch smoke 和 typed binding smoke；typed binding smoke 必须证明 `dispatcherContract=native-typed-binding`、`objectStore=ok`、`target=BasketballController`、`result=ok`。
- `native-target-platform-evidence/input`：投递 `ios.json`、`macos.json`，要求 `runtimeBackend=quickjs-ng`、`runtimeKind=embedded-js`、TS dispatch smoke 和 typed binding smoke；typed binding smoke 必须证明 `dispatcherContract=native-typed-binding`、`objectStore=ok`、`target=BasketballController`、`result=ok`。
- `native-runtime-backend-dependencies`：不投递顶层证据 JSON；需要配置 `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS` 指向真实 V8/JSC SDK 根目录。

脚手架只负责把外部证据边界落到目录和文件上，不代表任何证据组已经闭合。每组仍必须运行对应的严格闭合命令。

发现到 Android V8 或部分 JSC 文件不代表最终商业级闭合。Windows x64 V8 与 Android V8 目标启动日志仍必须分别通过严格闭合命令验证，并证明 `dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。

iOS/macOS JavaScriptCore 目标日志与 iOS/macOS 原生目标日志仍按对应证据合同证明 TS dispatch smoke 和 typed binding smoke。

后续仍必须运行严格门禁：

```powershell
npm run preflight:commercial-final-evidence-package
npm run validate:commercial-final-evidence-package
npm run validate:commercial-final-closure
```

只有最终严格闭合命令通过，且 `test:commercial-final-current-state` 绑定干净工作区和当前提交，才允许通知最终验收。
