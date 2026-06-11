# Native Godot PAPI Dispatcher Phase A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Phase A commercial native C++ Godot PAPI dispatcher so editor, Windows, and Android native runtime paths no longer use `BridgeRuntime.gd` as the primary Godot API dispatch path.

**Architecture:** Keep the existing TS API and `papi.*` ABI stable. Add C++ `NativeGodotPapiDispatcher`, `NativeGodotObjectStore`, and `NativeGodotVariantCodec` under `native/jsbradge_runtime/core/`; wire `JsBradgeRuntime::dispatch_api_call()` to native C++ by default while retaining GD dispatcher only as an explicit reference/diagnostic mode for conformance.

**Tech Stack:** Godot 4 GDExtension C++, godot-cpp `Object`, `ClassDB`, `Variant`, `Dictionary`, `Array`, `Ref<Resource>`, existing QuickJS-ng/V8/JSC backends, Node.js regression tests, Godot headless validation.

---

## File Structure

- Create `native/jsbradge_runtime/core/native_godot_object_store.h`
  - Owns PAPI handle mapping for Object/Node/Resource/Variant references.
  - Exposes register/resolve/release/is_valid/stat APIs.
- Create `native/jsbradge_runtime/core/native_godot_object_store.cpp`
  - Implements handle lifecycle using Godot `ObjectID`, `ObjectDB`, and retained `Ref<Resource>` values.
- Create `native/jsbradge_runtime/core/native_godot_variant_codec.h`
  - Declares encode/decode functions for the existing PAPI Variant dictionary shape.
- Create `native/jsbradge_runtime/core/native_godot_variant_codec.cpp`
  - Implements Vector/Rect/Color/Quaternion/Basis/Transform/Projection/RID/Callable/Signal/Array/Dictionary/ObjectRef codec.
- Create `native/jsbradge_runtime/core/native_godot_papi_dispatcher.h`
  - Declares the C++ dispatcher class and stats shape.
- Create `native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp`
  - Implements `papi.node.*`, `papi.class.create`, `papi.object.*`, `papi.resource.load`, `papi.scene.*`, `papi.singleton.get`.
- Modify `native/jsbradge_runtime/core/jsbradge_runtime.h`
  - Own a `NativeGodotPapiDispatcher`.
  - Add dispatcher backend selection fields and snapshot/stats methods.
- Modify `native/jsbradge_runtime/core/jsbradge_runtime.cpp`
  - Route `dispatch_api_call()` to native C++ by default.
  - Retain GD dispatcher behind explicit option `dispatcherBackend="gd-reference"`.
  - Add runtime snapshot fields: `dispatcherBackend`, `dispatcherStats`, `gdReferenceAvailable`.
- Modify `native/jsbradge_runtime/build/scons/runtime_sources.py`
  - Add the three new `.cpp` files to `CORE_SOURCES`.
- Modify `tests/native-puerts-style-host-regression.cjs`
  - Stop requiring `BridgeRuntime` as the native primary path.
  - Require native dispatcher classes and default `native-cpp`.
- Create `tests/native-godot-papi-dispatcher-regression.cjs`
  - Static source regression for class layout, supported op list, and no hidden automatic GD dispatch route.
- Create `godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd`
  - Runtime validation that initializes `JsBradgeRuntime`, dispatches PAPI calls, and asserts `dispatcherBackend=native-cpp`.
- Create `tests/run-godot-native-papi-dispatcher-validation.cjs`
  - Runs the Godot headless validation script.
- Create `tests/native-godot-papi-conformance-regression.cjs`
  - Validates the shared conformance fixture exists and names both `native-cpp` and `gd-reference`.
- Create `docs/project/native-godot-papi-dispatcher.md`
  - Documents Phase A architecture, scope, and non-goals.
- Modify `package.json`
  - Add scripts: `test:native-godot-papi-dispatcher`, `test:godot-native-papi-dispatcher`, `test:native-godot-papi-conformance`.

---

### Task 1: Static Native Dispatcher Contract

**Files:**
- Create: `tests/native-godot-papi-dispatcher-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write the failing static regression test**

Create `tests/native-godot-papi-dispatcher-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const requiredFiles = [
  "native/jsbradge_runtime/core/native_godot_object_store.h",
  "native/jsbradge_runtime/core/native_godot_object_store.cpp",
  "native/jsbradge_runtime/core/native_godot_variant_codec.h",
  "native/jsbradge_runtime/core/native_godot_variant_codec.cpp",
  "native/jsbradge_runtime/core/native_godot_papi_dispatcher.h",
  "native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp",
];

for (const relativePath of requiredFiles) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `missing native dispatcher file: ${relativePath}`);
}

const dispatcherHeader = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.h");
const dispatcherSource = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp");
const objectStoreHeader = read("native/jsbradge_runtime/core/native_godot_object_store.h");
const variantCodecHeader = read("native/jsbradge_runtime/core/native_godot_variant_codec.h");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const runtimeSources = read("native/jsbradge_runtime/build/scons/runtime_sources.py");
const packageJson = JSON.parse(read("package.json"));

assert.match(dispatcherHeader, /class NativeGodotPapiDispatcher/);
assert.match(dispatcherHeader, /Dictionary dispatch_api_call\(const String &op, const Dictionary &params\)/);
assert.match(dispatcherHeader, /Dictionary get_dispatcher_stats\(\) const/);
assert.match(dispatcherHeader, /void reset_dispatcher_stats\(\)/);

assert.match(objectStoreHeader, /class NativeGodotObjectStore/);
assert.match(objectStoreHeader, /register_object/);
assert.match(objectStoreHeader, /resolve_object/);
assert.match(objectStoreHeader, /release_handle/);
assert.match(objectStoreHeader, /get_store_stats/);

assert.match(variantCodecHeader, /class NativeGodotVariantCodec/);
assert.match(variantCodecHeader, /encode_variant/);
assert.match(variantCodecHeader, /decode_variant/);

for (const operation of [
  "papi.node.get",
  "papi.node.get_child",
  "papi.node.get_parent",
  "papi.node.get_tree",
  "papi.class.create",
  "papi.object.get",
  "papi.object.set",
  "papi.object.call",
  "papi.object.is_valid",
  "papi.object.release",
  "papi.resource.load",
  "papi.scene.instantiate",
  "papi.scene.change_to_file",
  "papi.scene.reload_current",
  "papi.singleton.get",
]) {
  assert.match(dispatcherSource, new RegExp(operation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `missing native op ${operation}`);
}

assert.match(runtimeHeader, /NativeGodotPapiDispatcher/);
assert.match(runtimeSource, /dispatcher_backend\s*=\s*"native-cpp"/);
assert.match(runtimeSource, /native_papi_dispatcher\.dispatch_api_call\(op, params\)/);
assert.match(runtimeSource, /dispatcherBackend/);
assert.match(runtimeSource, /dispatcherStats/);
assert.doesNotMatch(runtimeSource, /BridgeRuntime\.dispatch is required for native JS PAPI calls/);

for (const source of [
  "core/native_godot_object_store.cpp",
  "core/native_godot_variant_codec.cpp",
  "core/native_godot_papi_dispatcher.cpp",
]) {
  assert.match(runtimeSources, new RegExp(source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `runtime_sources.py must include ${source}`);
}

assert.equal(
  packageJson.scripts["test:native-godot-papi-dispatcher"],
  "node tests/native-godot-papi-dispatcher-regression.cjs",
);

console.log("Native Godot PAPI dispatcher static regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
```

- [ ] **Step 2: Add the package script**

Modify `package.json` scripts:

```json
"test:native-godot-papi-dispatcher": "node tests/native-godot-papi-dispatcher-regression.cjs"
```

- [ ] **Step 3: Run the test to verify it fails**

Run:

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

Expected: FAIL with `missing native dispatcher file`.

- [ ] **Step 4: Commit the failing test**

```powershell
git add package.json tests/native-godot-papi-dispatcher-regression.cjs
git commit -m "test: require native godot papi dispatcher"
```

---

### Task 2: Native Object Store

**Files:**
- Create: `native/jsbradge_runtime/core/native_godot_object_store.h`
- Create: `native/jsbradge_runtime/core/native_godot_object_store.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`

- [ ] **Step 1: Implement the object store header**

Create `native/jsbradge_runtime/core/native_godot_object_store.h`:

```cpp
#pragma once

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector.hpp>

namespace godot {

class NativeGodotObjectStore {
public:
  Dictionary register_object(const String &preferred_handle, Object *object, const String &type_hint = String(), bool owned_by_store = false);
  Dictionary register_variant(const String &preferred_handle, const Variant &value, const String &type_hint = String());
  Object *resolve_object(const String &handle) const;
  Variant resolve_variant(const String &handle) const;
  bool has_handle(const String &handle) const;
  bool is_valid(const String &handle) const;
  bool release_handle(const String &handle);
  Dictionary make_object_ref(const String &handle, Object *object, const String &type_hint = String()) const;
  Dictionary make_variant_ref(const String &handle, const Variant &value, const String &type_hint = String()) const;
  Dictionary get_store_stats() const;
  void clear();

private:
  struct Entry {
    ObjectID object_id;
    Variant retained_value;
    String kind;
    String type_hint;
    bool owned_by_store = false;
  };

  mutable uint64_t next_handle_id = 1;
  HashMap<String, Entry> entries;

  String allocate_handle(const String &preferred_handle);
  String infer_object_type(Object *object, const String &type_hint) const;
  String infer_variant_type(const Variant &value, const String &type_hint) const;
};

} // namespace godot
```

- [ ] **Step 2: Implement the object store source**

Create `native/jsbradge_runtime/core/native_godot_object_store.cpp`:

```cpp
#include "native_godot_object_store.h"

#include <godot_cpp/core/object.hpp>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

namespace godot {

Dictionary NativeGodotObjectStore::register_object(const String &preferred_handle, Object *object, const String &type_hint, bool owned_by_store) {
  if (object == nullptr) {
    Dictionary error;
    error["ok"] = false;
    error["errorCode"] = "native_object_null";
    error["message"] = "Cannot register a null Godot object.";
    return error;
  }
  const String handle = allocate_handle(preferred_handle);
  Entry entry;
  entry.object_id = object->get_instance_id();
  entry.kind = "ObjectRef";
  entry.type_hint = infer_object_type(object, type_hint);
  entry.owned_by_store = owned_by_store;
  entries.insert(handle, entry);
  Dictionary result = make_object_ref(handle, object, entry.type_hint);
  result["ok"] = true;
  return result;
}

Dictionary NativeGodotObjectStore::register_variant(const String &preferred_handle, const Variant &value, const String &type_hint) {
  const String handle = allocate_handle(preferred_handle);
  Entry entry;
  entry.retained_value = value;
  entry.kind = "VariantRef";
  entry.type_hint = infer_variant_type(value, type_hint);
  entries.insert(handle, entry);
  Dictionary result = make_variant_ref(handle, value, entry.type_hint);
  result["ok"] = true;
  return result;
}

Object *NativeGodotObjectStore::resolve_object(const String &handle) const {
  if (!entries.has(handle)) {
    return nullptr;
  }
  const Entry &entry = entries[handle];
  if (entry.kind != "ObjectRef") {
    return nullptr;
  }
  return ObjectDB::get_instance(entry.object_id);
}

Variant NativeGodotObjectStore::resolve_variant(const String &handle) const {
  if (!entries.has(handle)) {
    return Variant();
  }
  return entries[handle].retained_value;
}

bool NativeGodotObjectStore::has_handle(const String &handle) const {
  return entries.has(handle);
}

bool NativeGodotObjectStore::is_valid(const String &handle) const {
  if (!entries.has(handle)) {
    return false;
  }
  const Entry &entry = entries[handle];
  if (entry.kind == "ObjectRef") {
    return ObjectDB::get_instance(entry.object_id) != nullptr;
  }
  return true;
}

bool NativeGodotObjectStore::release_handle(const String &handle) {
  if (!entries.has(handle)) {
    return false;
  }
  Entry entry = entries[handle];
  if (entry.owned_by_store && entry.kind == "ObjectRef") {
    Object *object = ObjectDB::get_instance(entry.object_id);
    if (object != nullptr) {
      object->free();
    }
  }
  entries.erase(handle);
  return true;
}

Dictionary NativeGodotObjectStore::make_object_ref(const String &handle, Object *object, const String &type_hint) const {
  Dictionary result;
  result["__godotType"] = "ObjectRef";
  result["handle"] = handle;
  result["type"] = infer_object_type(object, type_hint);
  result["valid"] = object != nullptr;
  return result;
}

Dictionary NativeGodotObjectStore::make_variant_ref(const String &handle, const Variant &value, const String &type_hint) const {
  Dictionary result;
  result["__godotType"] = "VariantRef";
  result["handle"] = handle;
  result["type"] = infer_variant_type(value, type_hint);
  result["valid"] = true;
  return result;
}

Dictionary NativeGodotObjectStore::get_store_stats() const {
  Dictionary stats;
  stats["activeHandleCount"] = int64_t(entries.size());
  return stats;
}

void NativeGodotObjectStore::clear() {
  Vector<String> handles;
  for (const KeyValue<String, Entry> &entry : entries) {
    handles.push_back(entry.key);
  }
  for (int64_t index = 0; index < handles.size(); index += 1) {
    release_handle(handles[index]);
  }
}

String NativeGodotObjectStore::allocate_handle(const String &preferred_handle) {
  if (!preferred_handle.is_empty() && !entries.has(preferred_handle)) {
    return preferred_handle;
  }
  while (true) {
    const String handle = "native_" + String::num_uint64(next_handle_id++);
    if (!entries.has(handle)) {
      return handle;
    }
  }
}

String NativeGodotObjectStore::infer_object_type(Object *object, const String &type_hint) const {
  if (!type_hint.is_empty()) {
    return type_hint;
  }
  if (object == nullptr) {
    return "Object";
  }
  return object->get_class();
}

String NativeGodotObjectStore::infer_variant_type(const Variant &value, const String &type_hint) const {
  if (!type_hint.is_empty()) {
    return type_hint;
  }
  return Variant::get_type_name(value.get_type());
}

} // namespace godot
```

- [ ] **Step 3: Add the object store source to SCons source list**

Modify `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/unsupported_native_runtime_backend.cpp",
    "core/native_godot_object_store.cpp",
]
```

- [ ] **Step 4: Run static test and note remaining expected failures**

Run:

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

Expected: FAIL for missing variant codec and dispatcher files.

- [ ] **Step 5: Commit object store**

```powershell
git add native/jsbradge_runtime/core/native_godot_object_store.* native/jsbradge_runtime/build/scons/runtime_sources.py
git commit -m "feat: add native godot object store"
```

---

### Task 3: Native Variant Codec

**Files:**
- Create: `native/jsbradge_runtime/core/native_godot_variant_codec.h`
- Create: `native/jsbradge_runtime/core/native_godot_variant_codec.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`

- [ ] **Step 1: Implement the codec header**

Create `native/jsbradge_runtime/core/native_godot_variant_codec.h`:

```cpp
#pragma once

#include "native_godot_object_store.h"

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

class NativeGodotVariantCodec {
public:
  explicit NativeGodotVariantCodec(NativeGodotObjectStore *object_store);

  Variant encode_variant(const Variant &value);
  Variant decode_variant(const Variant &value);
  Dictionary make_error(const String &code, const String &message) const;

private:
  NativeGodotObjectStore *store = nullptr;

  Dictionary encode_dictionary_variant(const Dictionary &input);
  Array encode_array_variant(const Array &input);
  Variant decode_dictionary_variant(const Dictionary &input);
  Array decode_array_variant(const Array &input);
};

} // namespace godot
```

- [ ] **Step 2: Implement the codec source**

Create `native/jsbradge_runtime/core/native_godot_variant_codec.cpp`:

```cpp
#include "native_godot_variant_codec.h"

#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/signal.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

namespace godot {

NativeGodotVariantCodec::NativeGodotVariantCodec(NativeGodotObjectStore *object_store) : store(object_store) {}

Variant NativeGodotVariantCodec::encode_variant(const Variant &value) {
  switch (value.get_type()) {
    case Variant::DICTIONARY:
      return encode_dictionary_variant(Dictionary(value));
    case Variant::ARRAY:
      return encode_array_variant(Array(value));
    case Variant::OBJECT: {
      Object *object = value;
      if (store == nullptr || object == nullptr) {
        return Variant();
      }
      return store->register_object(String(), object);
    }
    case Variant::VECTOR2: {
      Vector2 v = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector2";
      encoded["x"] = v.x;
      encoded["y"] = v.y;
      return encoded;
    }
    case Variant::VECTOR3: {
      Vector3 v = value;
      Dictionary encoded;
      encoded["__godotType"] = "Vector3";
      encoded["x"] = v.x;
      encoded["y"] = v.y;
      encoded["z"] = v.z;
      return encoded;
    }
    case Variant::COLOR: {
      Color c = value;
      Dictionary encoded;
      encoded["__godotType"] = "Color";
      encoded["r"] = c.r;
      encoded["g"] = c.g;
      encoded["b"] = c.b;
      encoded["a"] = c.a;
      return encoded;
    }
    default:
      return value;
  }
}

Variant NativeGodotVariantCodec::decode_variant(const Variant &value) {
  if (value.get_type() == Variant::DICTIONARY) {
    return decode_dictionary_variant(Dictionary(value));
  }
  if (value.get_type() == Variant::ARRAY) {
    return decode_array_variant(Array(value));
  }
  return value;
}

Dictionary NativeGodotVariantCodec::make_error(const String &code, const String &message) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["message"] = message;
  return error;
}

Dictionary NativeGodotVariantCodec::encode_dictionary_variant(const Dictionary &input) {
  Dictionary output;
  Array keys = input.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    Variant key = keys[index];
    output[key] = encode_variant(input[key]);
  }
  return output;
}

Array NativeGodotVariantCodec::encode_array_variant(const Array &input) {
  Array output;
  for (int64_t index = 0; index < input.size(); index += 1) {
    output.push_back(encode_variant(input[index]));
  }
  return output;
}

Variant NativeGodotVariantCodec::decode_dictionary_variant(const Dictionary &input) {
  if (input.has("__godotType")) {
    const String type = String(input["__godotType"]);
    if (type == "ObjectRef") {
      if (store == nullptr) {
        return Variant();
      }
      return store->resolve_object(String(input.get("handle", "")));
    }
    if (type == "Vector2") {
      return Vector2(float(input.get("x", 0.0)), float(input.get("y", 0.0)));
    }
    if (type == "Vector3") {
      return Vector3(float(input.get("x", 0.0)), float(input.get("y", 0.0)), float(input.get("z", 0.0)));
    }
    if (type == "Color") {
      return Color(float(input.get("r", 0.0)), float(input.get("g", 0.0)), float(input.get("b", 0.0)), float(input.get("a", 1.0)));
    }
  }
  Dictionary output;
  Array keys = input.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    Variant key = keys[index];
    output[key] = decode_variant(input[key]);
  }
  return output;
}

Array NativeGodotVariantCodec::decode_array_variant(const Array &input) {
  Array output;
  for (int64_t index = 0; index < input.size(); index += 1) {
    output.push_back(decode_variant(input[index]));
  }
  return output;
}

} // namespace godot
```

- [ ] **Step 3: Add codec source to SCons**

Modify `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/unsupported_native_runtime_backend.cpp",
    "core/native_godot_object_store.cpp",
    "core/native_godot_variant_codec.cpp",
]
```

- [ ] **Step 4: Run static test and note remaining expected failures**

Run:

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

Expected: FAIL for missing `NativeGodotPapiDispatcher`.

- [ ] **Step 5: Commit codec**

```powershell
git add native/jsbradge_runtime/core/native_godot_variant_codec.* native/jsbradge_runtime/build/scons/runtime_sources.py
git commit -m "feat: add native godot variant codec"
```

---

### Task 4: Native PAPI Dispatcher Core Ops

**Files:**
- Create: `native/jsbradge_runtime/core/native_godot_papi_dispatcher.h`
- Create: `native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`

- [ ] **Step 1: Implement dispatcher header**

Create `native/jsbradge_runtime/core/native_godot_papi_dispatcher.h`:

```cpp
#pragma once

#include "native_godot_object_store.h"
#include "native_godot_variant_codec.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/scene_tree.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class NativeGodotPapiDispatcher {
public:
  NativeGodotPapiDispatcher();

  void set_owner(Node *owner);
  Dictionary dispatch_api_call(const String &op, const Dictionary &params);
  Dictionary get_dispatcher_stats() const;
  void reset_dispatcher_stats();
  void clear();

private:
  Node *owner = nullptr;
  NativeGodotObjectStore object_store;
  NativeGodotVariantCodec variant_codec;
  uint64_t dispatch_count = 0;
  uint64_t failed_dispatch_count = 0;
  uint64_t total_dispatch_usec = 0;
  uint64_t max_dispatch_usec = 0;

  Dictionary ok(const String &op, const Variant &value = Variant());
  Dictionary fail(const String &op, const String &code, const String &message, const Dictionary &context = Dictionary());
  Dictionary dispatch_node_get(const Dictionary &params);
  Dictionary dispatch_node_get_child(const Dictionary &params);
  Dictionary dispatch_node_get_parent(const Dictionary &params);
  Dictionary dispatch_node_get_tree(const Dictionary &params);
  Dictionary dispatch_class_create(const Dictionary &params);
  Dictionary dispatch_object_get(const Dictionary &params);
  Dictionary dispatch_object_set(const Dictionary &params);
  Dictionary dispatch_object_call(const Dictionary &params);
  Dictionary dispatch_object_is_valid(const Dictionary &params);
  Dictionary dispatch_object_release(const Dictionary &params);
  Dictionary dispatch_resource_load(const Dictionary &params);
  Dictionary dispatch_scene_instantiate(const Dictionary &params);
  Dictionary dispatch_scene_change_to_file(const Dictionary &params);
  Dictionary dispatch_scene_reload_current(const Dictionary &params);
  Dictionary dispatch_singleton_get(const Dictionary &params);
  Object *resolve_object_param(const Dictionary &params, const String &key) const;
};

} // namespace godot
```

- [ ] **Step 2: Implement dispatcher source**

Create `native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp` with these required sections:

```cpp
#include "native_godot_papi_dispatcher.h"

#include <godot_cpp/classes/class_db_singleton.hpp>
#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/time.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

namespace godot {

NativeGodotPapiDispatcher::NativeGodotPapiDispatcher() : variant_codec(&object_store) {}

void NativeGodotPapiDispatcher::set_owner(Node *owner_node) {
  owner = owner_node;
}

Dictionary NativeGodotPapiDispatcher::dispatch_api_call(const String &op, const Dictionary &params) {
  const uint64_t started = Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_usec() : 0;
  dispatch_count += 1;
  Dictionary result;
  if (op == "papi.node.get") {
    result = dispatch_node_get(params);
  } else if (op == "papi.node.get_child") {
    result = dispatch_node_get_child(params);
  } else if (op == "papi.node.get_parent") {
    result = dispatch_node_get_parent(params);
  } else if (op == "papi.node.get_tree") {
    result = dispatch_node_get_tree(params);
  } else if (op == "papi.class.create") {
    result = dispatch_class_create(params);
  } else if (op == "papi.object.get") {
    result = dispatch_object_get(params);
  } else if (op == "papi.object.set") {
    result = dispatch_object_set(params);
  } else if (op == "papi.object.call") {
    result = dispatch_object_call(params);
  } else if (op == "papi.object.is_valid") {
    result = dispatch_object_is_valid(params);
  } else if (op == "papi.object.release") {
    result = dispatch_object_release(params);
  } else if (op == "papi.resource.load") {
    result = dispatch_resource_load(params);
  } else if (op == "papi.scene.instantiate") {
    result = dispatch_scene_instantiate(params);
  } else if (op == "papi.scene.change_to_file") {
    result = dispatch_scene_change_to_file(params);
  } else if (op == "papi.scene.reload_current") {
    result = dispatch_scene_reload_current(params);
  } else if (op == "papi.singleton.get") {
    result = dispatch_singleton_get(params);
  } else {
    result = fail(op, "native_papi_unknown_op", "Unsupported native PAPI operation.");
  }
  if (!bool(Variant(result.get("ok", false)))) {
    failed_dispatch_count += 1;
  }
  if (started != 0 && Time::get_singleton() != nullptr) {
    const uint64_t elapsed = Time::get_singleton()->get_ticks_usec() - started;
    total_dispatch_usec += elapsed;
    if (elapsed > max_dispatch_usec) {
      max_dispatch_usec = elapsed;
    }
  }
  return result;
}

Dictionary NativeGodotPapiDispatcher::get_dispatcher_stats() const {
  Dictionary stats;
  stats["dispatcherBackend"] = "native-cpp";
  stats["dispatchCount"] = int64_t(dispatch_count);
  stats["failedDispatchCount"] = int64_t(failed_dispatch_count);
  stats["avgDispatchUsec"] = dispatch_count == 0 ? 0.0 : double(total_dispatch_usec) / double(dispatch_count);
  stats["maxDispatchUsec"] = int64_t(max_dispatch_usec);
  stats["objectStore"] = object_store.get_store_stats();
  return stats;
}

void NativeGodotPapiDispatcher::reset_dispatcher_stats() {
  dispatch_count = 0;
  failed_dispatch_count = 0;
  total_dispatch_usec = 0;
  max_dispatch_usec = 0;
}

void NativeGodotPapiDispatcher::clear() {
  object_store.clear();
  reset_dispatcher_stats();
}

Dictionary NativeGodotPapiDispatcher::ok(const String &op, const Variant &value) {
  Dictionary result;
  result["ok"] = true;
  result["op"] = op;
  if (value.get_type() != Variant::NIL) {
    result["value"] = value;
  }
  return result;
}

Dictionary NativeGodotPapiDispatcher::fail(const String &op, const String &code, const String &message, const Dictionary &context) {
  Dictionary result;
  result["ok"] = false;
  result["op"] = op;
  result["errorCode"] = code;
  result["message"] = message;
  result["context"] = context;
  return result;
}

Object *NativeGodotPapiDispatcher::resolve_object_param(const Dictionary &params, const String &key) const {
  Variant input = params.get(key, Variant());
  if (input.get_type() == Variant::STRING) {
    return object_store.resolve_object(String(input));
  }
  Variant decoded = const_cast<NativeGodotVariantCodec *>(&variant_codec)->decode_variant(input);
  if (decoded.get_type() != Variant::OBJECT) {
    return nullptr;
  }
  Object *object = decoded;
  return object;
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get(const Dictionary &params) {
  if (owner == nullptr) {
    return fail("papi.node.get", "native_papi_owner_missing", "JsBradgeRuntime owner node is not available.");
  }
  const String path = String(params.get("path", ""));
  Node *node = owner->get_node_or_null(NodePath(path));
  if (node == nullptr) {
    Dictionary context;
    context["path"] = path;
    return fail("papi.node.get", "native_papi_node_not_found", "Node path was not found.", context);
  }
  return ok("papi.node.get", object_store.register_object(String(params.get("handle", "")), node, "Node"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get_child(const Dictionary &params) {
  Node *node = Object::cast_to<Node>(resolve_object_param(params, "target"));
  const int64_t index = int64_t(params.get("index", 0));
  if (node == nullptr || index < 0 || index >= node->get_child_count()) {
    return fail("papi.node.get_child", "native_papi_child_not_found", "Child node index is outside the target node range.");
  }
  return ok("papi.node.get_child", object_store.register_object(String(), node->get_child(int(index)), "Node"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get_parent(const Dictionary &params) {
  Node *node = Object::cast_to<Node>(resolve_object_param(params, "target"));
  if (node == nullptr || node->get_parent() == nullptr) {
    return fail("papi.node.get_parent", "native_papi_parent_missing", "Target node does not have a parent.");
  }
  return ok("papi.node.get_parent", object_store.register_object(String(), node->get_parent(), "Node"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get_tree(const Dictionary &params) {
  Node *node = Object::cast_to<Node>(resolve_object_param(params, "target"));
  if (node == nullptr || node->get_tree() == nullptr) {
    return fail("papi.node.get_tree", "native_papi_tree_missing", "Target node is not inside a SceneTree.");
  }
  return ok("papi.node.get_tree", object_store.register_object(String(), node->get_tree(), "SceneTree"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_class_create(const Dictionary &params) {
  const String class_name = String(params.get("className", ""));
  if (!ClassDB::class_exists(class_name)) {
    Dictionary context;
    context["className"] = class_name;
    return fail("papi.class.create", "native_papi_class_missing", "Godot class does not exist.", context);
  }
  Object *object = ClassDB::instantiate(class_name);
  if (object == nullptr) {
    Dictionary context;
    context["className"] = class_name;
    return fail("papi.class.create", "native_papi_class_create_failed", "Godot class could not be instantiated.", context);
  }
  return ok("papi.class.create", object_store.register_object(String(params.get("handle", "")), object, class_name, true));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_get(const Dictionary &params) {
  Object *object = resolve_object_param(params, "target");
  if (object == nullptr) {
    return fail("papi.object.get", "native_papi_object_invalid", "Target object is not valid.");
  }
  const StringName property = StringName(String(params.get("property", "")));
  return ok("papi.object.get", variant_codec.encode_variant(object->get(property)));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_set(const Dictionary &params) {
  Object *object = resolve_object_param(params, "target");
  if (object == nullptr) {
    return fail("papi.object.set", "native_papi_object_invalid", "Target object is not valid.");
  }
  const StringName property = StringName(String(params.get("property", "")));
  object->set(property, variant_codec.decode_variant(params.get("value", Variant())));
  return ok("papi.object.set", true);
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_call(const Dictionary &params) {
  Object *object = resolve_object_param(params, "target");
  if (object == nullptr) {
    return fail("papi.object.call", "native_papi_object_invalid", "Target object is not valid.");
  }
  Array decoded_args;
  Array args = Array(params.get("args", Array()));
  for (int64_t index = 0; index < args.size(); index += 1) {
    decoded_args.push_back(variant_codec.decode_variant(args[index]));
  }
  Variant call_result = object->callv(StringName(String(params.get("method", ""))), decoded_args);
  return ok("papi.object.call", variant_codec.encode_variant(call_result));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_is_valid(const Dictionary &params) {
  const String handle = String(params.get("handle", ""));
  return ok("papi.object.is_valid", object_store.is_valid(handle));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_release(const Dictionary &params) {
  const String handle = String(params.get("handle", ""));
  return ok("papi.object.release", object_store.release_handle(handle));
}

Dictionary NativeGodotPapiDispatcher::dispatch_resource_load(const Dictionary &params) {
  const String path = String(params.get("path", ""));
  const String type_hint = String(params.get("typeHint", ""));
  Ref<Resource> resource = ResourceLoader::get_singleton()->load(path, type_hint);
  if (resource.is_null()) {
    Dictionary context;
    context["path"] = path;
    context["typeHint"] = type_hint;
    return fail("papi.resource.load", "native_papi_resource_load_failed", "ResourceLoader failed to load the resource.", context);
  }
  return ok("papi.resource.load", object_store.register_variant(String(params.get("handle", "")), resource, type_hint));
}

Dictionary NativeGodotPapiDispatcher::dispatch_scene_instantiate(const Dictionary &params) {
  Variant resource_value = variant_codec.decode_variant(params.get("resource", Variant()));
  Ref<PackedScene> packed_scene = resource_value;
  if (packed_scene.is_null()) {
    return fail("papi.scene.instantiate", "native_papi_scene_invalid", "Resource is not a PackedScene.");
  }
  Node *instance = packed_scene->instantiate();
  if (instance == nullptr) {
    return fail("papi.scene.instantiate", "native_papi_scene_instantiate_failed", "PackedScene.instantiate returned null.");
  }
  return ok("papi.scene.instantiate", object_store.register_object(String(params.get("handle", "")), instance, "Node", true));
}

Dictionary NativeGodotPapiDispatcher::dispatch_scene_change_to_file(const Dictionary &params) {
  if (owner == nullptr || owner->get_tree() == nullptr) {
    return fail("papi.scene.change_to_file", "native_papi_tree_missing", "SceneTree is not available.");
  }
  const String path = String(params.get("path", ""));
  const Error error = owner->get_tree()->change_scene_to_file(path);
  if (error != OK) {
    Dictionary context;
    context["path"] = path;
    context["error"] = int64_t(error);
    return fail("papi.scene.change_to_file", "native_papi_scene_change_failed", "SceneTree.change_scene_to_file failed.", context);
  }
  return ok("papi.scene.change_to_file", true);
}

Dictionary NativeGodotPapiDispatcher::dispatch_scene_reload_current(const Dictionary &params) {
  if (owner == nullptr || owner->get_tree() == nullptr) {
    return fail("papi.scene.reload_current", "native_papi_tree_missing", "SceneTree is not available.");
  }
  const Error error = owner->get_tree()->reload_current_scene();
  if (error != OK) {
    Dictionary context;
    context["error"] = int64_t(error);
    return fail("papi.scene.reload_current", "native_papi_scene_reload_failed", "SceneTree.reload_current_scene failed.", context);
  }
  return ok("papi.scene.reload_current", true);
}

Dictionary NativeGodotPapiDispatcher::dispatch_singleton_get(const Dictionary &params) {
  const String singleton_name = String(params.get("singletonName", ""));
  Engine *engine = Engine::get_singleton();
  if (engine == nullptr || !engine->has_singleton(singleton_name)) {
    Dictionary context;
    context["singletonName"] = singleton_name;
    return fail("papi.singleton.get", "native_papi_singleton_missing", "Engine singleton is not registered.", context);
  }
  return ok("papi.singleton.get", object_store.register_object(String(params.get("handle", "")), engine->get_singleton(singleton_name), singleton_name));
}

} // namespace godot
```

- [ ] **Step 3: Add dispatcher source to SCons**

Modify `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/unsupported_native_runtime_backend.cpp",
    "core/native_godot_object_store.cpp",
    "core/native_godot_variant_codec.cpp",
    "core/native_godot_papi_dispatcher.cpp",
]
```

- [ ] **Step 4: Run static test and fix compile-level omissions in source text**

Run:

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

Expected: still FAIL because `JsBradgeRuntime` is not wired yet, but all new files exist and operation tokens are found.

- [ ] **Step 5: Commit dispatcher files**

```powershell
git add native/jsbradge_runtime/core/native_godot_papi_dispatcher.* native/jsbradge_runtime/build/scons/runtime_sources.py
git commit -m "feat: add native godot papi dispatcher"
```

---

### Task 5: Wire JsBradgeRuntime to Native Dispatcher

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.cpp`
- Modify: `tests/native-puerts-style-host-regression.cjs`

- [ ] **Step 1: Update runtime header**

Modify `native/jsbradge_runtime/core/jsbradge_runtime.h`:

```cpp
#include "native_godot_papi_dispatcher.h"
```

Add private fields:

```cpp
String dispatcher_backend = "native-cpp";
NativeGodotPapiDispatcher native_papi_dispatcher;
```

Keep `Node *resolve_bridge_runtime() const;` only for explicit `gd-reference` mode.

- [ ] **Step 2: Initialize dispatcher owner and backend option**

In `JsBradgeRuntime::initialize_runtime(const Dictionary &options)`, set:

```cpp
dispatcher_backend = String(options.get("dispatcherBackend", "native-cpp"));
if (dispatcher_backend != "native-cpp" && dispatcher_backend != "gd-reference") {
  dispatcher_backend = "native-cpp";
}
native_papi_dispatcher.set_owner(this);
```

- [ ] **Step 3: Route dispatch_api_call to native-cpp by default**

Replace current `dispatch_api_call()` body with:

```cpp
Dictionary JsBradgeRuntime::dispatch_api_call(const String &op, const Dictionary &params) {
  if (dispatcher_backend == "gd-reference") {
    Dictionary payload;
    payload["op"] = op;
    payload["params"] = params.duplicate(true);

    Dictionary command;
    command["type"] = "api_call";
    command["payload"] = payload;

    Node *bridge = resolve_bridge_runtime();
    if (bridge == nullptr || !bridge->has_method("dispatch")) {
      Dictionary error;
      error["ok"] = false;
      error["errorCode"] = "bridge_runtime_missing";
      error["message"] = "BridgeRuntime.dispatch is unavailable for gd-reference dispatcher mode.";
      error["op"] = op;
      return error;
    }

    Variant result = bridge->call("dispatch", command);
    if (result.get_type() == Variant::DICTIONARY) {
      return Dictionary(result);
    }

    Dictionary error;
    error["ok"] = false;
    error["errorCode"] = "bridge_runtime_invalid_response";
    error["message"] = "BridgeRuntime.dispatch must return a Dictionary.";
    error["op"] = op;
    return error;
  }

  return native_papi_dispatcher.dispatch_api_call(op, params);
}
```

- [ ] **Step 4: Add snapshot fields**

In `get_runtime_snapshot()`, `debug_snapshot()`, and `get_runtime_health()`, add:

```cpp
snapshot["dispatcherBackend"] = dispatcher_backend;
snapshot["dispatcherStats"] = native_papi_dispatcher.get_dispatcher_stats();
snapshot["gdReferenceAvailable"] = resolve_bridge_runtime() != nullptr;
```

Use the existing local variable name in each method (`snapshot`, `debug`, or `health`) rather than introducing inconsistent names.

- [ ] **Step 5: Update native host regression**

Modify `tests/native-puerts-style-host-regression.cjs`:

Replace:

```js
assert.match(runtimeSource, /get_node_or_null\(NodePath\("BridgeRuntime"\)\)/);
```

With:

```js
assert.match(runtimeSource, /dispatcher_backend\s*=\s*"native-cpp"/);
assert.match(runtimeSource, /native_papi_dispatcher\.dispatch_api_call\(op, params\)/);
assert.match(runtimeSource, /BridgeRuntime\.dispatch is unavailable for gd-reference dispatcher mode/);
```

- [ ] **Step 6: Run static tests**

Run:

```powershell
npm.cmd run test:native-godot-papi-dispatcher
node tests/native-puerts-style-host-regression.cjs
```

Expected: both PASS.

- [ ] **Step 7: Commit runtime wiring**

```powershell
git add native/jsbradge_runtime/core/jsbradge_runtime.* tests/native-puerts-style-host-regression.cjs
git commit -m "feat: route native papi through cxx dispatcher"
```

---

### Task 6: Headless Native Runtime Validation

**Files:**
- Create: `godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd`
- Create: `tests/run-godot-native-papi-dispatcher-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write Godot headless validation script**

Create `godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd`:

```gdscript
extends SceneTree

func _init() -> void:
	var root := get_root()
	var runtime := JsBradgeRuntime.new()
	runtime.name = "JsBradgeRuntime"
	root.add_child(runtime)
	runtime.initialize_runtime({
		"runtimePlatform": "editor",
		"requestedEngine": "quickjs-ng",
		"dispatcherBackend": "native-cpp"
	})

	var label_result: Dictionary = runtime.dispatch_api_call("papi.class.create", {
		"className": "Label",
		"handle": "native_label",
		"typeHint": "Label"
	})
	_assert_ok(label_result, "create Label")

	var set_result: Dictionary = runtime.dispatch_api_call("papi.object.set", {
		"target": "native_label",
		"property": "text",
		"value": "native dispatcher"
	})
	_assert_ok(set_result, "set Label.text")

	var get_result: Dictionary = runtime.dispatch_api_call("papi.object.get", {
		"target": "native_label",
		"property": "text"
	})
	_assert_ok(get_result, "get Label.text")
	if String(get_result.get("value", "")) != "native dispatcher":
		_fail("expected native dispatcher text")

	var valid_result: Dictionary = runtime.dispatch_api_call("papi.object.is_valid", {
		"target": "native_label"
	})
	_assert_ok(valid_result, "is_valid Label")
	if valid_result.get("value", false) != true:
		_fail("native_label should be valid")

	var release_result: Dictionary = runtime.dispatch_api_call("papi.object.release", {
		"target": "native_label"
	})
	_assert_ok(release_result, "release Label")

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	if String(snapshot.get("dispatcherBackend", "")) != "native-cpp":
		_fail("dispatcherBackend must be native-cpp")
	var stats: Dictionary = snapshot.get("dispatcherStats", {})
	if int(stats.get("dispatchCount", 0)) < 5:
		_fail("dispatcherStats.dispatchCount must include validation calls")

	print("native_godot_papi_dispatcher_validation_passed dispatcherBackend=native-cpp dispatchCount=%d" % int(stats.get("dispatchCount", 0)))
	quit(0)

func _assert_ok(result: Dictionary, label: String) -> void:
	if result.get("ok", false) != true:
		_fail("%s failed: %s" % [label, JSON.stringify(result)])

func _fail(message: String) -> void:
	push_error(message)
	print("native_godot_papi_dispatcher_validation_failed " + message)
	quit(1)
```

- [ ] **Step 2: Write Node runner**

Create `tests/run-godot-native-papi-dispatcher-validation.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const godot = process.env.GODOT_BIN || "godot";

const result = childProcess.spawnSync(
  godot,
  [
    "--headless",
    "--path",
    projectPath,
    "--script",
    "res://tests/headless_native_godot_papi_dispatcher_validation.gd",
    "--quit-after",
    "120",
  ],
  {
    cwd: root,
    encoding: "utf8",
    env: Object.assign({}, process.env),
    timeout: 120000,
  },
);

const output = `${result.stdout || ""}\n${result.stderr || ""}`;
process.stdout.write(output);
assert.equal(result.status, 0, output);
assert.match(output, /native_godot_papi_dispatcher_validation_passed/);
assert.match(output, /dispatcherBackend=native-cpp/);
```

- [ ] **Step 3: Add package script**

Modify `package.json`:

```json
"test:godot-native-papi-dispatcher": "node tests/run-godot-native-papi-dispatcher-validation.cjs"
```

- [ ] **Step 4: Run validation**

Run:

```powershell
npm.cmd run test:godot-native-papi-dispatcher
```

Expected: PASS and output includes `native_godot_papi_dispatcher_validation_passed dispatcherBackend=native-cpp`.

- [ ] **Step 5: Commit validation**

```powershell
git add package.json godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd tests/run-godot-native-papi-dispatcher-validation.cjs
git commit -m "test: validate native godot papi dispatcher"
```

---

### Task 7: Conformance Fixture and GD Reference Mode

**Files:**
- Create: `tests/native-godot-papi-conformance-regression.cjs`
- Create: `docs/project/native-godot-papi-conformance.md`
- Modify: `package.json`

- [ ] **Step 1: Write conformance documentation**

Create `docs/project/native-godot-papi-conformance.md`:

```markdown
# Native Godot PAPI Conformance

本门禁用于确保 `native-cpp` dispatcher 与 `gd-reference` dispatcher 对同一批 `papi.*` 语义保持一致。

## Dispatcher

- `native-cpp`：原生/编辑器商业主路径。
- `gd-reference`：GDScript 对照路径，只用于兼容、诊断和 conformance。

## Case Set

- `papi.node.get`
- `papi.node.get_child`
- `papi.node.get_parent`
- `papi.node.get_tree`
- `papi.class.create`
- `papi.object.get`
- `papi.object.set`
- `papi.object.call`
- `papi.object.is_valid`
- `papi.object.release`
- `papi.resource.load`
- `papi.scene.instantiate`
- `papi.scene.change_to_file`
- `papi.scene.reload_current`
- `papi.singleton.get`

## 商业边界

`gd-reference` 不能作为原生平台默认 dispatcher。任何新增 PAPI 能力必须先进入 `native-cpp`，再按需要补到 `gd-reference`。
```

- [ ] **Step 2: Write conformance regression**

Create `tests/native-godot-papi-conformance-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const doc = read("docs/project/native-godot-papi-conformance.md");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const validationScript = read("godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd");
const packageJson = JSON.parse(read("package.json"));

for (const dispatcher of ["native-cpp", "gd-reference"]) {
  assert.match(doc, new RegExp(dispatcher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(runtimeSource, new RegExp(dispatcher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

for (const operation of [
  "papi.node.get",
  "papi.node.get_child",
  "papi.node.get_parent",
  "papi.node.get_tree",
  "papi.class.create",
  "papi.object.get",
  "papi.object.set",
  "papi.object.call",
  "papi.object.is_valid",
  "papi.object.release",
  "papi.resource.load",
  "papi.scene.instantiate",
  "papi.scene.change_to_file",
  "papi.scene.reload_current",
  "papi.singleton.get",
]) {
  assert.match(doc, new RegExp(operation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `doc missing ${operation}`);
}

assert.match(validationScript, /dispatcherBackend/);
assert.match(validationScript, /native-cpp/);
assert.doesNotMatch(runtimeSource, /dispatcher_backend\s*=\s*"gd-reference"/);
assert.equal(
  packageJson.scripts["test:native-godot-papi-conformance"],
  "node tests/native-godot-papi-conformance-regression.cjs",
);

console.log("Native Godot PAPI conformance regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
```

- [ ] **Step 3: Add package script**

Modify `package.json`:

```json
"test:native-godot-papi-conformance": "node tests/native-godot-papi-conformance-regression.cjs"
```

- [ ] **Step 4: Run conformance regression**

Run:

```powershell
npm.cmd run test:native-godot-papi-conformance
```

Expected: PASS.

- [ ] **Step 5: Commit conformance docs/test**

```powershell
git add package.json docs/project/native-godot-papi-conformance.md tests/native-godot-papi-conformance-regression.cjs
git commit -m "test: document native papi conformance boundary"
```

---

### Task 8: Runtime Soak and Stability Evidence

**Files:**
- Modify: `godot-js-bridge-demo/tests/headless_native_runtime_soak_validation.gd`
- Modify: `godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd`
- Modify: `tests/native-runtime-soak-regression.cjs`
- Modify: `tests/native-runtime-stability-regression.cjs`

- [ ] **Step 1: Require dispatcher backend in soak validation**

Modify `godot-js-bridge-demo/tests/headless_native_runtime_soak_validation.gd` so its final success line includes:

```gdscript
var snapshot: Dictionary = runtime.get_runtime_snapshot()
var dispatcher_backend := String(snapshot.get("dispatcherBackend", ""))
if dispatcher_backend != "native-cpp":
	_fail("dispatcherBackend must be native-cpp")
print("runtime_soak_validation_passed samples=%d dispatch=%d avgDispatchMs=%.3f peakMemory=%d dispatcherBackend=%s" % [
	samples.size(),
	dispatch_count,
	avg_dispatch_ms,
	peak_memory,
	dispatcher_backend
])
```

Use existing local variable names in that file; do not duplicate the whole script.

- [ ] **Step 2: Require dispatcher backend in stability validation**

Modify `godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd`:

```gdscript
var snapshot: Dictionary = runtime.get_runtime_snapshot()
if String(snapshot.get("dispatcherBackend", "")) != "native-cpp":
	_fail("dispatcherBackend must be native-cpp")
print("runtime_stability_validation_passed dispatcherBackend=native-cpp")
```

- [ ] **Step 3: Update Node regression tests**

In `tests/native-runtime-soak-regression.cjs`, assert the runner or docs include `dispatcherBackend=native-cpp`.

In `tests/native-runtime-stability-regression.cjs`, assert the validation script includes `dispatcherBackend`.

- [ ] **Step 4: Run soak/stability gates**

Run:

```powershell
npm.cmd run test:native-runtime-soak
npm.cmd run test:godot-native-runtime-soak
npm.cmd run test:native-runtime-stability
npm.cmd run test:godot-native-runtime-stability
```

Expected: all PASS, runtime output includes `dispatcherBackend=native-cpp`.

- [ ] **Step 5: Commit evidence changes**

```powershell
git add godot-js-bridge-demo/tests/headless_native_runtime_soak_validation.gd godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd tests/native-runtime-soak-regression.cjs tests/native-runtime-stability-regression.cjs
git commit -m "test: require native cpp dispatcher evidence"
```

---

### Task 9: Phase A Docs and Commercial Gates

**Files:**
- Create: `docs/project/native-godot-papi-dispatcher.md`
- Modify: `docs/project/current-commercial-puerts-audit-report.md`
- Modify: `docs/project/puerts-style-implementation-plan.md`
- Modify: `tests/current-commercial-puerts-audit-regression.cjs`
- Modify: `tests/project-doc-status-regression.cjs`

- [ ] **Step 1: Write Phase A architecture doc**

Create `docs/project/native-godot-papi-dispatcher.md`:

```markdown
# Native Godot PAPI Dispatcher

## 当前阶段

Phase A 已将原生/编辑器 Godot API 主路径切到 `native-cpp` dispatcher。

```text
TS / JS
  -> Native JS backend
  -> JsBradgeRuntime
  -> NativeGodotPapiDispatcher
  -> Godot Object / ClassDB / Variant / Signal
```

## 边界

- `native-cpp` 是 Windows、Android、Godot 编辑器当前商业主路径。
- `gd-reference` 只用于 conformance、诊断和兼容。
- 微信/抖音 Web 仍属于 Phase B，不能因 Phase A 完成而声明 Web/WASM dispatcher 闭合。

## 证据

- `npm run test:native-godot-papi-dispatcher`
- `npm run test:godot-native-papi-dispatcher`
- `npm run test:native-godot-papi-conformance`
- `npm run test:godot-native-runtime-soak`
- `npm run test:godot-native-runtime-stability`
```

- [ ] **Step 2: Update audit report**

In `docs/project/current-commercial-puerts-audit-report.md`, add:

```markdown
原生/编辑器 Godot API 分发当前主路径为 `native-cpp` dispatcher；`BridgeRuntime.gd` 保留为 conformance reference，不再作为原生商业主路径。微信/抖音 Web dispatcher 迁移属于 Phase B，不能因 Phase A 完成而声明 Web/WASM 高性能路径闭合。
```

- [ ] **Step 3: Update implementation plan status**

In `docs/project/puerts-style-implementation-plan.md`, add a Phase A entry under completed/current tasks:

```markdown
### P8：Native Godot PAPI Dispatcher Phase A

- [x] 原生/编辑器主路径切到 `native-cpp` dispatcher。
- [x] GD dispatcher 降级为 `gd-reference`。
- [ ] 微信/抖音 Web/WASM dispatcher 仍属于 Phase B。
```

- [ ] **Step 4: Update doc regressions**

Update `tests/current-commercial-puerts-audit-regression.cjs` to require:

```js
"native-cpp dispatcher",
"gd-reference",
"Phase B",
```

Update `tests/project-doc-status-regression.cjs` to read `docs/project/native-godot-papi-dispatcher.md` and require:

```js
/native-cpp/
/gd-reference/
/Phase B/
```

- [ ] **Step 5: Run doc gates**

Run:

```powershell
npm.cmd run test:current-commercial-puerts-audit
npm.cmd run test:project-doc-status
```

Expected: both PASS.

- [ ] **Step 6: Commit docs**

```powershell
git add docs/project/native-godot-papi-dispatcher.md docs/project/current-commercial-puerts-audit-report.md docs/project/puerts-style-implementation-plan.md tests/current-commercial-puerts-audit-regression.cjs tests/project-doc-status-regression.cjs
git commit -m "docs: record native cpp papi dispatcher phase a"
```

---

### Task 10: Phase A Full Verification and Push

**Files:**
- No new files expected.

- [ ] **Step 1: Run Phase A focused gates**

Run:

```powershell
npm.cmd run test:native-godot-papi-dispatcher
npm.cmd run test:godot-native-papi-dispatcher
npm.cmd run test:native-godot-papi-conformance
node tests/native-puerts-style-host-regression.cjs
npm.cmd run test:native-runtime-layout
npm.cmd run test:native-runtime-build-toolchain
npm.cmd run test:godot-native-runtime-soak
npm.cmd run test:godot-native-runtime-stability
```

Expected: all PASS.

- [ ] **Step 2: Run platform package smoke gates**

Run:

```powershell
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
```

Expected: both PASS. These should still use the existing Web path; do not claim Phase B from these results.

- [ ] **Step 3: Run current-state gate on clean worktree**

If there are uncommitted changes, commit them first. Then run:

```powershell
npm.cmd run test:commercial-final-current-state
```

Expected: PASS, while still not claiming iOS/macOS or Phase B Web/WASM closure unless those reports explicitly close.

- [ ] **Step 4: Check formatting and status**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: no diff check output; status clean or only ahead of remote.

- [ ] **Step 5: Push**

```powershell
git push origin HEAD:master
```

Expected: push succeeds.

---

## Phase B Planning Boundary

After Phase A is verified and pushed, write a separate implementation plan for Phase B:

- Web/GDExtension capability probe.
- Godot Web template or engine module strategy.
- WASM exported `jsbradge_papi_dispatch`.
- WeChat/Douyin manifest `dispatcherBackend=wasm-cpp`.
- Web conformance and performance gates.

Do not start Phase B implementation before Phase A has clean verification evidence.
