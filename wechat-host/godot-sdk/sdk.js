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
  var commonModule = typeof require === 'function'
    ? require('./common.js')
    : root.__jsbradgeGodotCommonModule;
  var responseModule = typeof require === 'function'
    ? require('./response.js')
    : root.__jsbradgeGodotResponseModule;
  var utilModule = typeof require === 'function'
    ? require('./util.js')
    : root.__jsbradgeGodotUtilModule;
  var utilsModule = typeof require === 'function'
    ? require('./utils.js')
    : root.__jsbradgeGodotUtilsModule;
  var lifecycleModule = typeof require === 'function'
    ? require('./lifecycle.js')
    : root.__jsbradgeGodotLifecycleModule;
  var updateModule = typeof require === 'function'
    ? require('./update.js')
    : root.__jsbradgeGodotUpdateModule;
  var fsModule = typeof require === 'function'
    ? require('./fs.js')
    : root.__jsbradgeGodotFileSystemModule;
  var resTypeModule = typeof require === 'function'
    ? require('./res-type.js')
    : root.__jsbradgeGodotResTypeModule;
  var fileInfoModule = typeof require === 'function'
    ? require('./file-info.js')
    : root.__jsbradgeGodotFileInfoModule;
  var resourceModule = typeof require === 'function'
    ? require('./resource.js')
    : root.__jsbradgeGodotResourceModule;
  var cacheModule = typeof require === 'function'
    ? require('./cache.js')
    : root.__jsbradgeGodotCacheModule;
  var storageModule = typeof require === 'function'
    ? require('./storage.js')
    : root.__jsbradgeGodotStorageModule;
  var networkModule = typeof require === 'function'
    ? require('./network.js')
    : root.__jsbradgeGodotNetworkModule;
  var canvasModule = typeof require === 'function'
    ? require('./canvas.js')
    : root.__jsbradgeGodotCanvasModule;
  var canvasContextModule = typeof require === 'function'
    ? require('./canvas-context.js')
    : root.__jsbradgeGodotCanvasContextModule;
  var wxApiModule = typeof require === 'function'
    ? require('./wx-api.js')
    : root.__jsbradgeGodotWxApiModule;
  var touchModule = typeof require === 'function'
    ? require('./touch/index.js')
    : root.__jsbradgeGodotTouchModule;
  var keyboardModule = typeof require === 'function'
    ? require('./keyboard.js')
    : root.__jsbradgeGodotKeyboardModule;
  var openDataModule = typeof require === 'function'
    ? require('./open-data.js')
    : root.__jsbradgeGodotOpenDataModule;
  var audioModule = typeof require === 'function'
    ? require('./audio/index.js')
    : root.__jsbradgeGodotAudioModule;
  var fontModule = typeof require === 'function'
    ? require('./font/index.js')
    : root.__jsbradgeGodotFontModule;
  var textureModule = typeof require === 'function'
    ? require('./texture.js')
    : root.__jsbradgeGodotTextureModule;
  var authModule = typeof require === 'function'
    ? require('./auth.js')
    : root.__jsbradgeGodotAuthModule;
  var userModule = typeof require === 'function'
    ? require('./user.js')
    : root.__jsbradgeGodotUserModule;
  var shareModule = typeof require === 'function'
    ? require('./share.js')
    : root.__jsbradgeGodotShareModule;
  var videoModule = typeof require === 'function'
    ? require('./media/video.js')
    : root.__jsbradgeGodotVideoModule;
  var recorderModule = typeof require === 'function'
    ? require('./media/recorder.js')
    : root.__jsbradgeGodotRecorderModule;
  var gameRecorderModule = typeof require === 'function'
    ? require('./media/game-recorder.js')
    : root.__jsbradgeGodotGameRecorderModule;
  var videoDecoderModule = typeof require === 'function'
    ? require('./media/video-decoder.js')
    : root.__jsbradgeGodotVideoDecoderModule;
  var cameraModule = typeof require === 'function'
    ? require('./media/camera.js')
    : root.__jsbradgeGodotCameraModule;
  var adModule = typeof require === 'function'
    ? require('./ad.js')
    : root.__jsbradgeGodotAdModule;
  var cloudModule = typeof require === 'function'
    ? require('./cloud.js')
    : root.__jsbradgeGodotCloudModule;
  var gameClubModule = typeof require === 'function'
    ? require('./game-club.js')
    : root.__jsbradgeGodotGameClubModule;
  var chatModule = typeof require === 'function'
    ? require('./chat.js')
    : root.__jsbradgeGodotChatModule;
  var bluetoothModule = typeof require === 'function'
    ? require('./bluetooth/index.js')
    : root.__jsbradgeGodotBluetoothModule;
  var tcpSocketModule = typeof require === 'function'
    ? require('./TCPSocket/index.js')
    : root.__jsbradgeGodotTCPSocketModule;
  var udpSocketModule = typeof require === 'function'
    ? require('./UDPSocket/index.js')
    : root.__jsbradgeGodotUDPSocketModule;
  var sensorsModule = typeof require === 'function'
    ? require('./gyroscope/index.js')
    : root.__jsbradgeGodotSensorsModule;

  var VERSION = '0.1.0';
  var STAGE_B = Object.freeze({
    coreApi: true,
    groups: [
      'lifecycle',
      'tasks',
      'logger',
      'update',
      'keyboard',
      'openData',
      'account',
      'share',
    ],
  });
  var STAGE_C = Object.freeze({
    mediaResource: true,
    groups: [
      'resourceTypes',
      'fileInfo',
      'cacheVerification',
      'audioLifecycle',
      'font',
      'texture',
      'gameRecorder',
      'videoDecoder',
    ],
  });
  var STAGE_D = Object.freeze({
    platformExtensions: true,
    groups: [
      'ad',
      'cloud',
      'bluetooth',
      'socket',
      'sensors',
      'gameClub',
      'chat',
    ],
  });
  var STAGE_E = Object.freeze({
    commercialAcceptance: false,
    wxApiMethods: 303,
    wxApiMethodTableCovered: true,
    wxApiSemanticCoverage: wxApiModule && typeof wxApiModule.createDefaultSemanticCoverage === 'function'
      ? wxApiModule.createDefaultSemanticCoverage()
      : null,
    matrixCommercialClosed: false,
    matrixClosed: false,
  });
  var MODULES = [
    'sdk',
    'common',
    'response',
    'util',
    'utils',
    'capabilities',
    'diagnostics',
    'logger',
    'lifecycle',
    'update',
    'fs',
    'resType',
    'fileInfo',
    'resource',
    'cache',
    'storage',
    'network',
    'canvas',
    'canvasContext',
    'wxApi',
    'touch',
    'keyboard',
    'openData',
    'audio',
    'font',
    'texture',
    'auth',
    'user',
    'share',
    'media',
    'ad',
    'cloud',
    'bluetooth',
    'tcpSocket',
    'udpSocket',
    'sensors',
    'gameClub',
    'chat',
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
    var gameGlobal = settings.gameGlobal || (targetRoot && targetRoot.GameGlobal);
    var diagnostics = settings.diagnostics || diagnosticsModule.createDiagnostics(settings.diagnosticsOptions);
    var capabilities = settings.capabilities || capabilitiesModule.detectCapabilities(wx, targetRoot);
    var logger = settings.logger || loggerModule.createLogger({
      root: targetRoot,
      wx: wx,
      diagnostics: diagnostics,
      source: 'godot-sdk',
    });
    var lifecycle = settings.lifecycle || lifecycleModule.createLifecycle({
      root: targetRoot,
      wx: wx,
      diagnostics: diagnostics,
    });
    var update = settings.update || updateModule.createUpdate({ wx: wx, diagnostics: diagnostics });
    var fileSystem = settings.fs || fsModule.createFileSystem({ wx: wx, diagnostics: diagnostics });
    var network = settings.network || networkModule.createNetwork({ wx: wx, diagnostics: diagnostics });
    var resType = settings.resType || resTypeModule;
    var fileInfo = settings.fileInfo || fileInfoModule.createFileInfoStore();
    var resource = settings.resource || resourceModule.createResource({
      fs: fileSystem,
      resType: resType,
      fileInfo: fileInfo,
    });
    var cache = settings.cache || cacheModule.createCache({
      fs: fileSystem,
      network: network,
      fileInfo: fileInfo,
    });
    var storage = settings.storage || storageModule.createStorage({ wx: wx, diagnostics: diagnostics });
    var canvas = settings.canvas || canvasModule.createCanvasModule({ root: targetRoot, wx: wx });
    var canvasContext = settings.canvasContext || canvasContextModule.createCanvasContextModule({ root: targetRoot, wx: wx });
    var wxApi = settings.wxApi || wxApiModule.createWxApi({ wx: wx });
    var touch = settings.touch || touchModule.createTouch({ wx: wx });
    var keyboard = settings.keyboard || keyboardModule.createKeyboard({ wx: wx, diagnostics: diagnostics });
    var openData = settings.openData || openDataModule.createOpenData({
      root: targetRoot,
      wx: wx,
      diagnostics: diagnostics,
    });
    var audio = settings.audio || audioModule.createAudioModule({ wx: wx });
    var font = settings.font || fontModule.createFont({ wx: wx });
    var texture = settings.texture || textureModule.createTexture({ resType: resType });
    var auth = settings.auth || authModule.createAuth({ wx: wx, diagnostics: diagnostics });
    var user = settings.user || userModule.createUser({ wx: wx, diagnostics: diagnostics });
    var share = settings.share || shareModule.createShare({ wx: wx, diagnostics: diagnostics });
    var media = settings.media || {
      video: videoModule.createVideo({ wx: wx }),
      recorder: recorderModule.createRecorder({ wx: wx }),
      camera: cameraModule.createCamera({ wx: wx }),
      gameRecorder: gameRecorderModule.createGameRecorder({ wx: wx }),
      videoDecoder: videoDecoderModule.createVideoDecoderModule({ wx: wx }),
    };
    var ad = settings.ad || adModule.createAd({ wx: wx });
    var cloud = settings.cloud || cloudModule.createCloud({ wx: wx });
    var bluetooth = settings.bluetooth || bluetoothModule.createBluetooth({ wx: wx });
    var tcpSocket = settings.tcpSocket || tcpSocketModule.createTCPSocketModule({ wx: wx });
    var udpSocket = settings.udpSocket || udpSocketModule.createUDPSocketModule({ wx: wx });
    var sensors = settings.sensors || sensorsModule.createSensors({ wx: wx });
    var gameClub = settings.gameClub || gameClubModule.createGameClub({ wx: wx });
    var chat = settings.chat || chatModule.createChat({ wx: wx });

    var sdk = {
      version: VERSION,
      platform: 'wechat-minigame',
      modules: MODULES.slice(),
      capabilities: capabilities,
      diagnostics: diagnostics,
      logger: logger,
      common: commonModule,
      response: responseModule,
      util: utilModule,
      utils: utilsModule,
      lifecycle: lifecycle,
      update: update,
      fs: fileSystem,
      resType: resType,
      fileInfo: fileInfo,
      resource: resource,
      cache: cache,
      storage: storage,
      network: network,
      canvas: canvas,
      canvasContext: canvasContext,
      wxApi: wxApi,
      touch: touch,
      keyboard: keyboard,
      openData: openData,
      audio: audio,
      font: font,
      texture: texture,
      auth: auth,
      user: user,
      share: share,
      media: media,
      ad: ad,
      cloud: cloud,
      bluetooth: bluetooth,
      tcpSocket: tcpSocket,
      udpSocket: udpSocket,
      sensors: sensors,
      gameClub: gameClub,
      chat: chat,
      getSnapshot: function () {
        return {
          version: VERSION,
          platform: 'wechat-minigame',
          modules: MODULES.slice(),
          capabilities: Object.assign({}, capabilities),
          diagnostics: diagnostics.getEntries(),
          stageB: {
            coreApi: STAGE_B.coreApi,
            groups: STAGE_B.groups.slice(),
          },
          stageC: {
            mediaResource: STAGE_C.mediaResource,
            groups: STAGE_C.groups.slice(),
          },
          stageD: {
            platformExtensions: STAGE_D.platformExtensions,
            groups: STAGE_D.groups.slice(),
          },
          stageE: {
            commercialAcceptance: STAGE_E.commercialAcceptance,
            wxApiMethods: STAGE_E.wxApiMethods,
            wxApiMethodTableCovered: STAGE_E.wxApiMethodTableCovered,
            wxApiSemanticCoverage: wxApi && typeof wxApi.getSemanticCoverage === 'function'
              ? wxApi.getSemanticCoverage().value
              : null,
            matrixCommercialClosed: STAGE_E.matrixCommercialClosed,
            matrixClosed: STAGE_E.matrixClosed,
          },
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
    STAGE_B: STAGE_B,
    STAGE_C: STAGE_C,
    STAGE_D: STAGE_D,
    STAGE_E: STAGE_E,
    createGodotWechatSdk: createGodotWechatSdk,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotSdkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
