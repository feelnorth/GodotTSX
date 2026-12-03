"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"..");
const { parseSelectionArgument, resolveValidationInputs }=require("../tools/windows-v8-runtime-validation/validation-inputs.cjs");
const long=require("../tools/windows-v8-runtime-validation/run-long-session.cjs");
const reload=require("../tools/windows-v8-runtime-validation/run-reload-transaction.cjs");
for(const parser of[long.parseArgs,reload.parseArgs]){
 assert.equal(parser([]).bindingProfile,"compact");assert.equal(parser([]).commonHost,false);
 const chosen=parser(["--binding-profile=speed","--common-host"]);assert.equal(chosen.bindingProfile,"speed");assert.equal(chosen.commonHost,true);
 assert.throws(()=>parser(["--binding-profile=unknown"]));assert.throws(()=>parser(["--skip-checks"]));
}
assert.match(long.parseArgs(["--binding-profile=speed","--common-host"]).runtimeArtifactPath,/release-v8-speed[\\/]jsbradge_runtime\.dll$/u);
assert.throws(()=>resolveValidationInputs(root,{bindingProfile:"speed"}),/共同Host/u);
assert.throws(()=>resolveValidationInputs(root,{bindingProfile:"invalid"}));
assert.equal(parseSelectionArgument("--unrecognized",{}),false);
const inputSource=fs.readFileSync(path.join(root,"tools/windows-v8-runtime-validation/validation-inputs.cjs"),"utf8");
const hash=b=>crypto.createHash("sha256").update(b).digest("hex"),hostBytes=Buffer.from("fixture-host");
let admission,checks;
const fakeRoot=path.resolve("fixture"),release=path.join(fakeRoot,"release.dll");
const base={build:{bindingProfile:"speed",testProbes:false},sourceFingerprint:"same"};
function evaluate(patch={}){
 checks=[];admission={artifactsValid:true,preSamplingVersionQualified:true,
  commonHost:{realPath:path.join(fakeRoot,"host.exe")},
  commonHostProvenance:{artifactSha256:hash(hostBytes),v8Dependency:{kind:"shared-jsbradge-v8"}},runtime:{provenance:base},...patch};
 const module={exports:{}};
 const deps={
  "node:assert/strict":assert,"node:path":path,"node:crypto":crypto,
  "node:fs":{readFileSync(p){assert.equal(p,admission.commonHost.realPath);return hostBytes;}},
  "../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs":{
   windowsV8RuntimeArtifactDefinition(r,o){return {artifactPath:o.testProbes?path.join(r,"probes.dll"):release,build:o};},
   windowsV8RuntimeBuildInputPaths(){return ["original-inputs"];},
   assertNativeRuntimeArtifactFresh(o){checks.push(o);return{provenance:{build:{testProbes:true,bindingProfile:"speed"},sourceFingerprint:"same"}};},
  },
  "../windows-v8-canonical-commercial/run-common-host-mechanisms.cjs":{inspectCanonicalAdmission(o){assert.deepEqual(o,{bindingProfile:"speed",runtimeDll:release});return admission;}},
 };
 new Function("require","module","exports",inputSource)(name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];},module,module.exports);
 return module.exports.resolveValidationInputs(fakeRoot,{bindingProfile:"speed",commonHost:true},{includeProbes:true});
}
const selected=evaluate();assert.equal(selected.releasePath,release);assert.equal(selected.probePath,path.join(fakeRoot,"probes.dll"));
assert.equal(checks.length,1);assert.equal(checks[0].requireProvenance,true);assert.equal(checks[0].expectedBuild.testProbes,true);
for(const patch of[{artifactsValid:false},{preSamplingVersionQualified:false},
 {commonHostProvenance:{artifactSha256:"wrong",v8Dependency:{kind:"shared-jsbradge-v8"}}},
 {runtime:{provenance:{...base,build:{bindingProfile:"compact",testProbes:false}}}},
 {runtime:{provenance:{...base,build:{bindingProfile:"speed",testProbes:true}}}},
 {runtime:{provenance:{...base,sourceFingerprint:"other"}}}])assert.throws(()=>evaluate(patch));
console.log("Windows V8 validation profile: compact defaults, speed identity selection and six provenance rejection controls passed (no Runtime execution).");
