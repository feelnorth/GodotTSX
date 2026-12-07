"use strict";
const assert=require("node:assert/strict"),crypto=require("node:crypto");
const {profile}=require("./v8-native-callback-data-source.cjs");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const entry=String.raw`#if GODOTTSX_NATIVE_CALL_SPEED
    // Preserve the original pre-admission release for a non-NIL output.
    // An already-NIL slot needs no temporary Variant lifetime.
    if (r_return_value.get_type() != Variant::NIL) {
      r_return_value = Variant();
    }
#else
    r_return_value = Variant();
#endif`;
const completion=String.raw`#if GODOTTSX_NATIVE_CALL_SPEED
        if (result->IsNullOrUndefined()) {
          // Native reentry can change this output through an alias. Keep the
          // original copy-clear order in that case, not a move/reset shortcut.
          if (return_value.get_type() != Variant::NIL) {
            const Variant nil_result;
            return_value = nil_result;
          }
          return true;
        }
#endif
`;
function once(s,a,b){assert.equal(s.split(a).length,2,"限定差分: "+a.slice(0,72));return s.replace(a,b);}
function take(s,name){const token=name==="call"?"  void call(\n":"  static bool invoke_function(\n";const a=s.indexOf(token,s.indexOf("class V8JsFunctionCallable"));assert.ok(a>=0,name);const b=s.indexOf("{",a);let depth=0;for(let n=b;n<s.length;n++){if(s[n]==="{")depth++;if(s[n]==="}"&&--depth===0)return s.slice(a,n+1);}assert.fail(name);}
function stripProbes(s){for(const[n,h]of Object.entries({STATE:"feb1de3f643cc718d90815dcbbe7257c540c38a258f808b0177833e2b8727db5",PROBE:"37f2d462b1f8c056ecbd8c3acc7103f5f921f4c202d4ab07082a6f5eb68d9a9c",RESULTS:"8bcb88c0c24393633b266d7a9618621a36e6cf19a7e6805d3b7b91612c2799fa"})){const re=new RegExp("^ *// GODOTTSX_CALLABLE_NIL_"+n+"_BEGIN[^]*?^ *// GODOTTSX_CALLABLE_NIL_"+n+"_END\\r?\\n","gm"),matches=[...s.matchAll(re)];assert.equal(matches.length,1,n);const block=matches[0][0];assert.equal(sha(block.replace(/\r/g,"")),h,n+"固定实际32项probe差分");s=once(s,block+(n==="PROBE"?(block.endsWith("\r\n")?"\r\n":"\n"):""),"");}return s;}
function restoreRaw(s){const indexed=require("../v8-indexed-callback-data-regression.cjs");s=s.includes("\r")?indexed.restoreLegacyBindingsRaw(s):indexed.restoreLegacyBindingsForInheritedChecks(s);s=stripProbes(s);const rawEntry=s.includes(entry)?entry:entry.replace(/\n/g,"\r\n"),rawCompletion=s.includes(completion)?completion:completion.replace(/\n/g,"\r\n");s=once(s,rawEntry,"    r_return_value = Variant();");return once(s,rawCompletion,"");}
function restore(s){return restoreRaw(s).replace(/\r/g,"");}
function verify(s){const old=restore(s);for(const[n,h]of Object.entries({call:"e66bfdc100bf3768c96665c8b5fae4946c8264bc413f0e7785febb8d85abe6e1",invoke_function:"f7d9be8a7ca07daeff924157c1a511083ab46ef4a2860c2e7c6fcef43cca3a18"})){assert.equal(sha(take(old,n)),h,n+"完整旧生产函数");assert.equal(take(profile(s,false).source,n),take(old,n),n+" compact原完整算法");}
 assert.equal(sha(old),"69912fa645a5ce962b08ce46787cec9780528975355f312f534158ac1d6c90d1","完整TU只允许已审查NIL差分");return old;}
module.exports={sha,profile,entry,completion,take,restoreRaw,restore,verify};
