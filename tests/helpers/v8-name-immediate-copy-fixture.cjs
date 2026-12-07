"use strict";
// 编译完整生产借用函数；V8/Engine为明确替身，真实重入/GC另由两DLL验证。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict");
const source=require("./v8-name-immediate-copy-source.cjs");
module.exports=function(){
  const root=path.resolve(__dirname,"../.."),out=fs.mkdtempSync(path.join(root,".generated-checks/v8-name-immediate-copy-"));
  const arena=fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),"utf8");
  const body=source.take(arena,"V8TypedObjectArena::borrow_cached_string_name_for_immediate_copy");
  const prefix=String.raw`
#include <list>
#include <memory>
#include <string>
#include <unordered_map>
#include <thread>
#include <iostream>
#include <cstdint>
#define GODOTTSX_ENABLE_TEST_PROBES 1
namespace v8 {
template<class T> struct Local { std::shared_ptr<T> value; bool IsEmpty() const{return !value;} T* operator->() const{return value.get();} };
struct String { std::string text; int hash; int Length() const{return int(text.size());} int GetIdentityHash() const{return hash;}
 bool StrictEquals(Local<String> other) const{return other.value && text==other->text;} };
struct Isolate {};
template<class T> struct Global { Local<T> value; Local<T> Get(Isolate*) const{return value;} };
}
struct StringName { static inline int copies=0; std::shared_ptr<std::string> text;
 explicit StringName(std::string x):text(std::make_shared<std::string>(std::move(x))){}
 StringName(const StringName& x):text(x.text){++copies;} };
struct V8TypedObjectArena {
 struct Entry {v8::Global<v8::String> key;StringName value;Entry(v8::Local<v8::String> k):key{k},value(k->text){} };
 using StringNameCacheList=std::list<Entry>;using StringNameCacheIterator=StringNameCacheList::iterator;
 StringNameCacheList string_name_cache_lru;std::unordered_multimap<int,StringNameCacheIterator> string_name_cache_index;
 static constexpr int kStringNameCacheMaximumKeyLength=256;bool disposed=false;v8::Isolate vm;v8::Isolate* isolate=&vm;
 std::thread::id owner=std::this_thread::get_id();bool is_owner_thread() const{return owner==std::this_thread::get_id();}
 uint64_t string_name_cache_hit_count=0,string_name_cache_borrow_hit_count=0,string_name_cache_hash_collision_count=0;
 const StringName* borrow_cached_string_name_for_immediate_copy(v8::Local<v8::String> value);
 void insert(v8::Local<v8::String> value){string_name_cache_lru.emplace_back(value);string_name_cache_index.emplace(value->hash,std::prev(string_name_cache_lru.end()));}
 void clear(){string_name_cache_index.clear();string_name_cache_lru.clear();}
};
static int checks=0;static void check(bool ok){++checks;if(!ok)throw checks;}
static v8::Local<v8::String> key(std::string text,int hash=7){return{std::make_shared<v8::String>(v8::String{std::move(text),hash})};}
`;
  const suffix=String.raw`
int main(){try{
 V8TypedObjectArena a;auto first=key("first"),equal=key("first"),other=key("other");
 check(a.borrow_cached_string_name_for_immediate_copy(first)==nullptr);
 check(a.string_name_cache_lru.empty()&&a.string_name_cache_index.empty()&&a.string_name_cache_hit_count==0);
 a.insert(first);StringName::copies=0;const StringName* p=a.borrow_cached_string_name_for_immediate_copy(equal);
 check(p&&*p->text=="first"&&StringName::copies==0);check(a.string_name_cache_borrow_hit_count==1&&a.string_name_cache_hit_count==1);
 check(a.borrow_cached_string_name_for_immediate_copy(other)==nullptr);
 check(a.string_name_cache_hash_collision_count==0&&a.string_name_cache_hit_count==1);
 a.insert(other);uint64_t expected_collisions=0;const auto range=a.string_name_cache_index.equal_range(7);
 for(auto it=range.first;it!=range.second;++it){if(it->second->key.value->text=="first")break;++expected_collisions;}
 const StringName* q=a.borrow_cached_string_name_for_immediate_copy(equal);
 check(q==p&&a.string_name_cache_lru.back().key.value->text=="first");
 check(a.string_name_cache_hash_collision_count==expected_collisions&&a.string_name_cache_hit_count==2);
 check(a.borrow_cached_string_name_for_immediate_copy(other)&&*a.string_name_cache_lru.back().value.text=="other");
 check(StringName::copies==0);
 // Host先拥有，再执行可能逐出原条目的native/JS；之后不再读取p。
 std::weak_ptr<std::string> witness=p->text;{StringName host_value(*p);a.clear();check(!witness.expired());check(*host_value.text=="first");}
 check(witness.expired());check(a.string_name_cache_lru.empty()&&a.string_name_cache_index.empty());
 a.insert(key(std::string(256,'x')));a.insert(key(std::string(257,'y')));
 check(a.borrow_cached_string_name_for_immediate_copy(key(std::string(256,'x')))!=nullptr);
 check(a.borrow_cached_string_name_for_immediate_copy(key(std::string(257,'y')))==nullptr);
 const auto hits=a.string_name_cache_hit_count;a.disposed=true;check(!a.borrow_cached_string_name_for_immediate_copy(key(std::string(256,'x'))));
 a.disposed=false;auto* vm=a.isolate;a.isolate=nullptr;check(!a.borrow_cached_string_name_for_immediate_copy(first));a.isolate=vm;
 check(!a.borrow_cached_string_name_for_immediate_copy({}));
 bool rejected=false;std::thread worker([&]{rejected=a.borrow_cached_string_name_for_immediate_copy(key(std::string(256,'x')))==nullptr;});worker.join();check(rejected);
 check(a.string_name_cache_hit_count==hits);a.clear();
 // 错误的“先native，再复制”没有拥有者；用weak witness拒绝，不解引用悬空p。
 a.insert(first);p=a.borrow_cached_string_name_for_immediate_copy(first);witness=p->text;a.clear();check(witness.expired());
 std::cout<<"{\"passed\":true,\"checks\":"<<checks<<"}\n";return 0;
 }catch(...){std::cerr<<"check="<<checks<<"\n";return 41;}}
`;
  const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));
  let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
  const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});
  assert.equal(setup.status,0,setup.stderr);const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const i=line.indexOf("=");if(i>0)env[line.slice(0,i)]=line.slice(i+1);}
  const algorithms=[{name:"production",body,expected:0},
    {name:"wrong-equality",body:body.replace("cached->StrictEquals(value)","true"),expected:41},
    {name:"wrong-length",body:body.replace("value->Length() > kStringNameCacheMaximumKeyLength","false"),expected:41},
    {name:"wrong-owner",body:body.replace("!is_owner_thread() || disposed","disposed"),expected:41}];
  const results=[];
  for(const a of algorithms){
    const cpp=path.join(out,a.name+".cpp"),exe=path.join(out,a.name+".exe");
    fs.writeFileSync(cpp,prefix+"\n"+a.body+"\n"+suffix,{flag:"wx"});
    const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8",cpp,"/Fo:"+path.join(out,a.name+".obj"),"/Fe:"+exe];
    const build=cp.spawnSync(settings.compilerExecutable,args,{env,cwd:out,encoding:"utf8",windowsHide:true,timeout:60000,maxBuffer:4*1048576});
    fs.writeFileSync(path.join(out,a.name+"-compile.json"),JSON.stringify({status:build.status,args,stdout:build.stdout,stderr:build.stderr})+"\n",{flag:"wx"});assert.equal(build.status,0,build.stdout+build.stderr);
    const run=cp.spawnSync(exe,[],{env,cwd:out,encoding:"utf8",windowsHide:true,timeout:15000});
    fs.writeFileSync(path.join(out,a.name+"-run.json"),JSON.stringify({status:run.status,stdout:run.stdout,stderr:run.stderr,error:run.error?.message||null})+"\n",{flag:"wx"});assert.equal(run.status,a.expected,a.name+run.stdout+run.stderr);
    results.push({name:a.name,expected:a.expected,status:run.status,checks:a.expected===0?JSON.parse(run.stdout).checks:null});
  }
  const report={passed:true,productionBodySha256:source.sha(source.norm(body)),results,negativeAlgorithms:3,timingCollected:false,realV8HostGcProved:false,limitations:["V8/Engine为替身，真实GC、重入及reload由原两DLL入口验证。","完整生产借用函数和实际std::list/unordered_multimap参与；不证明净性能。"]};
  fs.writeFileSync(path.join(out,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify({passed:true,path:out,...report}));return report;
};
