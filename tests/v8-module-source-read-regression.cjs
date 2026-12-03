"use strict";
// 合法UTF-8只读读取；完整当前core精确投影回2823，旧通道回归不减断言。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {take}=require("./helpers/engine-typed-host-vararg-source.cjs");
const root=path.resolve(__dirname,".."),norm=s=>s.replace(/\r/gu,""),sha=s=>crypto.createHash("sha256").update(norm(s)).digest("hex");
function verify(source=norm(fs.readFileSync(path.join(root,"native/jsbradge_runtime/core/jsbradge_runtime.cpp"),"utf8"))){
 const marker="#if defined(_WIN32) && JSBRADGE_NATIVE_CALL_SPEED && JSBRADGE_RUNTIME_VARIANT_V8\nbool is_canonical_bundle_source_utf8";
 assert.equal(source.split(marker).length,2,"共享读取必须仅Windows speed V8存在且唯一");
 const start=source.indexOf(marker),endMarker="\n#endif\n\nbool has_immutable_bundle_source_bytes",end=source.indexOf(endMarker,start)+9;
 assert.ok(end>start);const guard=source.slice(start,end);
 assert.equal(sha(guard),"be3bcaa2784bc6298511f1af7f83529390a48d084ea2f22968fdf9a7a7e2506d","完整验证／位置恢复／特殊输入回退不得旁路");
 const predicate=take(source,"is_canonical_bundle_source_utf8"),reader=take(source,"read_bundle_source_bytes");
 const current="      // Canonical UTF-8 needs no UTF-32 round trip; special inputs keep the decoder.\n      module_sources[module_path] = read_bundle_source_bytes(module_file);";
 const previous="      // Keep the original FileAccess decoding/BOM/error behavior, not raw bytes.\n      module_sources[module_path] = module_file->get_as_text().to_utf8_buffer();";
 assert.equal(source.split(current).length,2,"所有模块统一读取，不按文件／API特判");
 const restored=source.replace(guard,"").replace(current,previous);
 assert.equal(sha(restored),"ede69fdcdd7668a85ba830addbfcc10af4250e1787ca207657468c744511e355","完整core除读取层外逐字保持2823");
 const oldLoad=' sources??=Object.fromEntries(Object.keys(originals).map(p=>[p,norm(fs.readFileSync(path.join(root,"native/jsbradge_runtime",p),"utf8"))]));';
 const projectedLoad=' if(!sources){\n'+oldLoad.replace(' sources??=','  sources=')+'\n  sources["core/jsbradge_runtime.cpp"]=require("./v8-module-source-read-regression.cjs").normalize(sources["core/jsbradge_runtime.cpp"]);\n }';
 const dataTest=norm(fs.readFileSync(path.join(root,"tests/v8-module-source-data-regression.cjs"),"utf8"));
 assert.equal(dataTest.split(projectedLoad).length,2,"旧门只允许接入完整读取层逆向");
 assert.equal(sha(dataTest.replace(projectedLoad,oldLoad)),"d8dd61d2e963c79a8a9ae634ffd57e47823b0c50a19d65a3e3c092d56966f099","旧模块门的全部19反例／原oracle仍逐字保持");
 return{source,predicate,reader,guard,restored};
}
function run({compile=process.argv.includes("--compile")}={}){
 const checked=verify();const mutations=[
  ["&& JSBRADGE_RUNTIME_VARIANT_V8", ""],["&& JSBRADGE_NATIVE_CALL_SPEED", ""],
  ['if (lead == 0) return false;',''],['if (length >= 3 && data[0] == 0xef','if (false && length >= 3 && data[0] == 0xef'],
  ['lead >= 0xc2','lead >= 0xc0'],['lead <= 0xf4','lead <= 0xf7'],
  ['if (lead == 0xed) second_max = 0x9f;',''],['if (lead == 0xf4) second_max = 0x8f;',''],
  ['if (width > length - index) return false;',''],['file->seek(position);',''],
  ['static_cast<uint64_t>(bytes.size()) == length','true'],
  ['return module_file->get_as_text().to_utf8_buffer();','return bytes;'],
  ['module_sources[module_path] = read_bundle_source_bytes(module_file);','module_sources[module_path] = module_file->get_buffer(module_file->get_length());']
 ];
 for(const[from,to]of mutations){assert.ok(checked.source.includes(from),from);assert.throws(()=>verify(checked.source.replace(from,to)),undefined,from);}
 console.log(JSON.stringify({passed:true,negativeControls:mutations.length,completeCoreProjectedTo2823:true,formalBenchmark:false}));
 if(compile)return require("./helpers/v8-module-source-read-fixture.cjs")(checked);
}
module.exports={verify,normalize:source=>verify(source).restored,run};if(require.main===module)run();
