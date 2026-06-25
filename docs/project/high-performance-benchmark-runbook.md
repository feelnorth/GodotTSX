# 高性能 Runtime 同机 Benchmark 手册

本文档用于导入 JsBradge、GodotJS、Puerts 的同机性能样本。没有真实同机输入时，只能验收本项目内部性能门禁，不能声明 JsBradge 性能超过 GodotJS 或 Puerts。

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
