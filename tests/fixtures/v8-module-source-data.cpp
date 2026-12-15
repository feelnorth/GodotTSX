// 固定真实V8；Godot String/Dictionary与safepoint外界是受控替身。
#include <v8.h>
#include <libplatform/libplatform.h>
#include <algorithm>
#include <array>
#include <codecvt>
#include <cstdint>
#include <iostream>
#include <limits>
#include <locale>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>
#include <unordered_map>
uint32_t normalized_unicode_scalar(char32_t value);
struct PackedByteArray {
 std::shared_ptr<std::vector<uint8_t>> data;int64_t logicalSize=-1;bool failRead=false;
 PackedByteArray()=default;explicit PackedByteArray(const std::string&s):data(std::make_shared<std::vector<uint8_t>>(s.begin(),s.end())){}
 int64_t size()const{return logicalSize>=0?logicalSize:(data?int64_t(data->size()):0);}
 const uint8_t*ptr()const{if(failRead)throw std::bad_alloc();return data&&!data->empty()?data->data():nullptr;}
};
struct String {
 std::u32string text;
 String()=default;String(const char*s):text(std::wstring_convert<std::codecvt_utf8<char32_t>,char32_t>{}.from_bytes(s)){}
 String(std::u32string s):text(std::move(s)){}
 const char32_t*ptr()const{return text.data();}int64_t length()const{return text.size();}
 std::string utf8()const{std::u32string normalized;for(char32_t c:text)normalized+=char32_t(normalized_unicode_scalar(c));return std::wstring_convert<std::codecvt_utf8<char32_t>,char32_t>{}.to_bytes(normalized);}
 PackedByteArray to_utf8_buffer()const{return PackedByteArray(utf8());}
 bool operator==(const String&s)const{return text==s.text;}bool operator<(const String&s)const{return text<s.text;}
 friend String operator+(String a,const String&b){a.text+=b.text;return a;}
};
struct Variant {
 enum Type{NIL,STRING,BOOL,INT,PACKED_BYTE_ARRAY};Type type=NIL;String text;int64_t integer=0;PackedByteArray bytes;
 Variant()=default;Variant(String s):type(STRING),text(s){}Variant(const char*s):Variant(String(s)){}
 Variant(bool b):type(BOOL),integer(b){}Variant(int64_t n):type(INT),integer(n){}
 Variant(PackedByteArray b):type(PACKED_BYTE_ARRAY),bytes(std::move(b)){}
 operator String()const{return type==STRING?text:String(type==BOOL?(integer?"true":"false"):std::to_string(integer).c_str());}
 operator PackedByteArray()const{return bytes;}
 Type get_type()const{return type;}
};
struct Array {std::vector<Variant>items;int64_t size()const{return items.size();}Variant operator[](int64_t n)const{return items.at(n);}void sort(){std::sort(items.begin(),items.end(),[](const auto&a,const auto&b){return String(a)<String(b);});}};
struct Dictionary {
 std::map<String,Variant>items;
 Variant&operator[](const String&k){return items[k];}Variant operator[](const String&k)const{auto i=items.find(k);return i==items.end()?Variant{}:i->second;}
 Array keys()const{Array a;for(const auto&[k,v]:items)a.items.push_back(k);std::reverse(a.items.begin(),a.items.end());return a;}
 void clear(){items.clear();}bool is_empty()const{return items.empty();}Dictionary duplicate(bool)const{return *this;}
 Variant get(const char*k,const char*f)const{auto i=items.find(String(k));return i==items.end()?Variant(f):i->second;}
};
struct JSON {
 static String stringify(const String&s){std::u32string out=U"\"";for(char32_t c:s.text){switch(c){case U'\\':out+=U"\\\\";break;case U'\b':out+=U"\\b";break;case U'\f':out+=U"\\f";break;case U'\n':out+=U"\\n";break;case U'\r':out+=U"\\r";break;case U'\t':out+=U"\\t";break;case U'\v':out+=U"\\v";break;case U'"':out+=U"\\\"";break;default:out+=c;}}out+=U'"';return String(out);}
 static String stringify(const Variant&v){if(v.type==Variant::STRING)return stringify(String(v));if(v.type==Variant::PACKED_BYTE_ARRAY){String r("[");for(int64_t n=0;n<v.bytes.size();n++){if(n)r=r+",";r=r+String(std::to_string(v.bytes.ptr()[n]).c_str());}return r+"]";}return String(v);}
 static String stringify(const Dictionary&d){String s("{");bool first=true;for(const auto&[k,v]:d.items){if(!first)s=s+",";first=false;s=s+stringify(k)+":"+stringify(v);}return s+"}";}
};
struct V8TypedObjectArena {int depth=0;std::vector<std::string>events;void begin_js_turn_fast(){++depth;events.push_back("begin");}void end_js_turn_fast(){events.push_back("end");--depth;}};
/*PRODUCTION_SCOPE*/
/*PRODUCTION_ENCODING*/
/*PRODUCTION_STRING*/
struct V8Runtime {
 void*isolate=nullptr;void*context=nullptr;V8TypedObjectArena arena;V8TypedObjectArena*typed_object_arena=&arena;
 Dictionary last_error;uint64_t evaluation_count=0;int drains=0,failDrainAt=0;
 bool initialize(){last_error=make_error("init-failed","initialization rejected");return false;}
 bool drain_pending_jobs(){++drains;arena.events.push_back("drain");if(drains==failDrainAt){last_error=make_error("safepoint-failed","injected");return false;}static_cast<v8::Isolate*>(isolate)->PerformMicrotaskCheckpoint();return true;}
 Dictionary make_error(const String&code,const String&message,const String&filename="")const{Dictionary d;d["ok"]=false;d["errorCode"]=code;d["message"]=message;d["filename"]=filename;d["engine"]="v8";return d;}
 String dictionary_to_json(const Dictionary&v)const{return JSON::stringify(v);}
 bool debug_hook_enabled = false, memory_sample_dirty = false;
 void *console_drain_script = nullptr;
 uint64_t descriptor_epoch = 0;
 mutable uint32_t active_v8_entry_depth = 0;
 void begin_v8_runtime_entry_fast() const noexcept { ++active_v8_entry_depth; }
 void end_v8_runtime_entry_fast() const noexcept { --active_v8_entry_depth; }
 bool can_use_persistent_owner_context_fast() const noexcept { return false; }
 void bump_descriptor_mutation_epoch() { ++descriptor_epoch; }
 Dictionary make_exception_error(const String &code, const v8::TryCatch &caught, const String &filename) const {
   return make_error(code, v8_string_to_godot(static_cast<v8::Isolate *>(isolate), caught.Exception()), filename);
 }
 String evaluate_internal(const String&,const String&,bool);
 String evaluate(const String&,const String&);Dictionary evaluate_checked(const String&,const String&);
 Dictionary set_global_json(const String&,const Dictionary&);Dictionary set_module_sources(const String&,const Dictionary&);
};
/*PRODUCTION_OWNER_SCOPE*/
/*PRODUCTION_METHODS*/
static void check(bool value,const char*label){if(!value){std::cerr<<"controlled assertion:"<<label<<"\n";throw 41;}}
static v8::Local<v8::Value>eval(v8::Isolate*i,v8::Local<v8::Context>c,const std::string&text){v8::TryCatch caught(i);auto s=v8::String::NewFromUtf8(i,text.c_str()).ToLocalChecked();v8::Local<v8::Script>script;v8::Local<v8::Value>value;check(v8::Script::Compile(c,s).ToLocal(&script)&&script->Run(c).ToLocal(&value),"fixture script");return value;}
struct Case{std::string setup;Dictionary data;String name="payload";int failDrainAt=0;Dictionary encoded;bool checkAlias=false;};
struct Result{std::string dictionary,snapshot;std::vector<std::string>events;uint64_t count;};
static Result exercise(v8::Isolate*i,const Case&t,bool current,bool packed=false){
 v8::HandleScope scope(i);auto c=v8::Context::New(i);v8::Context::Scope entered(c);v8::Global<v8::Context>context(i,c);V8Runtime runtime;runtime.isolate=i;runtime.context=&context;runtime.failDrainAt=t.failDrainAt;
 auto probe=v8::Function::New(c,[](const v8::FunctionCallbackInfo<v8::Value>&a){auto*r=static_cast<V8Runtime*>(a.Data().As<v8::External>()->Value());a.GetReturnValue().Set(r->arena.depth);},v8::External::New(i,&runtime)).ToLocalChecked();
 check(c->Global()->CreateDataProperty(c,v8::String::NewFromUtf8Literal(i,"turnDepth"),probe).FromJust(),"probe");
 eval(i,c,"var real=this,events=[],captured=null;"+t.setup);
 Dictionary input=t.data;
#if GODOTTSX_NATIVE_CALL_SPEED
 if(current&&packed){if(!t.encoded.is_empty())input=t.encoded;else for(auto&[k,v]:input.items)if(v.type==Variant::STRING)v=String(v).to_utf8_buffer();}
#endif
 const auto d=current?runtime.set_module_sources(t.name,input):runtime.set_global_json(t.name,input);
#if GODOTTSX_NATIVE_CALL_SPEED
 if(current&&packed&&t.checkAlias){auto o=c->Global()->Get(c,v8::String::NewFromUtf8Literal(i,"payload")).ToLocalChecked().As<v8::Object>();auto a=o->Get(c,v8::String::NewFromUtf8Literal(i,"x")).ToLocalChecked(),b=o->Get(c,v8::String::NewFromUtf8Literal(i,"x.js")).ToLocalChecked();check(a==b,"same native byte block converted once");}
#endif
 const std::string snapshot="JSON.stringify({events:events,data:(()=>{const d=captured||real.payload;return d&&typeof d==='object'?{keys:Reflect.ownKeys(d),values:Reflect.ownKeys(d).map(k=>d[k]),descriptors:Reflect.ownKeys(d).map(k=>{const x=Object.getOwnPropertyDescriptor(d,k);return [x.writable,x.enumerable,x.configurable]}),proto:Object.getPrototypeOf(d)===Object.prototype}:d})()})";
 v8::String::Utf8Value s(i,eval(i,c,snapshot));Result result{JSON::stringify(d).utf8(),*s?*s:"",runtime.arena.events,runtime.evaluation_count};check(runtime.arena.depth==0,"turn paired");return result;
}
int main(int argc,char**argv){try{
 bool jitless=argc>1;v8::V8::SetFlagsFromString(jitless?"--jitless --max-old-space-size=128":"--max-old-space-size=128");
 v8::V8::InitializeICUDefaultLocation(argv[0]);auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();
 auto allocator=std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());v8::Isolate::CreateParams p;p.array_buffer_allocator=allocator.get();auto*i=v8::Isolate::New(p);int comparisons=0,byteComparisons=0,boundaryChecks=0;
 {v8::Isolate::Scope entered(i);v8::HandleScope scope(i);Dictionary data;data["z.js"]="exports.x=1;\n";data["a"]=String(std::u32string{U'中',U'😀',0,U'\v',U'\n',U'"',U'\\',0xD800,0x110000});data["2"]="two";data["10"]="ten";data["__proto__"]="ignored";data["constructor"]="own";
 std::vector<Case>cases={
  {"",{}},{"",data},
  {"Object.defineProperty(Object.prototype,'z.js',{set(){throw 'inherited-setter'},configurable:true})",data},
  {"Object.defineProperty(real,'payload',{value:7,writable:false})",data},
  {"Object.defineProperty(real,'payload',{set(v){events.push('set:'+turnDepth());captured=v;Promise.resolve().then(()=>events.push('microtask:'+turnDepth()))}})",data},
  {"Object.defineProperty(real,'payload',{set(v){events.push('throw:'+turnDepth());throw 'setter-failed'}})",data},
  {"Object.defineProperty(real,'payload',{set(v){throw {toString(){events.push('error-string:'+turnDepth());return 'custom-error'}}}})",data},
  {"globalThis=null",data},{"globalThis=1",data},{"globalThis=undefined",data},
  {"Object.defineProperty(real,'globalThis',{get(){events.push('global-get:'+turnDepth());return new Proxy({}, {set(t,k,v){events.push('proxy:'+k+':'+turnDepth());captured=v;return true}})}})",data},
  {"let globalThis=new Proxy({}, {set(t,k,v){events.push('lexical:'+k+':'+turnDepth());captured=v;return true}})",data},
  {"Object.prototype[Symbol.toPrimitive]=function(){events.push('to-primitive:'+turnDepth());return 'converted'}",data},
  {"Object.prototype.toString=function(){events.push('to-string:'+turnDepth());return 'converted'}",data},
  {"Object.prototype.toString=function(){events.push('to-string-throw:'+turnDepth());throw 'string-failed'}",data},
  {"Object.defineProperty(real,'payload',{set(v){captured=v;Promise.resolve().then(()=>events.push('later:'+turnDepth()))}})",data,"payload",1},
  {"Object.defineProperty(real,'payload',{set(v){captured=v;Promise.resolve().then(()=>events.push('later:'+turnDepth()))}})",data,"payload",2},
  {"Object.defineProperty(real,'globalThis',{get(){throw 'global-get-failed'}})",data},
  {"globalThis=new Proxy({}, {set(){return false}})",data},
  {"globalThis=new Proxy({}, {set(){throw 'proxy-failed'}})",data}
 };
 Dictionary invalid;invalid["a"]=int64_t(9);cases.push_back({"",invalid});
 Dictionary control;control[String(std::u32string{U'k',0,U'x'})]=String(std::u32string{0xFEFF,U'\r',U'\t',1,0x2028,0x2029});cases.push_back({"",control});
 auto compare=[&](const Case&t,bool packed,size_t n){auto old=exercise(i,t,false),now=exercise(i,t,true,packed);if(old.dictionary!=now.dictionary||old.snapshot!=now.snapshot||old.events!=now.events||old.count!=now.count){std::cerr<<"case="<<n<<" packed="<<packed<<"\nold="<<old.dictionary<<"\nnew="<<now.dictionary<<"\nold-state="<<old.snapshot<<"\nnew-state="<<now.snapshot<<"\n";check(false,"old/new complete function difference");}};
 for(size_t n=0;n<cases.size();++n){compare(cases[n],false,n);++comparisons;}
#if GODOTTSX_NATIVE_CALL_SPEED
 for(size_t n=0;n<cases.size();++n){compare(cases[n],true,n);++byteComparisons;}
 Case alias;const std::string longText(8192,'q');alias.data["x"]=longText.c_str();alias.data["x.js"]=longText.c_str();auto blob=PackedByteArray(longText);alias.encoded["x"]=blob;alias.encoded["x.js"]=blob;alias.checkAlias=true;compare(alias,true,100);++byteComparisons;
 Case sizes;auto large=PackedByteArray(std::string(1024,'s')),small=large;small.logicalSize=512;sizes.data["x"]=std::string(512,'s').c_str();sizes.data["y"]=std::string(1024,'s').c_str();sizes.encoded["x"]=small;sizes.encoded["y"]=large;compare(sizes,true,101);++byteComparisons;
 Case empties;empties.data["x"]="";empties.data["x.js"]="";empties.encoded["x"]=PackedByteArray("");empties.encoded["x.js"]=PackedByteArray("");compare(empties,true,102);++byteComparisons;
 Case oversized;auto huge=PackedByteArray("x");huge.logicalSize=int64_t(std::numeric_limits<int>::max())+1;oversized.encoded["x"]=huge;const auto rejected=exercise(i,oversized,true,true);check(rejected.dictionary.find("JSB_MODULE_SOURCE_TOO_LONG")!=std::string::npos&&rejected.count==0,"byte length guard");++boundaryChecks;
 Case failed;failed.setup="Object.defineProperty(real,'payload',{set(v){events.push('published');captured=v}})";auto unavailable=PackedByteArray("z");unavailable.failRead=true;failed.encoded["a"]=PackedByteArray("first");failed.encoded["z"]=unavailable;const auto noPublish=exercise(i,failed,true,true);check(noPublish.dictionary.find("JSB_MODULE_SOURCE_DATA_ALLOCATION_FAILED")!=std::string::npos&&noPublish.snapshot.find("published")==std::string::npos&&noPublish.count==0,"allocation failure no partial global publication");++boundaryChecks;
#endif
 }
 i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();std::cout<<"{\"passed\":true,\"comparisons\":"<<comparisons<<",\"byteComparisons\":"<<byteComparisons<<",\"boundaryChecks\":"<<boundaryChecks<<",\"jitless\":"<<(jitless?"true":"false")<<",\"v8\":\""<<v8::V8::GetVersion()<<"\",\"timingCollected\":false}\n";return 0;
 }catch(...){return 41;}}
