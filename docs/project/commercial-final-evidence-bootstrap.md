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

如需指定外部 SDK 搜索根目录：

```powershell
$env:JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS="D:\path\to\v8-or-jsc-sdk"
npm run doctor:commercial-final-evidence
```

后续仍必须运行严格门禁：

```powershell
npm run preflight:commercial-final-evidence-package
npm run validate:commercial-final-evidence-package
npm run validate:commercial-final-closure
```

只有最终严格闭合命令通过，且 `test:commercial-final-current-state` 绑定干净工作区和当前提交，才允许通知最终验收。
