"use strict";
// 仅源码完整性和原生成族核验，不启动Runtime或采集耗时。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
const baseline=JSON.parse(read("tests/fixtures/v8-raw-args-transport-baseline.json"));
const control=JSON.parse(read("tests/fixtures/v8-receiver-transport-control.json"));
const varargHost=require("./helpers/engine-typed-host-vararg-source.cjs");
require("./engine-typed-host-vararg-regression.cjs").run();
require("./v8-name-immediate-copy-regression.cjs").run();
const destroyOnce=require("./v8-raw-destroy-once-regression.cjs");
destroyOnce.run();
// 独立锁定NIL返回差分，再将其反向还原给原全TU与全部原负例。
require("./v8-callable-nil-completion-regression.cjs").run();
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const family="jsb_typed_direct_(?:two_scalar_arg|multi_scalar_arg|fixed_vararg_string_name)_(?:void|scalar|int)_call_\\w+";
function take(s,name){const match=new RegExp("\\b"+name+"\\s*\\([^;{}]*\\)\\s*\\{","u").exec(s);assert.ok(match,name);const begin=s.lastIndexOf("\n",match.index)+1,open=s.indexOf("{",match.index);let depth=1,end=open+1;for(;end<s.length&&depth;end++){if(s[end]==="{")depth++;if(s[end]==="}")depth--;}assert.equal(depth,0);return s.slice(begin,end);}
function verifyBodies(s){let restored=s;for(const [name,old] of Object.entries(control.rawBodies)){
 const current=take(s,name);assert.match(current,/JsBradgeValidatedScalarCall/u,name);
 assert.equal(current.replaceAll("JsBradgeValidatedScalarCall","JsBradgeValidatedObjectCall"),old,name+" retains complete original control flow");
 restored=restored.replace(current,old);
}
// 18.51 changes only the unrelated shared native value transfer. Restore its
// exact reviewed one-line delta before retaining the original whole-TU check.
const move="storage.emplace(std::move(*prepared));";
assert.equal(s.split(move).length,2);
const ownership=require("./v8-native-value-ownership-regression.cjs");
const transfer=ownership.take(s.replace(/\r/g,""),"template <size_t Index, uint32_t Kind, typename Storage>\nbool prepare_v8_signature_argument(");
assert.equal(sha(transfer.replace(move,"storage.emplace(*prepared);")),"5f7ab11a3ebdc7305a840ae7249129aa60e0f26328ecbf708e28f7a7cc53f295");
restored=restored.replace(move,"storage.emplace(*prepared);");
// Independently prove 18.52's complete shared snapshot/probe delta, then
// restore their frozen raw bytes before the original whole-TU comparison.
restored=require("./v8-native-name-input-regression.cjs").restoreBindings(restored);
restored=destroyOnce.restoreBindings(restored);
assert.equal(sha(restored),control.bindings.sha256,"all other binding bytes retained");}
function verifyCore(s){let restored=s;for(const kind of ["Void","Scalar"]){
 const pattern=new RegExp("typedef bool \\(\\*JsBradgeTypedDirectRawArgs"+kind+"MethodThunk\\)\\([\\s\\S]*?\\);","u"),m=pattern.exec(s);assert.ok(m);assert.match(m[0],/const JsBradgeValidatedScalarCall &validated/u);
 restored=restored.replace(m[0],m[0].replace("JsBradgeValidatedScalarCall","JsBradgeValidatedObjectCall"));
}assert.equal(sha(restored),control.core.sha256,"only two internal typedefs change");}
const generatorNames=["emitDirectTwoScalarArgVoidMethodThunkSignature","emitDirectTwoScalarArgScalarReturnMethodThunkSignature","emitDirectMultiScalarArgVoidMethodThunkSignature","emitDirectMultiScalarArgScalarReturnMethodThunkSignature","emitDirectFixedVarargStringNameMethodThunkSignature"];
function verifyGenerator(s){let restored=s;for(const name of generatorNames){const current=take(s,name),old=control.generatorFunctions[name];assert.match(current,/JsBradgeValidatedScalarCall/u);assert.equal(current.replaceAll("JsBradgeValidatedScalarCall","JsBradgeValidatedObjectCall").replace(/\r/g,""),old.replace(/\r/g,""));restored=restored.replace(current,old);}assert.equal(sha(restored),control.generator.sha256,"generator change covers whole signature families only; edited-line CRLF is normalized inside these five functions only");}
const bindings=require("./helpers/v8-callable-nil-completion-source.cjs").restoreRaw(read(control.bindings.path)),core=read(control.core.path),generator=varargHost.restoreGenerator(read(control.generator.path));
verifyBodies(bindings);verifyCore(core);verifyGenerator(generator);
let mutations=0;
for(const [name] of Object.entries(control.rawBodies)){
 const body=take(bindings,name),bad=bindings.replace(body,body.replace("JsBradgeValidatedScalarCall","JsBradgeValidatedObjectCall"));
 assert.throws(()=>verifyBodies(bad));mutations++;
}
for(const fragment of ["!decode_v8_typed_object_receiver(","!direct_thunk(validated, arguments, &result)","v8_direct_typed_method_call(args);","is_typed_class_compatible("]){
 assert.ok(bindings.includes(fragment));const bodyName=Object.keys(control.rawBodies).find(name=>take(bindings,name).includes(fragment));assert.ok(bodyName);
 const body=take(bindings,bodyName);assert.throws(()=>verifyBodies(bindings.replace(body,body.replace(fragment,"/* removed */ "))));mutations++;
}
for(const name of generatorNames){const body=take(generator,name);assert.throws(()=>verifyGenerator(generator.replace(body,body.replace("JsBradgeValidatedScalarCall","JsBradgeValidatedObjectCall"))));mutations++;}
assert.throws(()=>verifyCore(core.replace(/(typedef bool \(\*JsBradgeTypedDirectRawArgsVoidMethodThunk\)\(\s*)const JsBradgeValidatedScalarCall/u,"$1const JsBradgeValidatedObjectCall")));mutations++;
const declarations=[],definitions=[],bodyHashes=[];
for(const file of baseline.files){const s=varargHost.restoreGenerated(read(file.path));const normalized=s.replace(new RegExp("(bool "+family+"\\()const JsBradgeValidatedScalarCall &validated, const void \\*\\*arguments","gu"),"$1const JsBradgeValidatedObjectCall &validated, const void **arguments");assert.equal(sha(normalized),file.sha256,file.path+" original bytes except exact type substitution");
 const matches=[...s.matchAll(new RegExp("bool ("+family+")\\(const JsBradgeValidatedScalarCall &validated, const void \\*\\*arguments(?:, void \\*return_value)?\\)","gu"))];
 for(const m of matches){if(file.path.endsWith(".h")){declarations.push(m[1]);continue;}definitions.push(m[1]);const body=take(s,m[1]);assert.doesNotMatch(body,/validated\.(?:arguments|method_call_kind)|reinterpret_cast/u);bodyHashes.push({name:m[1],sha256:sha(body.slice(body.indexOf("{")))});}
}
assert.equal(declarations.length,baseline.rawArgsCount);assert.equal(new Set(definitions).size,baseline.rawArgsCount);assert.deepEqual(definitions.sort(),declarations.sort());
assert.equal(sha(JSON.stringify(bodyHashes.sort((a,b)=>a.name.localeCompare(b.name)))),baseline.bodyDigest);
assert.ok(definitions.some(x=>x.includes("CanvasItem"))&&definitions.some(x=>x.includes("GraphEdit")),"must cover ordinary APIs outside benchmark; singleton/static entries are not this receiver family");
console.log(`RawArgs共享传输：${definitions.length}个声明／定义、全部旧正文及生成器／共享前端字节核对通过，${mutations}项破坏变异拒绝；非计时。`);
