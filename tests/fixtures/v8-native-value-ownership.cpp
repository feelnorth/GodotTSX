// Controlled resources and outside-world types; production templates are
// inserted verbatim below. Not a V8/Host/GC or ABI-layout simulation.
#include <array>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <new>
#include <optional>
#include <span>
#include <type_traits>
#include <utility>
#include <variant>
namespace proof {
enum : uint32_t { GODOTTSX_ENGINE_TYPED_VALUE_VOID=0, GODOTTSX_ENGINE_TYPED_VALUE_BOOL=1,
 GODOTTSX_ENGINE_TYPED_VALUE_INT=2, GODOTTSX_ENGINE_TYPED_VALUE_FLOAT=3,
 GODOTTSX_ENGINE_TYPED_VALUE_OBJECT=4, GODOTTSX_ENGINE_TYPED_VALUE_STRING=5,
 GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME=6, GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH=7,
 GODOTTSX_ENGINE_TYPED_VALUE_RID=8, GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE=9 };
enum class GodotTSXTypedValueKind { NIL, BOOL, INT, FLOAT, STRING, VARIANT, RID, OBJECT };
enum class GodotTSXTypedError { OK, JSB_TYPE_MISMATCH };
struct State { int id=41, refs=0, copies=0, moves=0, final_count=0, stage=0, final_stage=-1; };
template<int Tag> struct Resource {
 State *state=nullptr;
 Resource()=default;
 explicit Resource(State *p):state(p){if(state)state->refs++;}
 Resource(const Resource &p):state(p.state){if(state){state->refs++;state->copies++;}}
 template<typename U> explicit Resource(const U &p):state(p.state){if(state){state->refs++;state->copies++;}}
 Resource(Resource &&p) noexcept:state(std::exchange(p.state,nullptr)){if(state)state->moves++;}
 Resource &operator=(Resource &&p) noexcept {release();state=std::exchange(p.state,nullptr);return *this;}
 void release(){if(state&&--state->refs==0){state->final_count++;state->final_stage=state->stage;}state=nullptr;}
 ~Resource(){release();}
};
using String=Resource<1>;using StringName=Resource<2>;using NodePath=Resource<3>;
using RID=Resource<4>;using Callable=Resource<5>;
struct Variant:Resource<6>{enum{CALLABLE=9,RID=8};int type=CALLABLE;Variant()=default;Variant(State*s,int t=CALLABLE):Resource<6>(s),type(t){}int get_type()const{return type;}};
// UNUSED_STORAGE_TYPES
struct GodotTSXValidatedObject {uint32_t class_id=1;bool resolved=true;void *engine_object=nullptr;};
struct Registry {bool is_typed_class_compatible(uint32_t a,uint32_t b)const{return a==b;}};
struct GodotTSXNativeValidatedCall {Registry *registry=nullptr;std::span<const GodotTSXValidatedObject> arguments;};
using GodotTSXNativeArgumentObjects = GodotTSXNativeValidatedCall;
inline void *godottsx_validated_engine_object(const GodotTSXValidatedObject&v){return v.engine_object;}
struct Default {void(*initialize_storage)(void*)=nullptr;};
struct ArgumentType {uint32_t class_id=1;};
struct Signature {std::array<ArgumentType,4> arguments;};
inline constexpr Signature signature;
struct GodotTSXNativeMethodSpec {uint32_t required_argument_count=1;std::array<Default,4> defaults;const Signature *signature=&proof::signature;};
template<uint32_t>struct GodotTSXNativeCodecType;
#define CODEC(K,T,S) template<>struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_##K>{using Type=T;static constexpr bool input=true;static constexpr auto source_kind=GodotTSXTypedValueKind::S;};
CODEC(BOOL,bool,BOOL) CODEC(INT,int64_t,INT) CODEC(FLOAT,double,FLOAT) CODEC(STRING,String,STRING)
CODEC(STRING_NAME,StringName,STRING) CODEC(NODE_PATH,NodePath,STRING) CODEC(RID,RID,RID) CODEC(CALLABLE,Callable,VARIANT) CODEC(OBJECT,void*,OBJECT)
#undef CODEC
inline void empty_callable(void*p){::new(p)Callable();}
enum Case {raw,prepared,wrong_prepared,wrong_source,wrong_alternative,from_variant,later_failure,empty_value,default_value,direct_value,nested};
struct Result {bool ok=false,alive_after_frame=false,prepared=false;int error=0,payload=-1,final_stage=-1,final_count=0,refs=0,copies=0;uint32_t prepared_kind=0;};
inline bool same(const Result&a,const Result&b){return a.ok==b.ok&&a.alive_after_frame==b.alive_after_frame&&a.prepared==b.prepared&&a.error==b.error&&a.payload==b.payload&&a.final_stage==b.final_stage&&a.final_count==b.final_count&&a.refs==b.refs&&a.prepared_kind==b.prepared_kind;}
}
// PRODUCTION_PHASES

int main(){using namespace proof;int checks=0;
 for(Case c:{raw,prepared,wrong_prepared,wrong_source,wrong_alternative,from_variant,later_failure,empty_value,default_value,direct_value,nested}){
  auto old=before::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(c),now=after::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(c);
  assert(same(old,now));assert(old.refs==0&&now.refs==0);checks++;
  if(c==raw){assert(old.copies==2&&now.copies==0);checks++;}
  if(c==prepared){assert(old.copies==1&&now.copies==0);checks++;}
  if(c==from_variant){assert(old.copies==2&&now.copies==1);checks++;}
 }
 for(Case c:{raw,later_failure}){auto old=before::run_case<GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME>(c),now=after::run_case<GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME>(c);assert(same(old,now));assert(old.copies==2&&now.copies==1);checks++;}
 auto old=before::run_case<GODOTTSX_ENGINE_TYPED_VALUE_BOOL>(raw),now=after::run_case<GODOTTSX_ENGINE_TYPED_VALUE_BOOL>(raw);assert(same(old,now)&&now.payload==1);checks++;
 // Negative implementations compile and execute; reject them by observations,
 // not by string matching the deliberately wrong implementation.
 assert(restore_copy::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(raw).copies!=after::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(raw).copies);checks++;
 assert(rebuild_callable::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(raw).copies!=after::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(raw).copies);checks++;
 assert(!same(borrow::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(raw),after::run_case<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(raw)));checks++;
 std::cout<<"{\"checks\":"<<checks<<",\"negativeAlgorithms\":3,\"failed\":0}"<<std::endl;
}
