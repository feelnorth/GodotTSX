const assert = require("assert");
const {
  classifyGodotRendererBlocker,
  createGodotRendererBlockerClassifierSource,
  listRenderStrategyModes,
  resolveRenderStrategy,
} = require("../tools/wechat-render-strategies/wechat-render-strategies.cjs");

assert.deepStrictEqual(listRenderStrategyModes(), [
  "headless-canvas-validation",
  "godot-webgl-direct",
  "custom-renderer",
]);

assert.deepStrictEqual(resolveRenderStrategy({ WECHAT_MINIGAME_RENDER_STRATEGY: "" }), {
  mode: "headless-canvas-validation",
  engineArgs: ["--headless"],
  screenCanvasVisualFallback: true,
  godotRendererExpected: false,
  expectedRuntimeLogs: ["render-strategy-selected", "wechat-canvas-visual-ready"],
  commercialReadiness: "validation-only",
  purpose:
    "Bridge diagnostics only: Godot runs headless for papi.* semantics while the WeChat canvas may draw validation markers.",
});

assert.deepStrictEqual(resolveRenderStrategy({ WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct" }), {
  mode: "godot-webgl-direct",
  engineArgs: [],
  screenCanvasVisualFallback: false,
  godotRendererExpected: true,
  expectedRuntimeLogs: ["render-strategy-selected", "godot-render-diagnostic", "godot-webgl-direct-screen-canvas"],
  commercialReadiness: "a-stage-mainline",
  purpose: "Commercial renderer target: Godot WebGL owns the screen canvas directly.",
});

assert.deepStrictEqual(resolveRenderStrategy({ WECHAT_MINIGAME_RENDER_STRATEGY: "custom-renderer" }), {
  mode: "custom-renderer",
  engineArgs: ["--headless"],
  screenCanvasVisualFallback: false,
  godotRendererExpected: false,
  expectedRuntimeLogs: ["render-strategy-selected", "wechat-canvas-visual-disabled"],
  commercialReadiness: "diagnostic-only",
  purpose: "Research renderer target only; it does not count as Puerts Basketball final acceptance.",
});

assert.throws(
  () => resolveRenderStrategy({ WECHAT_MINIGAME_RENDER_STRATEGY: "canvas-redraw" }),
  /Invalid WECHAT_MINIGAME_RENDER_STRATEGY: canvas-redraw/,
);

const uniformBlocker = classifyGodotRendererBlocker(
  "Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)",
);
assert.strictEqual(uniformBlocker.code, "webgl_fragment_uniform_vectors_exceeded");
assert.strictEqual(uniformBlocker.renderer, "godot-webgl-direct");

const linkBlocker = classifyGodotRendererBlocker("CanvasShaderGLES3: Program linking failed");
assert.strictEqual(linkBlocker.code, "godot_renderer_shader_link_failed");

const compileBlocker = classifyGodotRendererBlocker("SceneShaderGLES3 compile_specialization failed");
assert.strictEqual(compileBlocker.code, "godot_renderer_shader_compile_failed");

const source = createGodotRendererBlockerClassifierSource();
assert.match(source, /function classifyGodotRendererBlocker\(message\)/);
assert.match(source, /webgl_fragment_uniform_vectors_exceeded/);
assert.match(source, /godot_renderer_shader_link_failed/);
assert.match(source, /godot_renderer_shader_compile_failed/);

console.log("WeChat render strategies regression passed.");
