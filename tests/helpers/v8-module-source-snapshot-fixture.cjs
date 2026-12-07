"use strict";
// 完整生产快照clone控制流；Godot容器复制语义为按固定引擎源码建立的受控模型。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function(checked){
 const root=path.resolve(__dirname,"../.."),out=fs.mkdtempSync(path.join(root,".generated-checks/v8-module-source-snapshot-")),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 const prefix=String.raw`
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <memory>
#include <string>
#include <utility>
#include <vector>
struct String{std::string s;String()=default;String(const char*p):s(p){}String(std::string p):s(std::move(p)){}bool operator==(const String&p)const{return s==p.s;}bool operator!=(const String&p)const{return s!=p.s;}};
struct Data;struct Dictionary;
struct Variant{enum Type{NIL,STRING,DICTIONARY,PACKED_BYTE_ARRAY,INT};Type type=NIL;String text;int n=0;std::shared_ptr<Data>d;std::shared_ptr<std::vector<uint8_t>>bytes;
 Variant()=default;Variant(const char*p):type(STRING),text(p){}Variant(String p):type(STRING),text(p){}Variant(int p):type(INT),n(p){}Variant(Dictionary);
 operator String()const{return text;}operator Dictionary()const;Type get_type()const{return type;}
 static Variant body(){Variant v;v.type=PACKED_BYTE_ARRAY;v.bytes=std::make_shared<std::vector<uint8_t>>(128,42);return v;}
};
struct Data{std::vector<std::pair<String,Variant>>v;};
struct Array{std::vector<Variant>v;int64_t size()const{return v.size();}Variant operator[](int64_t n)const{return v.at(n);}};
static int bodyCopies=0;
struct Dictionary{std::shared_ptr<Data>d=std::make_shared<Data>();Dictionary()=default;explicit Dictionary(std::shared_ptr<Data>p):d(std::move(p)){}
 Variant&operator[](const String&k){for(auto&[n,v]:d->v)if(n==k)return v;d->v.emplace_back(k,Variant{});return d->v.back().second;}
 Variant operator[](const String&k)const{for(auto&[n,v]:d->v)if(n==k)return v;return{};}
 Variant get(const String&k,const Variant&fallback)const{for(auto&[n,v]:d->v)if(n==k)return v;return fallback;}
 void erase(const String&k){std::erase_if(d->v,[&](const auto&p){return p.first==k;});}
 Array keys()const{Array a;for(const auto&[k,v]:d->v)a.v.emplace_back(k);return a;}
 Dictionary duplicate(bool deep)const{Dictionary c;for(const auto&[k,v]:d->v){Variant p=v;if(deep&&v.type==Variant::DICTIONARY)p=Dictionary(v).duplicate(true);if(deep&&v.type==Variant::PACKED_BYTE_ARRAY){p.bytes=std::make_shared<std::vector<uint8_t>>(*v.bytes);++bodyCopies;}c[k]=p;}return c;}
};
Variant::Variant(Dictionary p):type(DICTIONARY),d(p.d){}Variant::operator Dictionary()const{return Dictionary(d?d:std::make_shared<Data>());}
static int checks=0;static void check(bool value,const char*name){++checks;if(!value){std::cerr<<"controlled assertion:"<<name<<"\n";throw 41;}}
static Dictionary image(bool bytes){Dictionary p,meta,sources;p["schema"]="v1";meta["entry"]="entry.js";p["parsedManifest"]=meta;auto body=bytes?Variant::body():Variant("body");sources["x.js"]=body;sources["x"]=body;p["moduleSources"]=sources;p["sourceCount"]=2;if(bytes)p["moduleSourcesEncoding"]="utf8";p["tail"]="last";return p;}
static std::string keyOrder(const Dictionary&d){std::string s;for(const auto&k:d.keys().v)s+=String(k).s+";";return s;}
`;
 const suffix=String.raw`
int main(){try{
 const bool enabled=GODOTTSX_NATIVE_CALL_SPEED&&GODOTTSX_RUNTIME_VARIANT_V8;
 for(bool encoded:{false,true}){auto a=image(encoded);bodyCopies=0;auto b=duplicate_bundle_source_image(a);const bool shared=enabled&&encoded;
  check(has_immutable_bundle_source_bytes(a)==shared,"selector");check(keyOrder(a)==keyOrder(b),"image field order");
  Dictionary am=a["parsedManifest"],bm=b["parsedManifest"],as=a["moduleSources"],bs=b["moduleSources"];
  check(am.d!=bm.d,"metadata detached");check(as.d!=bs.d,"source dictionary shell detached");bm["entry"]="changed";check(String(am["entry"]).s=="entry.js","metadata mutation isolated");
  if(encoded){check((as["x"].bytes==bs["x"].bytes)==shared,"immutable body reference");check((bs["x"].bytes==bs["x.js"].bytes)==shared,"body aliases retained");check(bodyCopies==(shared?0:2),"no physical byte deep-copy on speed");check(*as["x"].bytes==*bs["x"].bytes,"all byte content retained");}
  else check(String(bs["x"]).s=="body"&&bodyCopies==0,"legacy strings unchanged");
 }
 auto missing=image(true);missing.erase("moduleSourcesEncoding");bodyCopies=0;auto mc=duplicate_bundle_source_image(missing);check(!has_immutable_bundle_source_bytes(missing)&&bodyCopies==2,"unlabelled source image retains original deep copy");
 auto bad=image(true);Dictionary nested;nested["value"]=3;Dictionary badSources=bad["moduleSources"];badSources["x"]=nested;auto bc=duplicate_bundle_source_image(bad);Dictionary badCopied=bc["moduleSources"];
 check(!has_immutable_bundle_source_bytes(bad),"mutable shape rejected");check(badSources["x"].d!=badCopied["x"].d,"invalid shape cannot share mutable body");
 std::weak_ptr<std::vector<uint8_t>>oldWitness,newWitness;Dictionary owned;
 {auto a=image(true);Dictionary aSources=a["moduleSources"];oldWitness=aSources["x"].bytes;owned=duplicate_bundle_source_image(a);Dictionary bSources=owned["moduleSources"];newWitness=bSources["x"].bytes;}
 check(!newWitness.expired(),"snapshot owns source after original dies");check(oldWitness.expired()!=enabled,"shared owner lifetime selector");owned=Dictionary();check(newWitness.expired()&&oldWitness.expired(),"no persistent cache after snapshots die");
 std::cout<<"{\"passed\":true,\"checks\":"<<checks<<",\"scenarios\":5,\"sharingEnabled\":"<<(enabled?"true":"false")<<"}\n";return 0;
 }catch(...){return 41;}}
`;
 const production=checked.immutable+"\n"+checked.clone,settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;n++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});assert.equal(setup.status,0,setup.stderr);const env={...process.env,VSLANG:"1033"};for(const line of setup.stdout.split(/\r?\n/u)){const n=line.indexOf("=");if(n>0)env[line.slice(0,n)]=line.slice(n+1);}
 const cases=[{name:"speed",speed:1,v8:1,source:production,expected:0},{name:"compact",speed:0,v8:1,source:production,expected:0},{name:"non-v8-selector",speed:1,v8:0,source:production,expected:0}];
 for(const[name,from,to]of[["metadata-shallow","metadata = metadata.duplicate(true)","metadata = metadata.duplicate(false)"],["body-deep",'Dictionary(image["moduleSources"]).duplicate(false)','Dictionary(image["moduleSources"]).duplicate(true)'],["mutable-body",'Variant(sources[keys[index]]).get_type() != Variant::PACKED_BYTE_ARRAY','false']]){assert.ok(production.includes(from));cases.push({name:"wrong-"+name,speed:1,v8:1,source:production.replace(from,to),expected:41});}
 const write=(p,v)=>fs.writeFileSync(path.join(out,p),JSON.stringify(v,null,2)+"\n",{flag:"wx"}),rows=[];
 for(const c of cases){const source=prefix+"\n"+c.source+"\n"+suffix,cpp=path.join(out,c.name+".cpp"),exe=path.join(out,c.name+".exe");fs.writeFileSync(cpp,source,{flag:"wx"});const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8","/DGODOTTSX_NATIVE_CALL_SPEED="+c.speed,"/DGODOTTSX_RUNTIME_VARIANT_V8="+c.v8,cpp,"/Fo:"+path.join(out,c.name+".obj"),"/Fe:"+exe];const b=cp.spawnSync(settings.compilerExecutable,args,{cwd:out,env,windowsHide:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});write(c.name+"-compile.json",{args,status:b.status,error:b.error?.message||null,stdout:b.stdout,stderr:b.stderr});assert.equal(b.status,0,b.stdout+b.stderr);const r=cp.spawnSync(exe,[],{cwd:out,env,windowsHide:true,encoding:"utf8",timeout:10000});write(c.name+"-run.json",{status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});assert.equal(r.error,undefined);assert.equal(r.status,c.expected,c.name+r.stdout+r.stderr);if(c.expected===0){const data=JSON.parse(r.stdout);assert.equal(data.scenarios,5);assert.equal(data.checks,21);rows.push({name:c.name,...data});}else{assert.match(r.stderr,/controlled assertion:/u);rows.push({name:c.name,rejected:true});}}
 const report={passed:true,rows,productionSha256:sha(production),negativeAlgorithms:3,realEngine:false,realV8:false,formalBenchmark:false,limitations:["完整生产predicate/clone控制流，Godot字典与packed deep-copy为按固定源码构造的模型；不代替实际DLL、cached rollback或长期内存。","non-v8-selector只是Windows本地编译期否决控制，不是冻结平台构建或资格。"]};write("report.json",report);console.log(JSON.stringify({passed:true,path:path.relative(root,out).replaceAll("\\","/"),checks:rows.reduce((n,r)=>n+(r.checks||0),0),negativeAlgorithms:3}));return report;
};
