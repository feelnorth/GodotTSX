(function (root) {
  'use strict';

  var gameGlobal = root.GameGlobal || (typeof GameGlobal !== 'undefined' ? GameGlobal : undefined);
  var wx = root.wx || (typeof wx !== 'undefined' ? wx : undefined);
  var sdkModule = typeof require === 'function'
    ? require('./sdk.js')
    : root.__jsbradgeGodotSdkModule;

  function ensureNamespace(target) {
    if (!target) {
      return null;
    }

    if (!target.godotNamespace) {
      target.godotNamespace = {};
    }

    return target.godotNamespace;
  }

  function mountSdk(sdk) {
    root.__jsbradgeGodotSDK = sdk;

    var namespace = ensureNamespace(gameGlobal);
    if (namespace) {
      namespace.sdk = sdk;
    }

    return sdk;
  }

  function exportSdk(sdk) {
    if (typeof module !== 'undefined' && module) {
      module.exports = sdk;
    }
  }

  var existingSdk = root.__jsbradgeGodotSDK
    || (gameGlobal && gameGlobal.godotNamespace && gameGlobal.godotNamespace.sdk);

  if (existingSdk) {
    mountSdk(existingSdk);
    exportSdk(existingSdk);
    if (existingSdk.logger && typeof existingSdk.logger.info === 'function') {
      existingSdk.logger.info({ event: 'godot-sdk-ready', reused: true });
    }
    return;
  }

  var sdk = sdkModule.createGodotWechatSdk({
    root: root,
    wx: wx,
    gameGlobal: gameGlobal,
  });

  mountSdk(sdk);
  sdk.logger.info({ event: 'godot-sdk-started', version: sdk.version, platform: sdk.platform });
  sdk.logger.info({ event: 'godot-sdk-capabilities', capabilities: sdk.capabilities });
  sdk.logger.info({ event: 'godot-sdk-ready', version: sdk.version });

  exportSdk(sdk);
})(typeof globalThis !== 'undefined' ? globalThis : this);
