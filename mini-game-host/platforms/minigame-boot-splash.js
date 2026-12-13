(function (root) {
  "use strict";

  // 13 大国内小游戏与快游戏通用首屏防黑屏进度上报与零 2D 上下文污染（Pure WebGL Scissor）加载条底座。
  // 核心铁律：
  // 1. 严禁在主画布上调用 canvas.getContext("2d")（否则会永久锁死 Canvas 为 2D 模式，导致 Godot WebGL2 初始化返回 null 崩溃）；
  // 2. 在五大硬件厂商快游戏（华为/OPPO/vivo/小米/荣耀 qg）上，自动同步调用 qg.setLoadingProgress({ progress }) 与 qg.loadingComplete({})；
  // 3. 在支持 WebGL2/WebGL 的主画布上，仅使用零 Shader 的 gl.scissor + gl.clearColor 绘制极简硬件加速进度条，并在引擎首帧接管前完整复位。

  var PHASE_WEIGHTS = Object.freeze({
    boot: { base: 0, span: 5 },
    subpackages: { base: 5, span: 15 },
    "pck-cache-hit": { base: 20, span: 45 },
    "pck-download": { base: 20, span: 45 },
    "pck-inflate": { base: 65, span: 15 },
    "wasm-instantiate": { base: 80, span: 15 },
    ready: { base: 100, span: 0 },
  });

  function clampPercent(value) {
    var num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return Math.min(100, Math.max(0, Math.round(num)));
  }

  function createMiniGameBootSplash(options) {
    var opts = options || {};
    var targetRoot = opts.root || root;
    var hostApi = opts.hostApi || null;
    var canvas = opts.canvas || null;
    var enableWebGlBar = opts.enableWebGlBar !== false;
    var currentPercent = 0;
    var completed = false;
    var glCtx = null;
    var glProbed = false;

    function resolveSafeWebGlContext() {
      if (!enableWebGlBar || !canvas || typeof canvas.getContext !== "function") {
        return null;
      }
      if (glProbed) {
        return glCtx;
      }
      glProbed = true;
      // 使用与 Godot 4 gl_compatibility 兼容的上下文属性，绝不触碰 "2d"！
      var attrs = {
        alpha: false,
        depth: true,
        stencil: true,
        antialias: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
      };
      try {
        var candidate = canvas.getContext("webgl2", attrs) || canvas.getContext("webgl", attrs);
        if (
          candidate &&
          typeof candidate.clearColor === "function" &&
          typeof candidate.clear === "function" &&
          typeof candidate.scissor === "function" &&
          typeof candidate.enable === "function" &&
          typeof candidate.disable === "function" &&
          typeof candidate.COLOR_BUFFER_BIT === "number" &&
          typeof candidate.SCISSOR_TEST === "number"
        ) {
          glCtx = candidate;
        }
      } catch (_e) {
        glCtx = null;
      }
      return glCtx;
    }

    function drawWebGlProgressBar(percent) {
      var gl = resolveSafeWebGlContext();
      if (!gl || completed) return false;
      var w = Number(canvas.width || canvas.clientWidth || 960) || 960;
      var h = Number(canvas.height || canvas.clientHeight || 540) || 540;
      if (w <= 0 || h <= 0) return false;

      var barWidth = Math.max(120, Math.floor(w * 0.52));
      var barHeight = Math.max(8, Math.floor(h * 0.018));
      var barX = Math.floor((w - barWidth) * 0.5);
      var barY = Math.floor(h * 0.22);
      var fillWidth = Math.max(2, Math.floor((barWidth * clampPercent(percent)) / 100));

      try {
        // 1. 深色背景清屏（消除纯黑死屏感）
        gl.disable(gl.SCISSOR_TEST);
        gl.clearColor(0.055, 0.075, 0.115, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        // 2. 进度槽底色
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(barX, barY, barWidth, barHeight);
        gl.clearColor(0.16, 0.21, 0.29, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        // 3. 亮蓝高亮进度填充条
        gl.scissor(barX, barY, fillWidth, barHeight);
        gl.clearColor(0.22, 0.68, 0.98, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        // 立即关闭 SCISSOR_TEST，确保绝不污染后续 Godot 渲染管线初始状态
        gl.disable(gl.SCISSOR_TEST);
        return true;
      } catch (_err) {
        return false;
      }
    }

    function notifyPlatformNativeLoading(percent) {
      if (!hostApi) return;
      if (typeof hostApi.setLoadingProgress === "function") {
        try {
          hostApi.setLoadingProgress({ progress: percent });
        } catch (_e) {
          // 忽略部分调试器参数差异
        }
      }
    }

    function updatePhase(phase, ratio, detail) {
      if (completed) return currentPercent;
      var weight = PHASE_WEIGHTS[phase] || { base: currentPercent, span: 0 };
      var clampedRatio = Math.min(1, Math.max(0, Number(ratio || 0)));
      var computed = clampPercent(weight.base + weight.span * clampedRatio);
      if (computed > currentPercent) {
        currentPercent = computed;
      }
      var state = {
        phase: String(phase || "boot"),
        percent: currentPercent,
        ratio: clampedRatio,
        completed: false,
        detail: detail || null,
        updatedAt: Date.now(),
      };
      targetRoot.__godottsxBootProgressState = state;
      if (targetRoot.GameGlobal && typeof targetRoot.GameGlobal === "object") {
        targetRoot.GameGlobal.__godottsxBootProgressState = state;
      }
      notifyPlatformNativeLoading(currentPercent);
      drawWebGlProgressBar(currentPercent);
      if (typeof targetRoot.__godottsxOnBootProgress === "function") {
        try {
          targetRoot.__godottsxOnBootProgress(state);
        } catch (_e) {
          // 业务侧监听回调异常不得中断引擎启动
        }
      }
      return currentPercent;
    }

    function complete(detail) {
      if (completed) return;
      completed = true;
      currentPercent = 100;
      if (glCtx && typeof glCtx.disable === "function") {
        try {
          glCtx.disable(glCtx.SCISSOR_TEST);
        } catch (_e) {
          // ignore
        }
      }
      notifyPlatformNativeLoading(100);
      if (hostApi && typeof hostApi.loadingComplete === "function") {
        try {
          hostApi.loadingComplete({
            complete: function () {},
          });
        } catch (_e) {
          // ignore
        }
      }
      var finalState = {
        phase: "ready",
        percent: 100,
        ratio: 1,
        completed: true,
        detail: detail || null,
        updatedAt: Date.now(),
      };
      targetRoot.__godottsxBootProgressState = finalState;
      if (targetRoot.GameGlobal && typeof targetRoot.GameGlobal === "object") {
        targetRoot.GameGlobal.__godottsxBootProgressState = finalState;
      }
      if (typeof targetRoot.__godottsxOnBootProgress === "function") {
        try {
          targetRoot.__godottsxOnBootProgress(finalState);
        } catch (_e) {
          // ignore
        }
      }
    }

    return {
      updatePhase: updatePhase,
      complete: complete,
      getPercent: function () {
        return currentPercent;
      },
      isCompleted: function () {
        return completed;
      },
    };
  }

  var exportsObject = {
    PHASE_WEIGHTS: PHASE_WEIGHTS,
    createMiniGameBootSplash: createMiniGameBootSplash,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGameBootSplash = exportsObject;
})(typeof globalThis !== "undefined" ? globalThis : this);
