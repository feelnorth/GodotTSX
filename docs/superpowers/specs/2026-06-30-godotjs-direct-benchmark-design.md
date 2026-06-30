# GodotJS 直连性能对比设计

## 目标

建立一套只针对 GodotJS 的直接性能对比证据链，用于判断 JsBradge 的 Godot 原生 JS 桥接热路径是否达到可对标 GodotJS 的商业级水平。该证据链不引入 Puerts/Unity 跨引擎变量，不把 fixture 样本或本项目旧 PAPI baseline 伪装成外部对比。

## 范围

本阶段只覆盖 GodotJS 直连对比：

- 平台：Windows x64 优先，Android 后续可按同一 schema 扩展。
- 引擎：Godot 4.x，同 Godot 大版本，报告必须记录具体版本。
- JS Runtime：优先 V8。不同 JS 引擎只能生成诊断报告，不能用于性能领先声明。
- 构建：Release 或等价非调试构建。编辑器 Debug、headless fixture、手工改报告均不可作为商业声明证据。
- 对照对象：GodotJS。Puerts 继续作为架构参考，不参与本阶段性能闭合。

## Benchmark Case

核心 case 固定为下列七项，报告缺任一项都不能闭合：

- `method_call_empty`：JS 调 Godot 空参数方法。
- `property_get_set`：JS 读写 Godot 属性。
- `vector3_set_position`：JS 传 Vector3 并设置 Node3D position。
- `object_create_free`：JS 创建并释放 Godot 对象。
- `signal_or_callback`：Godot 原生回调 JS。
- `batch_transform_1k`：单轮 1,000 次 transform 更新。
- `batch_transform_10k`：单轮 10,000 次 transform 更新。

## 输入证据

JsBradge 和 GodotJS 各提供一个 JSON 样本。两份样本必须满足：

- `sampleSource=measured-same-device-benchmark`
- `device.os/cpu/gpu` 完全一致
- `platform` 完全一致
- `godotVersion` 完全一致
- `jsEngine` 完全一致
- `buildType=release`
- 每个核心 case 的 `iterations >= 10000`
- 每个 case 必须包含 `avgNs/p50Ns/p95Ns/p99Ns/maxNs`

## 输出报告

新增 `.generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json` 和 `.md`。

报告必须明确：

- 是否拥有真实 GodotJS 同机样本。
- 是否满足同设备、同 Godot 版本、同 JS 引擎、同 release 构建。
- 每个 case 的 JsBradge/GodotJS 比例。
- 哪些 case 不慢于 GodotJS，哪些 case 落后。
- `finalGodotJsDirectComparisonClosed`。
- `finalGodotJsPerformanceClaimAllowed`。

## 声明策略

没有真实 GodotJS 同机样本时：

- 可以说“GodotJS 直连对比工具已接入”。
- 不能说“性能不慢于 GodotJS”。
- 不能说“超过 GodotJS”。

有真实同机样本时：

- 只有所有核心 case 的 `jsbradge.avgNs <= godotjs.avgNs`，才允许声明“核心桥接热路径不慢于 GodotJS”。
- 如果只是部分 case 更快，只能声明“部分 case 更快”，并列出落后 case。
- 如果环境不一致，只能输出诊断，不能闭合。

## 交付物

- 新增 GodotJS 直连 benchmark 报告生成器。
- 新增 GodotJS 直连 benchmark 回归测试。
- 新增 package scripts。
- 更新高性能 benchmark 手册。
- 后续有 GodotJS 可执行环境时，按同一 schema 导入真实 GodotJS 样本。

## 自检

- 无未实现项。
- 不把 Puerts 纳入本阶段性能判定。
- 不把 fixture 样本作为外部性能声明。
- 所有声明都由 JSON 报告字段控制。
