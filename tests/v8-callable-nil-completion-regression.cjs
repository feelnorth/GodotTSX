"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const helper=require("./helpers/v8-callable-nil-completion-source.cjs");
function run(){const s=fs.readFileSync(path.resolve(__dirname,"../native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),"utf8").replace(/\r/g,"");helper.verify(s);
 const mutations=[
  [helper.entry,"    r_return_value = Variant();"],
  ["if (r_return_value.get_type() != Variant::NIL)","if (r_return_value.get_type() == Variant::NIL)"],
  ["      r_return_value = Variant();","      // lost initial non-NIL reset"],
  ["if (return_value.get_type() != Variant::NIL)","if (false)"],
  ["return_value = nil_result;","return_value = std::move(nil_result);"],
  ["result->IsNullOrUndefined()","result->IsNull()"],
  ["if (succeeded && !discard_return_value)","if (!discard_return_value)"],
  ["if (succeeded && !discard_return_value)","if (succeeded)"],
  ["          return true;\n        }\n#endif\n        Variant converted_result;","          return false;\n        }\n#endif\n        Variant converted_result;"],
  ["return_value = converted_result;","return_value = std::move(converted_result);"],
  ["std::this_thread::get_id() != callable_state->owner_thread","false"],
  ["v8::TryCatch try_catch(isolate);\n      v8::Local<v8::Value> result;","v8::Local<v8::Value> result;"]
 ];for(const[a,b]of mutations){assert.ok(s.includes(a),a);assert.throws(()=>helper.verify(s.replace(a,b)),{code:"ERR_ASSERTION"},a);}
 console.log("Callable NIL返回事务源码回归通过：两完整旧函数／完整TU／compact原算法，12项破坏变异拒绝。");return {negativeCases:mutations.length};}
module.exports={run};if(require.main===module){run();if(process.argv.includes("--compile"))require("./helpers/v8-callable-nil-completion-fixture.cjs")();}
