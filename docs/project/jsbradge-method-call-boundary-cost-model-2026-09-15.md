# JsBradge Windows V8 `method_call` 边界成本模型（2026-09-15）

## 结论先行

**路径更正（2026-09-16 实测）：** 该文档最初把正式 Windows V8 `method_call` 负载中生成的 TS facade 当作真实热路径；sealed bundle 的真实 route proof 已证明 `directNativeObjectInstances=true` 时 `new Node3D()` 直接返回 native prototype，真实 `getChildCount()` 不进入该 TS facade。以下 facade 成本模型仍适用于 wrapper/fallback backend，但不再解释 Windows V8 speed `method_call`。

本轮把 `method_call` 的调用图闭合到了 JS facade、V8 callback 和 Engine Typed Host 三层。可以确定：

1. 正式负载调用的是 `state.methodProbeNode.getChildCount()`，不是直接调用 native callback。
2. 生成的 `Node.getChildCount()` 在每次调用前执行 `getDirectNativeObject()`、动态属性读取、`typeof`，并对带默认参数的方法构造数组后执行 `slice(0, arguments.length)` 和 `Function.apply`。
3. GodotJS 在 V8 prototype 上直接注册 `_godot_object_method`；相同负载的 JS 层没有这段 facade 分支。
4. JsBradge 的 speed C++ callback 仍有 callback-slot、receiver generation/ABA、invocation lease、Host raw ptrcall 和返回值物化步骤。这些是正确性合同，不应为追分数删除。
5. 新增的零参数 scalar callback 确实命中，但它只减少 C++ generic signature frame；它无法删除第 2 项的 JS 固定成本。因此“C++ callback 已切直达但 `method_call` 仍未改善”并不矛盾。

以上第 1–4 项为**实测（源码与已消费正式 bundle 核验）**；第 5 项为**由实测推导**。每个步骤的独立纳秒占比仍是**未验证**，不能从总比值拆分。

## 证据边界

- JsBradge 负载：`tools/windows-v8-benchmark-core/jsbradge-runner.cjs` 的 `runMethodCall`，循环体为 `state.methodProbeNode.getChildCount()`。
- 正式 run 实际 bundle：
  `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260915T131653Z-54536/slot-1/jsbradge/project/sample-game/windows-v8-benchmark/jsbradge/generated/godot.typed.generated.js`。
- 该 bundle 的 `getChildCount(includeInternal)` 先读取 `nativeObject["getChildCount"]`，再对 `[includeInternal]` 做 `slice`，最后 `nativeMethod.apply(nativeObject, ...)`。
- GodotJS 注册：`.tools/godotjs-source/bridge/jsb_object_bindings.cpp` 的 `class_builder.Instance().Method(...)` 与 `_godot_object_method`。
- C++ callback 选择：`native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp` 的 `v8_callback_for_generated_method`、`v8_direct_typed_zero_arg_scalar_method_call` 与 `v8_signature_native_method_call`。

没有用跨 run 的总耗时差额推导上述步骤；也没有把 GodotJS 的 Variant 成本假设为零。

## 方案 A：只修生成器的零参数入口（本轮实施范围）

对“存在 Godot 默认参数、但本次 JS 调用实际没有传参”的 instance direct-native 方法，在现有 `nativeMethod` 存在分支内增加一个 `arguments.length === 0` 快路径，直接以零参数调用 native method；非零参数继续走现有 `apply(...slice(...))`，保留原有默认参数、显式 `undefined` 的参数数量／转换语义和参数顺序合同。生成器用明确的 speed-only marker 包住该分支，资源构建器按 profile 物化。

伪代码：

```js
const nativeObject = this.getDirectNativeObject();
const nativeMethod = nativeObject ? nativeObject["getChildCount"] : undefined;
if (typeof nativeMethod === "function") {
  if (arguments.length === 0) return nativeMethod.call(nativeObject);
  return nativeMethod.apply(nativeObject, [includeInternal].slice(0, arguments.length));
}
```

这里先采用 `call` 而不是改变 callback 的 receiver 绑定方式；这样只删除数组构造、`slice` 和 `apply`，不改变 native object、异常和 `this` 合同。后续若机器码/语义证据支持，再评估生成 `nativeObject["name"]()` 的直接 call，不在本包混入第二个变量。

### 删除的完整步骤

仅对零参数命中删除：参数数组构造、`slice`、`Function.apply`。动态 native-object 获取、方法存在性检查、V8 callback 及所有 C++ 生命周期验证保留。

### 通用性

规则按“所有带默认参数的 instance direct-native 方法的零参数形状”生成，不写 `getChildCount` 专用分支；无默认参数的方法和显式参数调用不改变。

### 线程、ABA、回收安全

本改动只改变 JS 调用表达式。native callback 的 callback slot、runtime epoch、receiver generation、owner-thread、invocation lease、native-destroy 检查和 post-call liveness proof 均不动；不增加 pointer、Global、TLS、identity cache，也不改变 GC/Host 协议。因此安全证明复用现有 callback 合同，而不是新增一条回收路径。

### 包体、平台矩阵、维护成本

- 包体：每个“有默认参数的 instance direct-native 方法”增加一个短分支；不复制完整 arity ladder，增量是 O(方法数)。与旧正式 bundle 对比，speed JS bundle 的 `godot.typed.generated.js` 增加 **85,072 bytes**（693 个分支）；compact bundle 经构建器剥离 marker 后与旧 bundle 字节完全相同（SHA-256 `85E9DE579287329B42FA04F7D592068EF36E04AA80C5F2DAF548D6846142ED01`），因此增量是可选的。
- Windows V8 speed：生效，因为 direct native object 能命中 native method；benchmark staging 按 `bindingProfile=speed` 保留该分支。
- compact／冻结小游戏：构建器按默认 `bindingProfile=compact` 在转译前删除整段 speed-only marker，未选 profile 不携带新增 JS 代码。
- QuickJS/其它 wrapper backend：`directNativeObjectInstances` 为 false 时仍走原 fallback；生成器输出保持语义兼容，不要求冻结平台构建或验收。
- 维护：一个生成器 marker、一个 profile-aware resource build step 和静态回归；不引入新的 Runtime ABI。speed/compact 必须保持同一源生成与语义回归。

### Amdahl 上限与剩余价值

该减法只覆盖 `method_call` 中 JS facade 的零参数默认参数形状。即使这段成本全部删除，也不能消除 C++ callback admission、receiver/ABA/lease、Engine Typed Host raw ptrcall、标量返回和 Godot 方法本体；因此不能从结构上承诺普遍追平 GodotJS。它的价值是把同一 direct-native API 的 JS 边界成本降到可与 GodotJS 直接 prototype callback 比较的形状，再决定是否值得继续优化 C++ trusted snapshot。

## 下一步门禁

1. 修改生成器并增加源码静态回归，确认零参数分支只出现在有默认参数的 instance direct-native 方法，并带 speed-only marker。
2. 资源构建器按 compact/speed 分别物化隔离 bundle，做非计时的默认参数/显式 `undefined`/错误语义回归；compact 必须不含该分支。
3. 读取生成产物 diff、包体增量和 Windows speed DLL provenance；只有获得下一次正式测试授权后，才运行一次新的 Windows V8 speed benchmark。

本设计不修改 `main@c17d2846`，不构建或验收冻结平台，不触碰 GodotJS 源码。
