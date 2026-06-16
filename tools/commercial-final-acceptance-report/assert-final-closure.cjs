#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs");
const evidencePackageGate = path.join(root, "tools", "commercial-final-acceptance-report", "assert-final-evidence-package.cjs");
const reportJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");

main();

function main() {
  const generate = childProcess.spawnSync(process.execPath, [generator], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (generate.stdout) process.stdout.write(generate.stdout);
  if (generate.stderr) process.stderr.write(generate.stderr);
  if (generate.error) throw generate.error;
  if (generate.status !== 0) {
    console.error("最终商业闭合尚未就绪：最终验收报告生成失败。");
    process.exit(generate.status || 1);
  }

  const evidencePackage = childProcess.spawnSync(process.execPath, [evidencePackageGate], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (evidencePackage.stdout) process.stdout.write(evidencePackage.stdout);
  if (evidencePackage.stderr) process.stderr.write(evidencePackage.stderr);
  if (evidencePackage.error) throw evidencePackage.error;
  const evidencePackageClosed = evidencePackage.status === 0;

  const report = JSON.parse(fs.readFileSync(reportJsonPath, "utf8"));
  const readiness = report.computedFinalClosureReadiness || {};
  const conclusion = report.conclusion || {};
  const blockingEvidence = readiness.blockingEvidence || [];
  const finalBlockers = conclusion.finalBlockers || [];
  const finalClosed = conclusion.finalFullPlatformCommercialClosed === true;
  const evidenceReady = readiness.finalCommercialEvidenceReady === true;
  const claimConsistent = readiness.claimConsistency && readiness.claimConsistency.consistent === true;
  const puertsGodotJsComparison = report.puertsGodotJsComparison || {};
  const puertsGodotJsComparisonClosed = puertsGodotJsComparison.closed === true;
  const puertsGodotJsFinalClaimAllowed = puertsGodotJsComparison.finalClaimAllowed === true;

  if (
    finalClosed &&
    evidenceReady &&
    claimConsistent &&
    evidencePackageClosed &&
    puertsGodotJsComparisonClosed &&
    puertsGodotJsFinalClaimAllowed
  ) {
    console.log("最终商业闭合已就绪。");
    process.exit(0);
  }

  console.error("最终商业闭合尚未就绪。");
  console.error(`- 完整最终商业级全平台闭合=${finalClosed}`);
  console.error(`- 最终商业证据就绪=${evidenceReady}`);
  console.error(`- 最终证据包闭合=${evidencePackageClosed}`);
  console.error(`- 声明一致性=${claimConsistent}`);
  console.error(`- Puerts/GodotJS 对比闭合=${puertsGodotJsComparisonClosed}`);
  console.error(`- Puerts/GodotJS 最终声明许可=${puertsGodotJsFinalClaimAllowed}`);
  console.error("- Puerts/GodotJS 对比门禁=puerts-godotjs-final-comparison");
  console.error(`- Puerts/GodotJS 对比报告=${puertsGodotJsComparison.path || "缺失"}`);
  console.error(`- 阻塞证据=${blockingEvidence.join(",") || "无"}`);
  console.error(`- 最终阻塞项=${finalBlockers.join(",") || "无"}`);
  process.exit(1);
}
