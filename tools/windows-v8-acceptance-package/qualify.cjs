"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict"),Module=require("node:module");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const mode=process.argv[2];assert.equal(mode,"qa","此入口只执行原14正确性，没有正式测试或隐式重试。");
const output=path.join(base,`qa-${Date.now()}-${process.pid}`);fs.mkdirSync(output);
const source="artifacts/windows-v8-single-scalar-admission/20261016-01/qa.cjs";
const original=fs.readFileSync(path.join(root,source),"utf8"),sha=text=>crypto.createHash("sha256").update(text).digest("hex");
assert.equal(sha(original),"0dc18e8567e82fa032eeb370e3669734a4d997115c3a1945bd19c21e19b8b0bc");
const from="process.execPath,args,{",to='process.execPath,([0,5,6].includes(i)?["--require",'+JSON.stringify(path.join(__dirname,"legacy-source-reader.cjs"))+',...args]:args),{';
assert.equal(original.split(from).length,2);let code=original.replace(from,to);assert.equal(code.replace(to,from),original);
const changes=[{from,to}];
if(process.argv[3]!==undefined){
  assert.equal(process.argv[3],"--resume");const priorPath=path.resolve(process.argv[4],"qa-result.json");
  assert.ok(priorPath.startsWith(base+path.sep));
  const prior=JSON.parse(fs.readFileSync(priorPath,"utf8"));assert.equal(prior.passed,false);assert.equal(prior.results.length,8);
  assert.ok(prior.results.slice(0,7).every(row=>row.status===0&&!row.error));assert.equal(prior.results[7].status,1);
  for(const item of prior.inputs){assert.equal(sha(fs.readFileSync(path.join(root,item.path))),item.sha256);assert.equal(sha(fs.readFileSync(path.join(root,item.path+".provenance.json"))),item.provenanceSha256);}
  const resumeFrom="const results=[];let failure=null;",resumeTo='const previous=JSON.parse(fs.readFileSync('+JSON.stringify(priorPath)+',"utf8"));assert.deepEqual(inputs,previous.inputs);assert.equal(host.commonHost.sha256,previous.hostSha256);const results=previous.results.slice(0,7).map(row=>({...row,inheritedFrom:'+JSON.stringify(priorPath)+'}));let failure=null;';
  for(const change of [{from:resumeFrom,to:resumeTo},{from:"for(let i=0;i<commands.length;i++)",to:"for(let i=7;i<commands.length;i++)"}]){assert.equal(code.split(change.from).length,2);code=code.replace(change.from,change.to);changes.push(change);}
}
fs.writeFileSync(path.join(output,"controller.json"),JSON.stringify({source,sourceSha256:sha(original),changes,derivativeSha256:sha(code),originalCommandCount:14,originalPerCommandTimeout:600000,assertionsChanged:false,sourceOnlyParentIndexes:[0,5,6],runtimeChildrenPreloaded:false,formalBenchmark:false},null,2)+"\n");
process.env.JSBRADGE_EXCEPTION_READER_LOG=path.join(output,"source-read-projection.jsonl");
const previous=process.argv;process.argv=previous.slice(0,2);
const moduleInstance=new Module(path.join(output,"original-qa.cjs"),module);moduleInstance.filename=path.join(output,"original-qa.cjs");moduleInstance.paths=Module._nodeModulePaths(output);
try{moduleInstance._compile(code,moduleInstance.filename);}finally{process.argv=previous;}
console.log(output);
