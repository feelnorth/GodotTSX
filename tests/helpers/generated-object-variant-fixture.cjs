"use strict";
// 编译完整生产helper及既有wrapper解析函数；Variant／Engine为受控替身。
// 不证明真实GC、并发、ABI包装或性能，真实两库门另行执行。
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process"), assert = require("node:assert/strict");
const proof = require("./generated-object-variant-source.cjs"), { take } = require("./engine-typed-host-vararg-source.cjs");
module.exports = function run({ engineOnly = false } = {}) {
  const root = path.resolve(__dirname, "../.."), read = file => fs.readFileSync(path.join(root, file), "utf8");
  const header = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
  const core = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
  const body = proof.take(read("native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp"));
  const original = proof.oldHelper(body);
  const object = /^struct GodotTSXValidatedObject \{[^]*?^\};/mu.exec(header)[0];
  const methodKind = /^enum class GodotTSXTypedMethodCallKind[^]*?^\};/mu.exec(header)[0];
  const call = /^struct GodotTSXValidatedObjectCall \{[^]*?^\};/mu.exec(header)[0];
  const engine = take(core, "godottsx_validated_engine_object"), wrapper = take(core, "godottsx_require_validated_native_ptr");
  const prelude = String.raw`
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h"
static int checks=0;
#define ENSURE(x) do{++checks;if(!(x)){std::fprintf(stderr,"failed line %d: %s\n",__LINE__,#x);std::exit(41);}}while(0)
constexpr int GODOTTSX_TYPED_MAX_ARGS=16;
using GodotObject=void;
struct Object{void *_owner=nullptr;};
class GodotTSXTypedBindingRegistry;
namespace internal {
static int lookups=0;static Object *answer=nullptr;static void *expected=nullptr;
static Object *get_object_instance_binding(GodotObject *p){++lookups;ENSURE(p==expected);return answer;}
}
enum class GodotTSXTypedValueKind{NIL,OBJECT,INT};
struct GodotTSXTypedValue{GodotTSXTypedValueKind kind=GodotTSXTypedValueKind::OBJECT;int64_t number=0;};
struct Variant {
 Object *object=nullptr;int64_t number=0;
 Variant()=default;explicit Variant(Object*p):object(p){}
};
namespace GodotTSXTypedValueCodec{
static int conversions=0;
static Variant to_variant(const GodotTSXTypedValue&v){++conversions;Variant out;out.number=v.number;return out;}
}
`;
  const main = engineOnly ? String.raw`
int main(){
 int engineKey=0;Object native{&engineKey},sentinel{};
 GodotTSXValidatedObjectCall call;auto &arg=call.arguments[1];arg.resolved=true;
 arg.engine_object_ptr=&engineKey;internal::expected=&engineKey;internal::answer=&native;
 GodotTSXTypedValue value;Variant out(&sentinel);
 ENSURE(decode_variant_value(call,1,value,out));ENSURE(out.object==&native&&internal::lookups==1);
 std::printf("Object-to-Variant engine-only: %d checks; old algorithm must lose this object\n",checks);
}
` : String.raw`
int main(){
 int engineKey=0;Object native{&engineKey},sentinel{};Object *slot=nullptr;
 GodotTSXValidatedObjectCall call;auto &arg=call.arguments[1];arg.resolved=true;
 GodotTSXTypedValue value;Variant out(&sentinel);
 arg.native_ptr=&native;ENSURE(decode_variant_value(call,1,value,out));ENSURE(out.object==&native&&internal::lookups==0);
 arg.native_ptr=nullptr;slot=&native;arg.native_ptr_slot=&slot;out=Variant(&sentinel);
 ENSURE(decode_variant_value(call,1,value,out));
#if GODOTTSX_NATIVE_CALL_SPEED
 ENSURE(out.object==&native&&internal::lookups==0);
#else
 ENSURE(out.object==nullptr&&internal::lookups==0);
#endif
 slot=nullptr;arg.engine_object_ptr=&engineKey;internal::expected=&engineKey;internal::answer=&native;
 out=Variant(&sentinel);ENSURE(decode_variant_value(call,1,value,out));
#if GODOTTSX_NATIVE_CALL_SPEED
 ENSURE(out.object==&native&&slot==&native&&internal::lookups==1);
 ENSURE(decode_variant_value(call,1,value,out));ENSURE(out.object==&native&&internal::lookups==1);
#else
 ENSURE(out.object==nullptr&&slot==nullptr&&internal::lookups==0);
#endif
 // No slot is also supported; there is no newly invented cache.
 arg.native_ptr_slot=nullptr;out=Variant(&sentinel);const int before=internal::lookups;
 ENSURE(decode_variant_value(call,1,value,out));
#if GODOTTSX_NATIVE_CALL_SPEED
 ENSURE(out.object==&native&&internal::lookups==before+1);
#else
 ENSURE(out.object==nullptr&&internal::lookups==before);
#endif
 // Live engine owner whose wrapper cannot be made must not turn into null.
 internal::answer=nullptr;out=Variant(&sentinel);
#if GODOTTSX_NATIVE_CALL_SPEED
 ENSURE(!decode_variant_value(call,1,value,out));ENSURE(out.object==&sentinel);
#else
 ENSURE(decode_variant_value(call,1,value,out));ENSURE(out.object==nullptr);
#endif
 // A resolved empty Object carrier is the old, valid explicit-null contract.
 arg.engine_object_ptr=nullptr;out=Variant(&sentinel);const int beforeNull=internal::lookups;
 ENSURE(decode_variant_value(call,1,value,out));ENSURE(out.object==nullptr&&internal::lookups==beforeNull);
 arg.resolved=false;arg.native_ptr=&native;out=Variant(&sentinel);
 ENSURE(!decode_variant_value(call,1,value,out));ENSURE(out.object==&sentinel);
 for(int index:{-1,GODOTTSX_TYPED_MAX_ARGS}){ENSURE(!decode_variant_value(call,index,value,out));ENSURE(out.object==&sentinel);}
 value.kind=GodotTSXTypedValueKind::INT;value.number=73;
 ENSURE(decode_variant_value(call,1,value,out));ENSURE(out.object==nullptr&&out.number==73&&GodotTSXTypedValueCodec::conversions==1);
 std::printf("Object-to-Variant: %d checks, speed=%d; full production functions, controlled non-timing\n",checks,GODOTTSX_NATIVE_CALL_SPEED);
}
`;
  const work = fs.mkdtempSync(path.join(root, ".generated-checks/generated-object-variant-"));
  const settings = JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"));
  let install = path.dirname(settings.compilerExecutable); for (let i = 0; i < 7; ++i) install = path.dirname(install);
  const setup = cp.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", `call "${path.join(install, "Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`], { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true, timeout: 60000 });
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const env = { ...process.env }; for (const line of setup.stdout.split(/\r?\n/u)) { const at = line.indexOf("="); if (at > 0) env[line.slice(0, at)] = line.slice(at + 1); }
  env.CL = "/cgthreads1"; env._CL_ = "";
  const save = (name, value) => fs.writeFileSync(path.join(work, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  const variants = engineOnly ? [
    ["production-engine-only", body, 1, 0], ["old-engine-pointer-lost", original, 1, 41],
  ] : [
    ["production-speed", body, 1, 0], ["production-compact", body, 0, 0],
    ["old-slot-pointer-lost", original, 1, 41],
    ["bad-ignore-slot", body.replace("godottsx_require_validated_native_ptr(argument)", "argument.native_ptr"), 1, 41],
    ["bad-null-on-wrapper-failure", body.replace("native_ptr == nullptr && godottsx_validated_engine_object(argument) != nullptr", "false"), 1, 41],
    ["bad-reject-explicit-null", body.replace("native_ptr == nullptr && godottsx_validated_engine_object(argument) != nullptr", "native_ptr == nullptr"), 1, 41],
    ["bad-unresolved-carrier", body.replace("!validated.arguments[argument_index].resolved", "false"), 1, 41],
  ];
  for (const [name, functionBody, speed, expected] of variants) {
    const program = prelude + "\n" + object + "\n" + methodKind + "\n" + call + "\n" + engine + "\n" + wrapper + "\n" + functionBody + "\n" + main;
    const file = path.join(work, name + ".cpp"), exe = path.join(work, name + ".exe"); fs.writeFileSync(file, program, { flag: "wx" });
    const args = ["/nologo", "/std:c++20", "/EHsc", "/utf-8", "/O2", "/MT", "/DGODOTTSX_NATIVE_CALL_SPEED=" + speed, "/I" + root, "/FIinitializer_list", file, "/Fo:" + path.join(work, name + ".obj"), "/Fe:" + exe];
    const build = cp.spawnSync(settings.compilerExecutable, args, { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 60000 });
    save(name + "-compile.json", { args, status: build.status, error: build.error?.message || null, stdout: build.stdout, stderr: build.stderr });
    assert.equal(build.status, 0, build.stdout + build.stderr);
    const result = cp.spawnSync(exe, [], { cwd: work, encoding: "utf8", windowsHide: true, timeout: 10000 });
    save(name + "-run.json", { status: result.status, error: result.error?.message || null, stdout: result.stdout, stderr: result.stderr });
    assert.equal(result.status, expected, name + ": " + result.stdout + result.stderr); process.stdout.write(result.stdout);
  }
  save("report.json", { passed: true, engineOnly, functions: { decode: proof.sha(body), oldDecode: proof.sha(original), engine: proof.sha(engine), wrapper: proof.sha(wrapper) },
    variants: variants.map(([name, , speed, status]) => ({ name, speed, expectedExit: status })), formalBenchmark: false, timingCollected: false, actualEngineExecuted: false });
  console.log("Object→Variant受控编译证据：" + work); return { work };
};
