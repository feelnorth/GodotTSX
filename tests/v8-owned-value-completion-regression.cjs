"use strict";
// 独立完成合同门，不计时、不启动Godot；真实DLL仍须原完整准入。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),s=require("./helpers/v8-owned-value-completion-source.cjs"),b=s.baseline;
function verify(source=s.load()){
 for(const row of b.rows){const raw=row.name==="v8_typed_bindings.cpp"?source:require("./helpers/v8-callback-scope-completion-source.cjs").historicalBytes(row.path).toString("utf8"),text=raw.replace(/\r/g,"");assert.equal(s.sha(text),row.afterNormalizedSha256,"完整生产只允许获批完成合同差分："+row.name);assert.equal(s.sha(s.restore(raw,row.name,true)),row.beforeRawSha256,"341c原字节严格逆向："+row.name);}
 for(const f of b.protectedFiles)assert.equal(s.sha(require("./helpers/v8-callback-scope-completion-source.cjs").historicalBytes(f.path)),f.sha256,"原Host／GC／record／生成器／storage不变："+f.path);
 assert.equal(s.sha(fs.readFileSync(path.join(__dirname,"helpers/v8-owned-value-completion-fixture.cjs"))),b.fixtureSha256,"新差分oracle与边界替身冻结");
 const t=source.replace(/\r/g,""),old=s.restore(t,"v8_typed_bindings.cpp"),f=s.take(t,"_NO_INLINE_ void v8_signature_native_method_call_impl("),o=s.take(old,"_NO_INLINE_ void v8_signature_native_method_call_impl(");
 assert.equal(f.slice(0,f.indexOf("  const bool receiver_still_live")),o.slice(0,o.indexOf("  const bool receiver_still_live")),"原入参准入、首次pin及lease取得原样保留");
 assert.equal(f.slice(f.indexOf("  if constexpr (ReturnKind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT)")),o.slice(o.indexOf("  if constexpr (ReturnKind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT)")),"返回物化及错误后缀不变");
 for(const marker of["class V8InvocationLease final","void v8_signature_native_method_call(","bool prepare_v8_signature_arguments(","bool invoke_v8_required_object_native_signature_impl(","void v8_construct_typed_godot_object("])assert.equal(s.take(t,marker),s.take(old,marker),"原存储／retention／构造职责保持："+marker);
 const helper=s.take(t,"bool refresh_v8_typed_node_tokens_after_native_call(");assert.ok(helper.indexOf("argument_tokens[index].candidate == receiver_token.candidate")<helper.indexOf("registered_method_callback_epoch_valid("));assert.match(helper,/if \(!require_receiver_completion && !refresh_once\(receiver_token, true, 0\)\) \{[^]*registered_method_callback_epoch_valid\([^]*resolve_record_pointer\([^]*live_receiver/u);assert.match(helper,/if \(!refresh_once\(argument_tokens\[index\], false, uint32_t\(index \+ 1\)\)\) return false/u);
 return true;
}
function negativeControls(){const source=s.load().replace(/\r/g,""),cases=[
 ["ownership == GodotTSXNativeReturnOwnership::VALUE &&","true &&"],
 ["kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID ||","kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT ||"],
 ["argument_tokens[index].candidate == receiver_token.candidate","false"],
 ["!receiver_token.arena->registered_method_callback_epoch_valid(","false && !receiver_token.arena->registered_method_callback_epoch_valid("],
 ["if (!refresh_once(argument_tokens[index], false, uint32_t(index + 1))) return false;","(void)index;"],
 ["if (!require_receiver_completion && !refresh_once(receiver_token, true, 0)) {","if (false) {"],
 ["receiver.record->finalization_complete ||","false ||"],
 ["if (!receiver_still_live)","if (false)"],
 ["if (!receiver_turn_pinned) {\n    receiver_turn_pinned = receiver_token.arena->pin_receiver_for_js_turn(","if (false) {\n    receiver_turn_pinned = receiver_token.arena->pin_receiver_for_js_turn("],
 ];for(const[a,z]of cases){const m=source.replace(a,z);assert.notEqual(m,source,a);assert.throws(()=>verify(m),{name:"AssertionError"},a);}return cases.length;}
module.exports={verify,negativeControls};
function runHistoricalFixture(options){const bindingAfter=s.load().replace(/\r/g,""),bindingBefore=s.restore(bindingAfter,"v8_typed_bindings.cpp"),headerSource=fs.readFileSync(path.join(s.root,b.rows[1].path),"utf8");return require("./helpers/v8-owned-value-completion-fixture.cjs")({...options,bindingBefore,bindingAfter,headerSource});}
if(require.main===module){verify();console.log(JSON.stringify({passed:true,negativeControls:negativeControls(),protectedProductionFiles:b.protectedFiles.length,contractChanged:true,timingCollected:false,runtimeLaunched:false}));if(process.argv.includes("--compile")){const run=runHistoricalFixture;for(const mode of["speed","compact"])run({mode});for(const badAlgorithm of["lost-session","lost-alias","lost-argument","publish-dead","lost-entry-native-death","lost-supplied-retention"])run({badAlgorithm});}if(process.argv.includes("--compact-host-errors")){const run=runHistoricalFixture;run({mode:"compact"});run({mode:"compact",badAlgorithm:"ignore-compact-error"});}}
