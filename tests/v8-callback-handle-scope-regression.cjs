"use strict";
// 只核对callback作用域责任；不弱化对象／错误／GC合同，不采集性能。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {profile}=require("./helpers/v8-native-callback-data-source.cjs");
const {historicalScopeBody}=require("./helpers/v8-scalar-single-admission-source.cjs");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,".."),file="native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp";
const read=p=>require("./helpers/v8-callback-scope-completion-source.cjs").restore(fs.readFileSync(path.join(root,p),"utf8"),path.basename(p)).replace(/\r/g,"");
const baseline=JSON.parse(read("tests/fixtures/v8-callback-handle-scope-baseline.json")),hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const begin="// Registered FunctionCallback scope adapter (BEGIN).",end="// Registered FunctionCallback scope adapter (END).";
const expected=String.raw`#if defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED
class V8FunctionCallbackHandleScope final {
 public:
  explicit V8FunctionCallbackHandleScope(
      const v8::FunctionCallbackInfo<v8::Value> &args) { (void)args; }
  V8FunctionCallbackHandleScope(const V8FunctionCallbackHandleScope &) = delete;
  V8FunctionCallbackHandleScope &operator=(const V8FunctionCallbackHandleScope &) = delete;
};
#else
class V8FunctionCallbackHandleScope final : private v8::HandleScope {
 public:
  explicit V8FunctionCallbackHandleScope(
      const v8::FunctionCallbackInfo<v8::Value> &args)
      : v8::HandleScope(args.GetIsolate()) {}
  V8FunctionCallbackHandleScope(const V8FunctionCallbackHandleScope &) = delete;
  V8FunctionCallbackHandleScope &operator=(const V8FunctionCallbackHandleScope &) = delete;
};
#endif`;
function scopeDefinition(source){const a=source.indexOf(begin),b=source.indexOf(end,a+begin.length);assert.ok(a>=0&&b>a,"single private scope adapter");assert.equal(source.split(begin).length,2);assert.equal(source.split(end).length,2);return source.slice(a+begin.length,b).trim();}
function body(source,name){
  let start=-1,at;do{start=source.indexOf(name+"(",start+1);assert.ok(start>=0,name);at=source.indexOf("{",start);}while(source.indexOf(";",start)>=0&&source.indexOf(";",start)<at);
  let depth=0,quote="",comment="";
  for(let i=at;i<source.length;++i){const c=source[i],n=source[i+1];
    if(comment==="line"){if(c==="\n")comment="";continue;}if(comment==="block"){if(c==="*"&&n==="/"){comment="";++i;}continue;}
    if(quote){if(c==="\\")++i;else if(c===quote)quote="";continue;}if(c==="/"&&n==="/"){comment="line";++i;continue;}if(c==="/"&&n==="*"){comment="block";++i;continue;}
    if(c==='"'||c==="'"){quote=c;continue;}if(c==="{")++depth;else if(c==="}"&&--depth===0)return source.slice(at,i+1);
  }assert.fail(name+" body");
}
function verify(source){
  source=require("./helpers/v8-callback-scope-completion-source.cjs").restore(source,"v8_typed_bindings.cpp");
  source=require("./helpers/v8-journal-strategy-source.cjs").restore(source);
  // 先锁住18.53完整事务差分，再还原原free正文；原scope义务／变异不删。
  const once=require("./v8-raw-destroy-once-regression.cjs");
  const read=p=>fs.readFileSync(path.join(root,p),"utf8");
  once.verify(source,read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"));
  source=once.restoreBindings(source);
  assert.equal(scopeDefinition(source),expected,"fixed Windows speed empty / other configurations original scope");
  const without=source.slice(0,source.indexOf(begin))+source.slice(source.indexOf(end)+end.length);
  assert.equal((without.match(/\bV8FunctionCallbackHandleScope\b/gu)||[]).length,22,"only the reviewed private FunctionCallbackInfo closure");
  assert.equal(baseline.callbacks.length,22);
  for(const row of baseline.callbacks)for(const speed of[false,true]){
    const expectedHash=speed?row.speedBodySha256:row.compactBodySha256;if(expectedHash===null)continue;
    const f=body(profile(source,speed).source,speed?row.name:row.compactName);
    assert.equal((f.match(/V8FunctionCallbackHandleScope handle_scope\(args\);/gu)||[]).length,1,row.name);
    const reviewed=speed?historicalScopeBody(row.name,f):f;
    const restored=reviewed.replace("V8FunctionCallbackHandleScope handle_scope(args);",`v8::HandleScope handle_scope(${row.scopeExpression});`);
    assert.equal(hash(restored),expectedHash,row.name+" preserves every non-scope byte in "+(speed?"speed":"compact"));
  }
  // 18.52 adds two explicit scopes only inside the independently frozen
  // non-timing cache probe. Restore that complete delta for the original list.
  const scopeSource=require("./v8-native-name-input-regression.cjs").restoreBindings(source);
  const scopes=scopeSource.split("\n").filter(l=>/v8::HandleScope \w+\(/u.test(l)).map(l=>l.trim());
  assert.deepEqual(scopes,baseline.remainingExplicitScopes,"public bridge, PropertyCallback, Callable and cold/probe scopes retained");
  // 保守文本门：注释中的新增同名引用也要求人工重证；不冒充C++ AST或alias证明。
  assert.equal(Object.keys(baseline.nativeReferenceCounts).length,22);
  for(const[name,count]of Object.entries(baseline.nativeReferenceCounts))assert.equal((source.match(new RegExp("\\b"+name+"\\b","gu"))||[]).length,count,name+" native reference closure changed");
  const speed=profile(source,true).source;
  for(const row of baseline.referenceOwners)assert.equal(hash(body(speed,row.name)),row.speedBodySha256,row.name+" registration/forwarding body changed; re-audit callback ownership");
}
function verifyReferenceFiles(files){assert.deepEqual(files.map(p=>p.replaceAll("\\","/")).sort(),[file],"private callback references outside the reviewed TU require re-audit");}
module.exports={body,scopeDefinition,expected,verify,baseline};
const source=read(file);verify(source);
const mutations=[
 ["defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED","GODOTTSX_NATIVE_CALL_SPEED"],
 ["&args) { (void)args; }","&args) { v8::HandleScope extra(args.GetIsolate()); }"],
 ["&args) { (void)args; }","&args) { (void)args.GetIsolate(); }"],
 ["final : private v8::HandleScope","final"],
 ["V8FunctionCallbackHandleScope handle_scope(args);","V8FunctionCallbackHandleScope handle_scope(args.GetIsolate());"],
 ["V8FunctionCallbackHandleScope handle_scope(args);","v8::HandleScope handle_scope(isolate);"],
 ["  v8::HandleScope handle_scope(args.GetIsolate());","  V8FunctionCallbackHandleScope handle_scope(args);"],
 ["  v8::HandleScope handle_scope(probe_isolate);", "  V8FunctionCallbackHandleScope handle_scope(args);"],
 ["Typed Godot object has already been disposed.","changed disposal error"],
 ["args.GetReturnValue().Set(v8::Undefined(isolate));","args.GetReturnValue().Set(v8::Null(isolate));"]
];
for(const[from,to]of mutations){const changed=source.replace(from,to);assert.notEqual(changed,source,from);assert.throws(()=>verify(changed),{code:"ERR_ASSERTION"},from);}
const wrapper=body(source,"v8_direct_typed_property_get_accessor");
for(const changed of [source+"\nvoid unreviewed_cpp_entry(const v8::FunctionCallbackInfo<v8::Value>& args) { v8_free_direct_typed_godot_object(args); }\n",source.replace(wrapper,wrapper.replace("{","{ for (;;) {}"))])assert.throws(()=>verify(changed),{code:"ERR_ASSERTION"});
const references=execFileSync("rg",["--files-with-matches","--word-regexp","--fixed-strings",...Object.keys(baseline.nativeReferenceCounts).flatMap(n=>["-e",n]),"native","-g","*.cpp","-g","*.h","-g","*.inc"],{cwd:root,encoding:"utf8",windowsHide:true,maxBuffer:1048576}).trim().split(/\r?\n/u);
verifyReferenceFiles(references);assert.throws(()=>verifyReferenceFiles([...references,"native/unreviewed.cpp"]),{code:"ERR_ASSERTION"});
console.log("V8 callback句柄作用域门通过：22私有入口／19 compact函数非scope原文、43个其它scope、75处引用及15个注册／转发函数保留，13项破坏变异拒绝（非计时）。");
if(require.main===module&&process.argv.includes("--compile"))require("./helpers/v8-callback-handle-scope-fixture.cjs")();
