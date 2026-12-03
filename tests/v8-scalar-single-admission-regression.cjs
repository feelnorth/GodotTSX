"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {verify,take,names}=require("./helpers/v8-scalar-single-admission-source.cjs");
const root=path.resolve(__dirname,".."),file="native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp";
const source=require("./helpers/v8-owned-value-completion-source.cjs").restore(fs.readFileSync(path.join(root,file),"utf8"),path.basename(file)).replace(/\r/g,"");verify(source);
const mutations=[
 [names[0],"!arena->is_owner_thread() ||",""],
 [names[0],"arena->binding_registry() == nullptr ||",""],
 [names[0],"receiver_turn_pinned && arena->js_turn_journal_active()","receiver_turn_pinned"],
 [names[0],"generated_receiver, &address_proof, 0, &receiver_turn_pinned)","generated_receiver, &address_proof, 0, nullptr)"],
 [names[0],"receiver_token.generation);","receiver_token.generation, true);"],
 [names[0],"if (!invocation_lease->held())","if (false)"],
 [names[0],"receiver_turn_pinned, &address_proof))","true, &address_proof))"],
 [names[1],"out.receiver, &out.address_proof, 0, &out.receiver_turn_pinned)","out.receiver, &out.address_proof, 0, nullptr)"],
 [names[1],"out.dispatch_snapshot.class_id != out.receiver.class_id","false"],
 [names[1],"return false;","return true;"],
 [names[2],"receiver.record, &admission.address_proof);","receiver.record);"],
 [names[2],"if (args.Length() != 0)","if (false)"],
 [names[2],"if (!invocation_lease->held())","if (false)"],
 [names[2],"receiver_turn_pinned, &admission.address_proof))","true, &admission.address_proof))"],
];
for(const[n,a,b]of mutations){const original=take(source,n),changed=original.replace(a,b);assert.notEqual(changed,original,n+" mutation");assert.throws(()=>verify(source.replace(original,changed)),{code:"ERR_ASSERTION"},a);}
assert.throws(()=>verify(source.replace("  V8TypedCallbackAddressProof address_proof;\n  const JsBradgeTypedZeroArgScalarMethod", "  const JsBradgeTypedZeroArgScalarMethod")),{code:"ERR_ASSERTION"});
console.log("零参标量一次准入：两个真实前端及原后缀核对，15项破坏变异拒绝；不计时。");
if(require.main===module&&process.argv.includes("--compile"))require("./helpers/v8-call-single-admission-fixture.cjs")({scalar:true});
