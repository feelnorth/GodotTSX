"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const baseline=path.join(root,"artifacts/windows-v8-acceptance-package/20261030-01/before-native");
const cppPath="native/godottsx_runtime/backends/v8/v8_runtime.cpp",headerPath="native/godottsx_runtime/backends/v8/v8_runtime.h",corePath="native/godottsx_runtime/core/godottsx_runtime.cpp";
const text=file=>fs.readFileSync(file,"utf8").replace(/\r/g,"");
const sha=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function verify(cpp=text(path.join(root,cppPath)),header=text(path.join(root,headerPath))) {
  assert.match(cpp,/SetCaptureStackTraceForUncaughtExceptions\(\s*true, 16, v8::StackTrace::kDetailed\)/);
  const begin=cpp.indexOf("#if defined(GODOTTSX_WITH_V8)\nDictionary V8Runtime::make_exception_error(");
  const end=cpp.indexOf("String V8Runtime::dictionary_to_json",begin);
  assert.ok(begin>0&&end>begin);
  const helper=cpp.slice(begin,end);
  assert.match(helper,/v8::Exception::GetStackTrace\(exception\)/);
  assert.match(helper,/std::min\(trace->GetFrameCount\(\), 16\)/);
  assert.match(helper,/frames\.push_back\(apply_source_map\(location\)\)/);
  assert.equal((helper.match(/frames\.push_back\(apply_source_map\(location\)\)/g)||[]).length,2);
  assert.doesNotMatch(helper,/caught\.StackTrace\(|->Get\([^\n]*stack|prepareStackTrace\s*\(/);
  cpp=cpp.slice(0,begin)+cpp.slice(end);
  cpp=cpp.replace("#include <algorithm>\n","");
  cpp=cpp.replace("      // 仅本isolate保留有界原始异常栈；错误结果无需执行用户stack getter。\n      static_cast<v8::Isolate *>(isolate)->SetCaptureStackTraceForUncaughtExceptions(\n          true, 16, v8::StackTrace::kDetailed);\n","");
  for(const [code,name] of [["v8_script_compile_failed","filename"],["v8_exception","filename"],["v8_exception","function_name"]])
    cpp=cpp.replace(`make_exception_error("${code}", try_catch, ${name})`,`make_error("${code}", v8_string_to_godot(v8_isolate, try_catch.Exception()), ${name})`);
  cpp=cpp.replace('make_exception_error("v8_script_compile_failed", try_catch, filename)', 'make_error("v8_script_compile_failed",\n        v8_string_to_godot(v8_isolate, try_catch.Exception()), filename)');
  cpp=cpp.replace('last_error = try_catch.HasCaught()\n        ? make_exception_error("v8_exception", try_catch, filename)\n        : make_error("v8_exception", String("V8 module source data property could not be created."), filename);',
    'last_error = make_error("v8_exception",\n        try_catch.HasCaught()\n            ? v8_string_to_godot(v8_isolate, try_catch.Exception())\n            : String("V8 module source data property could not be created."), filename);');
  assert.equal(cpp,text(path.join(baseline,"v8_runtime.cpp")),"除有界捕获与五个原失败分支外，完整Runtime TU必须保持");
  header=header.replace("#if defined(GODOTTSX_WITH_V8)\nnamespace v8 { class TryCatch; }\n#endif\n\n","");
  header=header.replace("#if defined(GODOTTSX_WITH_V8)\n  Dictionary make_exception_error(const String &code, const v8::TryCatch &caught, const String &filename) const;\n#endif\n","");
  assert.equal(header,text(path.join(baseline,"v8_runtime.h")),"不增加数据成员或改变既有接口");
}
verify();
const core=text(path.join(root,corePath));
const coreBefore='    diagnostic["sourcePath"] = String(payload.get("sourcePath", ""));';
const coreAfter='    const String exception_source_path = String(js_result.get("sourcePath", ""));\n    diagnostic["sourcePath"] = exception_source_path.is_empty()\n        ? String(payload.get("sourcePath", "")) : exception_source_path;';
assert.equal(core.split(coreAfter).length,2);
assert.equal(core.replace(coreAfter,coreBefore),text(path.join(baseline,"godottsx_runtime.cpp")),"完整上层Runtime只改既有异常导航分支");
const current=text(path.join(root,cppPath));
assert.throws(()=>verify(current.replace("true, 16, v8::StackTrace::kDetailed","true, 1024, v8::StackTrace::kDetailed")));
assert.throws(()=>verify(current.replace("v8::Exception::GetStackTrace(exception)","caught.StackTrace(v8_isolate->GetCurrentContext()).ToLocalChecked()")));
assert.throws(()=>verify(current.replace('frames.push_back(apply_source_map(location));','frames.push_back(location);')));
assert.throws(()=>verify(current.replace('function_called = raw_function.As<v8::Function>()->Call(','function_called = false && raw_function.As<v8::Function>()->Call(')));
const previous=JSON.parse(fs.readFileSync(path.join(baseline,"release.provenance.json"),"utf8"));
let unchanged=0;
for(const item of previous.sources)if(![cppPath,headerPath,corePath].includes(item.path)){assert.equal(sha(path.join(root,item.path)),item.sha256,item.path);unchanged++;}
assert.equal(unchanged,106);
console.log(JSON.stringify({passed:true,otherNativeSourcesUnchanged:unchanged,negativeControls:4,hotFunctionBodiesUnchanged:true,performanceProved:false}));
