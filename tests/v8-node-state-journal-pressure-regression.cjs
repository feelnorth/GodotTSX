"use strict";
// 编译实际 arena 控制流；Global/Host 是替身，不证明实际 GC 或线程交错。
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict");
const { body } = require("./v8-native-plan-admission-regression.cjs");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"), "utf8");
const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h"), "utf8");
const signature = "void V8TypedObjectArena::retire_attached_node_journal_entries_on_pressure()";
const pressure = body(source, signature);
function verify(value) {
  for (const pattern of [/js_turn_journal_active\(\)/, /!node_state_journal_pressure_retry_allowed/,
    /visited < JSBRADGE_NODE_STATE_JOURNAL_MAX/, /owns_record_address\(record\)/,
    /record->opaque\.generation == generation/, /epoch == arena_runtime_id/,
    /host_binding_runtime_id\.load\(std::memory_order_acquire\) == epoch/,
    /host_binding_generation\.load\(std::memory_order_acquire\) == generation/,
    /!record->native_destroyed\.load\(std::memory_order_acquire\)/,
    /!record->js_object\.IsEmpty\(\) && !record->js_object\.IsWeak\(\)/,
    /state\.flags & JSBRADGE_OBJECT_BINDING_NODE_ATTACHED/,
    /set_js_owned_node_attached_on_owner_thread\(record, true\)/,
    /record->node_attached && eligible\(\)/, /retired >= JSBRADGE_NODE_STATE_JOURNAL_MAX \/ 2/]) assert.match(value, pattern);
  assert.doesNotMatch(value, /SetWeak|\.Reset\(|flush_js_owned|drain_|try_recycle|new |memnew|receiver_turn_pin/);
  assert.ok(value.indexOf("query_binding_state(") < value.indexOf("set_js_owned_node_attached"));
  assert.ok(value.indexOf("record->node_attached && eligible()") < value.indexOf("cancel_js_owned_node_state_journal"));
}
verify(pressure);
const mutations = [
  ["!node_state_journal_pressure_retry_allowed", "false"],
  ["visited < JSBRADGE_NODE_STATE_JOURNAL_MAX", "true"],
  ["owns_record_address(record)", "true"],
  ["record->opaque.generation == generation", "true"],
  ["epoch == arena_runtime_id", "true"],
  ["host_binding_runtime_id.load(std::memory_order_acquire) == epoch", "true"],
  ["host_binding_generation.load(std::memory_order_acquire) == generation", "true"],
  ["!record->native_destroyed.load(std::memory_order_acquire)", "true"],
  ["!record->js_object.IsEmpty() && !record->js_object.IsWeak()", "true"],
  ["state.flags & JSBRADGE_OBJECT_BINDING_NODE_ATTACHED", "state.flags & JSBRADGE_OBJECT_BINDING_NODE"],
  ["set_js_owned_node_attached_on_owner_thread(record, true)", "set_js_owned_node_attached_on_owner_thread(record, false)"],
  ["record->node_attached && eligible()", "record->node_attached"],
  ["retired >= JSBRADGE_NODE_STATE_JOURNAL_MAX / 2", "true"],
];
for (const [from, to] of mutations) {
  const changed = pressure.replace(from, to); assert.notEqual(changed, pressure, from);
  assert.throws(() => verify(changed), from);
}
for (const name of ["enqueue_node_state_for_admitted_record", "retain_new_js_owned_node_for_js_turn"]) {
  const fn = body(source, "bool V8TypedObjectArena::" + name + "(");
  assert.match(fn, /if \(node_state_journal_count >= JSBRADGE_NODE_STATE_JOURNAL_MAX\) \{\s*retire_attached_node_journal_entries_on_pressure\(\);\s*\}\s*if \(node_state_journal_count >= JSBRADGE_NODE_STATE_JOURNAL_MAX\)/);
}
const admission = body(source, "bool V8TypedObjectArena::mark_js_owned_node_state_dirty_after_validated_call(");
assert.match(admission, /return enqueue_node_state_for_admitted_record\(\s*record, token.runtime_epoch, token.generation\)/);
const projection = body(source, "bool V8TypedObjectArena::project_js_owned_node_state_from_native_after_validated_call(");
const publicProjection = projection.match(/#if defined\(_WIN32\) && JSBRADGE_PUBLIC_GDEXTENSION\r?\n([\s\S]*?)#else/u)?.[1];
assert.ok(publicProjection, "missing public GDExtension journal completion");
assert.match(publicProjection, /!record->native_destroyed\.load\(std::memory_order_acquire\) &&\s+record->engine_object_host_binding_active\.load\(std::memory_order_acquire\) &&\s+record->host_object_key > 1 &&\s+enqueue_node_state_for_admitted_record\(/);
assert.doesNotMatch(publicProjection, /mark_js_owned_node_state_dirty_after_validated_call\(|prove_callback_record_address\(/);
assert.match(body(source, "void V8TypedObjectArena::begin_js_turn()"), /if \(js_turn_depth == 0\) \{\s*node_state_journal_pressure_retry_allowed = true/);
assert.match(body(source, "void V8TypedObjectArena::cancel_js_owned_node_state_journal("), /node_state_journal_count <= JSBRADGE_NODE_STATE_JOURNAL_MAX \/ 2/);
console.log("Node journal pressure source contract: 13/13 mutations rejected (non-timing).");
if (!process.argv.includes("--compile")) return;
const work = fs.mkdtempSync(path.join(root, ".generated-checks/v8-journal-pressure-fixture-"));
const settings = JSON.parse(fs.readFileSync(path.join(root, ".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"), "utf8").replace(/^\uFEFF/u, ""));
let install = path.dirname(settings.compilerExecutable); for (let i = 0; i < 7; i++) install = path.dirname(install);
const setup = cp.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", `call "${path.join(install, "Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],
  { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true });
assert.equal(setup.status, 0, setup.stdout + setup.stderr);
const env = { ...process.env }; for (const line of setup.stdout.split(/\r?\n/u)) { const at = line.indexOf("="); if (at > 0) env[line.slice(0, at)] = line.slice(at + 1); }
const take = mark => {
  const start = source.indexOf(mark), open = source.indexOf("{", start); assert.ok(start >= 0 && open > start);
  return source.slice(start, open) + body(source, mark);
};
const ownershipStart = header.indexOf("enum class V8TypedObjectOwnership"), ownershipOpen = header.indexOf("{", ownershipStart);
const ownership = header.slice(ownershipStart, ownershipOpen) + body(header, "enum class V8TypedObjectOwnership") + ";";
const production = [signature + pressure,
  take("void V8TypedObjectArena::cancel_js_owned_node_state_journal("),
  take("bool V8TypedObjectArena::flush_js_owned_node_state_journal_at_safepoint()"),
  take("void V8TypedObjectArena::begin_js_turn()"),
  take("bool V8TypedObjectArena::mark_js_owned_node_state_dirty_after_validated_call("),
  take("bool V8TypedObjectArena::enqueue_node_state_for_admitted_record("),
  take("bool V8TypedObjectArena::retain_new_js_owned_node_for_js_turn(")].join("\n");
const program = `
#include "native/jsbradge_runtime/core/jsbradge_engine_object_host_abi.h"
#include <atomic>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
${ownership}
struct V8TypedObjectArena;
struct Global { bool empty=false,weak=false; bool IsEmpty()const{return empty;} bool IsWeak()const{return weak;} void ClearWeak(){weak=false;} };
struct V8TypedObjectRecord {
 struct { V8TypedObjectArena *arena=nullptr; uint32_t runtime_id=1,generation=1; } opaque;
 V8TypedObjectRecord *node_state_journal_previous=nullptr,*node_state_journal_next=nullptr;
 uint32_t node_state_journal_runtime_id=1,node_state_journal_generation=1;
 uint64_t node_state_journal_last_flush_serial=0;
 bool node_state_journal_queued=true,node_state_journal_pinned=true;
 bool js_owned_node_listed=false;
 bool active=true,finalization_complete=false,node_compatible=true,node_attached=false,js_created=true,awaiting_gc_release=false;
 std::atomic<bool> native_destroyed{false},engine_object_host_binding_active{true};
 std::atomic<uint32_t> host_binding_runtime_id{1},host_binding_generation{1};
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::JS_OWNED_OBJECT;
 uintptr_t host_object_key=4096;
 uint64_t engine_object_host_binding_flags=0; uint32_t engine_object_host_reference_count=0;
 Global js_object;
 bool owned=true,physical_attached=true,setter_ok=true;
 int query_mutation=0; uint32_t query_result=JSBRADGE_OBJECT_HOST_OK;
 uint64_t query_flags=JSBRADGE_OBJECT_BINDING_NODE;
};
struct V8TypedReceiverTokenSnapshot { V8TypedObjectArena *arena; V8TypedObjectRecord *candidate; uint32_t runtime_epoch,generation; };
struct V8TypedCallbackAddressProof {};
static int checks=0,query_calls=0,weakening_calls=0;
static void check(bool good,const char *name){++checks;if(!good){std::fprintf(stderr,"FAIL %s\\n",name);std::exit(1);}}
static uint32_t query(JsBradgeObjectHostSessionV1,JsBradgeEngineObjectV1,JsBradgeObjectRecordV1 pointer,JsBradgeObjectBindingStateV1 *s){
 ++query_calls;auto*r=static_cast<V8TypedObjectRecord*>(pointer);s->flags=r->query_flags|(r->physical_attached?JSBRADGE_OBJECT_BINDING_NODE_ATTACHED:0);
 if(r->query_mutation==1)r->native_destroyed.store(true);
 if(r->query_mutation==2)++r->opaque.generation;
 if(r->query_mutation==3)r->host_binding_generation.store(2);
 if(r->query_mutation==4)r->js_object.weak=true;
 if(r->query_mutation==5)r->active=false;
 return r->query_result;
}
struct V8TypedObjectArena {
 static constexpr size_t JSBRADGE_NODE_STATE_JOURNAL_MAX=64;
 V8TypedObjectRecord *node_state_journal_head=nullptr;
 size_t node_state_journal_count=64;
 uint64_t node_state_journal_flush_serial=0;
 uint32_t arena_runtime_id=1,js_turn_depth=1;
 uint64_t js_turn_serial=0;
 bool owner=true,disposed=false,node_state_journal_pressure_retry_allowed=true;
 bool strong_non_ref_wrapper_policy=false;
 const JsBradgeObjectHostV1 *engine_object_host=nullptr;
 JsBradgeObjectHostSessionV1 engine_object_host_session=reinterpret_cast<void*>(uintptr_t(1));
 uint64_t node_state_query_count=0,node_state_query_failure_count=0;
 uint64_t node_state_journal_pressure_scan_count=0,node_state_journal_pressure_visited_count=0,node_state_journal_pressure_retired_count=0;
 uint64_t node_state_journal_cancel_count=0,node_state_journal_fallback_count=0,node_state_journal_enqueue_count=0,node_state_journal_newborn_enqueue_count=0;
 uint64_t node_state_journal_flush_count=0;
 size_t list_enrollments=0;
 bool is_owner_thread()const{return owner;}
 bool js_turn_journal_active()const{return owner&&!disposed&&js_turn_depth!=0;}
 bool owns_record_address(V8TypedObjectRecord*r)const{return r&&r->owned;}
 bool prove_callback_record_address(V8TypedObjectRecord *record, V8TypedCallbackAddressProof *, uint32_t) const {
  return owns_record_address(record);
 }
 bool set_js_owned_node_attached_on_owner_thread(V8TypedObjectRecord*r,bool attached){
  if(!r->setter_ok)return false;if(!attached)++weakening_calls;r->node_attached=attached;return true;
 }
 bool restore_js_owned_node_wrapper_root_on_owner_thread(V8TypedObjectRecord*r){
  check(r->js_owned_node_listed,"live record enrolled before ordinary root restoration");
  if(!r->node_attached){++weakening_calls;r->js_object.weak=true;}return true;
 }
 void link_js_owned_node_record(V8TypedObjectRecord *record) {
  check(!record->js_owned_node_listed,"enroll once");
  record->js_owned_node_listed=true;
  ++list_enrollments;
 }
 bool query_and_apply_js_owned_node_state_in_valid_context(V8TypedObjectRecord *record) {
  ++query_calls;
  if (record->query_result != JSBRADGE_OBJECT_HOST_OK) return false;
  record->node_attached=record->physical_attached;
  return true;
 }
 void try_recycle_record_on_owner_thread(V8TypedObjectRecord *) {}
 void retire_attached_node_journal_entries_on_pressure();
 void cancel_js_owned_node_state_journal(V8TypedObjectRecord*);
 bool flush_js_owned_node_state_journal_at_safepoint();
 void begin_js_turn();
 bool mark_js_owned_node_state_dirty_after_validated_call(const V8TypedReceiverTokenSnapshot&, V8TypedObjectRecord*, V8TypedCallbackAddressProof* = nullptr, uint32_t = 0);
 bool enqueue_node_state_for_admitted_record(V8TypedObjectRecord*, uint32_t, uint32_t);
 bool retain_new_js_owned_node_for_js_turn(V8TypedObjectRecord*, V8TypedCallbackAddressProof* = nullptr);
};
${production}
int main(){
 JsBradgeObjectHostV1 host{};host.query_binding_state=query;
 auto run=[&](const char*name,auto configure,size_t retired,int queries){
  V8TypedObjectArena a;a.engine_object_host=&host;std::array<V8TypedObjectRecord,64> r;
  for(size_t i=0;i<r.size();++i){r[i].opaque.arena=&a;r[i].node_state_journal_previous=i?&r[i-1]:nullptr;r[i].node_state_journal_next=i+1<r.size()?&r[i+1]:nullptr;}
  a.node_state_journal_head=&r[0];query_calls=weakening_calls=0;configure(a,r);
  a.retire_attached_node_journal_entries_on_pressure();
  check(a.node_state_journal_count==64-retired,name);check(query_calls==queries,name);check(weakening_calls==0,name);
  check(a.list_enrollments==retired,"only successful live pressure retirements enroll");
  size_t counted=0;for(auto*p=a.node_state_journal_head;p;p=p->node_state_journal_next){check(p->node_state_journal_queued,name);if(p->node_state_journal_next)check(p->node_state_journal_next->node_state_journal_previous==p,name);++counted;}
  check(counted==a.node_state_journal_count,name);
  if(retired<32){const int first=query_calls;a.node_state_journal_count=64;a.retire_attached_node_journal_entries_on_pressure();check(query_calls==first,"failed/sparse tail must not rescan");}
 };
 run("all attached",[](auto&,auto&){},64,64);
 run("all detached",[](auto&,auto&r){for(auto&v:r)v.physical_attached=false;},0,64);
 run("sparse",[](auto&,auto&r){for(size_t i=1;i<64;++i)r[i].physical_attached=false;},1,64);
 run("half batch",[](auto&,auto&r){for(size_t i=32;i<64;++i)r[i].physical_attached=false;},32,64);
 run("owner",[](auto&a,auto&){a.owner=false;},0,0);
 run("disposed",[](auto&a,auto&){a.disposed=true;},0,0);
 run("no turn",[](auto&a,auto&){a.js_turn_depth=0;},0,0);
 run("no Host",[](auto&a,auto&){a.engine_object_host=nullptr;},0,0);
 run("no session",[](auto&a,auto&){a.engine_object_host_session=nullptr;},0,0);
 for(int mutation=1;mutation<=5;++mutation)run("post-query mutation",[&](auto&,auto&r){for(auto&v:r)v.query_mutation=mutation;},0,64);
 run("query failure",[](auto&,auto&r){for(auto&v:r)v.query_result=JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;},0,64);
 run("not Node state",[](auto&,auto&r){for(auto&v:r)v.query_flags=0;},0,64);
 run("setter rejected",[](auto&,auto&r){for(auto&v:r)v.setter_ok=false;},0,64);
 run("weak input",[](auto&,auto&r){for(auto&v:r)v.js_object.weak=true;},0,0);
 run("empty input",[](auto&,auto&r){for(auto&v:r)v.js_object.empty=true;},0,0);
 run("old generation",[](auto&,auto&r){for(auto&v:r)++v.opaque.generation;},0,0);
 run("old Host generation",[](auto&,auto&r){for(auto&v:r)v.host_binding_generation.store(2);},0,0);
 run("foreign epoch",[](auto&,auto&r){for(auto&v:r)v.node_state_journal_runtime_id=2;},0,0);
 run("destroyed",[](auto&,auto&r){for(auto&v:r)v.native_destroyed.store(true);},0,0);
 run("binding inactive",[](auto&,auto&r){for(auto&v:r)v.engine_object_host_binding_active.store(false);},0,0);
 run("not JS-owned",[](auto&,auto&r){for(auto&v:r)v.ownership=V8TypedObjectOwnership::REF_COUNTED_OBJECT;},0,0);
 run("wrong arena",[](auto&,auto&r){for(auto&v:r)v.opaque.arena=nullptr;},0,0);
 run("not queued",[](auto&,auto&r){for(auto&v:r)v.node_state_journal_generation=0;},0,0);
 {
  V8TypedObjectArena a; V8TypedObjectRecord newborn;
  a.node_state_journal_head=&newborn; a.node_state_journal_count=1;
  newborn.opaque.arena=&a;
  query_calls=weakening_calls=0;
  ++newborn.opaque.generation;
  check(!a.flush_js_owned_node_state_journal_at_safepoint(),"unlisted live record rejects mismatched generation");
  check(a.node_state_journal_head==&newborn&&newborn.node_state_journal_pinned&&query_calls==0,
        "failed generation handoff keeps the same journal");
  --newborn.opaque.generation;
  newborn.query_result=JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;
  check(!a.flush_js_owned_node_state_journal_at_safepoint(),"failed state query keeps pending newborn");
  check(a.node_state_journal_count==1&&!newborn.js_owned_node_listed&&!newborn.js_object.weak,
        "failed query preserves strong root and sole registration");
  newborn.query_result=JSBRADGE_OBJECT_HOST_OK;
  newborn.physical_attached=false;
  check(a.flush_js_owned_node_state_journal_at_safepoint(),"newborn survives successful flush");
  check(a.node_state_journal_count==0&&a.list_enrollments==1&&newborn.js_owned_node_listed&&
        newborn.js_object.weak&&newborn.node_state_journal_last_flush_serial==a.node_state_journal_flush_serial,
        "successful handoff enrolls once and restores weak root");
 }
 {
  V8TypedObjectArena a; V8TypedObjectRecord dead;
  a.node_state_journal_head=&dead; a.node_state_journal_count=1;
  dead.opaque.arena=&a; dead.native_destroyed.store(true);
  query_calls=weakening_calls=0;
  a.cancel_js_owned_node_state_journal(&dead);
  check(a.node_state_journal_count==0&&a.list_enrollments==0&&query_calls==0&&weakening_calls==0,
        "destroyed newborn never enters the scan list");
 }
 {
  V8TypedObjectArena a;a.node_state_journal_pressure_retry_allowed=false;a.begin_js_turn();
  check(!a.node_state_journal_pressure_retry_allowed&&a.js_turn_depth==2,"nested turn no retry reset");
  a.js_turn_depth=0;a.begin_js_turn();check(a.node_state_journal_pressure_retry_allowed,"outer turn reset");
 }
 {
  V8TypedObjectArena a;a.engine_object_host=&host;std::array<V8TypedObjectRecord,65> r;
  for(size_t i=0;i<64;++i){r[i].opaque.arena=&a;r[i].node_state_journal_previous=i?&r[i-1]:nullptr;r[i].node_state_journal_next=i<63?&r[i+1]:nullptr;}
  a.node_state_journal_head=&r[0];query_calls=weakening_calls=0;
  auto&fresh=r[64];fresh.opaque.arena=&a;fresh.node_state_journal_queued=false;fresh.node_state_journal_pinned=false;
  check(a.retain_new_js_owned_node_for_js_turn(&fresh),"newborn after full attached journal");
  check(a.node_state_journal_count==1&&query_calls==64,"pressure admits newborn without growth");
  V8TypedReceiverTokenSnapshot token{&a,&fresh,1,1};
  check(a.mark_js_owned_node_state_dirty_after_validated_call(token,&fresh),"attach keeps same journal");
  fresh.physical_attached=false;
  check(a.enqueue_node_state_for_admitted_record(&fresh,1,1),"admitted detach keeps the same journal");
  check(!a.enqueue_node_state_for_admitted_record(&fresh,1,2),"admitted detach rejects another journal generation");
  check(!a.enqueue_node_state_for_admitted_record(&fresh,2,1),"admitted detach rejects another journal epoch");
  check(a.node_state_journal_count==1&&query_calls==64,"reuse performs no queue or Host work");
  fresh.native_destroyed.store(true);a.cancel_js_owned_node_state_journal(&fresh);
  check(a.node_state_journal_count==0&&weakening_calls==0,"destroy removes pin without weakening live entries");
  for(size_t i=0;i<64;++i)check(!r[i].node_state_journal_queued&&r[i].node_attached&&!r[i].js_object.weak,"retired attached roots retained");
 }
 std::printf("pressure production control flow: %d checks, probes=%d, no timing\\n",checks,JSBRADGE_ENABLE_TEST_PROBES);
}
`;
const unit = path.join(work, "pressure.cpp"); fs.writeFileSync(unit, program, { flag: "wx" });
for (const probes of [0, 1]) {
  const args = ["/nologo", "/std:c++20", "/EHsc", "/utf-8", "/O2", "/MT", "/DJSBRADGE_NATIVE_CALL_SPEED=1", "/DJSBRADGE_PUBLIC_GDEXTENSION=1", "/DJSBRADGE_ENABLE_TEST_PROBES=" + probes,
    "/I" + root, unit, "/Fo:" + path.join(work, "pressure-" + probes + ".obj"), "/Fe:" + path.join(work, "pressure-" + probes + ".exe")];
  const built = cp.spawnSync(settings.compilerExecutable, args, { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 60000 });
  fs.writeFileSync(path.join(work, "compile-" + probes + ".json"), JSON.stringify({ args, status: built.status, stdout: built.stdout, stderr: built.stderr }, null, 2));
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const ran = cp.spawnSync(path.join(work, "pressure-" + probes + ".exe"), [], { cwd: work, encoding: "utf8", windowsHide: true, timeout: 30000 });
  fs.writeFileSync(path.join(work, "run-" + probes + ".json"), JSON.stringify({ status: ran.status, stdout: ran.stdout, stderr: ran.stderr }, null, 2));
  assert.equal(ran.status, 0, ran.stdout + ran.stderr); process.stdout.write(ran.stdout);
}
console.log("Pressure fixture retained: " + work);
