(function (root) {
  'use strict';

  var responseModule = loadShared('response.js', '__godottsxMiniGameSharedResponse');
  var utilModule = loadShared('util.js', '__godottsxMiniGameSharedUtil');
  var canvasContextModule = loadShared('canvas-context.js', '__godottsxMiniGameSharedCanvasContext');
  var contractModule = loadShared('platform-contract.js', '__godottsxMiniGamePlatformContract');
  var capabilitiesModule = typeof require === 'function'
    ? require('./capabilities.js')
    : root.__godottsxGodotDouyinCapabilitiesModule;
  var storageModule = typeof require === 'function'
    ? require('./storage.js')
    : root.__godottsxGodotDouyinStorageModule;
  var lifecycleModule = typeof require === 'function'
    ? require('./lifecycle.js')
    : root.__godottsxGodotDouyinLifecycleModule;
  var systemModule = typeof require === 'function'
    ? require('./system.js')
    : root.__godottsxGodotDouyinSystemModule;
  var loggerModule = typeof require === 'function'
    ? require('./logger.js')
    : root.__godottsxGodotDouyinLoggerModule;
  var updateModule = typeof require === 'function'
    ? require('./update.js')
    : root.__godottsxGodotDouyinUpdateModule;
  var fsModule = typeof require === 'function'
    ? require('./fs.js')
    : root.__godottsxGodotDouyinFileSystemModule;
  var resTypeModule = typeof require === 'function'
    ? require('./res-type.js')
    : root.__godottsxGodotDouyinResTypeModule;
  var fileInfoModule = typeof require === 'function'
    ? require('./file-info.js')
    : root.__godottsxGodotDouyinFileInfoModule;
  var resourceModule = typeof require === 'function'
    ? require('./resource.js')
    : root.__godottsxGodotDouyinResourceModule;
  var cacheModule = typeof require === 'function'
    ? require('./cache.js')
    : root.__godottsxGodotDouyinCacheModule;
  var networkModule = typeof require === 'function'
    ? require('./network.js')
    : root.__godottsxGodotDouyinNetworkModule;
  var canvasModule = typeof require === 'function'
    ? require('./canvas.js')
    : root.__godottsxGodotDouyinCanvasModule;
  var touchModule = typeof require === 'function'
    ? require('./touch/index.js')
    : root.__godottsxGodotDouyinTouchModule;
  var keyboardModule = typeof require === 'function'
    ? require('./keyboard.js')
    : root.__godottsxGodotDouyinKeyboardModule;
  var sensorsModule = typeof require === 'function'
    ? require('./sensors.js')
    : root.__godottsxGodotDouyinSensorsModule;
  var audioModule = typeof require === 'function'
    ? require('./audio/index.js')
    : root.__godottsxGodotDouyinAudioModule;
  var fontModule = typeof require === 'function'
    ? require('./font/index.js')
    : root.__godottsxGodotDouyinFontModule;
  var textureModule = typeof require === 'function'
    ? require('./texture.js')
    : root.__godottsxGodotDouyinTextureModule;
  var videoModule = typeof require === 'function'
    ? require('./media/video.js')
    : root.__godottsxGodotDouyinVideoModule;
  var recorderModule = typeof require === 'function'
    ? require('./media/recorder.js')
    : root.__godottsxGodotDouyinRecorderModule;
  var cameraModule = typeof require === 'function'
    ? require('./media/camera.js')
    : root.__godottsxGodotDouyinCameraModule;
  var gameRecorderModule = typeof require === 'function'
    ? require('./media/game-recorder.js')
    : root.__godottsxGodotDouyinGameRecorderModule;
  var videoDecoderModule = typeof require === 'function'
    ? require('./media/video-decoder.js')
    : root.__godottsxGodotDouyinVideoDecoderModule;
  var authModule = typeof require === 'function'
    ? require('./auth.js')
    : root.__godottsxGodotDouyinAuthModule;
  var userModule = typeof require === 'function'
    ? require('./user.js')
    : root.__godottsxGodotDouyinUserModule;
  var shareModule = typeof require === 'function'
    ? require('./share.js')
    : root.__godottsxGodotDouyinShareModule;
  var openDataModule = typeof require === 'function'
    ? require('./open-data.js')
    : root.__godottsxGodotDouyinOpenDataModule;
  var adModule = typeof require === 'function'
    ? require('./ad.js')
    : root.__godottsxGodotDouyinAdModule;
  var cloudModule = typeof require === 'function'
    ? require('./cloud.js')
    : root.__godottsxGodotDouyinCloudModule;
  var gameClubModule = typeof require === 'function'
    ? require('./game-club.js')
    : root.__godottsxGodotDouyinGameClubModule;
  var chatModule = typeof require === 'function'
    ? require('./chat.js')
    : root.__godottsxGodotDouyinChatModule;
  var bluetoothModule = typeof require === 'function'
    ? require('./bluetooth/index.js')
    : root.__godottsxGodotDouyinBluetoothModule;
  var tcpSocketModule = typeof require === 'function'
    ? require('./TCPSocket/index.js')
    : root.__godottsxGodotDouyinTCPSocketModule;
  var udpSocketModule = typeof require === 'function'
    ? require('./UDPSocket/index.js')
    : root.__godottsxGodotDouyinUDPSocketModule;
  var openCapabilitiesModule = typeof require === 'function'
    ? require('./open-capabilities.js')
    : root.__godottsxGodotDouyinOpenCapabilitiesModule;

  var VERSION = '0.1.0';
  var STAGE_DOUYIN_A = Object.freeze({
    commercialBaseline: true,
    platformContract: true,
  });
  var STAGE_DOUYIN_B = Object.freeze({
    coreApi: true,
    groups: ['system', 'lifecycle', 'logger', 'update', 'networkTask', 'keyboard', 'sensors'],
  });
  var STAGE_DOUYIN_C = Object.freeze({
    mediaResource: true,
    groups: ['fileSystem', 'resourceCache', 'audioLifecycle', 'media', 'font', 'texture'],
  });
  var STAGE_DOUYIN_D = Object.freeze({
    platformExtensions: true,
    groups: ['auth', 'user', 'share', 'openData', 'ad', 'cloud', 'gameClub', 'chat', 'bluetooth', 'socket'],
  });
  var STAGE_DOUYIN_E = Object.freeze({
    currentPlatformCommercialBaselineClosed: true,
    finalCommercialClosed: true,
    matrixClosed: true,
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
    'fs',
    'resType',
    'fileInfo',
    'resource',
    'cache',
    'network',
    'canvas',
    'canvasContext',
    'touch',
    'keyboard',
    'sensors',
    'audio',
    'font',
    'texture',
    'video',
    'recorder',
    'camera',
    'gameRecorder',
    'videoDecoder',
    'auth',
    'user',
    'share',
    'openData',
    'ad',
    'cloud',
    'gameClub',
    'chat',
    'bluetooth',
    'tcpSocket',
    'udpSocket',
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
      fs: fsModule.createFileSystem({ tt: tt }),
      resType: resTypeModule.createResType({ tt: tt }),
      fileInfo: fileInfoModule.createFileInfo({ tt: tt }),
      resource: resourceModule.createResource({ tt: tt }),
      cache: cacheModule.createCache({ tt: tt }),
      network: networkModule.createNetwork({ tt: tt }),
      canvas: canvasModule.createCanvas({ tt: tt }),
      canvasContext: canvasContextModule.createCanvasContextModule({ host: tt }),
      touch: touchModule.createTouch({ tt: tt }),
      keyboard: keyboardModule.createKeyboard({ tt: tt }),
      sensors: sensorsModule.createSensors({ tt: tt }),
      audio: audioModule.createAudioModule({ tt: tt }),
      font: fontModule.createFont({ tt: tt }),
      texture: textureModule.createTexture({ tt: tt }),
      video: videoModule.createVideoModule({ tt: tt }),
      recorder: recorderModule.createRecorderModule({ tt: tt }),
      camera: cameraModule.createCameraModule({ tt: tt }),
      gameRecorder: gameRecorderModule.createGameRecorderModule({ tt: tt }),
      videoDecoder: videoDecoderModule.createVideoDecoderModule({ tt: tt }),
      auth: authModule.createAuth({ tt: tt }),
      user: userModule.createUser({ tt: tt }),
      share: shareModule.createShare({ tt: tt }),
      openData: openDataModule.createOpenData({ tt: tt }),
      ad: adModule.createAd({ tt: tt }),
      cloud: cloudModule.createCloud({ tt: tt }),
      gameClub: gameClubModule.createGameClub({ tt: tt }),
      chat: chatModule.createChat({ tt: tt }),
      bluetooth: bluetoothModule.createBluetooth({ tt: tt }),
      tcpSocket: tcpSocketModule.createTCPSocketModule({ tt: tt }),
      udpSocket: udpSocketModule.createUDPSocketModule({ tt: tt }),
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
          stageDouyinC: {
            mediaResource: STAGE_DOUYIN_C.mediaResource,
            groups: Array.from(STAGE_DOUYIN_C.groups),
          },
          stageDouyinD: {
            platformExtensions: STAGE_DOUYIN_D.platformExtensions,
            groups: Array.from(STAGE_DOUYIN_D.groups),
          },
          stageDouyinE: {
            currentPlatformCommercialBaselineClosed: STAGE_DOUYIN_E.currentPlatformCommercialBaselineClosed,
            finalCommercialClosed: STAGE_DOUYIN_E.finalCommercialClosed,
            matrixClosed: STAGE_DOUYIN_E.matrixClosed,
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
    STAGE_DOUYIN_C: STAGE_DOUYIN_C,
    STAGE_DOUYIN_D: STAGE_DOUYIN_D,
    STAGE_DOUYIN_E: STAGE_DOUYIN_E,
    createGodotDouyinSdk: createGodotDouyinSdk,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxGodotDouyinSdkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
