"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const {profile} = require("./helpers/v8-native-callback-data-source.cjs");
const {take} = require("./helpers/v8-indexed-callback-source.cjs");
const file="native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp";
function verify(source=fs.readFileSync(path.join(root,file),"utf8")){
 const method = name => take(source, "V8TypedObjectArena::EngineIdentityMap::" + name + "(");
 const erase=profile(method("erase_if_matches"),true).source;
 assert.match(erase, /slots\[hole\] = slots\[scan\];\s*hole = scan;/);
 assert.match(erase, /slots\[hole\] = Slot\{\};\s*live_count -= 1;/);
 const capacity=profile(method("ensure_insert_capacity"),true).source;
 assert.ok(capacity.includes("if (live_count < slots.size() - slots.size() / 4) return true;"));
 assert.ok(capacity.includes("return rehash(slots.size() * 2);"));
 assert.ok(method("publish_if").includes("if (capacity == 0 || live_count >= capacity - capacity / 4)"));
 assert.ok(method("probe_for_publication").includes("return {index, false};"));
 assert.match(take(source,"bool V8TypedObjectArena::erase_engine_identity_record("), /std::lock_guard<V8ArenaFastMutex> lock\(engine_identity_mutex\);[^]*?engine_identity_records\.erase_if_matches\(/);
 assert.match(profile(method("erase_if_matches"),false).source,/SLOT_TOMBSTONE;\s*live_count -= 1;\s*tombstones \+= 1;/);
 assert.match(erase,/entry\.record != record \|\| entry\.runtime_id != runtime_id \|\|\s*entry\.generation != generation/);
 assert.match(erase,/scan != index && slots\[scan\]\.state != SLOT_EMPTY/);
 assert.match(erase,/\(\(scan - home\) & mask\) >= \(\(scan - hole\) & mask\)/);
 assert.doesNotMatch(erase,/new |resize\(|reserve\(|rehash\(|engine_object_host|js_object\./);
 return true;
}
function negativeControls(){const raw=fs.readFileSync(path.join(root,file),"utf8");const mutations=[
 ["entry.generation != generation) return false;","false) return false;"],
 ["scan != index && slots[scan].state != SLOT_EMPTY","slots[scan].state != SLOT_EMPTY"],
 ["((scan - home) & mask) >= ((scan - hole) & mask)","true"],
 ["((scan - home) & mask) >= ((scan - hole) & mask)","((scan - home) & mask) <= ((scan - hole) & mask)"],
 ["slots[hole] = slots[scan];","slots[hole].key = slots[scan].key;"],
 ["hole = scan;","hole = index;"],
 ["slots[hole] = Slot{};","slots[index] = Slot{};"],
 ["if (live_count < slots.size() - slots.size() / 4) return true;","if (true) return true;"],
 ["return rehash(slots.size() * 2);","return rehash(slots.size());"],
 ["if (capacity == 0 || live_count >= capacity - capacity / 4)","if (capacity == 0)"],
 ["return {index, false};","return {0, false};"],
 ["std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);","// lock removed"],
 ];for(const [from,to]of mutations){assert.ok(raw.includes(from),from);const scoped=from.startsWith("std::lock_guard") ? take(raw,"bool V8TypedObjectArena::erase_engine_identity_record(") : raw;const changed=raw.replace(scoped,scoped.replace(from,to));assert.throws(()=>verify(changed),{name:"AssertionError"},from);}return mutations.length;
}
module.exports={verify,negativeControls};
if(require.main===module){verify();const rejected=negativeControls();if(process.argv.includes("--compile"))require("./helpers/v8-identity-delete-fixture.cjs")();console.log("identity删除收拢：speed 后移删除、compact 墓碑与同锁删除，"+rejected+"个破坏反例拒绝；不计时。");}
