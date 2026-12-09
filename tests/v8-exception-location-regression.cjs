"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../native/godottsx_runtime");
const read = name => fs.readFileSync(path.join(root, name), "utf8").replace(/\r/g, "");

function verify(cpp, header, core) {
  assert.match(header, /Dictionary make_exception_error\(const String &code, const v8::TryCatch &caught, const String &filename\) const;/);
  assert.match(cpp, /SetCaptureStackTraceForUncaughtExceptions\(\s*true, 16, v8::StackTrace::kDetailed\)/);
  const helper = cpp.match(/^Dictionary V8Runtime::make_exception_error\([^]*?^\}/mu)?.[0];
  assert.ok(helper);
  assert.match(helper, /v8::Exception::GetStackTrace\(exception\)/);
  assert.match(helper, /std::min\(trace->GetFrameCount\(\), 16\)/);
  assert.equal((helper.match(/frames\.push_back\(apply_source_map\(location\)\)/g) || []).length, 2);
  assert.doesNotMatch(helper, /caught\.StackTrace\(|->Get\([^\n]*stack|prepareStackTrace\s*\(/);
  assert.match(cpp, /function_called = invoke\(raw_function\.As<v8::Function>\(\), 1, &argument\);\s*\}\s*if \(!function_called\) \{\s*last_error = make_exception_error\("v8_exception", try_catch, function_name\)/);
  assert.match(cpp, /make_exception_error\("v8_script_compile_failed", try_catch, filename\)/);
  assert.match(core, /const String exception_source_path = String\(js_result\.get\(jsb_key_source_path\(\), ""\)\);\s*diagnostic\[jsb_key_source_path\(\)\] = exception_source_path\.is_empty\(\)\s*\? String\(payload\.get\(jsb_key_source_path\(\), ""\)\) : exception_source_path;/u);
}

const cpp = read("backends/v8/v8_runtime.cpp");
const header = read("backends/v8/v8_runtime.h");
const core = read("core/godottsx_runtime.cpp");
verify(cpp, header, core);
for (const [before, after] of [
  ["true, 16, v8::StackTrace::kDetailed", "true, 1024, v8::StackTrace::kDetailed"],
  ["v8::Exception::GetStackTrace(exception)", "caught.StackTrace(v8_isolate->GetCurrentContext()).ToLocalChecked()"],
  ["frames.push_back(apply_source_map(location));", "frames.push_back(location);"],
  ["function_called = invoke(raw_function", "function_called = false && invoke(raw_function"],
]) {
  const changed = cpp.replaceAll(before, after);
  assert.notEqual(changed, cpp);
  assert.throws(() => verify(changed, header, core), {code: "ERR_ASSERTION"});
}
console.log("V8 exception locations passed (bounded frames, source maps, dispatch failure and four negative controls).");
