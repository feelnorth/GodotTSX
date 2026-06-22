# JsBradge 调试能力

## QuickJS 调试

QuickJS-ng 路径提供源码行、断点、只读变量快照、watch expression 和调试面板工作流，用于编辑器和默认原生运行时的日常开发。

## V8 Inspector

V8 路径提供 V8 Inspector 协议目标能力。该能力只在 V8 后端启用，并且必须通过目标证据报告证明 `runtimeBackend=v8`、`dispatcherBackend=native-typed-binding` 和 source map 能力。

## Source Map

TypeScript 构建产物需要保留 source map 信息，用于编辑器调试、V8 Inspector 和日志定位。发布包验收时应确认 source map 策略与项目的安全要求一致。

## 启动日志

商业包启动日志需要包含 runtime backend、dispatcher backend、TS dispatch smoke、typed binding smoke 和平台信息。日志用于排查运行时选择错误、fallback 误用和平台适配缺口。
