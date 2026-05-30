(function (root) {
  'use strict';

  var responseModule = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');
  var utilModule = loadShared('util.js', '__jsbradgeMiniGameSharedUtil');
  var canvasContextModule = loadShared('canvas-context.js', '__jsbradgeMiniGameSharedCanvasContext');
  var contractModule = loadShared('platform-contract.js', '__jsbradgeMiniGamePlatformContract');
  var capabilitiesModule = typeof require === 'function'
    ? require('./capabilities.js')
    : root.__jsbradgeGodotDouyinCapabilitiesModule;
  var storageModule = typeof require === 'function'
    ? require('./storage.js')
    : root.__jsbradgeGodotDouyinStorageModule;
  var lifecycleModule = typeof require === 'function'
    ? require('./lifecycle.js')
    : root.__jsbradgeGodotDouyinLifecycleModule;
  var systemModule = typeof require === 'function'
    ? require('./system.js')
    : root.__jsbradgeGodotDouyinSystemModule;
  var loggerModule = typeof require === 'function'
    ? require('./logger.js')
    : root.__jsbradgeGodotDouyinLoggerModule;
  var updateModule = typeof require === 'function'
    ? require('./update.js')
    : root.__jsbradgeGodotDouyinUpdateModule;
  var networkModule = typeof require === 'function'
    ? require('./network.js')
    : root.__jsbradgeGodotDouyinNetworkModule;
  var canvasModule = typeof require === 'function'
    ? require('./canvas.js')
    : root.__jsbradgeGodotDouyinCanvasModule;
  var touchModule = typeof require === 'function'
    ? require('./touch/index.js')
    : root.__jsbradgeGodotDouyinTouchModule;
  var keyboardModule = typeof require === 'function'
    ? require('./keyboard.js')
    : root.__jsbradgeGodotDouyinKeyboardModule;
  var sensorsModule = typeof require === 'function'
    ? require('./sensors.js')
    : root.__jsbradgeGodotDouyinSensorsModule;
  var audioModule = typeof require === 'function'
    ? require('./audio/index.js')
    : root.__jsbradgeGodotDouyinAudioModule;
  var openCapabilitiesModule = typeof require === 'function'
    ? require('./open-capabilities.js')
    : root.__jsbradgeGodotDouyinOpenCapabilitiesModule;

  var VERSION = '0.1.0';
  var STAGE_DOUYIN_A = Object.freeze({
    commercialBaseline: true,
    platformContract: true,
  });
  var STAGE_DOUYIN_B = Object.freeze({
    coreApi: true,
    groups: ['system', 'lifecycle', 'logger', 'update', 'networkTask', 'keyboard', 'sensors'],
  });
  var MODULES = Object.freeze([
    'sdk',
    'response',
    'util',
    'capabilities',
    'storage',
    'lifecycle',
    'system',
    'logger',
    'update',
    'network',
    'canvas',
    'canvasContext',
    'touch',
    'keyboard',
    'sensors',
    'audio',
    'openCapabilities',
  ]);

  function loadShared(fileName, globalName) {
    if (root[globalName]) {
      return root[globalName];
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/' + fileName,
        '../mini-game-host/shared-sdk/' + fileName,
      ];
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          return require(candidates[i]);
        } catch (_) {
          // Try the next source/package layout.
        }
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createGodotDouyinSdk(options) {
    var settings = options || {};
    var targetRoot = settings.root || root || {};
    var tt = settings.tt || targetRoot.tt;
    var gameGlobal = settings.gameGlobal || targetRoot.GameGlobal;
    var capabilities = capabilitiesModule.detectCapabilities(tt);
    var sdk = {
      version: VERSION,
      platform: 'douyin-minigame',
      apiNamespace: 'tt',
      modules: Array.from(MODULES),
      response: responseModule,
      util: utilModule,
      capabilities: capabilities,
      storage: storageModule.createStorage({ tt: tt }),
      lifecycle: lifecycleModule.createLifecycle({ tt: tt }),
      system: systemModule.createSystem({ tt: tt }),
      logger: loggerModule.createLogger({ tt: tt }),
      update: updateModule.createUpdate({ tt: tt }),
      network: networkModule.createNetwork({ tt: tt }),
      canvas: canvasModule.createCanvas({ tt: tt }),
      canvasContext: canvasContextModule.createCanvasContextModule({ host: tt }),
      touch: touchModule.createTouch({ tt: tt }),
      keyboard: keyboardModule.createKeyboard({ tt: tt }),
      sensors: sensorsModule.createSensors({ tt: tt }),
      audio: audioModule.createAudioModule({ tt: tt }),
      openCapabilities: openCapabilitiesModule.createOpenCapabilities({ tt: tt }),
      getSnapshot: function () {
        return {
          version: VERSION,
          platform: 'douyin-minigame',
          apiNamespace: 'tt',
          modules: Array.from(MODULES),
          capabilities: Object.assign({}, capabilities),
          platformContract: contractModule.createPlatformSnapshot({
            platformId: 'douyin',
            apiNamespace: 'tt',
            capabilities: capabilities,
          }).value,
          stageDouyinA: {
            commercialBaseline: STAGE_DOUYIN_A.commercialBaseline,
            platformContract: STAGE_DOUYIN_A.platformContract,
          },
          stageDouyinB: {
            coreApi: STAGE_DOUYIN_B.coreApi,
            groups: Array.from(STAGE_DOUYIN_B.groups),
          },
        };
      },
    };

    if (gameGlobal) {
      gameGlobal.godotNamespace = gameGlobal.godotNamespace || {};
      gameGlobal.godotNamespace.sdk = sdk;
    }

    return sdk;
  }

  var exportsObject = {
    VERSION: VERSION,
    MODULES: MODULES,
    STAGE_DOUYIN_A: STAGE_DOUYIN_A,
    STAGE_DOUYIN_B: STAGE_DOUYIN_B,
    createGodotDouyinSdk: createGodotDouyinSdk,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinSdkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
