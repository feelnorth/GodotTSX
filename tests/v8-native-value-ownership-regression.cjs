"use strict";
// 共享值所有权：冻结原生产控制流，只允许同类型标记及最终槽move。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const files={bindings:"native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",codec:"native/godottsx_runtime/core/godottsx_native_method_codec.h",value:"native/godottsx_runtime/core/godottsx_native_value.h",storage:"native/godottsx_runtime/backends/v8/v8_native_method_entry.h"};
const marks={prepare:"template <size_t Index, uint32_t Kind, typename Storage, typename ArrayFrame>\nbool prepare_v8_signature_argument(",codec:"void *godottsx_prepare_native_argument(",value:"struct GodotTSXNativeValue {",storage:"template <typename T> class V8NativeActualStorage {"};
function take(source,mark){const at=source.indexOf(mark),open=source.indexOf("{",at);assert.ok(at>=0&&open>at,mark);let d=1,end=open+1;for(;end<source.length&&d;end++){if(source[end]==="{")d++;else if(source[end]==="}")d--;}assert.equal(d,0);return source.slice(at,end);}
function once(source,from,to){assert.equal(source.split(from).length,2,from);return source.replace(from,to);}
function project(sources){
 const value=take(sources.value,marks.value),storage=take(sources.storage,marks.storage);
 const prepare=take(sources.bindings,marks.prepare);
 const codec="template <uint32_t Kind, typename ValidatedObjects>\n"+take(sources.codec,marks.codec);
 for(const part of ["storage.emplace(std::move(*prepared));", "native_arguments[Index] = storage.get();", "if (prepared == nullptr)", "Index >= size_t(supplied_count)", "!frame->arguments[Index].direct"])assert.ok(prepare.includes(part),part);
 for(const part of ["if (value.kind != GodotTSXTypedValueKind::VARIANT) return nullptr;", "variant->get_type() != Variant::CALLABLE","value.get_if<Callable>() == nullptr", "value.prepared_kind == Kind ? value.get_if<T>() : nullptr","value.prepared = true;"])assert.ok(codec.includes(part),part);
 assert.match(value,/storage.template emplace<T>\(std::move\(value\)\)/);assert.match(storage,/get\(\)->~T\(\)/);
 return {prepare,codec,value,storage};
}
function sources(){return Object.fromEntries(Object.entries(files).map(([key,p])=>[key,read(p)]));}
function run(){const input=sources();project(input);const mutations=[
 ["bindings","storage.emplace(std::move(*prepared));","storage.emplace(*prepared);"],
 ["bindings","storage.emplace(std::move(*prepared));","native_arguments[Index] = prepared; return true;"],
 ["bindings","if (prepared == nullptr)","if (false)"],
 ["bindings","Index >= size_t(supplied_count)","false"],
 ["bindings","!frame->arguments[Index].direct","true"],
 ["codec","if (value.kind != GodotTSXTypedValueKind::VARIANT) return nullptr;","if (false) return nullptr;"],
 ["codec","variant->get_type() != Variant::CALLABLE","false"],
 ["codec","value.get_if<Callable>() == nullptr","false"],
 ["codec","value.prepared_kind == Kind ? value.get_if<T>() : nullptr","value.get_if<T>()"],
 ["codec","value.prepared = true;","value.prepared = false;"],
 ];for(const[key,from,to]of mutations){const fragment=take(input[key],key==="bindings"?marks.prepare:marks.codec),changed=input[key].replace(fragment,once(fragment,from,to));assert.throws(()=>project({...input,[key]:changed}),{code:"ERR_ASSERTION"},from);}
 console.log("native输入所有权：当前参数准备、类型转换与存储所有权、10项破坏变异通过；不计时。");
 if(process.argv.includes("--compile"))require("./helpers/v8-native-value-ownership-fixture.cjs")(project(input));
}
module.exports={project,sources,run,take};if(require.main===module)run();
