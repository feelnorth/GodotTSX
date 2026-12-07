"use strict";
// Child-only bootstrap may install this one-filename Module reader. Never hook fs.
const fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const fixturePath=path.join(__dirname,"v8-zero-argument-completion-fixture.cjs");
const fixtureSha256="c1f4aedd9eb3116a94b7fbd50176f25bdafb904e073f53c580f37c0c90c8ab2d";
const sha=value=>crypto.createHash("sha256").update(value).digest("hex");
const before='const binding=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),arena=';
const after='const binding=require("./v8-closed-value-inputs-source.cjs").restore(read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),"v8_typed_bindings.cpp"),arena=';
function original(){const bytes=fs.readFileSync(fixturePath);assert.equal(sha(bytes),fixtureSha256,"旧zero fixture原件/oracle冻结");return bytes.toString("utf8");}
function adapt(content){
 original();assert.equal(typeof content,"string");assert.equal(content.split(before).length,2,"只适配唯一binding读取句");assert.equal(content.includes(after),false,"不重复适配");
 const projected=content.replace(before,after);assert.equal(projected.replace(after,before),content,"读取句之外逐字不变");return projected;
}
function inspectExport(){
 const source=original(),projected=adapt(source),probePath=path.join(__dirname,"v8-zero-argument-completion-fixture.read-boundary-probe.cjs");
 const m=new Module(probePath,module);m.filename=probePath;m.paths=module.paths;m._compile(projected,probePath);
 assert.equal(typeof m.exports,"function");
 return{fixturePath,fixtureSha256,originalBytes:Buffer.byteLength(source),projectedSha256:sha(projected),inverseSha256:sha(projected.replace(after,before)),exportType:typeof m.exports,onlyBindingReadChanged:true,cppInvoked:false};
}
let installed=null;
function install(){
 original();if(installed&&Module.prototype._compile===installed.compile)return{fixturePath,fixtureSha256,get reads(){return installed.reads;},restore(){}};
 const previous=Module.prototype._compile;let reads=0;
 function compile(content,filename){if(path.resolve(filename)===fixturePath){content=adapt(content);++reads;}return previous.call(this,content,filename);}
 Module.prototype._compile=compile;
 installed={compile,get reads(){return reads;}};
 return{fixturePath,fixtureSha256,get reads(){return reads;},restore(){assert.equal(Module.prototype._compile,compile,"只恢复本次局部module过滤器");Module.prototype._compile=previous;installed=null;}};
}
module.exports={fixturePath,fixtureSha256,before,after,adapt,inspectExport,install};
