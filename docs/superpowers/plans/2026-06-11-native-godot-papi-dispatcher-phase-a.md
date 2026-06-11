# 鍘熺敓 Godot PAPI 鍒嗗彂鍣ㄩ樁娈?A 瀹炴柦璁″垝

> **缁欐墽琛屼唬鐞嗙殑瑕佹眰锛?* 蹇呴』浣跨敤 `superpowers:subagent-driven-development`锛堟帹鑽愶級鎴?`superpowers:executing-plans` 鎸変换鍔℃墽琛屾湰璁″垝銆傛楠や娇鐢ㄥ閫夋锛坄- [ ]`锛夎窡韪繘搴︺€?
**鐩爣锛?* 瀹屾垚闃舵 A 鍟嗕笟绾у師鐢?C++ Godot PAPI 鍒嗗彂鍣紝浣跨紪杈戝櫒銆乄indows銆丄ndroid 鍘熺敓杩愯璺緞涓嶅啀鎶?`BridgeRuntime.gd` 浣滀负 Godot API 涓诲垎鍙戣矾寰勩€?
**鏋舵瀯锛?* 淇濇寔鐜版湁 TS API 涓?`papi.*` ABI 绋冲畾銆傚湪 `native/jsbradge_runtime/core/` 涓嬫柊澧?C++ `NativeGodotPapiDispatcher`銆乣NativeGodotObjectStore`銆乣NativeGodotVariantCodec`锛涢粯璁ゅ皢 `JsBradgeRuntime::dispatch_api_call()` 鎺ュ埌鍘熺敓 C++锛孏D 鍒嗗彂鍣ㄥ彧淇濈暀涓烘樉寮忓鐓?璇婃柇妯″紡锛岀敤浜庝竴鑷存€ч獙璇併€?
**鎶€鏈爤锛?* Godot 4 GDExtension C++銆乬odot-cpp `Object`銆乣ClassDB`銆乣Variant`銆乣Dictionary`銆乣Array`銆乣Ref<Resource>`銆佺幇鏈?QuickJS-ng/V8/JSC 鍚庣銆丯ode.js 鍥炲綊娴嬭瘯銆丟odot 鏃犵晫闈㈤獙璇併€?
---

## 鏂囦欢缁撴瀯

- 鏂板缓 `native/jsbradge_runtime/core/native_godot_object_store.h`
  - 璐熻矗 PAPI 瀵?`Object/Node/Resource/Variant` 寮曠敤鐨勫彞鏌勬槧灏勩€?  - 鏆撮湶 register/resolve/release/is_valid/stat API銆?- 鏂板缓 `native/jsbradge_runtime/core/native_godot_object_store.cpp`
  - 浣跨敤 Godot `ObjectID`銆乣ObjectDB` 涓庢寔鏈夌殑 `Ref<Resource>` 瀹炵幇鍙ユ焺鐢熷懡鍛ㄦ湡銆?- 鏂板缓 `native/jsbradge_runtime/core/native_godot_variant_codec.h`
  - 澹版槑鐜版湁 PAPI Variant 瀛楀吀褰㈡€佺殑 encode/decode 鍑芥暟銆?- 鏂板缓 `native/jsbradge_runtime/core/native_godot_variant_codec.cpp`
  - 瀹炵幇 Vector/Rect/Color/Quaternion/Basis/Transform/Projection/RID/Callable/Signal/Array/Dictionary/ObjectRef 缂栬В鐮併€?- 鏂板缓 `native/jsbradge_runtime/core/native_godot_papi_dispatcher.h`
  - 澹版槑 C++ 鍒嗗彂鍣ㄧ被涓庣粺璁℃暟鎹粨鏋勩€?- 鏂板缓 `native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp`
  - 瀹炵幇 `papi.node.*`銆乣papi.class.create`銆乣papi.object.*`銆乣papi.resource.load`銆乣papi.scene.*`銆乣papi.singleton.get`銆?- 淇敼 `native/jsbradge_runtime/core/jsbradge_runtime.h`
  - 鎸佹湁涓€涓?`NativeGodotPapiDispatcher`銆?  - 澧炲姞鍒嗗彂鍣ㄥ悗绔€夋嫨瀛楁涓庡揩鐓?缁熻鏂规硶銆?- 淇敼 `native/jsbradge_runtime/core/jsbradge_runtime.cpp`
  - 榛樿鎶?`dispatch_api_call()` 璺敱鍒板師鐢?C++銆?  - 浠呴€氳繃鏄惧紡閫夐」 `dispatcherBackend="gd-reference"` 淇濈暀 GD 鍒嗗彂鍣ㄣ€?  - 澧炲姞杩愯鏃跺揩鐓у瓧娈碉細`dispatcherBackend`銆乣dispatcherStats`銆乣gdReferenceAvailable`銆?- 淇敼 `native/jsbradge_runtime/build/scons/runtime_sources.py`
  - 灏嗕笁涓柊鐨?`.cpp` 鏂囦欢鍔犲叆 `CORE_SOURCES`銆?- 淇敼 `tests/native-puerts-style-host-regression.cjs`
  - 涓嶅啀瑕佹眰 `BridgeRuntime` 鏄師鐢熶富璺緞銆?  - 瑕佹眰瀛樺湪鍘熺敓鍒嗗彂鍣ㄧ被锛屽苟楠岃瘉榛樿鍚庣涓?`native-cpp`銆?- 鏂板缓 `tests/native-godot-papi-dispatcher-regression.cjs`
  - 闈欐€佸洖褰掓鏌ョ被缁撴瀯銆佹敮鎸佺殑 op 鍒楄〃锛屼互鍙婁笉瀛樺湪闅愯棌鑷姩 GD 鍒嗗彂璺緞銆?- 鏂板缓 `godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd`
  - 鍒濆鍖?`JsBradgeRuntime`锛屽垎鍙?PAPI 璋冪敤锛屽苟鏂█ `dispatcherBackend=native-cpp`銆?- 鏂板缓 `tests/run-godot-native-papi-dispatcher-validation.cjs`
  - 杩愯 Godot 鏃犵晫闈㈤獙璇佽剼鏈€?- 鏂板缓 `tests/native-godot-papi-conformance-regression.cjs`
  - 楠岃瘉鍏变韩涓€鑷存€уす鍏峰瓨鍦紝骞跺悓鏃跺０鏄?`native-cpp` 涓?`gd-reference`銆?- 鏂板缓 `docs/project/native-godot-papi-dispatcher.md`
  - 璁板綍闃舵 A 鏋舵瀯銆佽寖鍥翠笌闈炵洰鏍囥€?- 淇敼 `package.json`
  - 澧炲姞鑴氭湰锛歚test:native-godot-papi-dispatcher`銆乣test:godot-native-papi-dispatcher`銆乣test:native-godot-papi-conformance`銆?
---

### 浠诲姟 1锛氶潤鎬佸師鐢熷垎鍙戝櫒鍚堝悓

**鏂囦欢锛?*
- 鏂板缓锛歚tests/native-godot-papi-dispatcher-regression.cjs`
- 淇敼锛歚package.json`

- [ ] **姝ラ 1锛氱紪鍐欏厛澶辫触鐨勯潤鎬佸洖褰掓祴璇?*

鏂板缓 `tests/native-godot-papi-dispatcher-regression.cjs`锛?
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

- [ ] **姝ラ 2锛氬鍔?package 鑴氭湰**

淇敼 `package.json` scripts锛?
```json
"test:native-godot-papi-dispatcher": "node tests/native-godot-papi-dispatcher-regression.cjs"
```

- [ ] **姝ラ 3锛氳繍琛屾祴璇曞苟纭瀹冩寜棰勬湡澶辫触**

运行：

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

棰勬湡缁撴灉锛欶AIL锛岄敊璇寘鍚?`missing native dispatcher file`銆?
- [ ] **姝ラ 4锛氭彁浜よ繖涓厛澶辫触鐨勬祴璇?*

```powershell
git add package.json tests/native-godot-papi-dispatcher-regression.cjs
git commit -m "test: require native godot papi dispatcher"
```

---

### 浠诲姟 2锛氬師鐢熷璞″瓨鍌?
**鏂囦欢锛?*
- 鏂板缓锛歚native/jsbradge_runtime/core/native_godot_object_store.h`
- 鏂板缓锛歚native/jsbradge_runtime/core/native_godot_object_store.cpp`
- 淇敼锛歚native/jsbradge_runtime/build/scons/runtime_sources.py`

- [ ] **姝ラ 1锛氬疄鐜板璞″瓨鍌ㄥご鏂囦欢**

鏂板缓 `native/jsbradge_runtime/core/native_godot_object_store.h`锛?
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

- [ ] **姝ラ 2锛氬疄鐜板璞″瓨鍌ㄦ簮鏂囦欢**

鏂板缓 `native/jsbradge_runtime/core/native_godot_object_store.cpp`锛?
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

- [ ] **姝ラ 3锛氭妸瀵硅薄瀛樺偍婧愭枃浠跺姞鍏?SCons 婧愭枃浠跺垪琛?*

淇敼 `native/jsbradge_runtime/build/scons/runtime_sources.py`锛?
```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/unsupported_native_runtime_backend.cpp",
    "core/native_godot_object_store.cpp",
]
```

- [ ] **姝ラ 4锛氳繍琛岄潤鎬佹祴璇曞苟纭鍓╀綑澶辫触绗﹀悎棰勬湡**

运行：

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

棰勬湡缁撴灉锛欶AIL锛屽師鍥犳槸 Variant 缂栬В鐮佸櫒鍜屽垎鍙戝櫒鏂囦欢灏氭湭鍒涘缓銆?
- [ ] **姝ラ 5锛氭彁浜ゅ璞″瓨鍌?*

```powershell
git add native/jsbradge_runtime/core/native_godot_object_store.* native/jsbradge_runtime/build/scons/runtime_sources.py
git commit -m "feat: add native godot object store"
```

---

### 浠诲姟 3锛氬師鐢?Variant 缂栬В鐮佸櫒

**鏂囦欢锛?*
- 鏂板缓锛歚native/jsbradge_runtime/core/native_godot_variant_codec.h`
- 鏂板缓锛歚native/jsbradge_runtime/core/native_godot_variant_codec.cpp`
- 淇敼锛歚native/jsbradge_runtime/build/scons/runtime_sources.py`

- [ ] **姝ラ 1锛氬疄鐜扮紪瑙ｇ爜鍣ㄥご鏂囦欢**

鏂板缓 `native/jsbradge_runtime/core/native_godot_variant_codec.h`锛?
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

- [ ] **姝ラ 2锛氬疄鐜扮紪瑙ｇ爜鍣ㄦ簮鏂囦欢**

鏂板缓 `native/jsbradge_runtime/core/native_godot_variant_codec.cpp`锛?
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

- [ ] **姝ラ 3锛氭妸缂栬В鐮佸櫒婧愭枃浠跺姞鍏?SCons**

淇敼 `native/jsbradge_runtime/build/scons/runtime_sources.py`锛?
```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/unsupported_native_runtime_backend.cpp",
    "core/native_godot_object_store.cpp",
    "core/native_godot_variant_codec.cpp",
]
```

- [ ] **姝ラ 4锛氳繍琛岄潤鎬佹祴璇曞苟纭鍓╀綑澶辫触绗﹀悎棰勬湡**

运行：

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

棰勬湡缁撴灉锛欶AIL锛屽師鍥犳槸缂哄皯 `NativeGodotPapiDispatcher`銆?
- [ ] **姝ラ 5锛氭彁浜ょ紪瑙ｇ爜鍣?*

```powershell
git add native/jsbradge_runtime/core/native_godot_variant_codec.* native/jsbradge_runtime/build/scons/runtime_sources.py
git commit -m "feat: add native godot variant codec"
```

---

### 浠诲姟 4锛氬師鐢?PAPI 鍒嗗彂鍣ㄦ牳蹇冩搷浣?
**鏂囦欢锛?*
- 鏂板缓锛歚native/jsbradge_runtime/core/native_godot_papi_dispatcher.h`
- 鏂板缓锛歚native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp`
- 淇敼锛歚native/jsbradge_runtime/build/scons/runtime_sources.py`

- [ ] **姝ラ 1锛氬疄鐜板垎鍙戝櫒澶存枃浠?*

鏂板缓 `native/jsbradge_runtime/core/native_godot_papi_dispatcher.h`锛?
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

- [ ] **姝ラ 2锛氬疄鐜板垎鍙戝櫒婧愭枃浠?*

鏂板缓 `native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp`锛屽唴瀹瑰繀椤诲寘鍚互涓嬮儴鍒嗭細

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

- [ ] **姝ラ 3锛氭妸鍒嗗彂鍣ㄦ簮鏂囦欢鍔犲叆 SCons**

淇敼 `native/jsbradge_runtime/build/scons/runtime_sources.py`锛?
```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/unsupported_native_runtime_backend.cpp",
    "core/native_godot_object_store.cpp",
    "core/native_godot_variant_codec.cpp",
    "core/native_godot_papi_dispatcher.cpp",
]
```

- [ ] **姝ラ 4锛氳繍琛岄潤鎬佹祴璇曞苟淇婧愭枃鏈眰闈㈢殑缂栬瘧閬楁紡**

运行：

```powershell
npm.cmd run test:native-godot-papi-dispatcher
```

棰勬湡缁撴灉锛氫粛鐒?FAIL锛屽洜涓?`JsBradgeRuntime` 杩樻病鏈夋帴绾匡紱浣嗘墍鏈夋柊鏂囦欢宸茬粡瀛樺湪锛屽苟涓?op token 宸茶兘琚娴嬪埌銆?
- [ ] **姝ラ 5锛氭彁浜ゅ垎鍙戝櫒鏂囦欢**

```powershell
git add native/jsbradge_runtime/core/native_godot_papi_dispatcher.* native/jsbradge_runtime/build/scons/runtime_sources.py
git commit -m "feat: add native godot papi dispatcher"
```

---

### 浠诲姟 5锛氬皢 JsBradgeRuntime 鎺ュ埌鍘熺敓鍒嗗彂鍣?
**鏂囦欢锛?*
- 淇敼锛歚native/jsbradge_runtime/core/jsbradge_runtime.h`
- 淇敼锛歚native/jsbradge_runtime/core/jsbradge_runtime.cpp`
- 淇敼锛歚tests/native-puerts-style-host-regression.cjs`

- [ ] **姝ラ 1锛氭洿鏂?runtime 澶存枃浠?*

淇敼 `native/jsbradge_runtime/core/jsbradge_runtime.h`锛?
```cpp
#include "native_godot_papi_dispatcher.h"
```

澧炲姞 private 瀛楁锛?
```cpp
String dispatcher_backend = "native-cpp";
NativeGodotPapiDispatcher native_papi_dispatcher;
```

淇濈暀 `Node *resolve_bridge_runtime() const;`锛屼絾瀹冨彧鑳界敤浜庢樉寮?`gd-reference` 妯″紡銆?
- [ ] **姝ラ 2锛氬垵濮嬪寲 dispatcher owner 涓?backend 閫夐」**

鍦?`JsBradgeRuntime::initialize_runtime(const Dictionary &options)` 涓缃細

```cpp
dispatcher_backend = String(options.get("dispatcherBackend", "native-cpp"));
if (dispatcher_backend != "native-cpp" && dispatcher_backend != "gd-reference") {
  dispatcher_backend = "native-cpp";
}
native_papi_dispatcher.set_owner(this);
```

- [ ] **姝ラ 3锛氶粯璁ゅ皢 dispatch_api_call 璺敱鍒?native-cpp**

灏嗗綋鍓?`dispatch_api_call()` 鍑芥暟浣撴浛鎹负锛?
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

- [ ] **姝ラ 4锛氬鍔?snapshot 瀛楁**

鍦?`get_runtime_snapshot()`銆乣debug_snapshot()`銆乣get_runtime_health()` 涓鍔狅細

```cpp
snapshot["dispatcherBackend"] = dispatcher_backend;
snapshot["dispatcherStats"] = native_papi_dispatcher.get_dispatcher_stats();
snapshot["gdReferenceAvailable"] = resolve_bridge_runtime() != nullptr;
```

浣跨敤姣忎釜鏂规硶鐜版湁鐨勫眬閮ㄥ彉閲忓悕锛坄snapshot`銆乣debug` 鎴?`health`锛夛紝涓嶈寮曞叆涓嶄竴鑷寸殑鏂板彉閲忓悕銆?
- [ ] **姝ラ 5锛氭洿鏂?native host 鍥炲綊娴嬭瘯**

淇敼 `tests/native-puerts-style-host-regression.cjs`锛?
鏇挎崲锛?
```js
assert.match(runtimeSource, /get_node_or_null\(NodePath\("BridgeRuntime"\)\)/);
```

涓猴細

```js
assert.match(runtimeSource, /dispatcher_backend\s*=\s*"native-cpp"/);
assert.match(runtimeSource, /native_papi_dispatcher\.dispatch_api_call\(op, params\)/);
assert.match(runtimeSource, /BridgeRuntime\.dispatch is unavailable for gd-reference dispatcher mode/);
```

- [ ] **姝ラ 6锛氳繍琛岄潤鎬佹祴璇?*

运行：

```powershell
npm.cmd run test:native-godot-papi-dispatcher
node tests/native-puerts-style-host-regression.cjs
```

棰勬湡缁撴灉锛氫袱涓祴璇曢兘 PASS銆?
- [ ] **姝ラ 7锛氭彁浜?runtime 鎺ョ嚎**

```powershell
git add native/jsbradge_runtime/core/jsbradge_runtime.* tests/native-puerts-style-host-regression.cjs
git commit -m "feat: route native papi through cxx dispatcher"
```

---

### 浠诲姟 6锛氭棤鐣岄潰鍘熺敓 Runtime 楠岃瘉

**鏂囦欢锛?*
- 鏂板缓锛歚godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd`
- 鏂板缓锛歚tests/run-godot-native-papi-dispatcher-validation.cjs`
- 淇敼锛歚package.json`

- [ ] **姝ラ 1锛氱紪鍐?Godot 鏃犵晫闈㈤獙璇佽剼鏈?*

鏂板缓 `godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd`锛?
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

- [ ] **姝ラ 2锛氱紪鍐?Node runner**

鏂板缓 `tests/run-godot-native-papi-dispatcher-validation.cjs`锛?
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

- [ ] **姝ラ 3锛氬鍔?package 鑴氭湰**

淇敼 `package.json`锛?
```json
"test:godot-native-papi-dispatcher": "node tests/run-godot-native-papi-dispatcher-validation.cjs"
```

- [ ] **姝ラ 4锛氳繍琛岄獙璇?*

运行：

```powershell
npm.cmd run test:godot-native-papi-dispatcher
```

棰勬湡缁撴灉锛歅ASS锛岃緭鍑哄寘鍚?`native_godot_papi_dispatcher_validation_passed dispatcherBackend=native-cpp`銆?
- [ ] **姝ラ 5锛氭彁浜ら獙璇佽剼鏈?*

```powershell
git add package.json godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd tests/run-godot-native-papi-dispatcher-validation.cjs
git commit -m "test: validate native godot papi dispatcher"
```

---

### 浠诲姟 7锛氫竴鑷存€уす鍏蜂笌 GD 瀵圭収妯″紡

**鏂囦欢锛?*
- 鏂板缓锛歚tests/native-godot-papi-conformance-regression.cjs`
- 鏂板缓锛歚docs/project/native-godot-papi-conformance.md`
- 淇敼锛歚package.json`

- [ ] **姝ラ 1锛氱紪鍐欎竴鑷存€ф枃妗?*

鏂板缓 `docs/project/native-godot-papi-conformance.md`锛?
```markdown
# Native Godot PAPI Conformance

鏈棬绂佺敤浜庣‘淇?`native-cpp` dispatcher 涓?`gd-reference` dispatcher 瀵瑰悓涓€鎵?`papi.*` 璇箟淇濇寔涓€鑷淬€?
## Dispatcher

- `native-cpp`锛氬師鐢?缂栬緫鍣ㄥ晢涓氫富璺緞銆?- `gd-reference`锛欸DScript 瀵圭収璺緞锛屽彧鐢ㄤ簬鍏煎銆佽瘖鏂拰 conformance銆?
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

## 鍟嗕笟杈圭晫

`gd-reference` 涓嶈兘浣滀负鍘熺敓骞冲彴榛樿 dispatcher銆備换浣曟柊澧?PAPI 鑳藉姏蹇呴』鍏堣繘鍏?`native-cpp`锛屽啀鎸夐渶瑕佽ˉ鍒?`gd-reference`銆?```

- [ ] **姝ラ 2锛氱紪鍐欎竴鑷存€у洖褰掓祴璇?*

鏂板缓 `tests/native-godot-papi-conformance-regression.cjs`锛?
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

- [ ] **姝ラ 3锛氬鍔?package 鑴氭湰**

淇敼 `package.json`锛?
```json
"test:native-godot-papi-conformance": "node tests/native-godot-papi-conformance-regression.cjs"
```

- [ ] **姝ラ 4锛氳繍琛屼竴鑷存€у洖褰掓祴璇?*

运行：

```powershell
npm.cmd run test:native-godot-papi-conformance
```

棰勬湡缁撴灉锛歅ASS銆?
- [ ] **姝ラ 5锛氭彁浜や竴鑷存€ф枃妗ｄ笌娴嬭瘯**

```powershell
git add package.json docs/project/native-godot-papi-conformance.md tests/native-godot-papi-conformance-regression.cjs
git commit -m "test: document native papi conformance boundary"
```

---

### 浠诲姟 8锛歊untime 闀跨ǔ鍘嬫祴涓庣ǔ瀹氭€ц瘉鎹?
**鏂囦欢锛?*
- 淇敼锛歚godot-js-bridge-demo/tests/headless_native_runtime_soak_validation.gd`
- 淇敼锛歚godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd`
- 淇敼锛歚tests/native-runtime-soak-regression.cjs`
- 淇敼锛歚tests/native-runtime-stability-regression.cjs`

- [ ] **姝ラ 1锛氬湪闀跨ǔ鍘嬫祴楠岃瘉涓己鍒舵鏌ュ垎鍙戝櫒鍚庣**

淇敼 `godot-js-bridge-demo/tests/headless_native_runtime_soak_validation.gd`锛屼娇鏈€缁堟垚鍔熻緭鍑哄寘鍚細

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

浣跨敤璇ユ枃浠堕噷宸叉湁鐨勫眬閮ㄥ彉閲忓悕锛屼笉瑕佸鍒舵暣涓剼鏈€?
- [ ] **姝ラ 2锛氬湪绋冲畾鎬ч獙璇佷腑寮哄埗妫€鏌ュ垎鍙戝櫒鍚庣**

淇敼 `godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd`锛?
```gdscript
var snapshot: Dictionary = runtime.get_runtime_snapshot()
if String(snapshot.get("dispatcherBackend", "")) != "native-cpp":
	_fail("dispatcherBackend must be native-cpp")
print("runtime_stability_validation_passed dispatcherBackend=native-cpp")
```

- [ ] **姝ラ 3锛氭洿鏂?Node 鍥炲綊娴嬭瘯**

鍦?`tests/native-runtime-soak-regression.cjs` 涓柇瑷€ runner 鎴栨枃妗ｅ寘鍚?`dispatcherBackend=native-cpp`銆?
鍦?`tests/native-runtime-stability-regression.cjs` 涓柇瑷€楠岃瘉鑴氭湰鍖呭惈 `dispatcherBackend`銆?
- [ ] **姝ラ 4锛氳繍琛岄暱绋冲帇娴?绋冲畾鎬ч棬绂?*

运行：

```powershell
npm.cmd run test:native-runtime-soak
npm.cmd run test:godot-native-runtime-soak
npm.cmd run test:native-runtime-stability
npm.cmd run test:godot-native-runtime-stability
```

棰勬湡缁撴灉锛氬叏閮?PASS锛宺untime 杈撳嚭鍖呭惈 `dispatcherBackend=native-cpp`銆?
- [ ] **姝ラ 5锛氭彁浜よ瘉鎹彉鏇?*

```powershell
git add godot-js-bridge-demo/tests/headless_native_runtime_soak_validation.gd godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd tests/native-runtime-soak-regression.cjs tests/native-runtime-stability-regression.cjs
git commit -m "test: require native cpp dispatcher evidence"
```

---

### 浠诲姟 9锛氶樁娈?A 鏂囨。涓庡晢涓氶棬绂?
**鏂囦欢锛?*
- 鏂板缓锛歚docs/project/native-godot-papi-dispatcher.md`
- 淇敼锛歚docs/project/current-commercial-puerts-audit-report.md`
- 淇敼锛歚docs/project/puerts-style-implementation-plan.md`
- 淇敼锛歚tests/current-commercial-puerts-audit-regression.cjs`
- 淇敼锛歚tests/project-doc-status-regression.cjs`

- [ ] **姝ラ 1锛氱紪鍐欓樁娈?A 鏋舵瀯鏂囨。**

鏂板缓 `docs/project/native-godot-papi-dispatcher.md`锛?
```markdown
# Native Godot PAPI Dispatcher

## 褰撳墠闃舵

Phase A 宸插皢鍘熺敓/缂栬緫鍣?Godot API 涓昏矾寰勫垏鍒?`native-cpp` dispatcher銆?
```text
TS / JS
  -> Native JS backend
  -> JsBradgeRuntime
  -> NativeGodotPapiDispatcher
  -> Godot Object / ClassDB / Variant / Signal
```

## 杈圭晫

- `native-cpp` 鏄?Windows銆丄ndroid銆丟odot 缂栬緫鍣ㄥ綋鍓嶅晢涓氫富璺緞銆?- `gd-reference` 鍙敤浜?conformance銆佽瘖鏂拰鍏煎銆?- 寰俊/鎶栭煶 Web 浠嶅睘浜?Phase B锛屼笉鑳藉洜 Phase A 瀹屾垚鑰屽０鏄?Web/WASM dispatcher 闂悎銆?
## 璇佹嵁

- `npm run test:native-godot-papi-dispatcher`
- `npm run test:godot-native-papi-dispatcher`
- `npm run test:native-godot-papi-conformance`
- `npm run test:godot-native-runtime-soak`
- `npm run test:godot-native-runtime-stability`
```

- [ ] **姝ラ 2锛氭洿鏂板璁℃姤鍛?*

鍦?`docs/project/current-commercial-puerts-audit-report.md` 涓鍔狅細

```markdown
鍘熺敓/缂栬緫鍣?Godot API 鍒嗗彂褰撳墠涓昏矾寰勪负 `native-cpp` dispatcher锛沗BridgeRuntime.gd` 淇濈暀涓?conformance reference锛屼笉鍐嶄綔涓哄師鐢熷晢涓氫富璺緞銆傚井淇?鎶栭煶 Web dispatcher 杩佺Щ灞炰簬 Phase B锛屼笉鑳藉洜 Phase A 瀹屾垚鑰屽０鏄?Web/WASM 楂樻€ц兘璺緞闂悎銆?```

- [ ] **姝ラ 3锛氭洿鏂板疄鏂借鍒掔姸鎬?*

鍦?`docs/project/puerts-style-implementation-plan.md` 鐨勫凡瀹屾垚/褰撳墠浠诲姟涓嬪鍔犻樁娈?A 鏉＄洰锛?
```markdown
### P8锛歂ative Godot PAPI Dispatcher Phase A

- [x] 鍘熺敓/缂栬緫鍣ㄤ富璺緞鍒囧埌 `native-cpp` dispatcher銆?- [x] GD dispatcher 闄嶇骇涓?`gd-reference`銆?- [ ] 寰俊/鎶栭煶 Web/WASM dispatcher 浠嶅睘浜?Phase B銆?```

- [ ] **姝ラ 4锛氭洿鏂版枃妗ｅ洖褰掓祴璇?*

鏇存柊 `tests/current-commercial-puerts-audit-regression.cjs`锛岃姹傚寘鍚細

```js
"native-cpp dispatcher",
"gd-reference",
"Phase B",
```

鏇存柊 `tests/project-doc-status-regression.cjs`锛岃鍙?`docs/project/native-godot-papi-dispatcher.md` 骞惰姹傚寘鍚細

```js
/native-cpp/
/gd-reference/
/Phase B/
```

- [ ] **姝ラ 5锛氳繍琛屾枃妗ｉ棬绂?*

运行：

```powershell
npm.cmd run test:current-commercial-puerts-audit
npm.cmd run test:project-doc-status
```

棰勬湡缁撴灉锛氫袱涓祴璇曢兘 PASS銆?
- [ ] **姝ラ 6锛氭彁浜ゆ枃妗?*

```powershell
git add docs/project/native-godot-papi-dispatcher.md docs/project/current-commercial-puerts-audit-report.md docs/project/puerts-style-implementation-plan.md tests/current-commercial-puerts-audit-regression.cjs tests/project-doc-status-regression.cjs
git commit -m "docs: record native cpp papi dispatcher phase a"
```

---

### 浠诲姟 10锛氶樁娈?A 鍏ㄩ噺楠岃瘉涓庢帹閫?
**鏂囦欢锛?*
- 涓嶉鏈熸柊澧炴枃浠躲€?
- [ ] **姝ラ 1锛氳繍琛岄樁娈?A 鑱氱劍闂ㄧ**

运行：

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

棰勬湡缁撴灉锛氬叏閮?PASS銆?
- [ ] **姝ラ 2锛氳繍琛屽钩鍙板寘 smoke 闂ㄧ**

运行：

```powershell
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
```

棰勬湡缁撴灉锛氫袱涓祴璇曢兘 PASS銆傝繖浜涗粛浣跨敤鐜版湁 Web 璺緞锛涗笉鑳藉洜涓鸿繖涓や釜缁撴灉澹版槑闃舵 B 宸插畬鎴愩€?
- [ ] **姝ラ 3锛氬湪骞插噣宸ヤ綔鍖鸿繍琛屽綋鍓嶇姸鎬侀棬绂?*

濡傛灉杩樻湁鏈彁浜ゅ彉鏇达紝鍏堟彁浜ゃ€傜劧鍚庤繍琛岋細

```powershell
npm.cmd run test:commercial-final-current-state
```

棰勬湡缁撴灉锛歅ASS锛涢櫎闈炴姤鍛婃槑纭棴鍚堬紝鍚﹀垯浠嶄笉鑳藉０鏄?iOS/macOS 鎴栭樁娈?B Web/WASM 宸插畬鎴愩€?
- [ ] **姝ラ 4锛氭鏌ユ牸寮忎笌鐘舵€?*

运行：

```powershell
git diff --check
git status --short --branch
```

棰勬湡缁撴灉锛歚git diff --check` 鏃犺緭鍑猴紱宸ヤ綔鍖哄共鍑€锛屾垨浠呴鍏堣繙绔€?
- [ ] **姝ラ 5锛氭帹閫?*

```powershell
git push origin HEAD:master
```

棰勬湡缁撴灉锛氭帹閫佹垚鍔熴€?
---

## 闃舵 B 璁″垝杈圭晫

闃舵 A 楠岃瘉骞舵帹閫佸悗锛屽崟鐙紪鍐欓樁娈?B 瀹炴柦璁″垝锛?
- Web/GDExtension 鑳藉姏鎺㈡祴銆?- Godot Web template 鎴?engine module 璺嚎銆?- WASM 瀵煎嚭鐨?`jsbradge_papi_dispatch`銆?- 寰俊/鎶栭煶 manifest `dispatcherBackend=wasm-cpp`銆?- Web conformance 涓庢€ц兘闂ㄧ銆?
闃舵 A 娌℃湁骞插噣楠岃瘉璇佹嵁涔嬪墠锛屼笉寮€濮嬮樁娈?B 瀹炵幇銆?
