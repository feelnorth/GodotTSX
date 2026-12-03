"use strict";
// Compile the production prepare/scope and real ABI types. Arena and Host are
// controlled substitutes: this proves routing/lifetime, not native GC concurrency.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process"), crypto = require("node:crypto");
module.exports = function runFusedContextFixture() {
  const root = path.resolve(__dirname, "../.."), work = fs.mkdtempSync(path.join(root, ".generated-checks/v8-fused-context-"));
  const settings = JSON.parse(fs.readFileSync(path.join(root, ".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"), "utf8").replace(/^\uFEFF/, ""));
  let install = path.dirname(settings.compilerExecutable); for (let i = 0; i < 7; i++) install = path.dirname(install);
  const setup = cp.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", `call "${path.join(install, "Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],
    { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true });
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const env = { ...process.env }; for (const line of setup.stdout.split(/\r?\n/u)) { const at = line.indexOf("="); if (at > 0) env[line.slice(0, at)] = line.slice(at + 1); }
  const bindings = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");
  const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h"), "utf8");
  const take = (s, re) => { const m = re.exec(s); assert.ok(m); return m[0]; };
  const payload = take(bindings, /^struct V8FusedPostCallContext \{[^]*?^\};/mu);
  const production = [payload.replace("host_context = {};", "++payload_constructions; host_context = {};"),
    take(bindings, /^uint8_t v8_fused_post_call_target_is_alive\([^]*?^\}/mu),
    take(bindings, /^bool prepare_v8_fused_post_call_context\([^]*?^\}/mu),
    take(bindings, /^class ScopedV8FusedPostCallContext final \{[^]*?^\};/mu)].join("\n");
  const token = take(header, /^struct V8TypedReceiverTokenSnapshot \{[^]*?^\};/mu);
  const ownership = take(header, /^enum class V8TypedObjectOwnership[^]*?^\};/mu);
  const capacity = take(fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_call_frame.h"), "utf8"), /^static constexpr int JSBRADGE_TYPED_MAX_ARGS = \d+;/mu);
  const program = `
#include "native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.h"
#include <array>
#include <optional>
#include <atomic>
#include <cassert>
#include <cstdio>
#include <stdexcept>
namespace godot {
${capacity}
${ownership}
class V8TypedObjectArena;
struct V8TypedObjectRecord;
${token}
struct V8TypedObjectRecord {
 bool active=true, finalization_complete=false, node_compatible=true;
 std::atomic<bool> native_destroyed{false}, engine_object_host_binding_active{true};
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::JS_OWNED_OBJECT;
 uintptr_t host_object_key=4096;
};
struct V8TypedObjectArena {
 bool journal=false, owner=true, owned=true;
 const JsBradgeObjectHostV1 *host=nullptr;
 JsBradgeObjectHostSessionV1 session=reinterpret_cast<void *>(uintptr_t(1));
 bool is_owner_thread() const { return owner; }
 bool owns_record(V8TypedObjectRecord *) const { return owned; }
 bool js_turn_journal_active() const { return journal; }
 const JsBradgeObjectHostV1 *engine_object_host_for_fused_call() const { return host; }
 JsBradgeObjectHostSessionV1 engine_object_host_session_for_fused_call() const { return session; }
};
static bool capability=true;
static int payload_constructions=0, pushes=0, pops=0, checks=0;
static JsBradgeEngineTypedPostCallContextV1 *tls=nullptr;
bool jsbradge_engine_typed_host_supports_fused_post_call() { return capability; }
void jsbradge_push_engine_typed_post_call_context(JsBradgeEngineTypedPostCallContextV1 *c) {
 assert(c && c->enabled && !c->consumed && !c->fused_completed); c->previous=tls; tls=c; ++pushes;
}
void jsbradge_pop_engine_typed_post_call_context(JsBradgeEngineTypedPostCallContextV1 *c) {
 assert(tls==c); tls=c->previous; ++pops;
}
${production}
}
using namespace godot;
static uint32_t query(JsBradgeObjectHostSessionV1, JsBradgeEngineObjectV1, JsBradgeObjectRecordV1, JsBradgeObjectBindingStateV1 *) { return 0; }
int main() {
 JsBradgeObjectHostV1 host{}; host.query_binding_state=query;
 auto run=[&](const char *name, auto configure, int count, int expectedConstruct, int expectedTargets) {
  V8TypedObjectArena arena; arena.host=&host; V8TypedObjectRecord record;
  std::array<V8TypedReceiverTokenSnapshot,16> tokens{};
  for(auto &t:tokens)t={&arena,&record,1,1};
  capability=true; payload_constructions=pushes=pops=0; tls=nullptr;
  const V8TypedReceiverTokenSnapshot *input=tokens.data(); configure(arena,record,tokens,input);
  { ScopedV8FusedPostCallContext scope(&arena,input,count);
   assert(payload_constructions==expectedConstruct);
   assert(!scope.fused_completed() && scope.context()==nullptr);
   if(expectedTargets) {
    assert(pushes==1 && tls && tls->target_count==unsigned(expectedTargets));
    for(unsigned i=0;i<tls->target_count;i++) {
     const auto &t=tls->targets[i]; assert(t.struct_size==sizeof(t) && t.object_host==&host && t.object_host_session==arena.session);
     assert(t.out_state && t.out_state->struct_size==sizeof(*t.out_state));
     assert(t.out_status && *t.out_status==JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_NOT_QUERIED);
     assert(t.is_alive(t.alive_context,t.expected_binding)==1);
     record.native_destroyed.store(true); assert(t.is_alive(t.alive_context,t.expected_binding)==0); record.native_destroyed.store(false);
    }
    tls->consumed=true; tls->fused_completed=true; assert(scope.fused_completed() && scope.context());
   } else assert(pushes==0 && tls==nullptr);
  }
  assert(tls==nullptr && pops==(expectedTargets?1:0)); ++checks; (void)name;
 };
 auto noop=[](auto&,auto&,auto&,auto&){};
 run("zero tokens",noop,0,0,0); run("negative count",noop,-1,0,0); run("over capacity",noop,17,0,0);
 run("null tokens",[](auto&,auto&,auto&,auto&p){p=nullptr;},1,0,0);
 run("no capability",[](auto&,auto&,auto&,auto&){capability=false;},1,0,0);
 run("no Host",[](auto&a,auto&,auto&,auto&){a.host=nullptr;},1,0,0);
 run("no session",[](auto&a,auto&,auto&,auto&){a.session=nullptr;},1,0,0);
 run("no query",[&](auto&a,auto&,auto&,auto&){static JsBradgeObjectHostV1 noquery{};a.host=&noquery;},1,0,0);
 run("journal active",[](auto&a,auto&,auto&,auto&){a.journal=true;},1,0,0);
 run("one eligible",noop,1,1,1); run("deduplicate 16",noop,16,1,1);
 run("foreign token",[](auto&,auto&,auto&t,auto&){t[0].arena=nullptr;},1,1,0);
 run("null record",[](auto&,auto&,auto&t,auto&){t[0].candidate=nullptr;},1,1,0);
 run("zero epoch",[](auto&,auto&,auto&t,auto&){t[0].runtime_epoch=0;},1,1,0);
 run("zero generation",[](auto&,auto&,auto&t,auto&){t[0].generation=0;},1,1,0);
 run("record not owned",[](auto&a,auto&,auto&,auto&){a.owned=false;},1,1,0);
 run("inactive",[](auto&,auto&r,auto&,auto&){r.active=false;},1,1,0);
 run("finalized",[](auto&,auto&r,auto&,auto&){r.finalization_complete=true;},1,1,0);
 run("native destroyed",[](auto&,auto&r,auto&,auto&){r.native_destroyed.store(true);},1,1,0);
 run("binding inactive",[](auto&,auto&r,auto&,auto&){r.engine_object_host_binding_active.store(false);},1,1,0);
 run("not JS-owned",[](auto&,auto&r,auto&,auto&){r.ownership=V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;},1,1,0);
 run("not Node",[](auto&,auto&r,auto&,auto&){r.node_compatible=false;},1,1,0);
 run("invalid key",[](auto&,auto&r,auto&,auto&){r.host_object_key=1;},1,1,0);
 { ScopedV8FusedPostCallContext scope(nullptr,nullptr,1); assert(!scope.context() && !tls); ++checks; }
 V8TypedObjectArena arena; arena.host=&host; std::array<V8TypedObjectRecord,16> records;
 std::array<V8TypedReceiverTokenSnapshot,16> tokens{};
 for(int i=0;i<16;i++){ records[i].host_object_key=4096+i*16; tokens[i]={&arena,&records[i],1,unsigned(i+1)}; }
 { ScopedV8FusedPostCallContext scope(&arena,tokens.data(),16); assert(tls && tls->target_count==16); ++checks; }
 assert(tls==nullptr);
 { ScopedV8FusedPostCallContext outer(&arena,tokens.data(),1); auto *saved=tls; assert(saved);
  arena.journal=true; { ScopedV8FusedPostCallContext rejected(&arena,tokens.data(),1); assert(tls==saved && !rejected.context()); } assert(tls==saved); ++checks;
  arena.journal=false; { ScopedV8FusedPostCallContext inner(&arena,tokens.data(),1); assert(tls!=saved && tls->previous==saved); } assert(tls==saved); ++checks;
  try { ScopedV8FusedPostCallContext inner(&arena,tokens.data(),1); throw std::runtime_error("expected"); } catch(const std::runtime_error&){} assert(tls==saved); ++checks;
 }
 assert(tls==nullptr && pushes==pops);
 std::printf("fused context: %d compiled routing/lifetime checks, real payload size=%zu, no timing\\n",checks,sizeof(V8FusedPostCallContext));
}
`;
  const unit = path.join(work, "fused.cpp"), exe = path.join(work, "fused.exe"); fs.writeFileSync(unit, program, { flag: "wx" });
  const args = ["/nologo", "/std:c++20", "/EHsc", "/utf-8", "/O2", "/MT", "/I" + root, unit, "/Fo:" + path.join(work, "fused.obj"), "/Fe:" + exe];
  const built = cp.spawnSync(settings.compilerExecutable, args, { cwd: work, env, windowsHide: true, encoding: "utf8", timeout: 60000 });
  fs.writeFileSync(path.join(work, "compile.json"), JSON.stringify({ args, status: built.status, stdout: built.stdout, stderr: built.stderr }, null, 2));
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const run = cp.spawnSync(exe, [], { cwd: work, windowsHide: true, encoding: "utf8", timeout: 10000 });
  fs.writeFileSync(path.join(work, "run.json"), JSON.stringify({ status: run.status, stdout: run.stdout, stderr: run.stderr }, null, 2));
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const report = { sourceSha256: crypto.createHash("sha256").update(bindings).digest("hex"), runtimeLaunched: false, timingCollected: false,
    boundary: "Production prepare/scope, real ABI, only constructor-count instrumentation; controlled arena/Host/TLS substitutes, not live GC or threads", work, output: run.stdout };
  fs.writeFileSync(path.join(work, "report.json"), JSON.stringify(report, null, 2) + "\n");
  process.stdout.write(run.stdout); console.log("Fused fixture retained: " + work);
};
