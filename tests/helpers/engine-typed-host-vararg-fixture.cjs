"use strict";
// 编译真实ABI、完整生产解析／调用／加载器。Engine类为有资源事件的
// 替身，只证明这些控制流，不代替真实DLL、GC、引擎业务或性能。
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process"), assert = require("node:assert/strict");
const source = require("./engine-typed-host-vararg-source.cjs");
module.exports = function run() {
  const root = path.resolve(__dirname, "../.."), read = file => fs.readFileSync(path.join(root, file), "utf8");
  const host = read("native/jsbradge_engine_typed_host/engine_typed_host.cpp"), client = read("native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.cpp");
  const resolve = source.take(host, "resolve_vararg_method"), call = source.take(host, "call_fixed_vararg_string_name");
  const load = source.take(client, "load_engine_typed_host"), loadedStruct = /^struct LoadedEngineTypedHost \{[^]*?^\};/mu.exec(client)?.[0];
  assert.ok(loadedStruct);
  const clientResolve = source.take(client, "jsbradge_resolve_engine_typed_vararg_method"), clientCall = source.take(client, "jsbradge_call_engine_typed_fixed_vararg_string_name");
  const prelude = String.raw`
#define NOMINMAX
#include <windows.h>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include "native/jsbradge_runtime/core/jsbradge_engine_typed_host_abi.h"
static int checks=0;
static void ensure(bool b,int line){if(!b){std::printf("rejected line=%d checks=%d\n",line,checks);std::exit(41);}++checks;}
#define ENSURE(x) ensure(bool(x),__LINE__)
struct StringName { const char *text; explicit StringName(const char *s):text(s){} };
struct Variant {
 enum Type{NIL,INT,STRING_NAME,FLOAT}; static inline int live=0,created=0,destroyed=0;
 Type type=NIL; int64_t number=0; const char *text=nullptr;
 Variant(){++live;++created;} explicit Variant(const StringName&s):type(STRING_NAME),text(s.text){++live;++created;}
 explicit Variant(int64_t n):type(INT),number(n){++live;++created;}
 Variant(const Variant&o):type(o.type),number(o.number),text(o.text){++live;++created;}
 ~Variant(){--live;++destroyed;} explicit operator int64_t()const{return type==INT?number:0;}
};
struct Object { bool alive=true; };
struct Callable { struct CallError { int error=0; }; };
struct MethodBind {
 bool vararg=true,statik=false,returns=true,nil=false; int argc=1; uint32_t hash=123;
 Variant::Type arg=Variant::STRING_NAME,ret=Variant::INT; int64_t value=37; mutable int calls=0;
 int callError=0; const char *expected="outer"; std::function<void()> nested;
 uint32_t get_hash()const{return hash;} bool is_vararg()const{return vararg;} bool is_static()const{return statik;}
 int get_argument_count()const{return argc;} bool has_return()const{return returns;}
 Variant::Type get_argument_type(int i)const{return i<0?ret:arg;}
 Variant call(Object *o,const Variant **args,int count,Callable::CallError &e)const{
  ++calls;ENSURE(o&&o->alive&&count==1&&args&&args[0]);ENSURE(args[0]->type==Variant::STRING_NAME);
  ENSURE(std::strcmp(args[0]->text,expected)==0); if(nested)nested();
  ENSURE(std::strcmp(args[0]->text,expected)==0);e.error=callError;
  return returns&&!nil?Variant(value):Variant();
 }
};
namespace ClassDB { static MethodBind *selected=nullptr; static int lookups=0;
 static MethodBind *get_method(const StringName&,const StringName&){++lookups;return selected;}
}
`;
  const loaderWorld = String.raw`
namespace godot {
static const JsBradgeEngineTypedHostV1 *table=nullptr;
static const JsBradgeEngineTypedHostV1 *getter(){return table;}
namespace gdextension_interface {
 using Proc=void(*)();
 static Proc lookup(const char*s){ENSURE(std::strcmp(s,JSBRADGE_ENGINE_TYPED_HOST_INTERFACE_NAME)==0);return reinterpret_cast<Proc>(&getter);}
 static Proc (*get_proc_address)(const char*)=&lookup;
}
` + loadedStruct + "\n" + load + String.raw`
static LoadedEngineTypedHost current;
static const LoadedEngineTypedHost &loaded_engine_typed_host(){return current;}
static std::atomic<uint64_t> g_resolve_success_count{0},g_resolve_reject_count{0};
static int invokedCount=0,rejectedCount=0;
static void note_engine_typed_host_call_result(bool ok){(ok?invokedCount:rejectedCount)++;}
` + clientResolve + "\n" + clientCall + "\n}\n";
  const main = String.raw`
static void dummy(){}
int main(){
 SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
 MethodBind m;ClassDB::selected=&m;
 for(int signature:{1,2,3})for(int fault=0;fault<10;fault++){
  m=MethodBind{};if(signature==1)m.returns=false;
  switch(fault){case 1:m.vararg=false;break;case 2:m.statik=true;break;case 3:m.argc=0;break;case 4:m.argc=2;break;case 5:m.arg=Variant::INT;break;case 6:m.hash=9;break;case 7:m.returns=!m.returns;break;case 8:if(m.returns)m.ret=Variant::FLOAT;break;case 9:ClassDB::selected=nullptr;break;}
  const bool expected=signature<3&&(fault==0||(fault==8&&signature==1));
  ENSURE((resolve_vararg_method("Any","method",123,signature)!=nullptr)==expected);ClassDB::selected=&m;
 }
 ENSURE(resolve_vararg_method(nullptr,"method",123,2)==nullptr);ENSURE(resolve_vararg_method("Any",nullptr,123,2)==nullptr);
 m=MethodBind{};Object object;StringName name("outer");int64_t result=-9;
 ENSURE(!call_fixed_vararg_string_name(nullptr,&object,&name,&result));
 ENSURE(!call_fixed_vararg_string_name(&m,nullptr,&name,&result));
 ENSURE(!call_fixed_vararg_string_name(&m,&object,nullptr,&result));ENSURE(m.calls==0&&result==-9&&Variant::live==0);
 for(int error:{0,1,2,7})for(bool nil:{false,true})for(bool returns:{false,true}){
  m.callError=error;m.nil=nil;m.returns=returns;const int before=m.calls;result=-9;
  const bool invoked=call_fixed_vararg_string_name(&m,&object,&name,returns?&result:nullptr)!=0;
  // This is the caller's fallback rule. Business errors must not execute twice.
  if(!invoked)call_fixed_vararg_string_name(&m,&object,&name,returns?&result:nullptr);
  ENSURE(invoked&&m.calls==before+1);ENSURE(result==(returns?(nil?0:m.value):-9));ENSURE(Variant::live==0);
 }
 m=MethodBind{};MethodBind inner;inner.expected="inner";StringName innerName("inner");
 m.nested=[&](){int64_t nested=-1;ENSURE(call_fixed_vararg_string_name(&inner,&object,&innerName,&nested)==1);ENSURE(nested==37);object.alive=false;};
 ENSURE(call_fixed_vararg_string_name(&m,&object,&name,&result)==1);ENSURE(m.calls==1&&inner.calls==1&&result==37&&Variant::live==0);
 ENSURE(Variant::created==Variant::destroyed);
 JsBradgeEngineTypedHostV1 h{};h.abi_version=1;h.struct_size=sizeof(h);h.capabilities=(UINT64_C(1)<<17)-1;
#define INIT(field) h.field=reinterpret_cast<decltype(h.field)>(&dummy)
 INIT(resolve_method);INIT(call_bool_arg_void);INIT(call_int_arg_void);INIT(call_float_arg_void);
 INIT(call_bool_return);INIT(call_int_return);INIT(call_float_return);INIT(call_bool_arg_discard);
 INIT(call_int_arg_discard);INIT(call_float_arg_discard);INIT(resolve_method_descriptor);INIT(call_raw_ptrcall);
 INIT(call_raw_ptrcall_with_binding_state);
#undef INIT
 h.resolve_vararg_method=&resolve_vararg_method;h.call_fixed_vararg_string_name=&call_fixed_vararg_string_name;
 const uint32_t base=uint32_t(offsetof(JsBradgeEngineTypedHostV1,resolve_vararg_method));
 const auto original=h;
 for(uint32_t size:{15u,base-1,base,base+8,uint32_t(sizeof(h)-1),uint32_t(sizeof(h)),uint32_t(sizeof(h)+32)})
 for(uint64_t cap:{UINT64_C(0),UINT64_C(32767),UINT64_C(131071)})for(int missing=0;missing<3;missing++){
  h=original;h.struct_size=size;h.capabilities=cap;
  if(missing==1)h.resolve_vararg_method=nullptr;if(missing==2)h.call_fixed_vararg_string_name=nullptr;
  godot::table=&h;const auto loaded=godot::load_engine_typed_host();
  const bool baseOk=size>=base&&(cap&32767)==32767;
  ENSURE(loaded.abi_valid==baseOk);ENSURE(loaded.fixed_vararg_string_name_available==(baseOk&&size>=sizeof(h)&&(cap&65536)!=0&&missing==0));
 }
 h=original;godot::table=&h;
 for(uint32_t version:{0u,2u}){h.abi_version=version;const auto bad=godot::load_engine_typed_host();ENSURE(!bad.abi_valid&&!bad.fixed_vararg_string_name_available);}
 h=original;h.call_raw_ptrcall=nullptr;ENSURE(!godot::load_engine_typed_host().abi_valid);
 godot::table=nullptr;ENSURE(!godot::load_engine_typed_host().available);
 auto lookup=godot::gdextension_interface::get_proc_address;godot::gdextension_interface::get_proc_address=nullptr;ENSURE(!godot::load_engine_typed_host().available);godot::gdextension_interface::get_proc_address=lookup;
 // The old table ends exactly at a protected page: accidental tail reads fail.
 SYSTEM_INFO si{};GetSystemInfo(&si);const size_t page=si.dwPageSize;
 auto *pages=static_cast<unsigned char*>(VirtualAlloc(nullptr,page*2,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE));ENSURE(pages);
 DWORD oldProtect=0;ENSURE(VirtualProtect(pages+page,page,PAGE_NOACCESS,&oldProtect));
 h=original;h.struct_size=base;std::memcpy(pages+page-base,&h,base);
 godot::table=reinterpret_cast<const JsBradgeEngineTypedHostV1*>(pages+page-base);
 auto oldTable=godot::load_engine_typed_host();ENSURE(oldTable.abi_valid&&!oldTable.fixed_vararg_string_name_available);ENSURE(VirtualFree(pages,0,MEM_RELEASE));
 h=original;h.struct_size=sizeof(h);godot::table=&h;godot::current=godot::load_engine_typed_host();
 object.alive=true;m=MethodBind{};ClassDB::selected=&m;
 auto handle=godot::jsbradge_resolve_engine_typed_vararg_method("Any","method",123,JSBRADGE_ENGINE_TYPED_VARARG_STRING_NAME_INT);ENSURE(handle==&m);
 ENSURE(godot::jsbradge_call_engine_typed_fixed_vararg_string_name(handle,&object,&name,&result));ENSURE(godot::invokedCount==1&&result==37);
 godot::current.fixed_vararg_string_name_available=false;const int before=m.calls;
 ENSURE(!godot::jsbradge_call_engine_typed_fixed_vararg_string_name(handle,&object,&name,&result));ENSURE(m.calls==before);
 ENSURE(godot::jsbradge_resolve_engine_typed_vararg_method("Any","method",123,JSBRADGE_ENGINE_TYPED_VARARG_STRING_NAME_INT)==nullptr);
 ENSURE(Variant::live==0&&Variant::created==Variant::destroyed);
 std::printf("vararg Host: %d checks; full production functions, real ABI, old-table guard page, nested lifetime, no double invoke; controlled non-timing\n",checks);
}
`;
  const work = fs.mkdtempSync(path.join(root, ".generated-checks/engine-typed-host-vararg-"));
  const settings = JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"));
  let install = path.dirname(settings.compilerExecutable); for (let i = 0; i < 7; ++i) install = path.dirname(install);
  const setup = cp.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", `call "${path.join(install, "Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`], { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true, timeout: 60000 });
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const env = { ...process.env }; for (const line of setup.stdout.split(/\r?\n/u)) { const at = line.indexOf("="); if (at > 0) env[line.slice(0, at)] = line.slice(at + 1); }
  env.CL = "/cgthreads1"; env._CL_ = "";
  const save = (name, value) => fs.writeFileSync(path.join(work, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  const variants = [
    ["production", call, loaderWorld, 0],
    ["bad-business-error-fallback", call.replace("  return 1;", "  return error.error == 0;"), loaderWorld, 41],
    ["bad-old-table-size", call, loaderWorld.replace("host->struct_size < offsetof(JsBradgeEngineTypedHostV1, resolve_vararg_method)", "host->struct_size < sizeof(JsBradgeEngineTypedHostV1)"), 41],
    ["bad-shared-prefix", call.replace("  const Variant value(", "  static const Variant value("), loaderWorld, 41],
  ];
  for (const [name, body, world, expected] of variants) {
    const program = prelude + resolve + "\n" + body + "\n" + world + main;
    const file = path.join(work, name + ".cpp"), exe = path.join(work, name + ".exe"); fs.writeFileSync(file, program, { flag: "wx" });
    const args = ["/nologo", "/std:c++20", "/EHsc", "/utf-8", "/O2", "/MT", "/I" + root, file, "/Fo:" + path.join(work, name + ".obj"), "/Fe:" + exe];
    const build = cp.spawnSync(settings.compilerExecutable, args, { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 60000 });
    save(name + "-compile.json", { args, status: build.status, error: build.error?.message || null, stdout: build.stdout, stderr: build.stderr });
    assert.equal(build.status, 0, build.stdout + build.stderr);
    const result = cp.spawnSync(exe, [], { cwd: work, windowsHide: true, encoding: "utf8", timeout: 10000 });
    save(name + "-run.json", { status: result.status, error: result.error?.message || null, stdout: result.stdout, stderr: result.stderr });
    assert.equal(result.status, expected, name + ": " + result.stdout + result.stderr); process.stdout.write(result.stdout);
  }
  save("report.json", { passed: true, actualAbi: true, functions: [resolve, call, loadedStruct, load, clientResolve, clientCall].map(source.sha), negativeAlgorithms: 3,
    runtimeExecuted: false, timingCollected: false, limits: ["Engine／Variant／ClassDB是资源事件替身；不证明真实GC、任意并发、Engine业务或吞吐。", "旧表页面保护使用真实Windows内存；只证明当前加载器分支和ABI边界。"] });
  console.log("变参桥受控编译证据：" + work); return { work };
};
