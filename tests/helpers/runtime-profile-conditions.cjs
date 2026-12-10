"use strict";
// 只接受本项目已审计的条件。未知条件即拒绝，不用eval或默认当false。
const assert=require("node:assert/strict");
function evaluateRuntimeProfileCondition(line,{v8=false,speed=false,direct=false,probes=false,publicTarget=false,publicExtension=false}={}){
 switch(line.trim()){
  case "#if defined(GODOTTSX_WITH_V8)": return v8;
  case "#if !defined(GODOTTSX_WITH_V8)": return !v8;
  case "#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED": return v8&&speed;
  case "#if GODOTTSX_PUBLIC_GDEXTENSION": return publicExtension;
  case "#if GODOTTSX_V8_PUBLIC_TARGET": return publicTarget;
  case "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED": return publicTarget && speed;
  case "#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED": return publicExtension && speed;
  case "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED": return publicTarget && publicExtension && speed;
  case "#if GODOTTSX_NATIVE_CALL_SPEED": return speed;
  case "#if !GODOTTSX_NATIVE_CALL_SPEED": return !speed;
  case "#if GODOTTSX_DIRECT_GDEXTENSION_CALL": return direct;
  case "#if !GODOTTSX_DIRECT_GDEXTENSION_CALL": return !direct;
  case "#if GODOTTSX_ENABLE_TEST_PROBES": return probes;
  default: assert.fail("出现静态门未认识的预处理条件："+line);
 }
}
function selectRuntimeProfileSource(source,profile){
 const stack=[],out=[];let enabled=true;
 for(const line of source.replace(/\r/g,"").split("\n")){
  const directive=line.trim();
  if(directive.startsWith("#if")){const condition=evaluateRuntimeProfileCondition(directive,profile);stack.push({previous:enabled,condition,hasElse:false});enabled=enabled&&condition;continue;}
  if(directive==="#else"){assert.ok(stack.length,"#else缺少起点");const f=stack.at(-1);assert.equal(f.hasElse,false,"重复#else");f.hasElse=true;enabled=f.previous&&!f.condition;continue;}
  if(directive==="#endif"){assert.ok(stack.length,"#endif缺少起点");enabled=stack.pop().previous;continue;}
  assert.doesNotMatch(directive,/^#elif\b/u,"未审计的#elif必须拒绝");
  if(enabled)out.push(line);
 }
 assert.equal(stack.length,0,"预处理块未闭合");return out.join("\n");
}
module.exports={evaluateRuntimeProfileCondition,selectRuntimeProfileSource};
