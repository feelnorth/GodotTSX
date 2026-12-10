"use strict";
// 仅适配获批合同的两项诊断计数；原报告、业务断言和原checker均不修改。
const assert=require("node:assert/strict"),original=require("./v8-binding-plan-source.cjs");
function assertOwnedValueBindingPlanReport(report,runtimeVariant,bindingProfile="compact",directEngineCalls=false){
 require("../v8-owned-value-completion-regression.cjs").verify();
 const view=structuredClone(report),changes=[];
 if(runtimeVariant==="test-probes"){
  const phase=report.bindingPlanPhases.ordinary,iterations=original.BINDING_PLAN_ITERATIONS,pureCalls=iterations*6;
  // 每轮8调用中的getChildCount/isInsideTree/setProcess/isProcessing/
  // setPosition2/setName2为独立纯值；Vector3和StringName输出仍旧。
  const delta=k=>{for(const side of["before","after"]){assert.ok(Object.hasOwn(phase[side].arena,k));assert.ok(Number.isSafeInteger(phase[side].arena[k])&&phase[side].arena[k]>=0);}return phase.after.arena[k]-phase.before.arena[k];};
  const oldContext=iterations*(bindingProfile==="speed"?6:9),oldNodes=iterations*8;
  const addedContext=bindingProfile==="speed"?pureCalls:0,removedNodes=bindingProfile==="speed"?pureCalls:0;
  assert.equal(delta("callbackContextValidationCount"),oldContext+addedContext,"新合同恰好新增每个纯值完成的session检查，不能少查或重复查");
  assert.equal(delta("nodeTokenValidationCount"),oldNodes-removedNodes,"speed只删除6类纯值receiver完成；compact保留原Node刷新");
  const arena=view.bindingPlanPhases.ordinary.after.arena;
  changes.push({field:"ordinary.after.arena.callbackContextValidationCount",actual:arena.callbackContextValidationCount,historicalView:arena.callbackContextValidationCount-addedContext,sessionChecksAdded:addedContext});
  changes.push({field:"ordinary.after.arena.nodeTokenValidationCount",actual:arena.nodeTokenValidationCount,historicalView:arena.nodeTokenValidationCount+removedNodes,receiverChecksRemoved:removedNodes});
  arena.callbackContextValidationCount-=addedContext;arena.nodeTokenValidationCount+=removedNodes;
 }
 // 只把两项已精确断言的计数投影给旧checker；全部其余输入逐字等值。
 // 不覆盖、重写或输出投影为原始报告，也不用于正式性能或报告重建。
 original.assertV8BindingPlanReport(view,runtimeVariant,bindingProfile,directEngineCalls);
 return{contract:"native-success-owned-values-v1",rawReportModified:false,exactCounterChanges:changes};
}
module.exports={assertOwnedValueBindingPlanReport};
