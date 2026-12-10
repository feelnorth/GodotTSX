"use strict";
// 原失败原件的离线重放；只批准两项精确诊断计数，不放宽业务或安全断言。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),adapter=require("./helpers/v8-owned-value-binding-plan-report.cjs"),old=require("./helpers/v8-binding-plan-source.cjs"),bytes=fs.readFileSync(path.join(__dirname,"fixtures/v8-owned-value-binding-plan-report.json"));
const f=JSON.parse(bytes),clone=()=>structuredClone(f.report),run=r=>adapter.assertOwnedValueBindingPlanReport(r,f.runtimeVariant,f.bindingProfile,f.directEngineCalls);
function verify(){const raw=clone(),original=JSON.stringify(raw);assert.throws(()=>old.assertV8BindingPlanReport(raw,f.runtimeVariant,f.bindingProfile,f.directEngineCalls),{code:"ERR_ASSERTION"});const result=run(raw);assert.equal(JSON.stringify(raw),original,"不得改写原报告");assert.equal(result.rawReportModified,false);assert.equal(result.exactCounterChanges.length,2);assert.equal(result.exactCounterChanges[0].sessionChecksAdded,6144);assert.equal(result.exactCounterChanges[1].receiverChecksRemoved,6144);
 const historical=clone();historical.bindingPlanPhases.ordinary.after.arena.callbackContextValidationCount-=6144;historical.bindingPlanPhases.ordinary.after.arena.nodeTokenValidationCount+=6144;old.assertV8BindingPlanReport(historical,f.runtimeVariant,f.bindingProfile,f.directEngineCalls);assert.throws(()=>run(historical),{code:"ERR_ASSERTION"},"旧纯值完成计数不能通过新门");
 const changes=[
 r=>r.bindingPlanPhases.ordinary.after.arena.callbackContextValidationCount++,r=>r.bindingPlanPhases.ordinary.after.arena.callbackContextValidationCount--,
 r=>r.bindingPlanPhases.ordinary.after.arena.nodeTokenValidationCount++,r=>r.bindingPlanPhases.ordinary.after.arena.nodeTokenValidationCount--,
 r=>delete r.bindingPlanPhases.ordinary.after.arena.nodeTokenValidationCount,
 r=>delete r.bindingPlanPhases.ordinary.after.arena.receiverTurnPinAdmissionReuseCount,
 r=>r.bindingPlanPhases.ordinary.after.arena.receiverTurnPinAdmissionReuseCount++,
 r=>delete r.bindingPlanPhases.identity.after.arena.receiverTurnPinAdmissionReuseCount,
 r=>r.bindingPlanPhases.identity.after.arena.receiverTurnPinAdmissionReuseCount--,
 r=>r.bindingPlanPhases.ordinary.result.jsCallCount++,r=>r.bindingPlanPhases.ordinary.after.registry.nativeSlotDispatchCount++,
 r=>r.bindingPlanPhases.ordinary.after.engineTypedHost.callSuccessCount++,r=>r.bindingPlanPhases.ordinary.after.engineTypedHost.callRejectCount++,
 r=>r.bindingPlanPhases.identity.result.identitySame=false,r=>r.bindingPlanPhases.identity.after.arena.identityMapEntryCount++,
 r=>r.bindingPlanPhases.identity.after.arena.nodeTokenValidationCount++,r=>r.bindingPlanPhases.identity.after.arena.callbackContextValidationCount++,
 r=>r.bindingPlanPhases.rejected.result.conversionOrder.reverse(),r=>r.bindingPlanPhases.rejected.after.engineTypedHost.callRejectCount++,
 r=>r.bindingPlanPhases["trusted-boundary"].result.receiverPreserved=false,
 r=>r.bindingPlanPhases["create-free"].after.arena.activeRecordCount++,r=>r.healthCheck.checks=[],
 r=>r.teardown.activeRecordCount=1,r=>r.teardown.pendingNativeDestroyCount=1,r=>r.teardown.engineObjectHostLiveBindingCount=1,
 r=>r.restart.runtimeId=r.before.runtimeId,
 ];for(const change of changes){const r=clone();change(r);assert.throws(()=>run(r),{code:"ERR_ASSERTION"});}
 assert.throws(()=>adapter.assertOwnedValueBindingPlanReport(clone(),"test-probes","compact",false),{code:"ERR_ASSERTION"});
 return{passed:true,negativeControls:changes.length+2,originalOracleUnchanged:true,rawReportModified:false,runtimeLaunched:false,timingCollected:false};
}
module.exports={verify};if(require.main===module)console.log(JSON.stringify(verify()));
