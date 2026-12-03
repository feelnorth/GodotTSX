"use strict";
// 文档事实必须与实际正式报告逐项相等，不预设成功或失败；不是性能预算门。
const assert=require("node:assert/strict");
const KEYS=Object.freeze(["canonicalMechanismMatrixClosed","commercialWorkloadsClosed","windowsCanonicalPerformanceClosed","longSessionAbsoluteMemoryClosed","windowsCanonicalCommercialClosed","runtimeModificationAllowed","finalCommercialClaimAllowed","crossPlatformSynchronizationAllowed"]);
function verifyFormalDocumentFlags(line,report){
 for(const key of KEYS){assert.equal(typeof report[key],"boolean",key+" must be a report boolean");
  const matches=[...line.matchAll(new RegExp("\\b"+key+"=(true|false)\\b","gu"))];
  assert.equal(matches.length,1,key+" must occur exactly once in current formal summary");
  assert.equal(matches[0][1],String(report[key]),key+" must match the original formal report");
 }
}
module.exports={KEYS,verifyFormalDocumentFlags};
