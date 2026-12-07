"use strict";
// 全文件精确逆向；不改变通用JSON、compact、生命周期或回滚原算法。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {take}=require("./helpers/engine-typed-host-vararg-source.cjs");
const root=path.resolve(__dirname,".."),norm=s=>s.replace(/\r/gu,""),sha=s=>crypto.createHash("sha256").update(norm(s)).digest("hex");
const originals={
 "include/godottsx/native_js_runtime_backend.h":"ae8b53f6aeb840db139513afab264a92f55adfd3759925daff4af4872f5ff837",
 "core/godottsx_runtime.h":"190dbd236a2527790505cb0eebe95a3d2a075a69baf68304c515741a80be458c",
 "core/godottsx_runtime.cpp":"228fb4fafe457641ea1d386542063169435d5f7fb5635ff4646582267ecb049d",
 "backends/v8/v8_runtime.h":"633942124cd98e1d972cb2f35496d76a909a66cd278215597dedfd8c1465bf59",
 "backends/v8/v8_runtime.cpp":"518d6318544dedc546712280f1c12f21ce323dfee55cc402d3c9db158b8214f9"
};
function verify(sources){
 if(!sources){
  sources=Object.fromEntries(Object.keys(originals).map(p=>[p,norm(fs.readFileSync(path.join(root,"native/godottsx_runtime",p),"utf8"))]));
  sources["core/godottsx_runtime.cpp"]=require("./v8-module-source-read-regression.cjs").normalize(sources["core/godottsx_runtime.cpp"]);
 }
 const b="backends/v8/v8_runtime.cpp",c="core/godottsx_runtime.cpp";
 assert.equal(sources[c].split("Dictionary module_sources_result = set_runtime_module_sources_at_safepoint(").length,2,"唯一模块调用必须接入数据通道");
 for(const[p,marker]of[["core/godottsx_runtime.h","  Dictionary set_runtime_module_sources_at_safepoint("],["backends/v8/v8_runtime.h","  Dictionary set_module_sources("],["include/godottsx/native_js_runtime_backend.h","  virtual Dictionary set_module_sources("]])assert.equal(sources[p].split(marker).length,2,p+"声明必须存在且唯一");
 const body=take(sources[b],"V8Runtime::set_module_sources");
 assert.equal(sha(body),"b4b4b4e9ec0b1d6598591b2f1a9fb250b30855a4ee2405384ad7618cd3bbe0fd","完整共享数据通道不得旁路或扩张");
 const immutable=take(sources[c],"has_immutable_bundle_source_bytes"),clone=take(sources[c],"duplicate_bundle_source_image");
 assert.equal(sha(immutable),"eac42d1318a37995fc12ccfd9fae8b22937e2ca9b39696d2b8ca0b1c6e88a494","只读字节形状及平台选择");
 assert.equal(sha(clone),"42cf58437cfd89071273614db7483336f64d4c1799decbdcb8ff37082b17b60a","正文只读共享、元数据原深复制和键序");
 const safe=take(sources[c],"GodotTSXRuntime::set_runtime_module_sources_at_safepoint");
 assert.equal(safe.split("runtime_backend().set_module_sources(name, value)").length,2,"safepoint必须调用新模块操作");
 const oldSafe=take(sources[c],"GodotTSXRuntime::set_runtime_global_json_at_safepoint");
 assert.equal(safe.replaceAll("set_runtime_module_sources_at_safepoint","set_runtime_global_json_at_safepoint").replace("const Dictionary &value)","const Variant &value)").replace(".set_module_sources(name, value)",".set_global_json(name, value)"),oldSafe,"保留原VariantCell safepoint及错误优先级");
 const restored={...sources};
 restored[b]=restored[b].replace(body+"\n\n","");
 for(const include of["#include <godot_cpp/variant/packed_byte_array.hpp>\n","#include <limits>\n","#include <unordered_map>\n"])restored[b]=restored[b].replace(include,"");
 restored[c]=restored[c].replace(immutable+"\n\n","").replace(clone+"\n\n","");
 assert.equal((restored[c].match(/duplicate_bundle_source_image\(/gu)||[]).length,11,"所有源码快照复制点必须迁移，不能只改成功链");
 restored[c]=restored[c].replaceAll('duplicate_bundle_source_image(Dictionary(prepare_result["image"]))','Dictionary(prepare_result["image"]).duplicate(true)');
 restored[c]=restored[c].replace(/duplicate_bundle_source_image\((\w+)\)/gu,"$1.duplicate(true)");
 assert.equal(restored[c].split('.duplicate(!has_immutable_bundle_source_bytes(source_image))').length,2,"实际安装不能再deep duplicate字节正文");
 restored[c]=restored[c].replace('.duplicate(!has_immutable_bundle_source_bytes(source_image))','.duplicate(true)');
 const sourceBlock='#if defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8\n      // Keep the original FileAccess decoding/BOM/error behavior, not raw bytes.\n      module_sources[module_path] = module_file->get_as_text().to_utf8_buffer();\n#else\n      module_sources[module_path] = module_file->get_as_text();\n#endif';
 assert.equal(restored[c].split(sourceBlock).length,2,"原文件解码后编码，禁止跳过解码／只改专项模块");restored[c]=restored[c].replace(sourceBlock,'      module_sources[module_path] = module_file->get_as_text();');
 const encodingBlock='#if defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8\n    image["moduleSourcesEncoding"] = "utf8";\n#endif\n';assert.equal(restored[c].split(encodingBlock).length,2);restored[c]=restored[c].replace(encodingBlock,"");
 restored[c]=restored[c].replace(safe+"\n\n","").replace("Dictionary module_sources_result = set_runtime_module_sources_at_safepoint(","Dictionary module_sources_result = set_runtime_global_json_at_safepoint(");
 restored["core/godottsx_runtime.h"]=restored["core/godottsx_runtime.h"].replace("  Dictionary set_runtime_module_sources_at_safepoint(const String &name, const Dictionary &value);\n","");
 restored["backends/v8/v8_runtime.h"]=restored["backends/v8/v8_runtime.h"].replace("  Dictionary set_module_sources(const String &name, const Dictionary &value) override;\n","");
 restored["include/godottsx/native_js_runtime_backend.h"]=restored["include/godottsx/native_js_runtime_backend.h"].replace("  // Internal module-text transport; other backends retain their existing path.\n  virtual Dictionary set_module_sources(const String &name, const Dictionary &value) {\n    return set_global_json(name, value);\n  }\n","");
 for(const[p,h]of Object.entries(originals))assert.equal(sha(restored[p]),h,p+"完整旧源码／compact／回滚保持");
 const reloadTest=norm(fs.readFileSync(path.join(root,"tests/windows-v8-runtime-reload-transaction-regression.cjs"),"utf8"));
 const projected='require("./v8-module-source-data-regression.cjs").verify().restored["core/godottsx_runtime.cpp"]';
 assert.equal(reloadTest.split(projected).length,2,"旧reload断言只接入独立精确逆向，不改oracle");
 assert.equal(sha(reloadTest.replace(projected,"runtimeSource")),"4caa24566274649a420ac1dea8b72d3437454061088b4e0be97f1125ec62b86a","原reload源码测试的全部断言保持");
 return{sources,restored,body,immutable,clone};
}
function main({compile=process.argv.includes("--compile")}={}){
 const checked=verify(),b="backends/v8/v8_runtime.cpp",c="core/godottsx_runtime.cpp";
 const mutations=[
  [b,"&& defined(_WIN32)",""],[b,"&& GODOTTSX_NATIVE_CALL_SPEED",""],
  [b,"keys.sort();",""],[b,'if (key == "__proto__") continue;',""],
  [b,"sources->CreateDataProperty(","sources->Set("],
  [b,"globalThis[name] = sources;","this[name] = sources;"],
  [b,"ScopedV8JsTurn turn_scope(typed_object_arena);\n    v8::Local<v8::Object> sources","v8::Local<v8::Object> sources"],
  [b,"if (!drain_pending_jobs()) return last_error.duplicate(true);",""],
  [b,"evaluation_count += 1;\n  const String text","const String text"],
  [c,"runtime_backend().set_module_sources(name, value)","runtime_backend().set_global_json(name, value)"],
  [c,"Dictionary module_sources_result = set_runtime_module_sources_at_safepoint(","Dictionary module_sources_result = set_runtime_global_json_at_safepoint("],
  [c,'metadata = metadata.duplicate(true);','metadata = metadata.duplicate(false);'],
  [c,'Dictionary(image["moduleSources"]).duplicate(false)','Dictionary(image["moduleSources"]).duplicate(true)'],
  [c,'previous_source_image);','previous_source_image).duplicate(true);'],
  [c,'get_as_text().to_utf8_buffer()','get_buffer(module_file->get_length())'],
  [b,'previous->second.first == length','true'],
  [b,'texts.find(data)','texts.end()'],
  [b,'static_cast<int>(length)).ToLocal(&text)','-1).ToLocal(&text)'],
  [b,'try_catch.HasCaught()) { properties_ok = false; break; }','false) { properties_ok = false; break; }'],
 ];
 for(const[p,from,to]of mutations){assert.ok(checked.sources[p].includes(from),from);assert.throws(()=>verify({...checked.sources,[p]:checked.sources[p].replace(from,to)}),undefined,from);}
 console.log(JSON.stringify({passed:true,files:5,negativeControls:mutations.length,fullOriginalsPreserved:true,formalBenchmark:false}));
 if(compile){require("./helpers/v8-module-source-data-fixture.cjs")(checked);require("./helpers/v8-module-source-snapshot-fixture.cjs")(checked);}
}
module.exports={verify,take,sha,run:main};if(require.main===module)main();
