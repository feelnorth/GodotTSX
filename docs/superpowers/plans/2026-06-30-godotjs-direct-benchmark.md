# GodotJS 直连性能对比实现计划

> 给执行代理：必须按 Superpowers 的 executing-plans 或 subagent-driven-development 流程逐项执行。每个任务完成后都要跑对应验证，不能把未实测样本包装成性能结论。

## 目标

为 JsBradge 建立一套只针对 GodotJS 的同机性能对比门禁。该门禁只在导入真实 JsBradge 与 GodotJS 同设备、同 Godot 版本、同 JS 引擎、同 release 构建样本后，才允许输出“JsBradge 不慢于 GodotJS”的性能声明。

## 架构

新增 `tools/godotjs-direct-benchmark/report-writer.cjs`。该工具读取 JsBradge 和 GodotJS 两份实测 JSON，校验可比性，计算每个核心 case 的耗时比例，并输出 JSON 与 Markdown 报告。

## 文件范围

- 新增 `tools/godotjs-direct-benchmark/report-writer.cjs`：报告生成、样本校验、CLI 与 Markdown 输出。
- 新增 `tests/godotjs-direct-benchmark-regression.cjs`：覆盖 schema、同机可比性、声明阻断、同机成功闭合、中文报告可读性。
- 修改 `package.json`：增加生成、校验、专项测试脚本，并接入高性能聚合门禁。
- 修改 `docs/project/high-performance-benchmark-runbook.md`：补充 GodotJS 直连对比的人工/自动验收说明。

## 核心场景

报告固定要求七个 case：

- `method_call_empty`
- `property_get_set`
- `vector3_set_position`
- `object_create_free`
- `signal_or_callback`
- `batch_transform_1k`
- `batch_transform_10k`

缺少任一 case，报告不得闭合。

## 任务 1：回归测试

- [x] 编写 `tests/godotjs-direct-benchmark-regression.cjs`。
- [x] 覆盖 package scripts 是否存在。
- [x] 覆盖七个核心 case。
- [x] 覆盖未导入 GodotJS 样本时不得允许性能声明。
- [x] 覆盖同机实测样本且 JsBradge 不慢时允许声明。
- [x] 覆盖 JsBradge 任一 case 更慢时阻断声明。
- [x] 覆盖报告 Markdown 中文可读、模板变量已展开。

## 任务 2：报告生成器

- [x] 实现 `CORE_SCENARIOS`。
- [x] 实现 `createGodotJsDirectComparison`。
- [x] 实现 `writeGodotJsDirectComparison`。
- [x] 实现 `validateGodotJsDirectComparison`。
- [x] CLI 支持无输入生成待实测报告。
- [x] CLI 支持 `--jsbradge <file> --godotjs <file>` 导入实测样本。
- [x] CLI 支持 `--validate` 校验现有报告。

## 任务 3：脚本与文档

- [x] 增加 `generate:godotjs-direct-benchmark`。
- [x] 增加 `validate:godotjs-direct-benchmark`。
- [x] 增加 `test:godotjs-direct-benchmark`。
- [x] 将 `test:godotjs-direct-benchmark` 接入 `test:high-performance-commercial-next`。
- [x] 更新高性能 benchmark 手册，说明 GodotJS 为什么可直接对比、样本 schema、导入命令和拒收规则。

## 任务 4：验证

- [x] 执行 `npm.cmd run test:godotjs-direct-benchmark`。
- [x] 执行 `npm.cmd run test:high-performance-commercial-next`。
- [x] 执行 `git diff --check`。

## 自检结论

- 本计划只闭合 GodotJS 直连对比门禁，不把 Puerts/Unity 纳入本阶段性能判定。
- 当前没有真实 GodotJS 同机样本时，报告必须保持 `finalGodotJsPerformanceClaimAllowed=false`。
- 工具不会把 fixture、本项目内部基线或手工改报告当成外部性能证据。
