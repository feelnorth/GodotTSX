#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "../..");
const outDir = path.join(root, ".generated/godot-ts-commercial-core");
fs.mkdirSync(outDir, { recursive: true });

function readText(file) {
  const absolute = path.join(root, file);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : "";
}

const checks = [
  {
    id: "no-old-final-claim",
    files: [
      "docs/project/final-commercial-goal.md",
      "docs/project/superpowers-open-plan-status.md",
      "docs/project/final-puerts-godotjs-commercial-audit-report.md",
      "docs/project/current-architecture-commercial-audit-report.md",
    ],
    pattern: new RegExp(
      [
        "finalFullPlatformCommercialClosed\\s*=\\s*true",
        "finalBlockers\\s*=\\s*\\[\\]",
        ["当前范围", "商业级", "闭合"].join(".*"),
        ["完整最终", "商业级", "全平台", "闭合"].join(".*"),
      ].join("|")
    ),
  },
  {
    id: "no-outdated-basketball-runtime-doc-claim",
    files: ["docs/project/current-architecture-commercial-audit-report.md"],
    pattern: /native\/jsbradge_runtime\/gameplay\/jsbradge_basketball_runtime_service|JsBradgeBasketballRuntimeService/,
  },
  {
    id: "no-native-gameplay-service",
    files: [
      "native/jsbradge_runtime/godot/register_types.cpp",
      "native/jsbradge_runtime/build/scons/runtime_sources.py",
    ],
    pattern: /JsBradgeBasketballRuntimeService|basketball_runtime_service/,
  },
  {
    id: "no-platform-gameplay-hardcode",
    files: [
      "wechat-host/godot-typed-abi-adapter.js",
      "douyin-host/godot-typed-abi-adapter.js",
      "mini-game-host/shared-sdk/godot-typed-abi.js",
    ],
    pattern: /basketball_manager|shoot_ball|record_score|record_prescore/,
  },
];

const results = checks.map((check) => {
  const hits = [];
  for (const file of check.files) {
    const text = readText(file);
    if (check.pattern.test(text)) {
      hits.push(file);
    }
  }
  return { id: check.id, ok: hits.length === 0, hits };
});

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  closed: results.every((item) => item.ok),
  results,
};

fs.writeFileSync(path.join(outDir, "current-status.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

const markdown = [
  "# Godot TS Commercial Core 当前状态",
  "",
  "本报告由 `tools/godot-ts-commercial-core/scan-status.cjs` 生成，只描述状态，不作为最终商业完成声明。",
  "",
  `closed: ${report.closed}`,
  "",
  ...results.flatMap((item) => [
    `## ${item.id}`,
    "",
    `ok: ${item.ok}`,
    "",
    item.hits.length === 0 ? "- 无命中" : item.hits.map((hit) => `- ${hit}`).join("\n"),
    "",
  ]),
].join("\n");

fs.writeFileSync(path.join(root, "docs/project/godot-ts-commercial-core-current-status.md"), withUtf8Bom(markdown), "utf8");
console.log(`Godot TS Commercial Core status closed=${report.closed}`);
