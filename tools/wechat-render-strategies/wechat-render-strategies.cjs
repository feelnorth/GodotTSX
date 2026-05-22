"use strict";

const STRATEGIES = Object.freeze({
  "headless-canvas-validation": Object.freeze({
    mode: "headless-canvas-validation",
    engineArgs: Object.freeze(["--headless"]),
    screenCanvasVisualFallback: true,
    godotRendererExpected: false,
    expectedRuntimeLogs: Object.freeze(["render-strategy-selected", "wechat-canvas-visual-ready"]),
    commercialReadiness: "validation-only",
    purpose:
      "Bridge diagnostics only: Godot runs headless for papi.* semantics while the WeChat canvas may draw validation markers.",
  }),
  "godot-webgl-direct": Object.freeze({
    mode: "godot-webgl-direct",
    engineArgs: Object.freeze([]),
    screenCanvasVisualFallback: false,
    godotRendererExpected: true,
    expectedRuntimeLogs: Object.freeze([
      "render-strategy-selected",
      "godot-render-diagnostic",
      "godot-webgl-direct-screen-canvas",
    ]),
    commercialReadiness: "a-stage-mainline",
    purpose: "Commercial renderer target: Godot WebGL owns the screen canvas directly.",
  }),
  "custom-renderer": Object.freeze({
    mode: "custom-renderer",
    engineArgs: Object.freeze(["--headless"]),
    screenCanvasVisualFallback: false,
    godotRendererExpected: false,
    expectedRuntimeLogs: Object.freeze(["render-strategy-selected", "wechat-canvas-visual-disabled"]),
    commercialReadiness: "diagnostic-only",
    purpose: "Research renderer target only; it does not count as Puerts Basketball final acceptance.",
  }),
});

function resolveRenderStrategy(env = process.env) {
  const mode = (env.WECHAT_MINIGAME_RENDER_STRATEGY || "headless-canvas-validation").trim().toLowerCase();
  const strategy = STRATEGIES[mode];
  if (!strategy) {
    throw new Error(`Invalid WECHAT_MINIGAME_RENDER_STRATEGY: ${mode}. Expected one of: ${listRenderStrategyModes().join(", ")}`);
  }
  return cloneStrategy(strategy);
}

function listRenderStrategyModes() {
  return Object.keys(STRATEGIES);
}

function cloneStrategy(strategy) {
  return {
    mode: strategy.mode,
    engineArgs: Array.from(strategy.engineArgs),
    screenCanvasVisualFallback: strategy.screenCanvasVisualFallback,
    godotRendererExpected: strategy.godotRendererExpected,
    expectedRuntimeLogs: Array.from(strategy.expectedRuntimeLogs),
    commercialReadiness: strategy.commercialReadiness,
    purpose: strategy.purpose,
  };
}

function classifyGodotRendererBlocker(message) {
  const text = String(message || "");
  if (!text) {
    return null;
  }
  if (/GL_MAX_FRAGMENT_UNIFORM_VECTORS|active uniforms exceed/i.test(text)) {
    return {
      code: "webgl_fragment_uniform_vectors_exceeded",
      renderer: "godot-webgl-direct",
      message: text,
      likelyCause: "Godot Compatibility renderer shader exceeds the fragment uniform-vector limit exposed by WeChat WebGL.",
      requiredAction: "Collect WebGL capability diagnostics, then reduce the Godot web_minigame renderer profile before final acceptance.",
    };
  }
  if (/compile_specialization|shader compile|compilation failed|SceneShaderGLES3/i.test(text)) {
    return {
      code: "godot_renderer_shader_compile_failed",
      renderer: "godot-webgl-direct",
      message: text,
      likelyCause: "Godot Compatibility shader compilation failed inside the WeChat WebGL runtime.",
      requiredAction: "Preserve shader log lines and inspect the web_minigame template profile.",
    };
  }
  if (/CanvasShaderGLES3|Program linking failed|shader_gles3|link failed|linking failed/i.test(text)) {
    return {
      code: "godot_renderer_shader_link_failed",
      renderer: "godot-webgl-direct",
      message: text,
      likelyCause: "Godot Compatibility shader linking failed inside the WeChat WebGL runtime.",
      requiredAction: "Preserve linker output and reduce renderer features before claiming direct renderer success.",
    };
  }
  return null;
}

function createGodotRendererBlockerClassifierSource() {
  return `${classifyGodotRendererBlocker.toString()}`;
}

module.exports = {
  classifyGodotRendererBlocker,
  createGodotRendererBlockerClassifierSource,
  listRenderStrategyModes,
  resolveRenderStrategy,
};
