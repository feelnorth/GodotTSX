"use strict";
module.exports=function(){return String.raw`
function checkContainerInputKernel() {
  const cases=[];
  const d=new sdk.GodotDictionary(),a=new sdk.GodotArray();
  const scalar=[undefined,null,true,false,-0,0,-2147483648,2147483647,2147483648,4294967295,
    -2147483649,Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER,1.25,NaN,Infinity,-Infinity,
    0n,1n,-(1n<<63n),(1n<<63n)-1n,"input-string","中文","🚀"];
  const same=(x,y)=>x==null&&y==null||typeof x==="boolean"?x===y:String(x)===String(y);
  for(let i=0;i<scalar.length;i++) {
    const value=scalar[i],key="input-scalar-"+i;
    ensure(d.set(key,value),"scalar set "+i);
    const output=d.get(key);
    ensure(value==null?output===undefined:same(output,value),"scalar roundtrip "+i);
    a.clear();a.push(value);ensure(value==null?a.get(0)===undefined:same(a.get(0),value),"Array scalar "+i);
    ensure(Array.from(d.entries()).every(pair=>typeof pair[0]==="string"),"native key remains STRING");
    cases.push("scalar-"+i);
  }
  for(const value of [Number.MAX_SAFE_INTEGER+1,(1n<<63n),-(1n<<63n)-1n]) {
    d.set("abort",17);let error=null;
    try {d.set("abort",value);}catch(e){error=String(e.message||e);}
    ensure(error&&error.includes("JSB_OUT_OF_RANGE")&&d.get("abort")===17,"range failure before commit");
    cases.push("out-of-range-"+cases.length);
  }
  const legacy=["\0abc","a\0b","\ufeffabc","\ud800","\udc00","x".repeat(257)];
  for(let i=0;i<legacy.length;i++) {
    a.clear();a.push(legacy[i]);const first=a.get(0);
    a.set(0,legacy[i]);ensure(a.get(0)===first&&typeof first==="string","legacy repeated value "+i);
    cases.push("legacy-"+i);
  }
  {
    const key="cow-key-before-reentry";
    const value={__godotType:"Vector3",get x(){for(let i=0;i<768;i++)d.set("cow-evict-"+i,i);return 73;},y:74,z:75};
    ensure(d.set(key,value)&&Number(d.get(key).x)===73,"key COW lives across later getter eviction");
    cases.push("key-cow-eviction");
  }
  {
    a.clear();const first="array-cow-before-reentry";
    const value={__godotType:"Vector3",get x(){for(let i=0;i<768;i++)d.set("array-evict-"+i,i);return 83;},y:84,z:85};
    a.push(first,value);ensure(a.get(0)===first&&Number(a.get(1).x)===83,"variadic string COW across eviction");
    cases.push("variadic-cow-eviction");
  }
  {
    a.clear();const sentinel=new Error("input-kernel-original-error");
    const bad={__godotType:"Vector3",get x(){throw sentinel;},y:2,z:3};let caught=null;
    try{a.push("already-converted",bad);}catch(e){caught=e;}
    ensure(caught===sentinel&&a.length===0,"partial frame unwinds and commits nothing");
    cases.push("partial-input-abort");
  }
  ensure(d.get("definitely-absent")===undefined&&d.get("definitely-absent","default-string")==="default-string","default initialized semantics");
  cases.push("default-input");
  a.dispose();d.dispose();ensure(cases.length===37,"kernel case count");return cases;
}
`;};
