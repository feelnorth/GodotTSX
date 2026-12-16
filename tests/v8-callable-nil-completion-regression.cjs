"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
function take(s,name){const token=name==="call"?"  void call(\n":name==="ScopedExternalCallableEntry"?"  struct ScopedExternalCallableEntry {":name==="call_in_fallback_context"?"  _NO_INLINE_ void call_in_fallback_context(\n":name==="convert_small_callable_arg"?"  static _FORCE_INLINE_ v8::Local<v8::Value> convert_small_callable_arg(\n":"  static bool invoke_function(\n";const a=s.indexOf(token,s.indexOf("class V8JsFunctionCallable"));assert.ok(a>=0,name);const b=s.indexOf("{",a);let depth=0;for(let n=b;n<s.length;n++){if(s[n]==="{")depth++;if(s[n]==="}"&&--depth===0)return s.slice(a,n+1)+(name==="ScopedExternalCallableEntry"?";":"");}assert.fail(name);}
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
const { ordered } = require("./helpers/current-v8-files.cjs");
function verify(source) {
  const speed = profile(source, true).source, compact = profile(source, false).source;
  const call = take(speed, "call"), invoke = take(speed, "invoke_function");
  ordered(call, ["if (r_return_value.get_type() != Variant::NIL)", "r_return_value = Variant();", "state.get()", "if (!on_owner_thread ||", "!callable_state->callable_valid.load", "isolate == nullptr || registry == nullptr", "invoke_function("]);
  ordered(invoke, ["if (succeeded && !discard_return_value)", "result->IsNullOrUndefined()", "if (return_value.get_type() != Variant::NIL)", "return_value = nil_result;", "return true;", "Variant converted_result;", "return_value = converted_result;", "v8::TryCatch try_catch(isolate);","v8::Local<v8::Value> result;"]);
  assert.match(invoke, /if \(argument_count == 0\) \{\s*v8::TryCatch try_catch\(isolate\);\s*v8::Local<v8::Value> result;/u);
  ordered(take(compact, "call"), ["r_return_value = Variant();", "state.get()"]);
  assert.doesNotMatch(take(compact,"invoke_function"), /IsNullOrUndefined/);
}
function run(){const s=fs.readFileSync(path.resolve(__dirname,"../native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),"utf8").replace(/\r/g,"");verify(s);
 const mutations=[
  ["if (r_return_value.get_type() != Variant::NIL)","    r_return_value = Variant();"],
  ["if (r_return_value.get_type() != Variant::NIL)","if (r_return_value.get_type() == Variant::NIL)"],
  ["      r_return_value = Variant();","      // lost initial non-NIL reset"],
  ["if (return_value.get_type() != Variant::NIL)","if (false)"],
  ["return_value = nil_result;","return_value = std::move(nil_result);"],
  ["result->IsNullOrUndefined()","result->IsNull()"],
  ["if (succeeded && !discard_return_value)","if (!discard_return_value)"],
  ["if (succeeded && !discard_return_value)","if (succeeded)"],
  ["          return true;\n        }\n#endif\n        Variant converted_result;","          return false;\n        }\n#endif\n        Variant converted_result;"],
  ["return_value = converted_result;","return_value = std::move(converted_result);"],
  ["if (!on_owner_thread ||","false"],
  ["v8::TryCatch try_catch(isolate);\n      v8::Local<v8::Value> result;","v8::Local<v8::Value> result;"]
 ];for(const[a,b]of mutations){assert.ok(s.includes(a),a);assert.throws(()=>verify(s.replaceAll(a,b)),{code:"ERR_ASSERTION"},a);}
 console.log("Callable NIL返回事务源码回归通过：当前 speed 和 compact 的转换、释放与线程准入，12项破坏变异拒绝。");return {negativeCases:mutations.length};}
module.exports={run,verify,take,profile};if(require.main===module){run();if(process.argv.includes("--compile"))require("./helpers/v8-callable-nil-completion-fixture.cjs")();}
