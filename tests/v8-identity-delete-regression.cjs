"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),s=require("./helpers/v8-identity-delete-source.cjs"),select=require("./helpers/v8-native-callback-data-source.cjs").profile;
const file="native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp";
function verify(source=fs.readFileSync(path.join(root,file),"utf8")){
 source=require("./helpers/v8-object-token-index-source.cjs").restore(source,"v8_typed_object_arena.cpp");
 assert.equal(s.sha(s.restoreArena(source)),s.baseline.oldFullSha256,"五函数之外的完整原TU及原始换行必须保持");
 assert.equal(s.sha(select(source,false).source),s.baseline.compactFullSha256,"compact整TU原算法保持");
 assert.equal(s.sha(require("./helpers/v8-object-token-index-source.cjs").restore(fs.readFileSync(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h"),"utf8"),"v8_typed_object_arena.h")),s.baseline.headerSha256,"原record、slot、锁及预算不变");
 const code=select(source,true).source;
 for(const c of s.baseline.chunks)assert.equal(code.split(select(c.after,true).source).length,2,c.name);
 const erase=select(s.baseline.chunks.at(-1).after,true).source;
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
 ["std::lock_guard<std::mutex> lock(engine_identity_mutex);","// lock removed"],
 ];for(const [from,to]of mutations){assert.ok(raw.includes(from),from);const changed=raw.replace(from,to);assert.throws(()=>verify(changed),{name:"AssertionError"},from);}return mutations.length;
}
module.exports={verify,negativeControls};
if(require.main===module){verify();const rejected=negativeControls();if(process.argv.includes("--compile"))require("./helpers/v8-identity-delete-fixture.cjs")();console.log("identity删除收拢：五函数／完整compact／原record及锁保持，"+rejected+"个破坏反例拒绝；不计时。");}
