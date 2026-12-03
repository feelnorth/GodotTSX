"use strict";
// 共享Kind路径及根政策的源码差分；实际V8／GC仍由原非计时套件证明。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),sha=s=>crypto.createHash("sha256").update(s).digest("hex"),normalized=s=>s.replace(/\r/g,"");
const baselineFile=fs.readFileSync(path.join(__dirname,"fixtures/v8-native-name-input-baseline.json"));
assert.equal(sha(baselineFile),"e5bcd590528818f8ac7385c84e3b537c4d2204a1458c9ad33aec2a2110ab5fd0");
const baseline=Object.fromEntries(JSON.parse(baselineFile).records.map(record=>[record.id,record]));
const nameBranch=` else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_STRING_NAME) {
    if (value->IsString()) {
      // Own the immutable name before any later getter can evict the LRU.
      // Non-primitive envelopes retain the original compatibility path.
      StringName name;
      if (!v8_value_to_string_name(isolate, value, name)) return false;
      storage.emplace(std::move(name));
      argument.direct = true;
    }
  }`;
function take(source,signature){const start=source.indexOf(signature);assert.ok(start>=0,signature);let i=source.indexOf("{",start)+1,n=1;for(;n&&i<source.length;i++){if(source[i]==="{")n++;if(source[i]==="}")n--;}assert.equal(n,0);return source.slice(start,i);}
function once(source,before,after){assert.equal(source.split(before).length,2,before);return source.replace(before,after);}
function restoreBindings(source){
 const body=take(source,baseline.snapshot.signature),restored=once(normalized(body),nameBranch,"");
 assert.equal(sha(restored),baseline.snapshot.normalizedSha256,"entire old snapshot retained except the reviewed shared Kind branch");
 source=once(source,body,baseline.snapshot.raw);
 const probe=take(source,baseline.probe.signature),p=normalized(probe);
 const start=p.indexOf("  // BEGIN native-name-input probe:"),end=p.indexOf("  // END native-name-input probe.\n")+"  // END native-name-input probe.\n".length;
 assert.ok(start>0&&end>start);
 const delta=p.slice(start,end);
 assert.equal(sha(delta),"35a33ed414a2d36e9bdfd3f6d5d1e375cb1bc2c3de587bad285d16c8e72aaa86");
 assert.equal(sha(p.slice(0,start)+p.slice(end)),baseline.probe.normalizedSha256,"all original actual cache tests retained");
 return once(source,probe,baseline.probe.raw);
}
function compact(source){const lines=[],stack=[];let enabled=true;for(const line of normalized(source).split("\n")){
 if(line==="#if JSBRADGE_NATIVE_CALL_SPEED"||line==="#if JSBRADGE_ENABLE_TEST_PROBES"){stack.push({enabled,condition:line.includes("TEST_PROBES")});enabled=enabled&&stack.at(-1).condition;}
 else if(line==="#else"){const top=stack.at(-1);assert.ok(top);enabled=top.enabled&&!top.condition;}
 else if(line==="#endif"){assert.ok(stack.length);enabled=stack.pop().enabled;}
 else if(enabled)lines.push(line);
 }assert.equal(stack.length,0);return lines.filter(line=>line.trim()).join("\n");}
function validateCache(arena,header){
 const body=take(arena,baseline.cache.signature);
 assert.equal(sha(normalized(body)),"cb59c9b5a504fc6318aa12d662bf1c3a056926d0f593351f1861418f6d114322");
 assert.equal(compact(body).replace(/\s+/g,""),normalized(baseline.cache.raw).split("\n").filter(line=>line.trim()&&!line.startsWith("#if JSBRADGE_ENABLE_TEST_PROBES")&&!line.startsWith("#endif")).join("\n").replace(/\s+/g,""),"compact retains complete original cache control flow, excluding whitespace");
 assert.match(header,/static constexpr int kStringNameCacheMaximumKeyLength = 256;/u);
 assert.match(header,/static constexpr size_t kStringNameCacheCapacity = 512;/u);
}
function run(){const bindings=fs.readFileSync(path.join(root,baseline.snapshot.file),"utf8"),arena=fs.readFileSync(path.join(root,baseline.cache.file),"utf8"),header=fs.readFileSync(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h"),"utf8");
 restoreBindings(bindings);validateCache(arena,header);let mutations=0;
 for(const [before,after]of [[nameBranch,nameBranch.replace("value->IsString()","value->IsObject()")],[nameBranch,nameBranch.replace("argument.direct = true;","argument.direct = false;")],[nameBranch,nameBranch.replace("if (!v8_value_to_string_name(isolate, value, name)) return false;","v8_value_to_string_name(isolate, value, name);")],[nameBranch,nameBranch.replace("storage.emplace(std::move(name));","storage.emplace(name);")]]){assert.throws(()=>restoreBindings(once(bindings,before,after)));mutations++;}
 for(const [before,after]of [["cached->StrictEquals(value)","true"],["if (!cacheable_length)","if (false)"],["kStringNameCacheMaximumKeyLength;","65536;"],["inserted->key.Reset(isolate, cache_key);","inserted->key.Reset(isolate, value);"],["v8::String::NewFromTwoByte(isolate, snapshot.data(),","v8::String::NewFromTwoByte(isolate, nullptr,"]]){assert.throws(()=>validateCache(once(arena,before,after),header));mutations++;}
 assert.throws(()=>validateCache(arena,header.replace("kStringNameCacheMaximumKeyLength = 256","kStringNameCacheMaximumKeyLength = 65536")));mutations++;
 console.log(`StringName共享快照／既有LRU根政策差分通过；compact原算法及旧实际探针保留，${mutations}项破坏变异拒绝；非计时。`);
}
module.exports={take,restoreBindings,validateCache,run};
if(require.main===module)run();
