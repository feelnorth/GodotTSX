"use strict";
// 检查零 Object 参数后处理早分支；真实 Node/Host 语义由现有 speed binding-plan
// 与 arena 回归覆盖，不在此入口计时。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),source=require("./helpers/v8-owned-value-completion-source.cjs").historicalBytes(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp")).toString("utf8");
function body(mark){const start=source.indexOf(mark),open=source.indexOf("{",start);assert.ok(start>=0&&open>start,mark);let depth=0,quote="",comment="";for(let i=open;i<source.length;++i){const c=source[i],n=source[i+1];if(comment==="line"){if(c==="\n")comment="";continue;}if(comment==="block"){if(c==="*"&&n==="/"){comment="";++i;}continue;}if(quote){if(c==="\\")++i;else if(c===quote)quote="";continue;}if(c==="/"&&n==="/"){comment="line";++i;continue;}if(c==="/"&&n==="*"){comment="block";++i;continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==="{")++depth;else if(c==="}"&&--depth===0)return source.slice(open,i+1);}assert.fail(mark+" body");}
const refresh=body("bool refresh_v8_typed_node_tokens_after_native_call(");
function verify(value){
 assert.match(value,/#if JSBRADGE_NATIVE_CALL_SPEED[\s\S]*?if \(argument_count == 0\)/);
 const zeroStart=value.indexOf("if (argument_count == 0)"),zeroEnd=value.indexOf("#endif",zeroStart),zero=value.slice(zeroStart,zeroEnd);
 assert.ok(zeroStart>=0&&zeroEnd>zeroStart);
 assert.match(zero,/resolve_record_pointer_after_callback_validation/);
 assert.match(zero,/note_node_token_validation_after_callback/);
 assert.doesNotMatch(zero,/refresh_js_owned_node_state_after_validated_call|refresh_js_owned_node_state\(receiver_token\)/);
 assert.match(zero,/receiver_token\.arena == nullptr/);
 assert.ok(value.indexOf("if (argument_count == 0)")<value.indexOf("V8TypedObjectArena *visited_arenas"));
 assert.match(value,/V8TypedObjectArena \*visited_arenas\[JSBRADGE_TYPED_MAX_ARGS \+ 1\]/);
}
verify(refresh);
const mutations=[
 ["if (argument_count == 0)","if (false)"],
 ["resolve_record_pointer_after_callback_validation","resolve_record_pointer_after_invalid_call"],
 ["receiver_token.arena == nullptr","false"],
 ["V8TypedObjectArena *visited_arenas","V8TypedObjectArena *removed_visited_arenas"],
];
for(const [from,to] of mutations){const changed=refresh.replace(from,to);assert.notEqual(changed,refresh);assert.throws(()=>verify(changed));}
console.log("V8 speed zero-Object post-call fast-path source contract passed; 4/4 mutations rejected (non-timing).");
