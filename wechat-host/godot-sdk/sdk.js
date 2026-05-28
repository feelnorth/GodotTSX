(function (root) {
  'use strict';

  var capabilitiesModule = typeof require === 'function'
    ? require('./capabilities.js')
    : root.__jsbradgeGodotCapabilitiesModule;
  var diagnosticsModule = typeof require === 'function'
    ? require('./diagnostics.js')
    : root.__jsbradgeGodotDiagnosticsModule;
  var loggerModule = typeof require === 'function'
    ? require('./logger.js')
    : root.__jsbradgeGodotLoggerModule;

  var VERSION = '0.1.0';
  var MODULES = [
    'sdk',
    'capabilities',
    'diagnostics',
    'logger',
    'fs',
    'resource',
    'cache',
    'storage',
    'network',
    'canvas',
    'touch',
    'audio',
    'auth',
    'user',
    'share',
    'media',
  ];

  function ensureNamespace(gameGlobal) {
    if (!gameGlobal) {
      return null;
    }

    if (!gameGlobal.godotNamespace) {
      gameGlobal.godotNamespace = {};
    }

    return gameGlobal.godotNamespace;
  }

  function createGodotWechatSdk(options) {
    var settings = options || {};
    var targetRoot = settings.root || root || {};
    var wx = settings.wx || targetRoot.wx;
    var gameGlobal = settings.gameGlobal;
    var diagnostics = settings.diagnostics || diagnosticsModule.createDiagnostics(settings.diagnosticsOptions);
    var capabilities = settings.capabilities || capabilitiesModule.detectCapabilities(wx, targetRoot);
    var logger = settings.logger || loggerModule.createLogger({
      root: targetRoot,
      diagnostics: diagnostics,
      source: 'godot-sdk',
    });

    var sdk = {
      version: VERSION,
      platform: 'wechat-minigame',
      modules: MODULES.slice(),
      capabilities: capabilities,
      diagnostics: diagnostics,
      logger: logger,
      getSnapshot: function () {
        return {
          version: VERSION,
          platform: 'wechat-minigame',
          modules: MODULES.slice(),
          capabilities: Object.assign({}, capabilities),
          diagnostics: diagnostics.getEntries(),
        };
      },
    };

    var namespace = ensureNamespace(gameGlobal);
    if (namespace) {
      namespace.sdk = sdk;
    }

    return sdk;
  }

  var exportsObject = {
    VERSION: VERSION,
    MODULES: MODULES,
    createGodotWechatSdk: createGodotWechatSdk,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotSdkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
