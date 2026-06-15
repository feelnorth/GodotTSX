(function installJsBradgePuertsMiniGameCompat(root) {
  "use strict";

  const compatVersion = "0.1.0";
  const resourceRoot = "puerts_minigame_js_resources";
  const wx = root.wx || null;

  safeSetDefault(root, "global", root);
  safeSetDefault(root, "__tgjsEvalScript", typeof eval === "undefined" ? function noopEval() {} : eval);

  if (typeof root.require === "function") {
    safeSetDefault(root, "wxRequire", root.require.bind(root));
  }

  safeSetDefault(root, "__tgjsSetPromiseRejectCallback", function setPromiseRejectCallback(callback) {
    if (typeof callback !== "function") {
      return;
    }
    if (wx && typeof wx.onUnhandledRejection === "function") {
      wx.onUnhandledRejection(callback);
      return;
    }
    if (typeof root.addEventListener === "function") {
      root.addEventListener("unhandledrejection", callback);
    }
  });

  safeSetDefault(root, "__jsbradgeLoadPuertsMiniGameModule", function loadPuertsMiniGameModule(fileName) {
    if (typeof root.wxRequire !== "function") {
      throw new Error("wxRequire is unavailable for Puerts-style minigame module loading.");
    }
    const normalizedFileName = String(fileName || "");
    const resourcePath = resourceRoot + "/" + (normalizedFileName.endsWith(".js") ? normalizedFileName : normalizedFileName + ".js");
    const candidates = resourcePath.startsWith("./") ? [resourcePath] : [resourcePath, "./" + resourcePath];
    let lastError = null;
    for (const modulePath of candidates) {
      try {
        const loaded = root.wxRequire(modulePath);
        if (modulePath !== candidates[0]) {
          emitRuntimeLog("info", "puerts-minigame-module-load-fallback", {
            requested: normalizedFileName,
            modulePath,
          });
        }
        return loaded;
      } catch (error) {
        lastError = error;
        emitRuntimeLog("warn", "puerts-minigame-module-load-failed", {
          requested: normalizedFileName,
          modulePath,
          message: error && error.message ? String(error.message) : String(error || ""),
        });
      }
    }
    throw lastError || new Error("Unable to load Puerts-style minigame module: " + normalizedFileName);
  });

  safeSetDefault(root, "__jsbradgePuertsMiniGameCompat", {
    version: compatVersion,
    resourceRoot,
    hasWxRequire: typeof root.wxRequire === "function",
    hasPromiseRejectCallback: typeof root.__tgjsSetPromiseRejectCallback === "function",
  });

  emitRuntimeLog("info", "puerts-minigame-compat-installed", root.__jsbradgePuertsMiniGameCompat);

  function safeSetDefault(target, name, value) {
    try {
      if (target[name] === undefined) {
        Object.defineProperty(target, name, {
          value,
          configurable: true,
          writable: true,
        });
      }
    } catch (error) {
      if (target[name] === undefined) {
        target[name] = value;
      }
    }
  }

  function emitRuntimeLog(level, source, detail) {
    const logger = root.__jsbradgeEmitRuntimeLog || root.__jsbradgeRecordRuntimeLog;
    if (typeof logger === "function") {
      logger(level, source, detail);
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
