const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const sdkDir = path.join(repoRoot, 'wechat-host', 'godot-sdk');
const stageCFiles = [
  'res-type.js',
  'file-info.js',
  'font/index.js',
  'texture.js',
  'media/video.js',
  'media/recorder.js',
  'media/camera.js',
  'media/game-recorder.js',
  'media/video-decoder.js',
];
const forbiddenTerms = [
  'Basketball',
  'JSGameManager',
  'JSBallBehaviour',
  'direct visual overlay',
  'marker fallback',
  'drawBasketball',
  'wechat-canvas-visual',
  'UnityManager',
];

for (const fileName of stageCFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist`);
  const source = fs.readFileSync(filePath, 'utf8');
  assert.doesNotThrow(() => new vm.Script(source, { filename: filePath }), `${fileName} should parse`);
  for (const forbiddenTerm of forbiddenTerms) {
    assert.equal(source.includes(forbiddenTerm), false, `${fileName} should not include ${forbiddenTerm}`);
  }
}

function createSandbox() {
  const files = new Map();
  const bytes = Buffer.from([1, 2, 3, 4]);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const audioInterruptionBeginHandlers = [];
  const audioInterruptionEndHandlers = [];
  const video = createNativeLifecycleObject('video', ['play', 'pause', 'stop', 'seek', 'requestFullScreen', 'exitFullScreen', 'destroy']);
  const recorder = createNativeLifecycleObject('recorder', ['start', 'stop', 'pause', 'resume']);
  const camera = createNativeLifecycleObject('camera', ['listenFrameChange', 'closeFrameChange', 'destroy', 'takePhoto']);
  const gameRecorder = createNativeLifecycleObject('gameRecorder', ['start', 'stop', 'pause', 'resume', 'abort']);
  const videoDecoder = createNativeLifecycleObject('videoDecoder', ['start', 'stop', 'seek', 'remove']);
  const wx = {
    env: {
      USER_DATA_PATH: 'wxfile://usr',
    },
    gameRecorder,
    video,
    recorder,
    camera,
    videoDecoder,
    rawAudios: [],
    getFileSystemManager() {
      return {
        mkdirSync() {},
        readFileSync(filePath, encoding) {
          const data = files.get(filePath);
          if (!data) {
            throw new Error(`missing file: ${filePath}`);
          }
          return encoding ? data.toString(encoding) : data;
        },
        writeFileSync(filePath, data) {
          files.set(filePath, Buffer.isBuffer(data) ? data : Buffer.from(data));
        },
        statSync(filePath) {
          const data = files.get(filePath);
          if (!data) {
            throw new Error(`missing file: ${filePath}`);
          }
          return { size: data.length };
        },
        accessSync(filePath) {
          if (!files.has(filePath)) {
            throw new Error(`missing file: ${filePath}`);
          }
        },
      };
    },
    downloadFile(options) {
      files.set(options.filePath, bytes);
      options.success({ statusCode: 200, tempFilePath: options.filePath });
      options.complete && options.complete({ errMsg: 'downloadFile:ok' });
      return {};
    },
    createInnerAudioContext() {
      const rawAudio = createRawAudio();
      this.rawAudios.push(rawAudio);
      return rawAudio;
    },
    onAudioInterruptionBegin(handler) {
      audioInterruptionBeginHandlers.push(handler);
    },
    offAudioInterruptionBegin(handler) {
      removeHandler(audioInterruptionBeginHandlers, handler);
    },
    onAudioInterruptionEnd(handler) {
      audioInterruptionEndHandlers.push(handler);
    },
    offAudioInterruptionEnd(handler) {
      removeHandler(audioInterruptionEndHandlers, handler);
    },
    triggerAudioInterruptionBegin(payload = {}) {
      for (const handler of audioInterruptionBeginHandlers.slice()) handler(payload);
    },
    triggerAudioInterruptionEnd(payload = {}) {
      for (const handler of audioInterruptionEndHandlers.slice()) handler(payload);
    },
    loadFont(fontPath) {
      assert.equal(fontPath, 'fonts/main.ttf');
      return 'MockFontFamily';
    },
    getTextLineHeight(options) {
      assert.equal(options.fontSize, 20);
      return 24;
    },
    createCanvas() {
      return {
        width: 960,
        height: 540,
        getContext(type) {
          if (type !== '2d') {
            return {};
          }
          return {
            font: '',
            measureText(text) {
              return { width: String(text).length * 10 };
            },
          };
        },
      };
    },
    getGameRecorder() {
      return gameRecorder;
    },
    createVideo(options) {
      video.options = options;
      return video;
    },
    getRecorderManager() {
      return recorder;
    },
    createCameraContext() {
      return camera;
    },
    operateGameRecorderVideo(options) {
      return { errMsg: 'operateGameRecorderVideo:ok', operation: options.operation, path: options.path };
    },
    createVideoDecoder(options) {
      videoDecoder.options = options;
      return videoDecoder;
    },
    getStorageSync() {},
    setStorageSync() {},
    removeStorageSync() {},
    onTouchStart() {},
    request() {},
    uploadFile() {},
  };

  const root = {
    console,
    setTimeout,
    clearTimeout,
    Buffer,
    Uint8Array,
    ArrayBuffer,
    Math,
    Date,
    GameGlobal: {},
    wx,
    __jsbradgeEmitRuntimeLog() {},
  };
  root.globalThis = root;

  const context = vm.createContext(root);
  const moduleCache = new Map();

  function loadModule(fileName) {
    const normalizedName = fileName.replace(/^\.\//, '');
    if (moduleCache.has(normalizedName)) {
      return moduleCache.get(normalizedName).exports;
    }

    const filePath = path.join(sdkDir, normalizedName);
    const source = fs.readFileSync(filePath, 'utf8');
    const module = { exports: {} };
    moduleCache.set(normalizedName, module);

    const previousModule = context.module;
    const previousExports = context.exports;
    const previousRequire = context.require;
    context.module = module;
    context.exports = module.exports;
    context.require = (request) => {
      if (request.startsWith('node:')) {
        return require(request);
      }
      return loadModule(request);
    };

    try {
      new vm.Script(source, { filename: filePath }).runInContext(context);
    } finally {
      context.module = previousModule;
      context.exports = previousExports;
      context.require = previousRequire;
    }

    return module.exports;
  }

  return { root, wx, loadModule, bytes, sha256 };
}

async function main() {
  const { root, wx, loadModule, bytes, sha256 } = createSandbox();
  loadModule('index.js');
  const sdk = root.__jsbradgeGodotSDK;

  assert.equal(sdk.getSnapshot().stageC.mediaResource, true);
  assert.ok(sdk.modules.includes('resType'));
  assert.ok(sdk.modules.includes('fileInfo'));
  assert.ok(sdk.modules.includes('font'));
  assert.ok(sdk.modules.includes('texture'));

  assert.equal(sdk.resType.classifyResourcePath('https://cdn.example.test/a.png').value.type, 'remote');
  assert.equal(sdk.resType.classifyResourcePath('data:image/png;base64,AQID').value.type, 'data');
  assert.equal(sdk.resource.resolve('https://cdn.example.test/a.png').value.type, 'remote');
  assert.equal(sdk.resource.resolve('user://save/a.json').value.type, 'user');
  assert.equal(sdk.resource.resolve('cache://hero.png').value.type, 'cache');
  assert.equal(sdk.resource.resolve('tmp/hero.png').value.type, 'temp');
  assert.equal(sdk.resource.resolve('res://textures/hero.png').value.type, 'package');

  assert.equal(sdk.fileInfo.add({ path: 'hero.png', size: bytes.length, sha256 }).ok, true);
  assert.equal(sdk.fileInfo.verifyFileInfo('hero.png', bytes).ok, true);
  const sizeMismatch = sdk.fileInfo.verifyFileInfo('hero.png', Buffer.from([1]));
  assert.equal(sizeMismatch.ok, false);
  assert.equal(sizeMismatch.code, 'FILE_INFO_SIZE_MISMATCH');

  const cacheResult = await sdk.cache.downloadToCache({
    url: 'https://cdn.example.test/hero.png',
    cacheKey: 'hero.png',
    size: bytes.length,
    sha256,
    contentType: 'image/png',
  });
  assert.equal(cacheResult.ok, true);
  assert.equal(cacheResult.value.fileInfo.verified, true);
  assert.equal(sdk.fileInfo.get(cacheResult.value.cachePath).value.sha256, sha256);

  let playCount = 0;
  let interruptionCount = 0;
  const audio = sdk.audio.createAudio({ src: 'audio/bgm.mp3', loop: true }).value;
  const rawAudio = wx.rawAudios[0];
  assert.match(audio.id, /^audio-/);
  assert.equal(audio.getState().value.src, 'audio/bgm.mp3');
  assert.equal(audio.getState().value.loop, true);
  assert.equal(audio.onPlay(() => { playCount += 1; }).ok, true);
  rawAudio.trigger('onPlay', {});
  assert.equal(playCount, 1);
  assert.equal(audio.getState().value.playing, true);
  const offInterruption = sdk.audio.onInterruptionBegin(() => { interruptionCount += 1; });
  wx.triggerAudioInterruptionBegin({ reason: 'system' });
  assert.equal(interruptionCount, 1);
  offInterruption.value();
  wx.triggerAudioInterruptionBegin({ reason: 'ignored' });
  assert.equal(interruptionCount, 1);
  assert.equal(audio.destroy().ok, true);
  assert.equal(sdk.audio.getAudio(audio.id).ok, false);

  let videoEndedCount = 0;
  const video = sdk.media.video.createVideo({ src: 'video/intro.mp4', width: 320 }).value;
  assert.equal(video.on('ended', () => { videoEndedCount += 1; }).ok, true);
  assert.equal(video.play().ok, true);
  wx.video.trigger('ended', {});
  assert.equal(videoEndedCount, 1);
  assert.equal(video.seek(2.5).ok, true);
  assert.equal(video.destroy().ok, true);
  assert.equal(video.play().code, 'MEDIA_OBJECT_DESTROYED');

  let recorderPauseCount = 0;
  const recorderManager = sdk.media.recorder.getRecorderManager().value;
  const offRecorderPause = recorderManager.on('pause', () => { recorderPauseCount += 1; });
  assert.equal(offRecorderPause.ok, true);
  recorderManager.start({ duration: 10 });
  assert.equal(recorderManager.pause().ok, true);
  wx.recorder.trigger('pause', {});
  assert.equal(recorderPauseCount, 1);
  offRecorderPause.value();
  wx.recorder.trigger('pause', {});
  assert.equal(recorderPauseCount, 1);
  assert.equal(recorderManager.resume().ok, true);
  assert.equal(recorderManager.stop().ok, true);

  let cameraStopCount = 0;
  const camera = sdk.media.camera.createCamera().value;
  assert.equal(camera.on('stop', () => { cameraStopCount += 1; }).ok, true);
  assert.equal(camera.listenFrameChange().ok, true);
  wx.camera.trigger('stop', {});
  assert.equal(cameraStopCount, 1);
  assert.equal(camera.closeFrameChange().ok, true);
  assert.equal(camera.destroy().ok, true);

  assert.equal(sdk.font.loadFont('fonts/main.ttf').value.family, 'MockFontFamily');
  const lineHeight = sdk.font.getTextLineHeight({ fontSize: 20 }).value;
  assert.equal(lineHeight.lineHeight, 24);
  assert.equal(lineHeight.fallback, false);
  assert.equal(sdk.font.measureText({ text: 'AB', fontSize: 20 }).value.width, 20);

  const plan = sdk.texture.createTextureUploadPlan({
    source: 'res://textures/hero.png',
    width: 64,
    height: 64,
    format: 'rgba8',
  }).value;
  assert.equal(plan.owner, 'godot');
  assert.equal(plan.resourceType, 'package');
  assert.equal(plan.width, 64);
  const redrawResult = sdk.texture.assertNoBusinessRedraw({ gameplay: true });
  assert.equal(redrawResult.ok, false);
  assert.equal(redrawResult.code, 'TEXTURE_BUSINESS_REDRAW_FORBIDDEN');

  let recorderStartCount = 0;
  const recorder = sdk.media.gameRecorder.getGameRecorder().value;
  assert.equal(recorder.on('start', () => { recorderStartCount += 1; }).ok, true);
  recorder.start({ duration: 5 });
  wx.gameRecorder.trigger('start', {});
  assert.equal(recorderStartCount, 1);
  assert.equal(sdk.media.gameRecorder.operateGameRecorderVideo({
    operation: 'share',
    path: 'tmp/rec.mp4',
  }).value.operation, 'share');

  let decoderEndedCount = 0;
  const decoder = sdk.media.videoDecoder.createVideoDecoder({ source: 'video/a.mp4' }).value;
  assert.equal(decoder.on('ended', () => { decoderEndedCount += 1; }).ok, true);
  decoder.start();
  wx.videoDecoder.trigger('ended', {});
  assert.equal(decoderEndedCount, 1);
  assert.equal(decoder.getState().value.started, true);

  console.log('[godot-wechat-media-resource-stage-c] regression passed');
}

function createRawAudio() {
  const handlers = {};
  const rawAudio = {
    src: '',
    loop: false,
    destroyed: false,
    playCalled: 0,
    pauseCalled: 0,
    stopCalled: 0,
    play() {
      this.playCalled += 1;
    },
    pause() {
      this.pauseCalled += 1;
    },
    stop() {
      this.stopCalled += 1;
    },
    seek(position) {
      this.seekPosition = position;
    },
    destroy() {
      this.destroyed = true;
    },
    trigger(eventName, payload) {
      for (const handler of (handlers[eventName] || []).slice()) {
        handler(payload);
      }
    },
  };

  for (const name of ['Play', 'Pause', 'Stop', 'Ended', 'Error', 'Waiting', 'Canplay', 'Seeking', 'Seeked']) {
    rawAudio[`on${name}`] = function register(handler) {
      const key = `on${name}`;
      handlers[key] = handlers[key] || [];
      handlers[key].push(handler);
    };
    rawAudio[`off${name}`] = function unregister(handler) {
      removeHandler(handlers[`on${name}`] || [], handler);
    };
  }

  return rawAudio;
}

function createNativeLifecycleObject(kind, methods) {
  const handlers = {};
  const object = {
    kind,
    methodCalls: [],
    trigger(eventName, payload) {
      for (const handler of (handlers[eventName] || []).slice()) {
        handler(payload);
      }
    },
  };

  for (const method of methods) {
    object[method] = function call(options) {
      object.methodCalls.push({ method, options });
      return { errMsg: `${method}:ok` };
    };
  }

  for (const eventName of ['start', 'stop', 'pause', 'resume', 'abort', 'error', 'ended', 'timeUpdate']) {
    const suffix = eventName.charAt(0).toUpperCase() + eventName.slice(1);
    object[`on${suffix}`] = function register(handler) {
      handlers[eventName] = handlers[eventName] || [];
      handlers[eventName].push(handler);
    };
    object[`off${suffix}`] = function unregister(handler) {
      removeHandler(handlers[eventName] || [], handler);
    };
  }

  return object;
}

function removeHandler(handlers, handler) {
  const index = handlers.indexOf(handler);
  if (index >= 0) {
    handlers.splice(index, 1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
