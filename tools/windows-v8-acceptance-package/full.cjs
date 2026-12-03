"use strict";
// 保留原25×40业务、原watchdog与source audit；只替换DLL身份及输出目录。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),Module=require("node:module");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01"),runtime=process.argv[2];
assert.ok(["release","test-probes"].includes(runtime));
// 原producer和audit均按三层artifacts目录解析root，保持原目录深度。
const output=base;fs.mkdirSync(output,{recursive:true});
assert.ok(!fs.existsSync(path.join(output,runtime+"-full-nontiming-v2")),"不隐式重跑或覆盖原件");
const hash=text=>crypto.createHash("sha256").update(text).digest("hex");
const source="artifacts/windows-v8-engine-return-materialization/20261028-01/run.cjs";
const original=fs.readFileSync(path.join(root,source),"utf8");assert.equal(hash(original),"e143f87b9a58ac2c335b780b8cea872aebcc7333a391bc86c9eaaae8b2c0b5fb");
const boundary="const prerequisites = verifyPrerequisites();";assert.equal(original.split(boundary).length,2);
const rootFrom='const root = path.resolve(__dirname, "../../..");',rootTo='const root = process.cwd();';
assert.equal(original.split(rootFrom).length,2);
const prefix=original.slice(0,original.indexOf(boundary)).replace(rootFrom,rootTo)+"\nmodule.exports={replayFullProducer,auditFullSource,verifyFullInputs};\n";
const parent=new Module(path.join(output,"full-controller.cjs"),module);parent.filename=path.join(output,"full-controller.cjs");parent.paths=Module._nodeModulePaths(output);
const previous=process.argv;process.argv=[process.execPath,parent.filename,"full",runtime];
try{parent._compile(prefix,parent.filename);}finally{process.argv=previous;}
parent.exports.verifyFullInputs();
const code=parent.exports.replayFullProducer(runtime);
fs.writeFileSync(path.join(output,`prefix-${runtime}.json`),JSON.stringify({source,sourceSha256:hash(original),prefixSha256:hash(prefix),boundary,rootLocationChange:{from:rootFrom,to:rootTo},originalBusinessAndBudgetsUnchanged:true,sourceAudit: "原auditFullSource",formalBenchmark:false},null,2)+"\n");
const instance=new Module(path.join(output,`execute-${runtime}.cjs`),parent);instance.filename=path.join(output,`execute-${runtime}.cjs`);instance.paths=Module._nodeModulePaths(output);
process.argv=[process.execPath,instance.filename,runtime];
try{instance._compile(code,instance.filename);}finally{process.argv=previous;}
