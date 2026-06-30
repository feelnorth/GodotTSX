# 高性能 Runtime 同机 Benchmark 手册

本文档用于导入 JsBradge、GodotJS、Puerts 的同机性能样本。没有真实同机输入时，只能验收本项目内部性能门禁，不能声明 JsBradge 性能超过 GodotJS 或 Puerts。

## 0. GodotJS 直连对比

GodotJS 与 JsBradge 都属于 Godot 内嵌 JavaScript runtime 访问 Godot C++ API 的问题域，因此它比 Puerts/Unity 更适合作为第一性能对照。GodotJS 直连对比只比较桥接热路径，不比较渲染、物理、Unity/Godot 引擎差异或篮球业务逻辑。

生成当前待实测报告：

```powershell
npm.cmd run generate:godotjs-direct-benchmark
npm.cmd run validate:godotjs-direct-benchmark
```

待实测报告只能证明 GodotJS 对比门禁已经接入；没有真实 GodotJS 同机输入时，报告必须保持：

- `finalGodotJsDirectComparisonClosed=false`
- `finalGodotJsPerformanceClaimAllowed=false`
- `blockers` 包含 `godotjs-measured-sample-missing`

### 0.1 核心 case

GodotJS 直连对比固定要求七个核心 case：

- `method_call_empty`
- `property_get_set`
- `vector3_set_position`
- `object_create_free`
- `signal_or_callback`
- `batch_transform_1k`
- `batch_transform_10k`

缺少任一 case，报告不能闭合。

### 0.2 输入样本 schema

JsBradge 和 GodotJS 各输出一份 JSON。两份 JSON 必须来自同一台机器、同一 Godot 版本、同一 JS 引擎和 release 构建。

```json
{
  "schemaVersion": 1,
  "engine": "godotjs",
  "sampleSource": "measured-same-device-benchmark",
  "platform": "windows-x64",
  "godotVersion": "4.6.2",
  "jsEngine": "v8",
  "buildType": "release",
  "device": {
    "os": "Windows 11",
    "cpu": "same-machine-cpu",
    "gpu": "same-machine-gpu",
    "runtimeClass": "godot-v8-native"
  },
  "scenarios": [
    {
      "name": "vector3_set_position",
      "iterations": 100000,
      "avgNs": 5000,
      "p50Ns": 4900,
      "p95Ns": 5400,
      "p99Ns": 5900,
      "maxNs": 7000,
      "allocBytesPerOp": 0,
      "peakMemoryBytes": 1048576
    }
  ]
}
```

`engine` 在 JsBradge 样本中填写 `jsbradge`，在 GodotJS 样本中填写 `godotjs`。

`runtimeClass` 描述共同运行类别，例如 `godot-v8-native`，不要写成 `jsbradge-v8` 或 `godotjs-v8`。引擎实现身份由 `engine` 字段表达；如果把实现名写进 `runtimeClass`，报告会按运行环境不一致拒收。

### 0.3 导入真实 GodotJS 对比样本

```powershell
node tools/godotjs-direct-benchmark/report-writer.cjs --jsbradge path\to\jsbradge.json --godotjs path\to\godotjs.json
npm.cmd run validate:godotjs-direct-benchmark
```

输出：

- `.generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json`
- `.generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.md`

只有满足下列条件时，才允许声明“JsBradge 在 GodotJS 同机核心桥接热路径对比中不慢于 GodotJS”：

- `finalGodotJsDirectComparisonClosed=true`
- `finalGodotJsPerformanceClaimAllowed=true`
- 七个核心 case 全部 `jsbradge.avgNs <= godotjs.avgNs`

如果只有部分 case 更快，只能声明具体 case，不能声明整体不慢于 GodotJS。

### 0.4 拒收条件

- GodotJS 输入不是 `measured-same-device-benchmark`。
- JsBradge/GodotJS 不在同一台机器、同一 Godot 版本、同一 JS 引擎或同一 release 构建。
- 缺少任一核心 case。
- 只提供 JsBradge 样本，没有 GodotJS 样本。
- 手工修改报告中的 `finalGodotJsPerformanceClaimAllowed`。
- 用 fixture 或本项目 PAPI baseline 声明超过 GodotJS。

## 1. 生成当前 fixture 报告

在仓库根目录执行：

```powershell
npm.cmd run test:high-performance-benchmark
```

通过标准：

- `.generated-checks/high-performance-benchmark/high-performance-benchmark.json` 存在。
- `sampleSource=same-device-benchmark`。
- 每个场景都包含 `jsbradge`、`godotjs`、`puerts` 三个字段。
- 如果没有真实同机外部输入，`externalPerformanceClaimAllowed=false`。

## 2. 准备真实同机样本

三个输入 JSON 必须来自同一台机器、同一运行类别、同一场景。字段格式：

```json
{
  "engine": "jsbradge",
  "device": {
    "os": "Windows",
    "cpu": "same-machine-id",
    "gpu": "same-machine-id",
    "runtimeClass": "native-godot-runtime"
  },
  "scenarios": [
    {
      "name": "rigidbody-apply-central-impulse",
      "iterations": 100000,
      "avgDispatchMs": 0.004
    }
  ]
}
```

`engine` 分别填写 `jsbradge`、`godotjs`、`puerts`。`device.os/cpu/gpu/runtimeClass` 必须一致，否则报告会保留 `externalPerformanceClaimAllowed=false`。

## 3. 导入真实样本

```powershell
node tools/high-performance-benchmark/run-benchmark.cjs --jsbradge path\to\jsbradge.json --godotjs path\to\godotjs.json --puerts path\to\puerts.json --output .generated-checks\high-performance-benchmark\high-performance-benchmark.json
npm.cmd run test:high-performance-benchmark-external-comparison
```

通过标准：

- 三个输入都通过 schema 检查。
- 相同场景按 `name` 对齐。
- 报告中的 `godotjs.source` 和 `puerts.source` 指向真实输入文件。
- 只有 `device.sameMachine=true` 且 `device.sameRuntimeClass=true` 时，才允许 `externalPerformanceClaimAllowed=true`。

## 4. 拒收条件

- 用 fixture 样本声明超过 GodotJS 或 Puerts。
- 三个样本不是同一设备、同一运行类别或同一场景。
- 只导入 JsBradge 样本，没有 GodotJS/Puerts 对照。
- 手工修改报告中的 `externalPerformanceClaimAllowed`。
