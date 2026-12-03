"use strict";
// 只检查真实准备产物；不启动Host或产生计时样本。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),base=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01");
const hash=text=>crypto.createHash("sha256").update(text).digest("hex");
const old=path.join(base,"startup-diagnostic-proposal"),fixed=path.join(base,"startup-diagnostic-proposal-v2");
const loader=fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/weaver/jsb_script.cpp"),"utf8");
const converter=fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/internal/jsb_path_util.cpp"),"utf8");
const host=fs.readFileSync(path.join(root,".generated-checks/windows-v8-canonical-commercial/common-host-shared-v8.provenance.json"),"utf8");
assert.ok(host.includes('"use_typescript=no"'));
assert.match(loader,/#if JSB_USE_TYPESCRIPT[\s\S]*?#else\s*const String path = jsb::internal::PathUtil::convert_javascript_path\(p_path\);/);
assert.ok(converter.includes("p_source_path.substr(root_path.length() + 1, p_source_path.length() - root_path.length() - extension_length)"));
const cache="res://.godot/GodotJS/";
function inspect(directory,override=new Map()){
  const project=path.join(directory,"project"),driver=fs.readFileSync(path.join(project,"driver.gd"),"utf8");
  const resource=driver.match(/load\("([^"\n]+)"\)/)[1];assert.ok(resource.startsWith(cache)&&resource.endsWith(".js"));
  // 与锁定PathUtil的JS分支相同：移除out前缀，将js后缀换成ts。
  const source=resource.slice(cache.length,-2)+"ts",compiled=resource.slice("res://".length);
  const available=name=>override.has(name)?override.get(name)!==null:fs.existsSync(path.join(project,name));
  const read=name=>override.has(name)?override.get(name):fs.readFileSync(path.join(project,name),"utf8");
  assert.ok(available(source),"mapped source missing: "+source);assert.ok(available(compiled),"compiled script missing");
  assert.equal(read(source),read(compiled),"本探针的镜像源与缓存JS必须逐字相同");
  const code=read(compiled);assert.doesNotMatch(code,/Time\.get_ticks_usec|createSample\(|\bSCENARIOS\b/);
  const begin=code.indexOf("function captureWindowsProcessScheduling(applyPolicy) {"),end=code.indexOf("\nexports.default",begin);assert.ok(begin>0&&end>begin);
  const capture=code.slice(begin,end).trimEnd();
  const original=fs.readFileSync(path.join(base,"startup-diagnostic-proposal/project/.godot/GodotJS/startup_probe.js"),"utf8");
  const a=original.indexOf("function captureWindowsProcessScheduling(applyPolicy) {"),b=original.indexOf("\nexports.default",a);
  assert.equal(capture,original.slice(a,b).trimEnd(),"原资源采集函数必须保持");
  return {source,compiled,resource,captureSha256:hash(capture)};
}
assert.throws(()=>inspect(old),/mapped source missing: startup_probe\.ts/);
const result=inspect(fixed);
assert.throws(()=>inspect(fixed,new Map([[result.source,null]])),/mapped source missing/);
assert.throws(()=>inspect(fixed,new Map([[result.source,"corrupt source"]])),/逐字相同/);
assert.throws(()=>inspect(fixed,new Map([[result.compiled,null]])),/compiled script missing/);
const source=fs.readFileSync(path.join(fixed,"project",result.source),"utf8")+"\nTime.get_ticks_usec();\n";
assert.throws(()=>inspect(fixed,new Map([[result.source,source],[result.compiled,source]])));
const report={passed:true,oldFixtureRejected:true,correctedFixtureLayoutPassed:true,negativeControls:4,actualProducerUsed:true,hostExecuted:false,timingCollected:false,
  loaderSha256:hash(loader),converterSha256:hash(converter),result};
fs.writeFileSync(path.join(base,"startup-diagnostic-layout-check.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});
console.log(JSON.stringify(report));
