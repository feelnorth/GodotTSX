"use strict";
// 共享值所有权：冻结原生产控制流，只允许同类型标记及最终槽move。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>require("./helpers/v8-native-call-transport-source.cjs").restore(fs.readFileSync(path.join(root,p),"utf8"),path.basename(p)).replace(/\r/g,""),hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const files={bindings:"native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",codec:"native/godottsx_runtime/core/godottsx_native_method_codec.h",value:"native/godottsx_runtime/core/godottsx_native_value.h",storage:"native/godottsx_runtime/backends/v8/v8_native_method_entry.h"};
const marks={prepare:"template <size_t Index, uint32_t Kind, typename Storage>\nbool prepare_v8_signature_argument(",codec:"template <uint32_t Kind>\nvoid *godottsx_prepare_native_argument(",value:"struct GodotTSXNativeValue {",storage:"template <typename T> class V8NativeActualStorage {"};
const expected={prepare:"5f7ab11a3ebdc7305a840ae7249129aa60e0f26328ecbf708e28f7a7cc53f295",codec:"f47d700222cb0c882e6e86f695ad3a748bee2cf77507fcb34dd937ff61f2ca25",value:"c34868d6798d35b3399a5a8505ddc273d34eb32483bb3006b5009eb16ab1eece",storage:"bf1ad011680bf3978824705687d8a5c2c7fdd4ee04e72884fa6a824de5b2525b"};
const oldBranch=String.raw`    } else if (value.get_if<Callable>() != nullptr) {
      // V8 native Variant wrappers can provide the already-typed Callable
      // payload directly. This avoids a transient Variant copy while keeping
      // the same source-kind and final ptrcall storage contract.
      value.set_native<Callable>(Kind, *value.get_if<Callable>());
    } else {
      return nullptr;
    }`;
const newBranch=String.raw`    } else if (value.get_if<Callable>() == nullptr) {
      return nullptr;
    }`;
function take(source,mark){const at=source.indexOf(mark),open=source.indexOf("{",at);assert.ok(at>=0&&open>at,mark);let d=1,end=open+1;for(;end<source.length&&d;end++){if(source[end]==="{")d++;else if(source[end]==="}")d--;}assert.equal(d,0);return source.slice(at,end);}
function once(source,from,to){assert.equal(source.split(from).length,2,from);return source.replace(from,to);}
function project(sources,{allowBefore=false}={}){
 const value=take(sources.value,marks.value),storage=take(sources.storage,marks.storage);assert.equal(hash(value),expected.value);assert.equal(hash(storage),expected.storage);
 let prepare=take(sources.bindings,marks.prepare),codec=take(sources.codec,marks.codec),before;
 if(allowBefore){assert.equal(hash(prepare),expected.prepare);assert.equal(hash(codec),expected.codec);before={prepare,codec};prepare=once(prepare,"storage.emplace(*prepared);","storage.emplace(std::move(*prepared));");codec=once(codec,oldBranch,newBranch);}
 else{before={prepare:once(prepare,"storage.emplace(std::move(*prepared));","storage.emplace(*prepared);"),codec:once(codec,newBranch,oldBranch)};}
 assert.equal(hash(before.prepare),expected.prepare,"all non-transfer preparation control flow stays original");
 assert.equal(hash(before.codec),expected.codec,"all non-Callable codec control flow stays original");
 return{before:{...before,value,storage},after:{prepare,codec,value,storage}};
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
 console.log("native输入所有权：原完整两函数与两存储类型对照、10项破坏变异通过；不计时。");
 if(process.argv.includes("--compile"))require("./helpers/v8-native-value-ownership-fixture.cjs")(project(input));
}
module.exports={project,sources,run,oldBranch,newBranch,take};if(require.main===module)run();
