"use strict";
// 实际 DLL 的有界 getter 交错；使用既有 typed-return 三 session/GC/reload 入口。
module.exports=function containerInputTransactionFixtureSource(){return String.raw`
function checkContainerInputTransactions() {
  const cases=[];
  const vector=(x=1)=>({__godotType:"Vector3",x,y:2,z:3});
  function rejected(action,code,label){let error=null;try{action();}catch(e){error=String(e.message||e);}ensure(error&&error.includes(code),label+" rejection: "+error);return error;}
  function dictionary(op){const old=new sdk.GodotDictionary();old.set("key",17);let next=null,calls=0;
    const key={__godotType:"StringName",get value(){calls++;old.dispose();next=new sdk.GodotDictionary();next.set("key",29);return "key";}};
    const error=rejected(()=>op==="set"?old.set(key,73):old[op](key),"JSB_OBJECT_DISPOSED","Dictionary/"+op);
    ensure(calls===1&&next.get("key")===29,"replacement Dictionary unchanged");rejected(()=>old.get("key"),"JSB_OBJECT_DISPOSED","old Dictionary tombstone");next.dispose();cases.push({family:"Dictionary",operation:op,error});
  }
  for(const op of ["set","get","has","erase"])dictionary(op);
  function sequence(family,op,generic=false){const C=family==="Array"?sdk.GodotArray:sdk.PackedVector3Array,old=new C();old.push(vector());let next=null,calls=0;
    const input={__godotType:"Vector3",get x(){calls++;old.dispose();next=new C();next.push(vector(29));return 73;},y:74,z:75};
    const error=rejected(()=>generic?sdk.GodotDictionary.prototype.set.call(old,0,input):op==="set"?old.set(0,input):old.push(input),"JSB_OBJECT_DISPOSED",family+"/"+op);
    ensure(calls===1&&next.length===1&&Number(next.get(0).x)===29,"replacement sequence unchanged");next.dispose();cases.push({family,operation:generic?"generic-set":op,error});
  }
  for(const family of ["Array","PackedVector3Array"])for(const op of ["set","push"])sequence(family,op);
  sequence("Array","set",true);sequence("PackedVector3Array","set",true);
  {
    const old=new sdk.GodotDictionary();let next=null,calls=0;
    const fallback={__godotType:"StringName",get value(){calls++;old.dispose();next=new sdk.GodotDictionary();next.set("marker",29);return "fallback";}};
    const error=rejected(()=>old.get("absent",fallback),"JSB_OBJECT_DISPOSED","Dictionary/default");ensure(calls===1&&next.get("marker")===29,"default replacement unchanged");next.dispose();cases.push({family:"Dictionary",operation:"default",error});
  }
  for(const family of ["Array","PackedVector3Array"]){const C=family==="Array"?sdk.GodotArray:sdk.PackedVector3Array,old=new C();old.push(vector());let next=null,late=0;
    const middle={__godotType:"Vector3",get x(){old.dispose();next=new C();next.push(vector(29));return 73;},y:74,z:75};
    const last={__godotType:"Vector3",get x(){late++;return 83;},y:84,z:85};
    const error=rejected(()=>old.push(vector(3),middle,last),"JSB_OBJECT_DISPOSED",family+"/variadic");ensure(late===0&&next.length===1&&Number(next.get(0).x)===29,"variadic abort before later getter/commit");next.dispose();cases.push({family,operation:"variadic",error});
  }
  {
    const old=new sdk.GodotArray();old.push(vector());let next=null;
    const input={__godotType:"Vector3",get x(){old.dispose();next=new sdk.GodotArray();next.push(vector(29));return 73;},y:74,z:75};
    const error=rejected(()=>globalThis.__jsbradgeNativeContainerInitializersV2.Array(old,[input]),"JSB_OBJECT_DISPOSED","Array/explicit receiver");ensure(next.length===1&&Number(next.get(0).x)===29,"explicit Array receiver unchanged");next.dispose();cases.push({family:"Array",operation:"explicit-receiver",error});
  }
  {
    const old=new sdk.GodotDictionary();let next=null;
    const key={__godotType:"StringName",get value(){old.dispose();next=new sdk.GodotDictionary();next.set("key",29);return "key";}};
    const error=rejected(()=>globalThis.__jsbradgeNativeContainerInitializersV2.Dictionary(old,[[key,73]]),"JSB_OBJECT_DISPOSED","Dictionary/explicit receiver");ensure(next.get("key")===29,"explicit Dictionary receiver unchanged");next.dispose();cases.push({family:"Dictionary",operation:"explicit-receiver",error});
  }
  for(const family of ["Array","PackedVector3Array"]){const C=family==="Array"?sdk.GodotArray:sdk.PackedVector3Array,old=new C();old.push(vector());let calls=0;
    const input={__godotType:"Vector3",get x(){calls++;old.clear();return 73;},y:74,z:75};
    const error=rejected(()=>old.set(0,input),"JSB_OUT_OF_RANGE",family+"/shrink");ensure(calls===1&&old.length===0,"shrink stays empty");old.dispose();cases.push({family,operation:"shrink",error});
  }
  for(const family of ["Array","PackedVector3Array"]){const C=family==="Array"?sdk.GodotArray:sdk.PackedVector3Array,old=new C();let calls=0;
    const input={__godotType:"Vector3",get x(){calls++;return 73;},y:74,z:75};
    const error=rejected(()=>old.set(0,input),"JSB_OUT_OF_RANGE",family+"/invalid before getter");ensure(calls===0,"pre-index guard skips getter");old.dispose();cases.push({family,operation:"pre-index",error});
  }
  for(const family of ["Array","PackedVector3Array"]){const C=family==="Array"?sdk.GodotArray:sdk.PackedVector3Array,old=new C();old.push(vector());const sentinel=new Error("original getter sentinel");let caught=null;
    const input={__godotType:"Vector3",get x(){throw sentinel;},y:74,z:75};try{old.set(0,input);}catch(e){caught=e;}
    ensure(caught===sentinel&&old.length===1&&Number(old.get(0).x)===1,"original getter exception retained");old.dispose();cases.push({family,operation:"getter-exception"});
  }
  {
    const d=new sdk.GodotDictionary();let calls=0;const key={__godotType:"StringName",get value(){calls++;d.set("other",23);return "key";}};
    ensure(d.set(key,73)&&d.get("key")===73&&d.get("other")===23&&calls===1,"live receiver normal reentry");d.dispose();cases.push({family:"Dictionary",operation:"normal-reentry"});
  }
  ensure(cases.length===22,"transaction case count");return cases;
}
`;};
