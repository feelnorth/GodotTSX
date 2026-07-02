# MethodBind Ptrcall Dispatch 实施计划

> **给执行代理：** 必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans`，按任务逐项执行本计划。步骤使用复选框（`- [ ]`）跟踪。

**目标：** 将已能解析的 MethodBind 热点接入真实 `object_method_bind_ptrcall` 调用路径，并用自动门禁证明首批热点发生真实 dispatch 命中。

**架构：** 继续保留现有 generated typed binding 作为完整 typed API 的通用 native thunk 路径；对 fast-path profile 标记的首批热点，在 registry 层按 typed ABI id 安装 MethodBind ptrcall dispatch。报告必须区分“热点 ptrcall 已安装并命中”和“非热点仍走 typed native thunk”，不能把首批热点外宣成全量 API ptrcall。

**技术栈：** Godot 4.6 GDExtension、C++ `object_method_bind_ptrcall`、Node.js 生成器/回归测试、Godot headless 运行时验证。

---

## 文件职责

- `tests/godot-methodbind-ptrcall-dispatch-regression.cjs`：静态 RED/GREEN 门禁，检查 registry dispatch 入口、报告计数、生成器 typed ABI id、审计报告表述。
- `tests/run-godot-methodbind-ptrcall-dispatch-validation.cjs`：调用 Godot headless 验证脚本并检查输出无 `ERROR`/`SCRIPT ERROR`。
- `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_dispatch_validation.gd`：运行时创建 `JsBradgeRuntime` 和 `Node3D`，通过 `typed.object.set/get` 触发 `Node3D.position` ptrcall。
- `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`：生成 hotspot metadata 时使用 typed ABI method/property id，不再把 MethodBind hash 或 `900000 + index` 当成 typed member id。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h/.cpp`：安装 ptrcall dispatch 索引、参数/返回值编码、计数与报告。
- `tools/full-commercial-framework-audit/generate-final-audit.cjs`：审计报告更新为真实 dispatch 已完成首批热点，且明确非热点边界。
- `docs/project/full-commercial-framework-final-audit.md`：由审计生成器刷新。
- `package.json`：新增 `test:godot-methodbind-ptrcall-dispatch`，并把它纳入 `test:high-performance-commercial-next`。

## 任务 1：RED 静态门禁

**文件：**
- 新增：`tests/godot-methodbind-ptrcall-dispatch-regression.cjs`
- 修改：`package.json`

- [ ] **步骤 1：写失败测试**

新增测试检查以下事实：

```js
assert.match(registryHeader, /try_call_methodbind_ptrcall_method/);
assert.match(registryHeader, /try_call_methodbind_ptrcall_property_get/);
assert.match(registryHeader, /try_call_methodbind_ptrcall_property_set/);
assert.match(registryCpp, /object_method_bind_ptrcall/);
assert.match(registryCpp, /dispatchInstalled"] = true/);
assert.match(registryCpp, /ptrcallDispatchCount/);
assert.match(generatedPtrcall, /"position",\s*"property",\s*1002,\s*4001/s);
assert.doesNotMatch(generatedPtrcall, /"position",\s*"property",\s*1002,\s*900002/s);
assert.match(audit, /首批 MethodBind 热点已接入真实 `object_method_bind_ptrcall` dispatch/);
```

- [ ] **步骤 2：注册脚本**

在 `package.json` 增加：

```json
"test:godot-methodbind-ptrcall-dispatch": "npm run test:godot-methodbind-ptrcall-resolver && node tests/godot-methodbind-ptrcall-dispatch-regression.cjs && node tests/run-godot-methodbind-ptrcall-dispatch-validation.cjs"
```

并将 `test:high-performance-commercial-next` 中的 resolver 门禁替换为 dispatch 门禁。

- [ ] **步骤 3：运行 RED**

执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-dispatch
```

预期：FAIL，原因是 registry 没有 `try_call_methodbind_ptrcall_*`，报告仍为 `dispatchInstalled=false`，`Node3D.position` 仍可能是 `900002`。

## 任务 2：RED 运行时门禁

**文件：**
- 新增：`godot-js-bridge-demo/tests/headless_methodbind_ptrcall_dispatch_validation.gd`
- 新增：`tests/run-godot-methodbind-ptrcall-dispatch-validation.cjs`

- [ ] **步骤 1：写 Godot headless 验证**

脚本行为：

```gdscript
var runtime := JsBradgeRuntime.new()
root.add_child(runtime)
await process_frame
var node := Node3D.new()
root.add_child(node)
var ref: Dictionary = runtime.register_external_object("ptrcall_node3d", node, "Node3D")
var handle := int(ref.get("typedObjectHandle", 0))
var set_result := runtime.dispatch_api_call("typed.object.set", {
  "typedClassId": 1002,
  "typedObjectHandle": handle,
  "propertyId": 4001,
  "value": {"kind": "vector3", "x": 1.0, "y": 2.0, "z": 3.0}
})
var get_result := runtime.dispatch_api_call("typed.object.get", {
  "typedClassId": 1002,
  "typedObjectHandle": handle,
  "propertyId": 4001
})
var report: Dictionary = runtime.get_methodbind_ptrcall_report()
```

验收条件：`set_result.ok == true`，`get_result.ok == true`，`dispatchInstalled == true`，`propertyPtrcallDispatchCount >= 2`，输出 `methodbind_ptrcall_dispatch_validation_passed`。

- [ ] **步骤 2：写 Node runner**

Runner 使用已有 Godot 路径候选，执行：

```powershell
Godot --headless --path godot-js-bridge-demo --script res://tests/headless_methodbind_ptrcall_dispatch_validation.gd
```

并断言输出包含 `methodbind_ptrcall_dispatch_validation_passed`，且不包含 `ERROR` 或 `SCRIPT ERROR`。

- [ ] **步骤 3：运行 RED**

执行：

```powershell
node tests/run-godot-methodbind-ptrcall-dispatch-validation.cjs
```

预期：FAIL，原因是 `dispatchInstalled=false` 或 `propertyPtrcallDispatchCount` 不存在。

## 任务 3：修正 hotspot metadata 使用 typed ABI id

**文件：**
- 修改：`tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- 生成：`native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`

- [ ] **步骤 1：读取 typed binding report**

生成器读取 `.generated/godot-typed-bindings/godot-typed-binding-report.json`，建立：

```js
const typedMethodIds = new Map();   // "Class.method" -> methodId
const typedPropertyIds = new Map(); // "Class.property" -> propertyId
```

- [ ] **步骤 2：hotspot memberId 改为 typed ABI id**

方法热点使用 `typedMethodIds.get("Class.member")`，属性热点使用 `typedPropertyIds.get("Class.property")`。若缺失则跳过该 hotspot，不能回退为 MethodBind hash 或 `900000 + index`。

- [ ] **步骤 3：保留 MethodBind hash**

`method_bind_hash/getter_hash/setter_hash` 继续使用 Godot API dump 的 hash，供 `classdb_get_method_bind` 使用。

- [ ] **步骤 4：重新生成**

执行：

```powershell
npm.cmd run generate:godot-ptrcall-bindings
```

预期：`Node3D.position` 的 `member_id` 为 `4001`。

## 任务 4：实现 registry ptrcall dispatch

**文件：**
- 修改：`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- 修改：`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **步骤 1：增加 dispatch 元数据和计数**

在 registry 中维护：

```cpp
HashMap<uint32_t, String> methodbind_method_hotspots_by_member_id;
HashMap<uint32_t, String> methodbind_property_hotspots_by_member_id;
uint64_t method_ptrcall_dispatch_count = 0;
uint64_t property_ptrcall_dispatch_count = 0;
uint64_t ptrcall_dispatch_miss_count = 0;
```

- [ ] **步骤 2：注册 hotspot 时建立索引**

`kind == "property"` 写入 property index；其它写入 method index。索引按 typed member id，支持基类 hotspot 被子类 classId 调用时仍能命中。

- [ ] **步骤 3：增加三个 try 方法**

声明并实现：

```cpp
bool try_call_methodbind_ptrcall_method(uint32_t class_id, uint32_t method_id, uint64_t object_handle, const JsBradgeTypedValue *args, int arg_count, JsBradgeTypedCallResult &out_result);
bool try_call_methodbind_ptrcall_property_get(uint32_t class_id, uint32_t property_id, uint64_t object_handle, JsBradgeTypedCallResult &out_result);
bool try_call_methodbind_ptrcall_property_set(uint32_t class_id, uint32_t property_id, uint64_t object_handle, const JsBradgeTypedValue *args, int arg_count, JsBradgeTypedCallResult &out_result);
```

- [ ] **步骤 4：支持首批热点类型**

ptrcall 参数编码必须覆盖首批热点：

```text
Vector3, NodePath/String, Object, bool, int/enum
```

本轮运行时测试至少覆盖 `Node3D.position` 的 `Vector3` get/set。

- [ ] **步骤 5：接入 call_typed_* 优先路径**

`call_typed_method/property_get/property_set` 先调用对应 `try_call_methodbind_ptrcall_*`。命中并执行成功时直接返回；未声明为 hotspot 或类型暂不支持时继续走现有 generated typed thunk。

- [ ] **步骤 6：更新报告**

`get_methodbind_ptrcall_report()` 输出：

```text
dispatchInstalled=true
ptrcallDispatchCount
methodPtrcallDispatchCount
propertyPtrcallDispatchCount
ptrcallDispatchMissCount
dispatchCoverageHotspotCount
hotspots[].dispatchReady
hotspots[].dispatchCount
```

## 任务 5：审计报告与验证闭环

**文件：**
- 修改：`tools/full-commercial-framework-audit/generate-final-audit.cjs`
- 生成：`docs/project/full-commercial-framework-final-audit.md`

- [ ] **步骤 1：更新审计生成器**

报告阶段 4 改为：

```text
首批 MethodBind 热点已接入真实 `object_method_bind_ptrcall` dispatch。
非热点 typed API 仍走 generated typed native thunk，不声明全量 ptrcall。
```

- [ ] **步骤 2：刷新审计**

执行：

```powershell
npm.cmd run generate:full-commercial-framework-final-audit
```

- [ ] **步骤 3：跑核心门禁**

执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-dispatch
npm.cmd run test:native-runtime-build-toolchain
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

预期：全部 PASS，Godot headless 输出 `methodbind_ptrcall_dispatch_validation_passed`。

## 自检

- 覆盖目标：计划覆盖 typed ABI id 修正、真实 ptrcall dispatch、运行时命中计数、审计报告边界。
- 占位检查：没有 `TBD`、`TODO`、`后续实现` 作为任务内容。
- 边界声明：本阶段只声明首批热点，不声明全量 API ptrcall；长期全量 typed binding 仍属于后续阶段。
