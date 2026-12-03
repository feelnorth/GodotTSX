"use strict";
const assert=require("node:assert/strict");
const { parseCanonicalLongSessionReport: parse }=require("../tools/windows-v8-runtime-validation/canonical-long-session-report.cjs");
const { fixtureSource }=require("../tools/windows-v8-runtime-validation/canonical-long-session-source.cjs");
const { readCanonicalCommercialContract }=require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");
const old="canonical_long_session_report:",prefix='{"canonical_long_session_report":';
const report={ok:true,sessions:[{identities:["9223372036854775807","中文 😀"]}],finalHandles:{activeHandleCount:0,bindings:[{name:'quote"\\\n',flags:0}]},finalHealth:{initialized:false}};
const payload=JSON.stringify(report);
const shared='{"canonical_long_session_report":true,"cycle":60,"phase":"disposed","report":'+payload+',"timestampUnixMs":1700000000000}';
let accepted=0;
for(const ending of["\n","\r\n",""])for(const line of[old+payload,prefix+payload+"}",shared]){
  assert.deepEqual(parse("Godot Engine startup\nordinary log\n"+line+ending),report);accepted++;
}
// 标记出现在报告数据内部不会被误识别为额外报告。
const nested={text:old,nested:{canonical_long_session_report:"plain data"}};
assert.deepEqual(parse(prefix+JSON.stringify(nested)+"}"),nested);accepted++;
const realNumbers='{"value":9223372036854775807,"fraction":0.125,"negative":-0.0,"escaped":"中文 😀 \\n"}';
assert.deepEqual(parse(old+realNumbers),parse(prefix+realNumbers+"}"));accepted++;
let rejected=0;
for(const bad of["", "ordinary log",old,old+"null",old+"[]",old+"42",old+'{"ok":true',old+payload+" trailing",prefix+payload,prefix+"null}",prefix+"[]}",prefix+'"text"}',prefix+payload+",\"extra\":1}",prefix+payload+",\"canonical_long_session_report\":{}}",prefix+payload+"}junk",old+payload+"\n"+old+payload,old+payload+"\n"+prefix+payload+"}",prefix+payload+"}\n"+prefix+payload+"}",prefix+'{"s":"bad\nnewline"}}']){
  assert.throws(()=>parse(bad));rejected++;
}
for(const bad of[
  shared.replace('"cycle":60','"cycle":0'),shared.replace('"cycle":60','"cycle":-1'),
  shared.replace('"cycle":60','"cycle":1.5'),shared.replace('"cycle":60','"cycle":9007199254740992'),
  shared.replace('"phase":"disposed"','"phase":"cycle"'),
  shared.replace('"timestampUnixMs":1700000000000','"timestampUnixMs":0'),
  shared.replace('"timestampUnixMs":1700000000000','"timestampUnixMs":-1'),
  shared.replace('"timestampUnixMs":1700000000000','"timestampUnixMs":9007199254740992'),
  shared.replace(',"timestampUnixMs":',',"extra":true,"timestampUnixMs":'),
  shared.replace('"report":','"phase":"disposed","report":'),
  shared.replace('"canonical_long_session_report":true','"canonical_long_session_report":false'),
  shared.replace(payload,'null'),shared.replace(payload,'[]'),
  shared+'\n'+shared,shared+'\n'+old+payload,
]){assert.throws(()=>parse(bad));rejected++;}
const gd=fixtureSource(readCanonicalCommercialContract().contract.longSession);
assert.equal(gd.split('var report_json := JSON.stringify(final_record)').length,2);
assert.equal(gd.split('progress.store_line(report_json)').length,2);
assert.equal(gd.split('print(report_json)').length,2);
assert.doesNotMatch(gd,/print\("canonical_long_session_report:%s"/u);
assert.doesNotMatch(gd,/printraw\(/u);
assert.ok(gd.indexOf('var report_json := JSON.stringify(final_record)')<gd.indexOf('progress.store_line(report_json)'));
assert.ok(gd.indexOf('progress.store_line(report_json)')<gd.indexOf('runtime.free()'));
assert.ok(gd.indexOf('runtime.free()')<gd.indexOf('print(report_json)'));
assert.equal(accepted,11);assert.equal(rejected,34);
console.log(JSON.stringify({passed:true,oldAndNewFormatChecks:accepted,rejectedControls:rejected,singleFinalSerialization:true,singlePrint:true,originalAnalyzerUnchanged:true,runtimeExecuted:false}));
