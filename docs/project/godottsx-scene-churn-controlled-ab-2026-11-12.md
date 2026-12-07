# scene_churn 受控 A/B 结果

日期：2026-11-12  
证据：`.generated-checks/windows-v8-scene-churn-controlled-ab/1794471382743-277772/report.json`

## 固定条件

- Host SHA-256：`b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`
- V8：`13.6.233.17`
- CPU：Intel Core i5-10400F
- 亲和性：`0xfff`
- 优先级：High
- persistent nodes：256
- cycles：40
- transient nodes/cycle：512
- signal connections/cycle：64
- warmup/sample：20/20
- 每个 GodotTSX arm 的 timed native calls：84,736/round

## 结果

| arm | Runtime SHA | avg ns/round | p50 | p95 | 相对 GodotJS |
| --- | --- | ---: | ---: | ---: | ---: |
| 51a3 | `51a3514c…` | 1,869,397.5 | 1,802,375 | 2,051,425 | 1.2680 |
| 3d42 | `3d42c31f…` | 1,678,892.5 | 1,650,575 | 1,849,050 | 1.1388 |
| GodotJS | common Host | 1,474,267.5 | 1,460,500 | 1,736,200 | 1.0000 |

3d42 相对 51a3 的绝对下降为 `190,505 ns/round`，下降比例为 `10.19%`。3d42 与 GodotJS 的绝对差为 `204,625 ns/round`。

两份 GodotTSX 的 operation counts 完全相同，包含构造、挂接、脱离、free、signal callback 和 84,736 次 timed native calls。两份 Runtime 的 runtimeMetrics 也保持相同的 generated dispatch、wrapper allocation、explicit dispose、native destroy 和 record reuse 计数。

## 代码差异边界

51a3 provenance 与 3d42 provenance 的 source list 逐项比较后，只有三个 Runtime 文件 hash 不同：

1. `native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`
2. `native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp`
3. `native/godottsx_runtime/backends/v8/v8_typed_object_arena.h`

它们对应本轮显式 free 后 native-destroy drain 的阈值调度。其它 Runtime、生成绑定、godot-cpp、Host ABI 和 V8 输入在两份 provenance 中一致。

## 归因边界

**实测。** 当前 DLL 在本次固定合同下比 51a3 快 10.19%，所有业务操作计数相同，且 provenance 将源代码变化限制在本轮 drain 改动涉及的三个文件。

**实测。** 两臂按固定顺序执行，51a3 的 controller pre 可用物理内存约 `9.47 GiB`，3d42 约 `8.91 GiB`，GodotJS 约 `10.50 GiB`。亲和性和优先级相同，资源环境仍然变化。

**由实测推导。** 10.19% 的下降与本轮 drain 代码变化一致，代码收益具有直接证据。由于 arm 顺序固定且资源快照不同，不能从这一轮唯一分解出代码收益与批次波动各自的百分比。

**未验证。** 仍没有同一资源状态下随机化 arm 顺序的重复 A/B，因此不能把 10.19% 写成 drain 策略的稳定收益承诺。

## 当前决策

这轮证据支持保留 3d42 的 drain 改动。scene_churn 仍慢于 GodotJS，差距从 51a3 的 `395.1 µs` 降低到约 `204.6 µs`，但尚未达到正式 workload 的 `1.05` 相对预算。继续改 Runtime 前，应优先使用同一资源准入下的交错旧/新臂对照，确认剩余差距属于可复现代码成本还是批次波动。

