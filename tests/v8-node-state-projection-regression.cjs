"use strict";
// 检查 Host 状态查询后的 speed 投影早返回；不计时、不替代真实 GC/线程测试。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const source=fs.readFileSync(path.resolve(__dirname,"../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),"utf8");
function body(mark){const start=source.indexOf(mark),open=source.indexOf("{",start);assert.ok(start>=0&&open>start,mark);let d=0,q="",c="";for(let i=open;i<source.length;i++){const x=source[i],n=source[i+1];if(c==="l"){if(x==="\n")c="";continue;}if(c==="b"){if(x==="*"&&n==="/"){c="";++i;}continue;}if(q){if(x==="\\")++i;else if(x===q)q="";continue;}if(x==="/"&&n==="/"){c="l";++i;continue;}if(x==="/"&&n==="*"){c="b";++i;continue;}if(x==='"'||x==="'"){q=x;continue;}if(x==="{")++d;else if(x==="}"&&--d===0)return source.slice(open,i+1);}assert.fail(mark+" body");}
function verify(value){
 assert.match(value,/#if GODOTTSX_NATIVE_CALL_SPEED[\s\S]*?const bool attached/);
 assert.match(value,/state\.flags & GODOTTSX_OBJECT_BINDING_NODE_ATTACHED/);
 assert.match(value,/record->node_attached == attached/);
 const query=value.indexOf("engine_object_host->query_binding_state(");assert.ok(query>0);
 for (const [block, projection] of [[value.slice(0,query),"record->engine_object_host_binding_flags |= "],[value.slice(query),"record->engine_object_host_binding_flags = state.flags"]]) {
  const early=block.match(/if \(record->node_attached == attached &&\s*!record->native_destroyed.load\(std::memory_order_acquire\)\) \{\s*return true;\s*\}/);assert.ok(early);
  assert.ok(block.indexOf(projection)>early.index);assert.match(block.slice(block.indexOf(projection)),/set_js_owned_node_attached_on_owner_thread\(/);
 }
}
const query=body("bool V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context(");verify(query);
const mutationQuery=query.replace(/\r\n/g,"\n");
for(const [from,to] of [["const bool attached","const bool removed"],["record->node_attached == attached","false"],["record->node_attached == attached &&\n      !record->native_destroyed.load(std::memory_order_acquire)","record->node_attached == attached &&\n      false"],["record->engine_object_host_binding_flags = state.flags","removed_flags_write"],["if (record->node_attached == attached &&\n      !record->native_destroyed.load(std::memory_order_acquire)) {\n    return true;\n  }","if (record->node_attached == attached &&\n      !record->native_destroyed.load(std::memory_order_acquire)) {\n    return false;\n  }"]]){const changed=mutationQuery.replace(from,to);assert.notEqual(changed,mutationQuery);assert.throws(()=>verify(changed));}
console.log("V8 speed Node-state projection fusion source contract passed; 5/5 mutations rejected (non-timing).");
if(process.argv.includes("--compile"))require("./helpers/v8-node-state-projection-fixture.cjs")();
