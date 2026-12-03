"use strict";
// This source is loaded inside the real V8 Runtime, not Node mocks. No timers.
const ctx=require("./jsbradge/godot-runtime-context.js");
const api=require("./jsbradge/godot-typed-api.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
require("./jsbradge/generated/godot.full.generated.js");
const containers=require("./jsbradge/godot-native-containers.js");
const {Vector2,Vector3,Vector4,Color}=api;
globalThis.__containerReceiverHealth=()=>({ok:true});
globalThis.__jsbradgeNativeDispatch=function(){
  const checks=[],owned=[];
  const check=(ok,name)=>{if(!ok)throw new Error(name);checks.push(name);};
  const expect=(fn,code,name)=>{let matched=false;try{fn();}catch(e){matched=String(e).includes(code);}check(matched,name);};
  const make=C=>{const v=new C();owned.push(v);return v;};
  const equal=(a,b)=>typeof b==="object" ? ["x","y","z","w","r","g","b","a"].filter(k=>k in b).every(k=>Number(a[k])===b[k]) : String(a)===String(b);
  try {
    for(const [name,value,next] of [
      ["GodotArray",1,2],["PackedByteArray",1,2],["PackedInt32Array",1,2],
      ["PackedInt64Array",1n,2n],["PackedFloat32Array",1.25,2.5],["PackedFloat64Array",1.25,2.5],
      ["PackedStringArray","一","二"],["PackedVector2Array",new Vector2(1,2),new Vector2(3,4)],
      ["PackedVector3Array",new Vector3(1,2,3),new Vector3(4,5,6)],
      ["PackedVector4Array",new Vector4(1,2,3,4),new Vector4(5,6,7,8)],
      ["PackedColorArray",new Color(1,0,0,1),new Color(0,1,0,1)]
    ]) {
      const a=make(containers[name]),b=make(containers[name]);a.push(value);b.push(value);
      const set=a.set,push=a.push;
      set.call(a,0,next);check(equal(a.get(0),next),name+":normal");
      set.call({},b,0,next);check(equal(b.get(0),next),name+":explicit");
      set.call(b,0,value);check(equal(b.get(0),value),name+":borrowed");
      push.call({},b,value);check(b.length===2,name+":explicit-push");
      push.call({},b);check(b.length===2,name+":empty-push");
      expect(()=>set.call(a,b,0,next),"JSB_TYPE_MISMATCH",name+":this-priority");
      expect(()=>set.call({},0,value),"JSB_TYPE_MISMATCH",name+":bad-receiver");
      expect(()=>set.call(new Proxy(a,{}),0,value),"JSB_TYPE_MISMATCH",name+":proxy");
      a.dispose();
      expect(()=>set.call(a,b,0,next),"JSB_OBJECT_DISPOSED",name+":disposed-this-priority");
      expect(()=>set.call({},a,0,next),"JSB_OBJECT_DISPOSED",name+":disposed-explicit");
    }
    const d=make(containers.GodotDictionary),d2=make(containers.GodotDictionary);
    d.set("x",1);const set=d.set;
    set.call({},d2,"x",2);check(Number(d2.get("x"))===2,"dictionary:explicit");
    set.call(d2,"x",3);check(Number(d2.get("x"))===3,"dictionary:borrowed");
    const a=make(containers.GodotArray);a.push(0);
    set.call(a,0,4);check(Number(a.get(0))===4,"generic-set:borrowed-array-contract");
    const bytes=make(containers.PackedByteArray);bytes.push(1);
    expect(()=>bytes.set.call(a,0,2),"JSB_TYPE_MISMATCH","packed:wrong-type");
    d.dispose();expect(()=>set.call(d,"x",4),"JSB_OBJECT_DISPOSED","dictionary:disposed");
    a.clear();let reads=0;const nested=[];
    Object.defineProperty(nested,0,{enumerable:true,get(){reads++;a.push(7);bytes.dispose();return 11;}});
    a.push(nested);check(reads===1&&a.length===2&&Number(a.get(0))===7,"array:conversion-reentry");
    const child=a.get(1);owned.push(child);check(Number(child.get(0))===11,"array:converted-value");
    return {ok:true,checks};
  }catch(e){return {ok:false,error:String(e.stack||e),checks};}
  finally {for(const v of owned){try{v.dispose();}catch(e){if(!String(e).includes("JSB_OBJECT_DISPOSED"))throw e;}}}
};
