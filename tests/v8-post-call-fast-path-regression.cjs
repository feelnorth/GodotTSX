"use strict";
// 检查零 Object 参数后处理早分支；真实 Node/Host 语义由现有 speed binding-plan
// 与 arena 回归覆盖，不在此入口计时。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),source=fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8").replace(/\r/g, "");
function body(mark){const start=source.indexOf(mark),open=source.indexOf("{",start);assert.ok(start>=0&&open>start,mark);let depth=0,quote="",comment="";for(let i=open;i<source.length;++i){const c=source[i],n=source[i+1];if(comment==="line"){if(c==="\n")comment="";continue;}if(comment==="block"){if(c==="*"&&n==="/"){comment="";++i;}continue;}if(quote){if(c==="\\")++i;else if(c===quote)quote="";continue;}if(c==="/"&&n==="/"){comment="line";++i;continue;}if(c==="/"&&n==="*"){comment="block";++i;continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==="{")++depth;else if(c==="}"&&--depth===0)return source.slice(open,i+1);}assert.fail(mark+" body");}
const refresh=body("bool refresh_v8_typed_node_tokens_after_native_call(");
const multiMarker = "bool complete_v8_multiple_object_tokens_after_native_call(";
const multiple = body(multiMarker);
function verify(value, multi) {
  const zeroStart = value.indexOf("if (argument_count == 0)");
  const multiCall = value.indexOf("return complete_v8_multiple_object_tokens_after_native_call(");
  assert.ok(zeroStart >= 0 && multiCall > zeroStart);
  const zero = value.slice(zeroStart, value.indexOf("const V8ObjectCompletionContext state", zeroStart));
  assert.match(zero, /resolve_record_pointer_after_callback_validation/);
  assert.match(zero, /note_node_token_validation_after_callback/);
  assert.match(zero, /receiver_token\.arena == nullptr/);
  assert.doesNotMatch(zero, /refresh_js_owned_node_state/);
  assert.doesNotMatch(value, /visited_arenas/);
  assert.match(multi, /V8TypedObjectArena \*visited_arenas\[GODOTTSX_TYPED_MAX_ARGS \+ 1\]/);
}
verify(refresh, multiple);
for (const term of ["if (argument_count == 0)", "resolve_record_pointer_after_callback_validation", "receiver_token.arena == nullptr"]) {
  assert.ok(refresh.includes(term));
  const at = refresh.indexOf(term, refresh.indexOf("if (argument_count == 0)"));
  assert.ok(at >= 0);
  assert.throws(() => verify(refresh.slice(0, at) + "removed" + refresh.slice(at + term.length), multiple));
}
assert.throws(() => verify(refresh, multiple.replace("V8TypedObjectArena *visited_arenas", "removed")));
console.log("V8 speed zero-Object post-call fast-path passed with four negative controls.");
