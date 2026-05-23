const assert = require("assert");
const {
  buildRendererRuntimeReport,
} = require("../tools/wechat-runtime-report/wechat-runtime-report.cjs");

const report = buildRendererRuntimeReport({
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct", engineArgs: [] } },
    {
      source: "godot-render-diagnostic",
      detail: {
        source: "webgl.create_context.result",
        detail: {
          handle: 1,
          canvasId: "godot-canvas",
          width: 480,
          height: 800,
          contextType: "webgl1",
          maxFragmentUniformVectors: 261,
          maxVertexUniformVectors: 1024,
          maxTextureImageUnits: 8,
          maxCombinedTextureImageUnits: 16,
          highpFragmentPrecision: { rangeMin: 127, rangeMax: 127, precision: 23 },
        },
      },
    },
    {
      source: "godot-render-blocked",
      detail: {
        code: "webgl_fragment_uniform_vectors_exceeded",
        renderer: "godot-webgl-direct",
        message: "Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)",
      },
    },
    {
      source: "godot-webgl-program-link-failed",
      detail: {
        programId: 7,
        activeUniformCount: 314,
        maxFragmentUniformVectors: 261,
        uniformNames: ["directional_lights[0].direction", "omni_lights[0].position"],
      },
    },
  ],
  packageSnapshot: {
    manifest: {
      profile: { name: "basketball" },
      godot: { renderStrategy: { mode: "godot-webgl-direct" } },
    },
  },
  consoleScreenshot: {
    status: "passed",
    report: { directVisualPresent: false },
  },
});

assert.strictEqual(report.renderStrategy, "godot-webgl-direct");
assert.strictEqual(report.profileName, "basketball");
assert.strictEqual(report.webglVersion, "webgl1");
assert.strictEqual(report.maxFragmentUniformVectors, 261);
assert.strictEqual(report.maxVertexUniformVectors, 1024);
assert.strictEqual(report.maxTextureImageUnits, 8);
assert.strictEqual(report.maxCombinedTextureImageUnits, 16);
assert.deepStrictEqual(report.highpFragmentPrecision, { rangeMin: 127, rangeMax: 127, precision: 23 });
assert.strictEqual(report.godotRenderBlocked, true);
assert.strictEqual(report.blockedReason, "webgl_fragment_uniform_vectors_exceeded");
assert.strictEqual(report.canvas.width, 480);
assert.strictEqual(report.canvas.height, 800);
assert.deepStrictEqual(report.shaderFailures, [
  {
    code: "webgl_fragment_uniform_vectors_exceeded",
    message: "Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)",
  },
]);
assert.deepStrictEqual(report.programLinkFailures, [
  {
    programId: 7,
    activeUniformCount: 314,
    maxFragmentUniformVectors: 261,
    uniformNames: ["directional_lights[0].direction", "omni_lights[0].position"],
  },
]);

const passingReport = buildRendererRuntimeReport({
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct" } },
    { source: "godot-started", detail: {} },
    { source: "godot-render-diagnostic", detail: { source: "webgl.commit_frame", detail: {} } },
  ],
  packageSnapshot: { manifest: { profile: { name: "basketball" } } },
  consoleScreenshot: { status: "passed", report: { directVisualPresent: true, visualFrameChanged: true } },
});
assert.strictEqual(passingReport.godotStarted, true);
assert.strictEqual(passingReport.godotRenderBlocked, false);
assert.strictEqual(passingReport.directVisualPresent, true);
assert.strictEqual(passingReport.visualFrameChanged, true);

const canvasOnlyReport = buildRendererRuntimeReport({
  logs: [
    {
      source: "godot-render-diagnostic",
      detail: {
        source: "webgl.create_context.result",
        detail: { handle: 2, canvasId: "godot-canvas", width: 960, height: 540 },
      },
    },
  ],
});
assert.strictEqual(canvasOnlyReport.canvas.id, "godot-canvas");
assert.strictEqual(canvasOnlyReport.canvas.width, 960);
assert.strictEqual(canvasOnlyReport.canvas.height, 540);
assert.strictEqual(canvasOnlyReport.webglVersion, null);

const canvasThenMissingGlReport = buildRendererRuntimeReport({
  logs: [
    {
      source: "godot-render-diagnostic",
      detail: {
        source: "webgl.create_context.result",
        detail: { canvasId: "godot-canvas", width: 960, height: 540 },
      },
    },
    {
      source: "godot-render-diagnostic",
      detail: {
        source: "webgl.create_context.result",
        detail: { contextType: "unavailable", reason: "missing-gl" },
      },
    },
  ],
});
assert.strictEqual(canvasThenMissingGlReport.canvas.id, "godot-canvas");
assert.strictEqual(canvasThenMissingGlReport.canvas.width, 960);
assert.strictEqual(canvasThenMissingGlReport.canvas.height, 540);

const emptyReport = buildRendererRuntimeReport();
assert.strictEqual(emptyReport.renderStrategy, null);
assert.strictEqual(emptyReport.godotRenderBlocked, false);
assert.deepStrictEqual(emptyReport.shaderFailures, []);
assert.deepStrictEqual(emptyReport.programLinkFailures, []);

console.log("WeChat runtime renderer report regression passed.");
