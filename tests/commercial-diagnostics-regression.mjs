import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CommercialDiagnostics,
  createCommercialDiagnostics,
} from "../dist/js-core/diagnostics.js";
import {
  GodotApiError,
  createGodotApiClient,
} from "../dist/js-core/godot-api.js";
import { GodotBridgeHost } from "../dist/js-core/bridge-host.js";
import { bridgeFail, bridgeOk } from "../dist/js-core/bridge-protocol.js";
import reportWriter from "../tools/commercial-diagnostics/write-diagnostics-report.cjs";

const { writeCommercialDiagnosticsReport } = reportWriter;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const diagnostics = createCommercialDiagnostics({ sessionId: "session_test" });

assert.equal(diagnostics instanceof CommercialDiagnostics, true);

diagnostics.log("info", "test", "runtime-started", { ok: true });
diagnostics.tracePapi({
  op: "papi.node.get",
  target: "/root/Main",
  durationMs: 3,
  ok: true,
});
diagnostics.captureError(
  new GodotApiError(
    "Missing method",
    "papi.object.call",
    "api_test",
    "method_not_found",
    { target: "node", method: "missing_method" },
  ),
  { phase: "papi" },
);

const report = diagnostics.createReport("commercial-diagnostics-test");
report.startupSummary = {
  event: "jsbradge-startup-summary",
  schemaVersion: 1,
  status: "ok",
  platform: { id: "android", kind: "native", device: "manual-device" },
  runtimeBackend: { id: "quickjs-ng", kind: "embedded-js", engine: "quickjs-ng" },
  godot: { version: "4.6.2.stable", project: "godot-js-bridge-demo" },
  typescript: {
    bundleManifest: "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
    scriptSlots: true,
  },
  render: { strategy: "native-renderer" },
  package: { profile: "commercial-ts-authoring", resources: "packed" },
  diagnostics: { errorCount: 0, warningCount: 0 },
};
assert.equal(report.name, "commercial-diagnostics-test");
assert.equal(report.sessionId, "session_test");
assert.ok(report.logs.some(item => item.event === "runtime-started"));
assert.ok(report.logs.every(item => item.sessionId === "session_test"));
assert.ok(report.papiTraces.some(item => item.op === "papi.node.get" && item.target === "/root/Main"));
assert.ok(report.errors.some(item => item.errorCode === "method_not_found" && item.phase === "papi"));

const markdown = diagnostics.toMarkdown(report);
assert.match(markdown, /commercial-diagnostics-test/);
assert.match(markdown, /method_not_found/);
assert.match(markdown, /PAPI Trace/);

const reportDir = path.join(root, ".generated-checks", "commercial-diagnostics");
const written = writeCommercialDiagnosticsReport(report, reportDir);
assert.ok(fs.existsSync(written.jsonPath));
assert.ok(fs.existsSync(written.markdownPath));
assert.match(fs.readFileSync(written.markdownPath, "utf8"), /method_not_found/);
const writtenJson = JSON.parse(fs.readFileSync(written.jsonPath, "utf8"));
const writtenMarkdown = fs.readFileSync(written.markdownPath, "utf8");
assert.equal(writtenJson.startupSummary.event, "jsbradge-startup-summary");
assert.equal(writtenJson.startupSummary.runtimeBackend.engine, "quickjs-ng");
assert.match(writtenMarkdown, /## 启动摘要/);
assert.match(writtenMarkdown, /jsbradge-startup-summary/);
assert.match(writtenMarkdown, /quickjs-ng/);
assert.doesNotMatch(writtenMarkdown, /杩愯|閿欒|�/);

diagnostics.captureError(new Error("Plain failure"), { phase: "plain-error" });
diagnostics.captureError("string failure", { phase: "unknown-error" });
const errorReport = diagnostics.createReport("commercial-diagnostics-errors");
assert.ok(errorReport.errors.some(item => item.message === "Plain failure" && item.phase === "plain-error"));
assert.ok(errorReport.errors.some(item => item.message === "string failure" && item.phase === "unknown-error"));

const apiDiagnostics = createCommercialDiagnostics({ sessionId: "api_session" });
const apiCalls = [];
const apiClient = createGodotApiClient(
  new GodotBridgeHost({
    send(command) {
      apiCalls.push(command);
      if (command.payload.op === "papi.object.call") {
        return bridgeFail(command.id, "Missing method", "method_not_found", {
          target: command.payload.params.target,
          method: command.payload.params.method,
        });
      }
      return bridgeOk(command.id, {
        __godotType: "ObjectRef",
        handle: command.payload.params.handle,
        className: command.payload.params.typeHint ?? "Node",
      });
    },
  }),
  { diagnostics: apiDiagnostics },
);

const node = await apiClient.getNode("/root/Main");
await assert.rejects(() => node.call("missing_method"), GodotApiError);
const apiReport = apiDiagnostics.createReport("api-diagnostics");
assert.ok(apiReport.papiTraces.some(item => item.op === "papi.node.get" && item.target === "/root/Main" && item.ok));
assert.ok(
  apiReport.papiTraces.some(
    item =>
      item.op === "papi.object.call" &&
      item.target === node.handle &&
      item.method === "missing_method" &&
      item.errorCode === "method_not_found" &&
      !item.ok,
  ),
);

const resilientClient = createGodotApiClient(
  new GodotBridgeHost({
    send(command) {
      return bridgeOk(command.id, {
        __godotType: "ObjectRef",
        handle: command.payload.params.handle,
        className: "Node",
      });
    },
  }),
  {
    diagnostics: {
      tracePapi() {
        throw new Error("diagnostics failed");
      },
      captureError() {
        throw new Error("diagnostics failed");
      },
    },
  },
);
await resilientClient.getNode("/root/Resilient");

console.log("Commercial diagnostics regression passed.");
