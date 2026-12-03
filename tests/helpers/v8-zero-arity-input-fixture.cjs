"use strict";
// 合法零参和错误 supplied 参数共用原 API；不计时、不改变 workload。
const CASES=["orphanNull","borrowedParentIdentity","valueReturn","extraNumberRejected","extraObjectAritySkipsGetters",
  "extraMixedAritySkipsGetters","extraMutatingGetterSkipped","staleReceiverRejected","ptrcallRefIdentity"];
function fixture(){return String.raw`
function checkZeroArityInputs() {
  const cases = [], nodes = new Set();
  const make = () => { const n = new sdk.Node3D(); nodes.add(n); return n; };
  const free = n => { n.free(); nodes.delete(n); };
  const caught = action => { try { action(); } catch (error) { return error; } return null; };
  const reject = (action, code, label) => { const error=caught(action); ensure(error && String(error.message || error).includes(code), label + ": " + String(error)); };
  try {
    const parent=make(), child=make(), orphan=make();
    const get=child.getParent;
    ensure(orphan.getParent() === null,"zero arity orphan null"); cases.push("orphanNull");
    parent.addChild(child); ensure(get.call(child)===parent && get.call(child)===parent,"zero arity parent identity"); cases.push("borrowedParentIdentity");
    const position=child.getPosition(); ensure(position.x===0 && position.y===0 && position.z===0,"zero arity value return"); cases.push("valueReturn");
    reject(()=>get.call(child,17),"JSB_METHOD_NOT_BOUND","extra number arity"); cases.push("extraNumberRejected");
    const firstError=new Error("zero-arity-first-mode"), laterError=new Error("zero-arity-later-mode");
    let modeReads=0, valueReads=0, laterReads=0;
    const first={get mode(){modeReads++;throw firstError;},get value(){valueReads++;return 0;}};
    const later={get mode(){laterReads++;throw laterError;}};
    // The existing primitive-signature trial treats the empty parameter pack
    // as all-primitive, so excess argc is rejected before any argument getter.
    reject(()=>get.call(child,first,later),"JSB_METHOD_NOT_BOUND","extra object arity");
    ensure(modeReads===0 && valueReads===0 && laterReads===0,"extra object getters must not run"); cases.push("extraObjectAritySkipsGetters");
    reject(()=>get.call(child,0,later),"JSB_METHOD_NOT_BOUND","extra mixed arity");
    ensure(laterReads===0,"extra mixed getter must not run"); cases.push("extraMixedAritySkipsGetters");
    const victim=make(), victimGet=victim.getParent;
    let disposalGetter=0;
    const disposal={get mode(){disposalGetter++;if(disposalGetter===1)free(victim);return "inout";},value:0};
    reject(()=>victimGet.call(victim,disposal),"JSB_METHOD_NOT_BOUND","extra mutating getter arity");
    ensure(disposalGetter===0 && victimGet.call(victim)===null,"extra mutating getter skipped and receiver retained"); cases.push("extraMutatingGetterSkipped");
    free(victim);
    reject(()=>victimGet.call(victim),"JSB_OBJECT_DISPOSED","stale receiver"); cases.push("staleReceiverRejected");
    const material=new sdk.ShaderMaterial(), shader=new sdk.Shader();
    ensure(material.getShader()===null,"empty Ref return"); material.setShader(shader);
    ensure(material.getShader()===shader && material.getShader()===shader,"zero arity Ref transfer identity"); cases.push("ptrcallRefIdentity");
    parent.removeChild(child);free(child);free(parent);free(orphan);
    return cases;
  } finally {
    const errors=[];for(const n of Array.from(nodes).reverse()){try{free(n);}catch(error){errors.push(error);}}
    if(errors.length)throw new AggregateError(errors,"zero arity input cleanup");
  }
}
`;}
fixture.CASES=CASES;module.exports=fixture;
