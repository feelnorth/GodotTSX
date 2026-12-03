"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),Module=require("node:module");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const source="artifacts/windows-v8-scene-chain-regression/20261027-01/check-full-evidence.cjs",original=fs.readFileSync(path.join(root,source),"utf8"),hash=text=>crypto.createHash("sha256").update(text).digest("hex");
assert.equal(hash(original),"86147f6407d5499de5f2b1f0527300fb546286cb6340d38b5ae5970e8c238adb");
const from='old="artifacts/windows-v8-unary-object-completion/20261027-01"',to='old="artifacts/windows-v8-object-return-boundary/20261029-01"';assert.equal(original.split(from).length,2);
const code=original.replace(from,to);assert.equal(code.replace(to,from),original);
fs.writeFileSync(path.join(base,"full-comparison-controller.json"),JSON.stringify({source,sourceSha256:hash(original),changes:[{from,to}],derivativeSha256:hash(code),assertionsChanged:false,baseline:"0390/6162",newFormalRuns:0},null,2)+"\n");
const instance=new Module(path.join(base,"original-full-comparison.cjs"),module);instance.filename=path.join(base,"original-full-comparison.cjs");instance.paths=Module._nodeModulePaths(base);instance._compile(code,instance.filename);
