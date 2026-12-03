"use strict";
const assert=require("node:assert/strict"),{KEYS,verifyFormalDocumentFlags}=require("./helpers/windows-v8-formal-document-flags.cjs");
const report=Object.fromEntries(KEYS.map((k,i)=>[k,i===0])),line=KEYS.map(k=>k+"="+report[k]).join("、");verifyFormalDocumentFlags(line,report);
let rejected=0;for(const key of KEYS){const tag=key+"="+report[key];
 for(const altered of [line.replace(tag,key+"="+!report[key]),line.replace(tag,""),line+"、"+tag]){assert.throws(()=>verifyFormalDocumentFlags(altered,report));rejected++;}
 assert.throws(()=>verifyFormalDocumentFlags(line,{...report,[key]:1}));rejected++;
}
const allFalse=Object.fromEntries(KEYS.map(k=>[k,false]));verifyFormalDocumentFlags(KEYS.map(k=>k+"=false").join("、"),allFalse);
assert.equal(rejected,32);console.log("正式文档八flag逐项来源核对通过；32/32错误值、缺项、重复及非布尔变异拒绝；未改性能门。");
