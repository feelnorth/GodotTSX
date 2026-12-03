"use strict";
// 完整生产读取helper＋固定Godot解码函数；文件／容器为显式受控模型。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {take}=require("./engine-typed-host-vararg-source.cjs");
module.exports=function(checked){
 const root=path.resolve(__dirname,"../.."),out=fs.mkdtempSync(path.join(root,".generated-checks/v8-module-source-read-")),norm=s=>s.replace(/\r/gu,""),sha=s=>crypto.createHash("sha256").update(norm(s)).digest("hex");
 const fileSource=norm(fs.readFileSync(path.join(root,".tools/godot-4.6.2-src/core/io/file_access.cpp"),"utf8")),stringSource=norm(fs.readFileSync(path.join(root,".tools/godot-4.6.2-src/core/string/ustring.cpp"),"utf8"));
 assert.equal(sha(fileSource),"b88be6f4f07797450bb0b9cdbb9509296b16ea4147d7a178c3b6cc2e1c07db5e");assert.equal(sha(stringSource),"aefc26046bc8e29c193d9bea5c6e71114d91b5372cb5467689e2434ed549352d");
 const takeConst=(source,name)=>{const match=new RegExp("^[^\\n]*\\b"+name+"\\([^;{}]*\\)\\s*const\\s*\\{[^]*?^\\}","mu").exec(source);assert.ok(match,name);return match[0];};
 const decoder=take(stringSource,"String::append_utf8"),fileText=takeConst(fileSource,"FileAccess::get_as_text").replace("FileAccess::get_as_text","FileAccess::legacy_get_as_text"),fileUtf8=takeConst(fileSource,"FileAccess::get_as_utf8_string");
 const prefix=String.raw`
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>
enum Error {OK,ERR_INVALID_DATA};
static int unicodeErrors=0,ioErrors=0;static uint64_t utf32Requested=0;
template<class...T>std::string vformat(const char*,T...){return {};}
static void print_unicode_error(const std::string&,bool=false){++unicodeErrors;}
#define ERR_FAIL_COND_V(condition,value) do{if(condition){++ioErrors;return value;}}while(false)
template<class T>struct Vector{std::vector<T>v;void resize(uint64_t n){v.resize(static_cast<size_t>(n));}T*ptrw(){return v.data();}};
struct PackedByteArray{std::vector<uint8_t>v;int64_t size()const{return static_cast<int64_t>(v.size());}const uint8_t*ptr()const{return v.data();}bool operator==(const PackedByteArray&b)const{return v==b.v;}};
struct String{std::vector<char32_t>v;static constexpr uint32_t _replacement_char=0xfffd;
 int length()const{return v.empty()?0:static_cast<int>(v.size())-1;}void resize_uninitialized(int n){utf32Requested+=static_cast<uint64_t>(n)*4;v.resize(n);}char32_t*ptrw(){return v.data();}const char32_t*ptr()const{return v.data();}
 Error append_utf8(const char*,int=-1);PackedByteArray to_utf8_buffer()const;
};
static void append_scalar(std::vector<uint8_t>&out,uint32_t c){
 if(c<0x80)out.push_back(static_cast<uint8_t>(c));
 else if(c<0x800){out.push_back(0xc0|(c>>6));out.push_back(0x80|(c&63));}
 else if(c<0x10000){out.push_back(0xe0|(c>>12));out.push_back(0x80|((c>>6)&63));out.push_back(0x80|(c&63));}
 else{out.push_back(0xf0|(c>>18));out.push_back(0x80|((c>>12)&63));out.push_back(0x80|((c>>6)&63));out.push_back(0x80|(c&63));}
}
PackedByteArray String::to_utf8_buffer()const{PackedByteArray out;for(auto c:v){if(c==0)break;append_scalar(out.v,c);}return out;}
struct FileAccess{std::vector<uint8_t>data;mutable uint64_t position=0;mutable int rawReads=0,legacyCalls=0;bool shortRead=false,throwRead=false;uint64_t declaredLength=0;
 uint64_t get_position()const{return position;}void seek(uint64_t p){position=p;}uint64_t get_length()const{return declaredLength?declaredLength:data.size();}
 uint64_t get_buffer(uint8_t*out,uint64_t n)const{if(throwRead)throw std::runtime_error("controlled-read-failure");uint64_t remaining=position<data.size()?data.size()-position:0;uint64_t count=std::min(n,remaining);if(shortRead&&count) --count;if(count)std::memcpy(out,data.data()+position,count);position+=count;return count;}
 PackedByteArray get_buffer(int64_t n)const{++rawReads;PackedByteArray out;out.v.resize(static_cast<size_t>(n));out.v.resize(static_cast<size_t>(get_buffer(out.v.data(),n)));return out;}
 String get_as_utf8_string()const;String legacy_get_as_text()const;
 String get_as_text()const{++legacyCalls;if(declaredLength>static_cast<uint64_t>(std::numeric_limits<int>::max())){String s;const char marker[]="legacy-limit-sentinel";s.append_utf8(marker,sizeof(marker)-1);return s;}return legacy_get_as_text();}
};
template<class T>struct Ref{std::shared_ptr<T>p;T*operator->()const{return p.get();}T*ptr()const{return p.get();}};
static int checks=0;static void check(bool b,const char*name){++checks;if(!b){std::cerr<<"controlled assertion:"<<name<<"\n";throw 41;}}
static bool reference_canonical(const PackedByteArray&b){
 if(std::find(b.v.begin(),b.v.end(),0)!=b.v.end())return false;
 if(b.size()>=3&&b.v[0]==0xef&&b.v[1]==0xbb&&b.v[2]==0xbf)return false;
 String s;const char empty=0;auto err=s.append_utf8(b.v.empty()?&empty:reinterpret_cast<const char*>(b.ptr()),static_cast<int>(b.size()));return err==OK&&s.to_utf8_buffer()==b;
}
`;
 let seed=0x739cab21;const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;};
 const corpus=[[],[0],[0xef,0xbb,0xbf],[0xed,0xa0,0x80],[0xf4,0x90,0x80,0x80],[0xc0,0xaf],[0xe2,0x82],[0xf0,0x9f,0x98],[65,0,66],[65,0xef,0xbb,0xbf],[13,10,65],[0xf0,0x9f,0x98,0x80]];
 for(let i=0;i<12000;i++){const n=random()%9,a=[];for(let j=0;j<n;j++)a.push(random()%256);corpus.push(a);}
 const decoderOracle=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
 const table=corpus.map(a=>{let valid=!a.includes(0)&&!(a[0]===239&&a[1]===187&&a[2]===191);try{decoderOracle.decode(Uint8Array.from(a));}catch(_){valid=false;}return `{${a.length},${Number(valid)},${a.join(",")}}`;}).join(",\n");
 const suffix=String.raw`
int main(){try{
 uint64_t scalarChecks=0,bytePairs=0;
 for(uint32_t c=0;c<=0x10ffff;c++){
  if(c>=0xd800&&c<=0xdfff)continue;PackedByteArray b;append_scalar(b.v,c);const bool expected=c!=0&&c!=0xfeff;
  check(is_canonical_bundle_source_utf8(b)==expected,"all Unicode scalar boundaries");check(reference_canonical(b)==expected,"fixed Godot scalar reference");++scalarChecks;
 }
 for(uint32_t a=0;a<256;a++)for(uint32_t b=0;b<256;b++){PackedByteArray input;input.v={static_cast<uint8_t>(a),static_cast<uint8_t>(b)};check(is_canonical_bundle_source_utf8(input)==reference_canonical(input),"all two-byte inputs");++bytePairs;}
 for(const auto&row:corpus){PackedByteArray b;b.v.assign(row+2,row+2+row[0]);check(is_canonical_bundle_source_utf8(b)==static_cast<bool>(row[1]),"independent TextDecoder oracle");check(reference_canonical(b)==static_cast<bool>(row[1]),"Godot decoder agrees with oracle");}
 std::vector<std::vector<uint8_t>>fileInputs={{},{65,66,67},{13,10,65},{0xef,0xbb,0xbf,65},{65,0,66},{0xc0,0xaf},{0xe2,0x82},{0xe4,0xb8,0xad,0xe6,0x96,0x87},{0xf0,0x9f,0x98,0x80},{65,0xef,0xbb,0xbf}};
 fileInputs.push_back(std::vector<uint8_t>(1048576,65));int fileCases=0;
 for(const auto&input:fileInputs){
  Ref<FileAccess>old{std::make_shared<FileAccess>()},current{std::make_shared<FileAccess>()};old->data=input;current->data=input;old->position=3;current->position=3;
  const auto expected=old->get_as_text().to_utf8_buffer();const bool canonical=reference_canonical(PackedByteArray{input});utf32Requested=0;
  const auto result=read_bundle_source_bytes(current);check(result==expected,"file content matches original decode");check(current->position==3,"file position restored");check(current->rawReads==1,"one byte read on bounded files");check(current->legacyCalls==(canonical?0:1),"special inputs retain original decoder");if(canonical)check(utf32Requested==0,"canonical files have no UTF-32 construction");++fileCases;
 }
 {Ref<FileAccess>f{std::make_shared<FileAccess>()};f->data={65,66,67};f->shortRead=true;f->position=2;const auto b=read_bundle_source_bytes(f);check(b.size()==0&&f->legacyCalls==1,"short read never publishes partial source");check(f->position==2,"short read position restored");}
 {Ref<FileAccess>f{std::make_shared<FileAccess>()};f->data={65,66,67};f->throwRead=true;f->position=2;bool threw=false;try{read_bundle_source_bytes(f);}catch(const std::runtime_error&){threw=true;}check(threw&&f->position==2,"exception restores original position");}
 {Ref<FileAccess>f{std::make_shared<FileAccess>()};f->data={65};f->declaredLength=static_cast<uint64_t>(std::numeric_limits<int>::max())+1;f->position=7;const auto b=read_bundle_source_bytes(f);check(f->rawReads==0&&f->legacyCalls==1&&b.size()==21,"virtual oversized source routes to original decoder");check(f->position==7,"oversized position restored");}
 std::cout<<"{\"passed\":true,\"checks\":"<<checks<<",\"unicodeScalars\":"<<scalarChecks<<",\"twoByteInputs\":"<<bytePairs<<",\"fileCases\":"<<fileCases<<"}\n";return 0;
 }catch(...){return 41;}}
`;
 const production=checked.predicate+"\n\n"+checked.reader;
 const variants=[{name:"current",source:production,expected:0}];
 for(const[name,from,to]of[["nul","if (lead == 0) return false;",""],["bom","if (length >= 3 && data[0] == 0xef","if (false && length >= 3 && data[0] == 0xef"],["surrogate","if (lead == 0xed) second_max = 0x9f;",""],["position","file->seek(position);",""],["short-read","static_cast<uint64_t>(bytes.size()) == length","true"],["always-decode","return bytes;","return module_file->get_as_text().to_utf8_buffer();"]]){assert.ok(production.includes(from));variants.push({name:"wrong-"+name,source:production.replace(from,to),expected:41});}
 const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});assert.equal(setup.status,0,setup.stderr);const env={...process.env,VSLANG:"1033"};for(const line of setup.stdout.split(/\r?\n/u)){const n=line.indexOf("=");if(n>0)env[line.slice(0,n)]=line.slice(n+1);}
 const save=(n,v)=>fs.writeFileSync(path.join(out,n),JSON.stringify(v,null,2)+"\n",{flag:"wx"}),rows=[];
 for(const variant of variants){
  const source=prefix+"\n"+decoder+"\n"+fileUtf8+"\n"+fileText+"\n"+variant.source+"\nconst uint8_t corpus[][10] = {\n"+table+"\n};\n"+suffix,cpp=path.join(out,variant.name+".cpp"),exe=path.join(out,variant.name+".exe");fs.writeFileSync(cpp,source,{flag:"wx"});
  const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8",cpp,"/Fo:"+path.join(out,variant.name+".obj"),"/Fe:"+exe],build=cp.spawnSync(settings.compilerExecutable,args,{cwd:out,env,windowsHide:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});save(variant.name+"-compile.json",{args,status:build.status,error:build.error?.message||null,stdout:build.stdout,stderr:build.stderr});assert.equal(build.status,0,build.stdout+build.stderr);
  const result=cp.spawnSync(exe,[],{cwd:out,env,windowsHide:true,encoding:"utf8",timeout:20000});save(variant.name+"-run.json",{status:result.status,error:result.error?.message||null,stdout:result.stdout,stderr:result.stderr});assert.equal(result.error,undefined);assert.equal(result.status,variant.expected,variant.name+result.stdout+result.stderr);
  if(variant.expected===0){const r=JSON.parse(result.stdout);assert.equal(r.unicodeScalars,1112064);assert.equal(r.twoByteInputs,65536);assert.equal(r.fileCases,11);rows.push({name:variant.name,...r});}else{assert.match(result.stderr,/controlled assertion:/u);rows.push({name:variant.name,rejected:true});}
 }
 const report={passed:true,productionSha256:sha(production),fixedDecoderSha256:sha(decoder),fixedFileTextSha256:sha(fileText),fixedFileUtf8Sha256:sha(fileUtf8),independentOracle:"Node TextDecoder UTF-8 fatal；BOM／NUL另按原Godot语义拒绝直通",corpusCases:corpus.length,rows,negativeAlgorithms:6,realEngine:false,formalBenchmark:false,timingCollected:false,limitations:["完整生产谓词／读取函数及固定Godot解码函数；FileAccess／容器为明确受控模型，不是实际DLL文件差分、GC或长期内存。","虚拟超长输入只验证路由，不真实分配2GiB；不声称OOM或并发修改文件的原子性证明。"]};save("report.json",report);console.log(JSON.stringify({passed:true,directory:path.relative(root,out).replace(/\\/gu,"/"),rows,corpusCases:corpus.length}));return report;
};
