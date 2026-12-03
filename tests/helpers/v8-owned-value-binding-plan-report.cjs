"use strict";
// 仅适配获批合同的两项诊断计数；原报告、业务断言和原checker均不修改。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict"),original=require("./v8-binding-plan-source.cjs");
const producerSha256="622dff43165bd7db83fd1e56a6dced23a4fc4e0c236c93c48458ee46909c54b1";
function assertOwnedValueBindingPlanReport(report,runtimeVariant,bindingProfile="compact",directEngineCalls=false){
 assert.equal(crypto.createHash("sha256").update(fs.readFileSync(path.join(__dirname,"v8-binding-plan-source.cjs"))).digest("hex"),producerSha256,"原8调用业务producer及原oracle完整字节保持");
 // Public deployment preserves the entire qualified V8 algorithm, while the
 // private-Host whole-file gate necessarily rejects its deployment label.
 // Use the migration equivalence proof here; the runtime report oracle below
 // and every exact counter/negative assertion remain unchanged.
 if(process.env.JSBRADGE_OFFICIAL_GODOT_BIN) require("../public-gdextension-migration-regression.cjs");
 else require("../v8-owned-value-completion-regression.cjs").verify();
 const view=structuredClone(report),changes=[];
 if(runtimeVariant==="test-probes"){
  const phase=report.bindingPlanPhases.ordinary,iterations=original.BINDING_PLAN_ITERATIONS,pureCalls=iterations*6;
  // 每轮8调用中的getChildCount/isInsideTree/setProcess/isProcessing/
  // setPosition2/setName2为独立纯值；Vector3和StringName输出仍旧。
  const delta=k=>{for(const side of["before","after"]){assert.ok(Object.hasOwn(phase[side].arena,k));assert.ok(Number.isSafeInteger(phase[side].arena[k])&&phase[side].arena[k]>=0);}return phase.after.arena[k]-phase.before.arena[k];};
  const oldContext=iterations*(bindingProfile==="speed"?6:9),oldNodes=iterations*8,removedNodes=bindingProfile==="speed"?pureCalls:0;
  assert.equal(delta("callbackContextValidationCount"),oldContext+pureCalls,"新合同恰好新增每个纯值完成的session检查，不能少查或重复查");
  assert.equal(delta("nodeTokenValidationCount"),oldNodes-removedNodes,"speed只删除6类纯值receiver完成；compact保留原Node刷新");
  const arena=view.bindingPlanPhases.ordinary.after.arena;
  changes.push({field:"ordinary.after.arena.callbackContextValidationCount",actual:arena.callbackContextValidationCount,historicalView:arena.callbackContextValidationCount-pureCalls,sessionChecksAdded:pureCalls});
  changes.push({field:"ordinary.after.arena.nodeTokenValidationCount",actual:arena.nodeTokenValidationCount,historicalView:arena.nodeTokenValidationCount+removedNodes,receiverChecksRemoved:removedNodes});
  arena.callbackContextValidationCount-=pureCalls;arena.nodeTokenValidationCount+=removedNodes;
 }
 // 只把两项已精确断言的计数投影给旧checker；全部其余输入逐字等值。
 // 不覆盖、重写或输出投影为原始报告，也不用于正式性能或报告重建。
 original.assertV8BindingPlanReport(view,runtimeVariant,bindingProfile,directEngineCalls);
 return{contract:"native-success-owned-values-v1",originalOracleSha256:producerSha256,rawReportModified:false,exactCounterChanges:changes};
}
module.exports={assertOwnedValueBindingPlanReport,producerSha256};
