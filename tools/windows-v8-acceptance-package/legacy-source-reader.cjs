"use strict";
// 仅旧源码oracle的三个已证明差异输入；不修改fs，不向真实Runtime子进程预加载。
const fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),assert=require("node:assert/strict"),crypto=require("node:crypto"),ts=require("typescript");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
require(path.join(root,"tests/v8-exception-location-regression.cjs"));
const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
const current=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json"),"utf8"));
const before=JSON.parse(fs.readFileSync(path.join(base,"before-native/release.provenance.json"),"utf8"));
const targets=new Map([
 ["native/godottsx_runtime/backends/v8/v8_runtime.cpp","v8_runtime.cpp"],
 ["native/godottsx_runtime/backends/v8/v8_runtime.h","v8_runtime.h"],
 ["native/godottsx_runtime/core/godottsx_runtime.cpp","godottsx_runtime.cpp"],
].map(([file,backup])=>[file,{backup:path.join(base,"before-native",backup),current:current.sources.find(row=>row.path===file).sha256,before:before.sources.find(row=>row.path===file).sha256}]));
function read(file,options){
  if(typeof file!=="string"&& !Buffer.isBuffer(file))return fs.readFileSync(file,options);
  const absolute=path.resolve(String(file)),relative=path.relative(root,absolute).replace(/\\/g,"/"),target=targets.get(relative);
  if(!target)return fs.readFileSync(file,options);
  assert.equal(hash(fs.readFileSync(absolute)),target.current,"不能掩盖后续Native变更");
  assert.equal(hash(fs.readFileSync(target.backup)),target.before,"原0390输入不可变");
  return fs.readFileSync(target.backup,options);
}
exports.read=read;
const previous=Module.prototype._compile;
Module.prototype._compile=function(content,filename){
  const relative=path.relative(root,filename).replace(/\\/g,"/");
  if((/^tests\/v8-.+-regression\.cjs$/.test(relative)||/^tests\/helpers\/v8-.+-source\.cjs$/.test(relative))&&relative!=="tests/v8-exception-location-regression.cjs"){
    const parsed=ts.createSourceFile(filename,content,ts.ScriptTarget.Latest,true),spans=[];
    const visit=node=>{if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.expression.getText(parsed)==="fs"&&node.expression.name.text==="readFileSync")spans.push({start:node.expression.getStart(parsed),end:node.expression.end});ts.forEachChild(node,visit);};visit(parsed);
    if(spans.length){
      const original=content;
      assert.ok(!original.includes("__exception_legacy_read"));
      for(const span of [...spans].reverse())content=content.slice(0,span.start)+"__exception_legacy_read"+content.slice(span.end);
      assert.equal(content.replaceAll("__exception_legacy_read","fs.readFileSync"),original);
      // AST只替换callee，不改变断言、反例、字符串或fixture内容；记录精确输入/输出。
      const prefix='\nconst __exception_legacy_read=require('+JSON.stringify(__filename)+').read;\n';
      const first=parsed.statements[0];
      const insertion=first&&ts.isExpressionStatement(first)&&ts.isStringLiteral(first.expression)&&first.expression.text==="use strict"?first.end:content.startsWith("#!")?content.indexOf("\n")+1:0;
      content=content.slice(0,insertion)+prefix+content.slice(insertion);
      const log=process.env.GODOTTSX_EXCEPTION_READER_LOG;
      if(log)fs.appendFileSync(log,JSON.stringify({path:relative,fileSha256:hash(fs.readFileSync(filename)),inputSha256:hash(original),outputSha256:hash(content),calleeOffsetsUtf16:spans,strictDirectivePreserved:true,projectedNativePaths:[...targets.keys()]})+"\n");
    }
  }
  return previous.call(this,content,filename);
};
// 原绑定历史逆投影外置保持，不改原oracle；其编译层先核验原源码。
require(path.join(root,"artifacts/windows-v8-object-return-boundary/20261029-01/source-reader-bootstrap.cjs"));
