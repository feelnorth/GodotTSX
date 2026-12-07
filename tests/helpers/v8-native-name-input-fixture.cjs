"use strict";
// 原始StringName和复杂输入回退的非计时实际语义，沿用原session／GC／reload。
module.exports=function(){return String.raw`
function checkNativeNameInputs() {
  const { CallableVariant } = require("./godottsx/godot-variant-types.js");
  const nodes = new Set(), variants = new Set(), cases = [];
  const node = () => { const value = new sdk.Node3D(); nodes.add(value); return value; };
  const callable = fn => { const value = CallableVariant.create(fn); variants.add(value); return value; };
  const error = (action, code) => { let caught; try { action(); } catch (e) { caught=e; }
    ensure(caught && String(caught.message || caught).includes(code), "native name rejection " + code); return caught; };
  let failed = false;
  try {
    const owner = node();
    const values = ["get_name", "", "不存在_名称_😀", "caf\u00e9", "get_name\0suffix", "\0get_name", "get_name\0",
      "\ufeffget_name", "\ufffeget_name", "\ud800", "\udc00", "a".repeat(255), "b".repeat(256), "c".repeat(257),
      "\u4e2d".repeat(256), "long".repeat(1024)];
    // Independent existing UTF-8 decoder policy; tagged StringName objects
    // are not the primitive STRING source-kind required by the fixed codec.
    const decoded = source => {
      let text=source.startsWith("\ufeff") ? source.slice(1) : source;
      const nul=text.indexOf("\0"); if(nul>=0) text=text.slice(0,nul);
      let result="";
      for(let i=0;i<text.length;i++) {
        const c=text.charCodeAt(i);
        if(c>=0xd800 && c<=0xdbff) { const trail=text.charCodeAt(i+1);
          if(trail>=0xdc00 && trail<=0xdfff) result+=text[i]+text[++i]; else result+="\ufffd";
        } else if(c>=0xdc00 && c<=0xdfff) result+="\ufffd"; else result+=text[i];
      }
      return result;
    };
    for (const text of values) {
      const direct = owner.hasMethod(text), control = owner.hasMethod(decoded(text));
      ensure(direct === control, "primitive/legacy StringName decoder agreement");
    }
    cases.push("primitive-legacy-unicode-nul-boundaries");
    {
      const callback = callable(() => {}), sentinel = new Error("native-name-original-getter");
      let later=0,caught;
      Object.defineProperty(callback,"mode",{configurable:true,get(){throw sentinel;}});
      const flags = {}; Object.defineProperty(flags,"__godotType",{get(){later++;return "int";}});
      try { owner.connect("tree_exited",callback,flags); } catch(e) { caught=e; }
      ensure(caught === sentinel && later === 0, "StringName snapshot preserves later getter exception identity/order");
      cases.push("later-getter-original-exception");
    }
    {
      let observed=0;
      const callback = callable(() => {});
      Object.defineProperty(callback,"mode",{configurable:true,get(){observed++;return undefined;}});
      error(() => owner.connect(42,callback),"JSB_TYPE_MISMATCH");
      ensure(observed === 1, "wrong StringName still observes later Callable getter");
      cases.push("wrong-type-later-getter-retained");
    }
    {
      let calls=0,churn=0;
      const callback = callable(() => { calls++; });
      Object.defineProperty(callback,"mode",{configurable:true,get(){
        for(let index=0;index<768;index++) owner.hasMethod("owned-native-name-churn-"+index);
        churn++; return undefined;
      }});
      owner.connect("tree_exited",callback);
      delete callback.mode;
      owner.emitSignal("tree_exited");
      ensure(calls === 1 && churn === 1, "owned StringName survives later getter cache eviction");
      owner.disconnect("tree_exited",callback);
      cases.push("later-getter-eviction-owned-snapshot");
    }
    {
      const victim=node(), callback=callable(() => {});
      Object.defineProperty(callback,"mode",{configurable:true,get(){victim.free();nodes.delete(victim);return undefined;}});
      error(() => victim.connect("tree_exited",callback),"JSB_OBJECT_DISPOSED");
      cases.push("later-getter-disposed-receiver-rejected");
    }
    return {ok:true,cases,unicodeCases:values.length};
  } catch(e) { failed=true; throw e; }
  finally {
    const failures=[];
    for(const value of Array.from(nodes).reverse()) { try { value.free(); } catch(e) { failures.push(e); } }
    for(const value of variants) { try { value.dispose(); } catch(e) { failures.push(e); } }
    if(!failed && failures.length) throw failures[0];
  }
}
`;};
module.exports.CASES=["primitive-legacy-unicode-nul-boundaries","later-getter-original-exception","wrong-type-later-getter-retained","later-getter-eviction-owned-snapshot","later-getter-disposed-receiver-rejected"];
