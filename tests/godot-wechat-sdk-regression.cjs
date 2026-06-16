const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const sdkDir = path.join(repoRoot, 'wechat-host', 'godot-sdk');
const sdkFiles = [
  'index.js',
  'sdk.js',
  'common.js',
  'response.js',
  'util.js',
  'utils.js',
  'capabilities.js',
  'diagnostics.js',
  'logger.js',
  'lifecycle.js',
  'update.js',
  'fs.js',
  'res-type.js',
  'file-info.js',
  'resource.js',
  'cache.js',
  'storage.js',
  'network.js',
  'canvas.js',
  'canvas-context.js',
  'wx-api-methods.js',
  'wx-api.js',
  'touch/index.js',
  'keyboard.js',
  'open-data.js',
  'audio/index.js',
  'font/index.js',
  'texture.js',
  'auth.js',
  'user.js',
  'share.js',
  'media/video.js',
  'media/recorder.js',
  'media/game-recorder.js',
  'media/video-decoder.js',
  'media/camera.js',
  'ad.js',
  'cloud.js',
  'game-club.js',
  'chat.js',
  'bluetooth/index.js',
  'TCPSocket/index.js',
  'UDPSocket/index.js',
  'gyroscope/index.js',
];
const forbiddenTerms = [
  'Basketball',
  'JSGameManager',
  'JSBallBehaviour',
  'direct visual overlay',
  'marker fallback',
  'drawBasketball',
  'wechat-canvas-visual',
];

for (const fileName of sdkFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist`);

  const source = fs.readFileSync(filePath, 'utf8');
  assert.doesNotThrow(() => new vm.Script(source, { filename: filePath }), `${fileName} should parse`);

  for (const forbiddenTerm of forbiddenTerms) {
    assert.equal(
      source.includes(forbiddenTerm),
      false,
      `${fileName} should not include forbidden term ${forbiddenTerm}`,
    );
  }
}

function createSandbox(options = {}) {
  const runtimeLogs = [];
  const storage = new Map();
  const root = {
    console,
    setTimeout,
    clearTimeout,
    GameGlobal: {},
    wx: {
      getFileSystemManager() {
        return {};
      },
      getStorageSync(key) {
        return storage.get(key);
      },
      setStorageSync(key, value) {
        storage.set(key, value);
      },
      removeStorageSync(key) {
        storage.delete(key);
      },
      onTouchStart() {},
      createCanvas() {
        return { width: 640, height: 480 };
      },
      createInnerAudioContext() {
        return {};
      },
      request() {},
      downloadFile() {},
      uploadFile() {},
      getUserInfo() {},
      shareAppMessage() {},
      showShareMenu() {},
      getRecorderManager() {
        return {};
      },
      createVideo() {
        return {};
      },
    },
    __jsbradgeEmitRuntimeLog:
      options.emitRuntimeLog ||
      function emitRuntimeLog(level, source, payload) {
        runtimeLogs.push({ level, source, payload });
      },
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
    context.require = (request) => loadModule(request);

    try {
      new vm.Script(source, { filename: filePath }).runInContext(context);
    } finally {
      context.module = previousModule;
      context.exports = previousExports;
      context.require = previousRequire;
    }

    return module.exports;
  }

  return { context, loadModule, runtimeLogs, root };
}

async function assertNotSettledAfterTimer(promise, message) {
  var settled = false;
  promise.then(
    function () {
      settled = true;
    },
    function () {
      settled = true;
    },
  );
  await Promise.resolve();
  assert.equal(settled, false, message);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function assertPendingAfterDelay(promise, message) {
  const result = await Promise.race([
    promise,
    delay(20).then(() => 'pending'),
  ]);
  assert.equal(result, 'pending', message);
}

async function main() {
const { context, loadModule, runtimeLogs, root } = createSandbox();
loadModule('index.js');

assert.ok(root.__jsbradgeGodotSDK, 'SDK should mount on globalThis.__jsbradgeGodotSDK');
assert.strictEqual(root.GameGlobal.godotNamespace.sdk.version, '0.1.0');
assert.ok(root.__jsbradgeGodotSDK.logger);
assert.equal(
  root.GameGlobal.godotNamespace.sdk,
  root.__jsbradgeGodotSDK,
  'SDK should mount on GameGlobal.godotNamespace.sdk',
);

const factorySandbox = createSandbox();
const factorySdkModule = factorySandbox.loadModule('sdk.js');
const factoryRoot = { GameGlobal: {} };
const factorySdk = factorySdkModule.createGodotWechatSdk({
  root: factoryRoot,
  wx: factorySandbox.root.wx,
});
assert.equal(
  factoryRoot.GameGlobal.godotNamespace.sdk,
  factorySdk,
  'factory should mount SDK on root.GameGlobal.godotNamespace.sdk when gameGlobal is omitted',
);

const snapshot = root.__jsbradgeGodotSDK.getSnapshot();
assert.equal(snapshot.version, '0.1.0');
assert.equal(snapshot.platform, 'wechat-minigame');
assert.ok(snapshot.modules.includes('sdk'), 'snapshot modules should include sdk');
assert.ok(snapshot.modules.includes('logger'), 'snapshot modules should include logger');
assert.ok(snapshot.modules.includes('media'), 'snapshot modules should include media');
assert.ok(snapshot.modules.includes('fileInfo'), 'snapshot modules should include fileInfo');
assert.ok(snapshot.modules.includes('font'), 'snapshot modules should include font');
assert.ok(snapshot.modules.includes('wxApi'), 'snapshot modules should include wxApi');
assert.ok(snapshot.modules.includes('canvasContext'), 'snapshot modules should include canvasContext');
assert.ok(snapshot.modules.includes('bluetooth'), 'snapshot modules should include bluetooth');
assert.ok(snapshot.modules.includes('tcpSocket'), 'snapshot modules should include tcpSocket');
assert.equal(snapshot.capabilities.storage, true);
assert.equal(snapshot.capabilities.canvas, true);
assert.equal(snapshot.stageC.mediaResource, true);
assert.equal(snapshot.stageD.platformExtensions, true);
assert.equal(snapshot.stageE.commercialAcceptance, true);
assert.equal(snapshot.stageE.wxApiMethods, 303);
assert.equal(snapshot.stageE.wxApiSemanticCoverage.total, 303);
assert.equal(snapshot.stageE.wxApiSemanticCoverage.commercialClosed, true);
assert.equal(snapshot.stageE.wxApiSemanticCoverage.methodTableOnlyCount, 0);
assert.equal(snapshot.stageE.matrixCommercialClosed, true);
assert.equal(snapshot.stageE.matrixClosed, true);

assert.equal(root.__jsbradgeGodotSDK.storage.setJson('profile', { level: 3 }).ok, true);
assert.deepEqual(JSON.parse(JSON.stringify(root.__jsbradgeGodotSDK.storage.getJson('profile').value)), { level: 3 });
assert.equal(root.__jsbradgeGodotSDK.resource.resolve('user://save.json').value.kind, 'user');
const userResource = root.__jsbradgeGodotSDK.resource.resolve('user://save.json');
assert.equal(userResource.ok, true);
assert.equal(userResource.value.path, 'user://save.json');
assert.match(userResource.value.localPath, /save\.json$/);
assert.equal(root.__jsbradgeGodotSDK.canvas.getViewport().ok, true);
assert.equal((await root.__jsbradgeGodotSDK.auth.authorize({ scope: 'scope.userInfo' })).ok, false);
assert.equal((await root.__jsbradgeGodotSDK.user.getUserProfile({ desc: 'test' })).ok, false);
assert.equal(root.__jsbradgeGodotSDK.media.camera.createCamera().ok, false);

assert.ok(
  runtimeLogs.some((entry) => entry.payload && entry.payload.event === 'godot-sdk-ready'),
  'runtime logs should include godot-sdk-ready',
);
assert.ok(
  !root.__jsbradgeGodotSDK.diagnostics
    .getEntries()
    .some((entry) => entry.payload && entry.payload.event === 'godot-sdk-ready'),
  'diagnostics should not include successfully forwarded godot-sdk-ready logs',
);

assert.equal(context.globalThis.__jsbradgeGodotSDK, root.__jsbradgeGodotSDK);

const reuseSandbox = createSandbox();
const existingSdk = {
  marker: 'existing-sdk',
  logger: {
    info() {},
  },
};
reuseSandbox.root.GameGlobal.godotNamespace = { preserved: true, sdk: existingSdk };

const reusedExport = reuseSandbox.loadModule('index.js');

assert.equal(
  reuseSandbox.root.__jsbradgeGodotSDK,
  existingSdk,
  'existing SDK should mount on globalThis.__jsbradgeGodotSDK',
);
assert.equal(
  reuseSandbox.root.GameGlobal.godotNamespace.sdk,
  existingSdk,
  'existing SDK should remain mounted on GameGlobal.godotNamespace.sdk',
);
assert.equal(
  reuseSandbox.root.GameGlobal.godotNamespace.preserved,
  true,
  'existing GameGlobal.godotNamespace fields should be preserved',
);
assert.equal(reusedExport, existingSdk, 'existing SDK should be exported from CommonJS entry');

const throwingSandbox = createSandbox({
  emitRuntimeLog() {
    throw new Error('boom');
  },
});
throwingSandbox.loadModule('index.js');

const logForwardFailure = throwingSandbox.root.__jsbradgeGodotSDK.diagnostics
  .getEntries()
  .find((entry) => entry.level === 'error' && entry.source === 'godot-sdk-log-forward-failed');

assert.ok(logForwardFailure, 'emitter failures should be recorded in diagnostics');
assert.match(logForwardFailure.payload.error.message, /boom/);
assert.equal(logForwardFailure.payload.error.code, 'Error');
assert.equal(logForwardFailure.payload.source, 'godot-sdk');

const authFailSandbox = createSandbox();
authFailSandbox.root.wx.authorize = function authorize(options) {
  options.fail({ errMsg: 'authorize:fail' });
};
authFailSandbox.loadModule('index.js');
const authFailResult = await authFailSandbox.root.__jsbradgeGodotSDK.auth.authorize({ scope: 'scope.userInfo' });
assert.equal(authFailResult.ok, false);
assert.equal(authFailResult.code, 'WX_AUTHORIZE_FAILED');
assert.ok(
  authFailSandbox.root.__jsbradgeGodotSDK.diagnostics
    .getEntries()
    .some((entry) => entry.level === 'error' && entry.source === 'godot-sdk-auth-authorize'),
  'auth fail callback should record diagnostics',
);

const userFailSandbox = createSandbox();
userFailSandbox.root.wx.getUserProfile = function getUserProfile(options) {
  options.fail({ errMsg: 'getUserProfile:fail' });
};
userFailSandbox.loadModule('index.js');
const userFailResult = await userFailSandbox.root.__jsbradgeGodotSDK.user.getUserProfile({ desc: 'test' });
assert.equal(userFailResult.ok, false);
assert.equal(userFailResult.code, 'WX_USER_PROFILE_FAILED');
assert.ok(
  userFailSandbox.root.__jsbradgeGodotSDK.diagnostics
    .getEntries()
    .some((entry) => entry.level === 'error' && entry.source === 'godot-sdk-user-profile'),
  'user fail callback should record diagnostics',
);

const authRejectSandbox = createSandbox();
authRejectSandbox.root.wx.authorize = function authorize() {
  return Promise.reject({ errMsg: 'authorize:reject' });
};
authRejectSandbox.loadModule('index.js');
const authRejectResult = await authRejectSandbox.root.__jsbradgeGodotSDK.auth.authorize({ scope: 'scope.userInfo' });
assert.equal(authRejectResult.ok, false);
assert.equal(authRejectResult.code, 'WX_AUTHORIZE_FAILED');
assert.ok(
  authRejectSandbox.root.__jsbradgeGodotSDK.diagnostics
    .getEntries()
    .some((entry) => entry.level === 'error' && entry.source === 'godot-sdk-auth-authorize'),
  'auth promise reject should record diagnostics',
);

const userRejectSandbox = createSandbox();
userRejectSandbox.root.wx.getUserProfile = function getUserProfile() {
  return Promise.reject({ errMsg: 'getUserProfile:reject' });
};
userRejectSandbox.loadModule('index.js');
const userRejectResult = await userRejectSandbox.root.__jsbradgeGodotSDK.user.getUserProfile({ desc: 'test' });
assert.equal(userRejectResult.ok, false);
assert.equal(userRejectResult.code, 'WX_USER_PROFILE_FAILED');
assert.ok(
  userRejectSandbox.root.__jsbradgeGodotSDK.diagnostics
    .getEntries()
    .some((entry) => entry.level === 'error' && entry.source === 'godot-sdk-user-profile'),
  'user promise reject should record diagnostics',
);

const shareFailSandbox = createSandbox();
shareFailSandbox.root.wx.shareAppMessage = function shareAppMessage(options) {
  options.fail({ errMsg: 'shareAppMessage:fail' });
};
shareFailSandbox.root.wx.showShareMenu = function showShareMenu(options) {
  options.fail({ errMsg: 'showShareMenu:fail' });
};
shareFailSandbox.loadModule('index.js');
const shareAppFailResult = await shareFailSandbox.root.__jsbradgeGodotSDK.share.shareAppMessage({ title: 'test' });
assert.equal(shareAppFailResult.ok, false);
assert.equal(shareAppFailResult.code, 'WX_SHARE_APP_MESSAGE_FAILED');
const shareFailResult = await shareFailSandbox.root.__jsbradgeGodotSDK.share.showShareMenu({ withShareTicket: true });
assert.equal(shareFailResult.ok, false);
assert.equal(shareFailResult.code, 'WX_SHOW_SHARE_MENU_FAILED');

const shareNoCallbackSandbox = createSandbox();
const shareNoCallbackCalls = [];
shareNoCallbackSandbox.root.wx.shareAppMessage = function shareAppMessage(options) {
  shareNoCallbackCalls.push({ api: 'shareAppMessage', options });
  return undefined;
};
shareNoCallbackSandbox.root.wx.showShareMenu = function showShareMenu(options) {
  shareNoCallbackCalls.push({ api: 'showShareMenu', options });
  return undefined;
};
shareNoCallbackSandbox.loadModule('index.js');
const shareNoCallbackPromise = shareNoCallbackSandbox.root.__jsbradgeGodotSDK.share.shareAppMessage({
  title: 'test',
});
await assertPendingAfterDelay(shareNoCallbackPromise, 'shareAppMessage should stay pending without callbacks');
const shareMenuNoCallbackPromise = shareNoCallbackSandbox.root.__jsbradgeGodotSDK.share.showShareMenu({
  withShareTicket: true,
});
await assertPendingAfterDelay(shareMenuNoCallbackPromise, 'showShareMenu should stay pending without callbacks');
assert.deepEqual(
  shareNoCallbackCalls.map((call) => call.api),
  ['shareAppMessage', 'showShareMenu'],
);

const requestStatusSandbox = createSandbox();
requestStatusSandbox.root.wx.request = function request(options) {
  options.success({ statusCode: 500, data: { error: 'server' }, header: { trace: '1' } });
};
requestStatusSandbox.loadModule('index.js');
assert.equal(typeof requestStatusSandbox.root.__jsbradgeGodotSDK.network.uploadFile, 'function');
const requestStatusResult = await requestStatusSandbox.root.__jsbradgeGodotSDK.network.request({ url: 'https://example.test' });
assert.equal(requestStatusResult.ok, false);
assert.equal(requestStatusResult.code, 'HTTP_STATUS_ERROR');
assert.equal(requestStatusResult.detail.statusCode, 500);

const requestMissingStatusSandbox = createSandbox();
requestMissingStatusSandbox.root.wx.request = function request(options) {
  options.success({ data: { ok: true }, header: { trace: 'missing-status' } });
};
requestMissingStatusSandbox.loadModule('index.js');
const requestMissingStatusResult = await requestMissingStatusSandbox.root.__jsbradgeGodotSDK.network.request({
  url: 'https://example.test',
});
assert.equal(requestMissingStatusResult.ok, true);
assert.deepEqual(requestMissingStatusResult.value.data, { ok: true });
assert.deepEqual(requestMissingStatusResult.value.header, { trace: 'missing-status' });

const downloadStatusSandbox = createSandbox();
downloadStatusSandbox.root.wx.downloadFile = function downloadFile(options) {
  options.success({ statusCode: 500, data: { error: 'server' }, tempFilePath: 'tmp/hero.png' });
};
downloadStatusSandbox.loadModule('index.js');
const downloadStatusResult = await downloadStatusSandbox.root.__jsbradgeGodotSDK.network.downloadFile({
  url: 'https://example.test/hero.png',
});
assert.equal(downloadStatusResult.ok, false);
assert.equal(downloadStatusResult.code, 'HTTP_STATUS_ERROR');
assert.equal(downloadStatusResult.message, 'HTTP status 500');
assert.equal(downloadStatusResult.detail.statusCode, 500);
assert.deepEqual(downloadStatusResult.detail.data, { error: 'server' });

const requestFailSandbox = createSandbox();
requestFailSandbox.root.wx.request = function request(options) {
  options.fail({ errMsg: 'request:fail' });
};
requestFailSandbox.loadModule('index.js');
const requestFailResult = await requestFailSandbox.root.__jsbradgeGodotSDK.network.request({ url: 'https://example.test' });
assert.equal(requestFailResult.ok, false);
assert.equal(requestFailResult.code, 'WX_REQUEST_FAILED');

const uploadSuccessSandbox = createSandbox();
uploadSuccessSandbox.root.wx.uploadFile = function uploadFile(options) {
  options.success({ statusCode: 200, data: '{"ok":true}' });
};
uploadSuccessSandbox.loadModule('index.js');
const uploadSuccessResult = await uploadSuccessSandbox.root.__jsbradgeGodotSDK.network.uploadFile({
  url: 'https://example.test/upload',
  filePath: 'tmp/hero.png',
  name: 'file',
});
assert.equal(uploadSuccessResult.ok, true);
assert.equal(uploadSuccessResult.value.statusCode, 200);

const uploadFailSandbox = createSandbox();
uploadFailSandbox.root.wx.uploadFile = function uploadFile(options) {
  options.fail({ errMsg: 'uploadFile:fail' });
};
uploadFailSandbox.loadModule('index.js');
const uploadFailResult = await uploadFailSandbox.root.__jsbradgeGodotSDK.network.uploadFile({
  url: 'https://example.test/upload',
  filePath: 'tmp/hero.png',
  name: 'file',
});
assert.equal(uploadFailResult.ok, false);
assert.equal(uploadFailResult.code, 'WX_UPLOAD_FAILED');

const uploadStatusSandbox = createSandbox();
uploadStatusSandbox.root.wx.uploadFile = function uploadFile(options) {
  options.success({ statusCode: 500, data: { error: 'server' } });
};
uploadStatusSandbox.loadModule('index.js');
const uploadStatusResult = await uploadStatusSandbox.root.__jsbradgeGodotSDK.network.uploadFile({
  url: 'https://example.test/upload',
  filePath: 'tmp/hero.png',
  name: 'file',
});
assert.equal(uploadStatusResult.ok, false);
assert.equal(uploadStatusResult.code, 'HTTP_STATUS_ERROR');
assert.equal(uploadStatusResult.detail.statusCode, 500);

const requestTaskDelayedSandbox = createSandbox();
requestTaskDelayedSandbox.root.wx.request = function request(options) {
  setTimeout(function () {
    options.success({ statusCode: 200, data: { ok: true }, header: { trace: 'delayed' } });
  }, 10);
  return { abort() {} };
};
requestTaskDelayedSandbox.loadModule('index.js');
const requestTaskDelayedResult = await requestTaskDelayedSandbox.root.__jsbradgeGodotSDK.network.request({
  url: 'https://example.test',
});
assert.equal(requestTaskDelayedResult.ok, true);
assert.deepEqual(requestTaskDelayedResult.value.data, { ok: true });

const downloadTaskDelayedSandbox = createSandbox();
downloadTaskDelayedSandbox.root.wx.downloadFile = function downloadFile(options) {
  setTimeout(function () {
    options.success({ statusCode: 200, tempFilePath: 'tmp/delayed.png' });
  }, 10);
  return { abort() {} };
};
downloadTaskDelayedSandbox.loadModule('index.js');
const downloadTaskDelayedResult = await downloadTaskDelayedSandbox.root.__jsbradgeGodotSDK.network.downloadFile({
  url: 'https://example.test/delayed.png',
});
assert.equal(downloadTaskDelayedResult.ok, true);
assert.equal(downloadTaskDelayedResult.value.tempFilePath, 'tmp/delayed.png');

const uploadTaskDelayedSandbox = createSandbox();
uploadTaskDelayedSandbox.root.wx.uploadFile = function uploadFile(options) {
  setTimeout(function () {
    options.success({ statusCode: 200, data: '{"delayed":true}' });
  }, 10);
  return { abort() {} };
};
uploadTaskDelayedSandbox.loadModule('index.js');
const uploadTaskDelayedResult = await uploadTaskDelayedSandbox.root.__jsbradgeGodotSDK.network.uploadFile({
  url: 'https://example.test/upload',
  filePath: 'tmp/hero.png',
  name: 'file',
});
assert.equal(uploadTaskDelayedResult.ok, true);
assert.equal(uploadTaskDelayedResult.value.statusCode, 200);

const authTaskDelayedSandbox = createSandbox();
authTaskDelayedSandbox.root.wx.authorize = function authorize(options) {
  setTimeout(function () {
    options.success({ errMsg: 'authorize:ok' });
  }, 10);
  return { abort() {} };
};
authTaskDelayedSandbox.loadModule('index.js');
const authTaskDelayedResult = await authTaskDelayedSandbox.root.__jsbradgeGodotSDK.auth.authorize({ scope: 'scope.userInfo' });
assert.equal(authTaskDelayedResult.ok, true);
assert.equal(authTaskDelayedResult.value.errMsg, 'authorize:ok');

const userTaskDelayedSandbox = createSandbox();
userTaskDelayedSandbox.root.wx.getUserProfile = function getUserProfile(options) {
  setTimeout(function () {
    options.fail({ errMsg: 'getUserProfile:fail:async' });
  }, 10);
  return { abort() {} };
};
userTaskDelayedSandbox.loadModule('index.js');
const userTaskDelayedResult = await userTaskDelayedSandbox.root.__jsbradgeGodotSDK.user.getUserProfile({ desc: 'test' });
assert.equal(userTaskDelayedResult.ok, false);
assert.equal(userTaskDelayedResult.code, 'WX_USER_PROFILE_FAILED');
assert.match(userTaskDelayedResult.message, /async/);

const shareTaskDelayedSandbox = createSandbox();
shareTaskDelayedSandbox.root.wx.shareAppMessage = function shareAppMessage(options) {
  setTimeout(function () {
    options.success({ errMsg: 'shareAppMessage:ok' });
  }, 10);
  return { abort() {} };
};
shareTaskDelayedSandbox.loadModule('index.js');
const shareTaskDelayedResult = await shareTaskDelayedSandbox.root.__jsbradgeGodotSDK.share.shareAppMessage({
  title: 'test',
});
assert.equal(shareTaskDelayedResult.ok, true);
assert.equal(shareTaskDelayedResult.value.errMsg, 'shareAppMessage:ok');

const authUndefinedDelayedSandbox = createSandbox();
authUndefinedDelayedSandbox.root.wx.authorize = function authorize(options) {
  setTimeout(function () {
    options.success({ errMsg: 'authorize:ok:undefined-delayed' });
  }, 50);
  return undefined;
};
authUndefinedDelayedSandbox.loadModule('index.js');
const authUndefinedDelayedPromise = authUndefinedDelayedSandbox.root.__jsbradgeGodotSDK.auth.authorize({
  scope: 'scope.userInfo',
});
await assertNotSettledAfterTimer(
  authUndefinedDelayedPromise,
  'authorize should wait for delayed callback when wx returns undefined',
);
const authUndefinedDelayedResult = await authUndefinedDelayedPromise;
assert.equal(authUndefinedDelayedResult.ok, true);
assert.equal(authUndefinedDelayedResult.value.errMsg, 'authorize:ok:undefined-delayed');

const userUndefinedDelayedSandbox = createSandbox();
userUndefinedDelayedSandbox.root.wx.getUserProfile = function getUserProfile(options) {
  setTimeout(function () {
    options.fail({ errMsg: 'getUserProfile:fail:undefined-delayed' });
  }, 50);
  return undefined;
};
userUndefinedDelayedSandbox.loadModule('index.js');
const userUndefinedDelayedPromise = userUndefinedDelayedSandbox.root.__jsbradgeGodotSDK.user.getUserProfile({
  desc: 'test',
});
await assertNotSettledAfterTimer(
  userUndefinedDelayedPromise,
  'getUserProfile should wait for delayed callback when wx returns undefined',
);
const userUndefinedDelayedResult = await userUndefinedDelayedPromise;
assert.equal(userUndefinedDelayedResult.ok, false);
assert.equal(userUndefinedDelayedResult.code, 'WX_USER_PROFILE_FAILED');
assert.match(userUndefinedDelayedResult.message, /undefined-delayed/);

const shareUndefinedDelayedSandbox = createSandbox();
shareUndefinedDelayedSandbox.root.wx.shareAppMessage = function shareAppMessage(options) {
  setTimeout(function () {
    options.success({ errMsg: 'shareAppMessage:ok:undefined-delayed' });
  }, 50);
  return undefined;
};
shareUndefinedDelayedSandbox.loadModule('index.js');
const shareUndefinedDelayedPromise = shareUndefinedDelayedSandbox.root.__jsbradgeGodotSDK.share.shareAppMessage({
  title: 'test',
});
await assertNotSettledAfterTimer(
  shareUndefinedDelayedPromise,
  'shareAppMessage should wait for delayed callback when wx returns undefined',
);
const shareUndefinedDelayedResult = await shareUndefinedDelayedPromise;
assert.equal(shareUndefinedDelayedResult.ok, true);
assert.equal(shareUndefinedDelayedResult.value.errMsg, 'shareAppMessage:ok:undefined-delayed');

const requestUndefinedDelayedSandbox = createSandbox();
requestUndefinedDelayedSandbox.root.wx.request = function request(options) {
  setTimeout(function () {
    options.success({ statusCode: 200, data: { undefinedDelayed: true } });
  }, 50);
  return undefined;
};
requestUndefinedDelayedSandbox.loadModule('index.js');
const requestUndefinedDelayedPromise = requestUndefinedDelayedSandbox.root.__jsbradgeGodotSDK.network.request({
  url: 'https://example.test',
});
await assertNotSettledAfterTimer(
  requestUndefinedDelayedPromise,
  'request should wait for delayed callback when wx returns undefined',
);
const requestUndefinedDelayedResult = await requestUndefinedDelayedPromise;
assert.equal(requestUndefinedDelayedResult.ok, true);
assert.deepEqual(requestUndefinedDelayedResult.value.data, { undefinedDelayed: true });

const authNoCallbackSandbox = createSandbox();
authNoCallbackSandbox.root.wx.authorize = function authorize() {
  return undefined;
};
authNoCallbackSandbox.loadModule('index.js');
const authNoCallbackPromise = authNoCallbackSandbox.root.__jsbradgeGodotSDK.auth.authorize({ scope: 'scope.userInfo' });
await assertPendingAfterDelay(authNoCallbackPromise, 'authorize should stay pending without callbacks');

const userNoCallbackSandbox = createSandbox();
userNoCallbackSandbox.root.wx.getUserProfile = function getUserProfile() {
  return undefined;
};
userNoCallbackSandbox.loadModule('index.js');
const userNoCallbackPromise = userNoCallbackSandbox.root.__jsbradgeGodotSDK.user.getUserProfile({ desc: 'test' });
await assertPendingAfterDelay(userNoCallbackPromise, 'getUserProfile should stay pending without callbacks');

const requestNoCallbackSandbox = createSandbox();
requestNoCallbackSandbox.root.wx.request = function request() {
  return undefined;
};
requestNoCallbackSandbox.loadModule('index.js');
const requestNoCallbackPromise = requestNoCallbackSandbox.root.__jsbradgeGodotSDK.network.request({
  url: 'https://example.test',
});
await assertPendingAfterDelay(requestNoCallbackPromise, 'request should stay pending without callbacks');

const downloadNoCallbackSandbox = createSandbox();
downloadNoCallbackSandbox.root.wx.downloadFile = function downloadFile() {
  return undefined;
};
downloadNoCallbackSandbox.loadModule('index.js');
const downloadNoCallbackPromise = downloadNoCallbackSandbox.root.__jsbradgeGodotSDK.network.downloadFile({
  url: 'https://example.test/hero.png',
});
await assertPendingAfterDelay(downloadNoCallbackPromise, 'downloadFile should stay pending without callbacks');

const uploadNoCallbackSandbox = createSandbox();
uploadNoCallbackSandbox.root.wx.uploadFile = function uploadFile() {
  return undefined;
};
uploadNoCallbackSandbox.loadModule('index.js');
const uploadNoCallbackPromise = uploadNoCallbackSandbox.root.__jsbradgeGodotSDK.network.uploadFile({
  url: 'https://example.test/upload',
  filePath: 'tmp/hero.png',
  name: 'file',
});
await assertPendingAfterDelay(uploadNoCallbackPromise, 'uploadFile should stay pending without callbacks');

const requestTaskNoCallbackSandbox = createSandbox();
requestTaskNoCallbackSandbox.root.wx.request = function request(options) {
  setTimeout(function () {
    options.success({ statusCode: 200, data: { task: true } });
  }, 10);
  return { abort() {} };
};
requestTaskNoCallbackSandbox.loadModule('index.js');
const requestTaskNoCallbackPromise = requestTaskNoCallbackSandbox.root.__jsbradgeGodotSDK.network.request({
  url: 'https://example.test',
});
const requestTaskNoCallbackResult = await requestTaskNoCallbackPromise;
assert.equal(requestTaskNoCallbackResult.ok, true);
assert.deepEqual(requestTaskNoCallbackResult.value.data, { task: true });

const storageDiagnosticsSandbox = createSandbox();
storageDiagnosticsSandbox.root.wx.setStorageSync = function setStorageSync() {
  throw new Error('set boom');
};
storageDiagnosticsSandbox.root.wx.getStorageSync = function getStorageSync() {
  throw new Error('get boom');
};
storageDiagnosticsSandbox.root.wx.removeStorageSync = function removeStorageSync() {
  throw new Error('remove boom');
};
storageDiagnosticsSandbox.loadModule('index.js');
assert.equal(storageDiagnosticsSandbox.root.__jsbradgeGodotSDK.storage.setJson('profile', { level: 3 }).ok, false);
assert.equal(storageDiagnosticsSandbox.root.__jsbradgeGodotSDK.storage.getJson('profile').ok, false);
assert.equal(storageDiagnosticsSandbox.root.__jsbradgeGodotSDK.storage.remove('profile').ok, false);
const storageDiagnosticSources = storageDiagnosticsSandbox.root.__jsbradgeGodotSDK.diagnostics
  .getEntries()
  .filter((entry) => entry.level === 'error')
  .map((entry) => entry.source);
assert.ok(storageDiagnosticSources.includes('godot-sdk-storage-set-failed'));
assert.ok(storageDiagnosticSources.includes('godot-sdk-storage-get-failed'));
assert.ok(storageDiagnosticSources.includes('godot-sdk-storage-remove-failed'));

const cacheSandbox = createSandbox();
let downloadFilePath;
const cacheCallOrder = [];
let mkdirpPath;
cacheSandbox.root.wx.getFileSystemManager = function getFileSystemManager() {
  return {
    mkdirSync(path) {
      cacheCallOrder.push('mkdirp');
      mkdirpPath = path;
    },
  };
};
cacheSandbox.root.wx.downloadFile = function downloadFile(options) {
  cacheCallOrder.push('downloadFile');
  downloadFilePath = options.filePath;
  options.success({ tempFilePath: options.filePath });
};
cacheSandbox.loadModule('index.js');
const expectedCachePath = cacheSandbox.root.__jsbradgeGodotSDK.cache.getCachePath('hero.png').value;
const cacheResult = await cacheSandbox.root.__jsbradgeGodotSDK.cache.downloadToCache({
  url: 'https://example.test/hero.png',
  cacheKey: 'hero.png',
});
assert.equal(mkdirpPath, cacheSandbox.root.__jsbradgeGodotSDK.fs.toUserPath('cache'));
assert.equal(downloadFilePath, expectedCachePath);
assert.deepEqual(cacheCallOrder, ['mkdirp', 'downloadFile']);
assert.equal(cacheResult.ok, true);
assert.equal(cacheResult.value.cachePath, expectedCachePath);
assert.equal(cacheResult.value.tempFilePath, expectedCachePath);

const cacheMkdirpFailureSandbox = createSandbox();
let cacheMkdirpFailureDownloadCalled = false;
cacheMkdirpFailureSandbox.root.wx.getFileSystemManager = function getFileSystemManager() {
  return {
    mkdirSync() {
      throw new Error('mkdir boom');
    },
  };
};
cacheMkdirpFailureSandbox.root.wx.downloadFile = function downloadFile() {
  cacheMkdirpFailureDownloadCalled = true;
};
cacheMkdirpFailureSandbox.loadModule('index.js');
const cacheMkdirpFailureResult = await cacheMkdirpFailureSandbox.root.__jsbradgeGodotSDK.cache.downloadToCache({
  url: 'https://example.test/hero.png',
  cacheKey: 'hero.png',
});
assert.equal(cacheMkdirpFailureResult.ok, false);
assert.equal(cacheMkdirpFailureResult.code, 'FS_MKDIRP_FAILED');
assert.equal(cacheMkdirpFailureDownloadCalled, false);

const invalidCanvasSandbox = createSandbox();
invalidCanvasSandbox.root.wx.createCanvas = function createCanvas() {
  return { width: 0, height: 0 };
};
invalidCanvasSandbox.loadModule('index.js');
assert.equal(invalidCanvasSandbox.root.__jsbradgeGodotSDK.canvas.getViewport().ok, false);

const unavailableCanvasSandbox = createSandbox();
delete unavailableCanvasSandbox.root.canvas;
delete unavailableCanvasSandbox.root.__canvas;
delete unavailableCanvasSandbox.root.wx.createCanvas;
unavailableCanvasSandbox.loadModule('index.js');
assert.equal(unavailableCanvasSandbox.root.__jsbradgeGodotSDK.canvas.getViewport().ok, false);
assert.equal(unavailableCanvasSandbox.root.__jsbradgeGodotSDK.canvas.getWebGLContext().ok, false);

const nullWebglSandbox = createSandbox();
nullWebglSandbox.root.wx.createCanvas = function createCanvas() {
  return {
    width: 640,
    height: 480,
    getContext() {
      return null;
    },
  };
};
nullWebglSandbox.loadModule('index.js');
assert.equal(nullWebglSandbox.root.__jsbradgeGodotSDK.canvas.getWebGLContext().ok, false);

const webgl2Sandbox = createSandbox();
const webglContextCalls = [];
const webgl2Context = { api: 'webgl2' };
webgl2Sandbox.root.wx.createCanvas = function createCanvas() {
  return {
    width: 640,
    height: 480,
    getContext(name) {
      webglContextCalls.push(name);
      return name === 'webgl2' ? webgl2Context : null;
    },
  };
};
webgl2Sandbox.loadModule('index.js');
const webgl2Result = webgl2Sandbox.root.__jsbradgeGodotSDK.canvas.getWebGLContext();
assert.equal(webglContextCalls[0], 'webgl2');
assert.equal(webgl2Result.ok, true);
assert.equal(webgl2Result.value, webgl2Context);

const touchSandbox = createSandbox();
let registeredTouchStart;
touchSandbox.root.wx.onTouchStart = function onTouchStart(handler) {
  registeredTouchStart = handler;
};
touchSandbox.loadModule('index.js');
let receivedTouches;
let receivedEvent;
const touchRegisterResult = touchSandbox.root.__jsbradgeGodotSDK.touch.onTouchStart(function onBusinessTouchStart(
  normalizedTouches,
  event,
) {
  receivedTouches = normalizedTouches;
  receivedEvent = event;
});
assert.equal(touchRegisterResult.ok, true);
const rawTouchEvent = {
  touches: [
    { identifier: 7, clientX: 11, clientY: 13 },
    { identifier: 1, clientX: 0, clientY: 0 },
  ],
};
registeredTouchStart(rawTouchEvent);
assert.deepEqual(JSON.parse(JSON.stringify(receivedTouches)), [
  { identifier: 7, x: 11, y: 13 },
  { identifier: 1, x: 0, y: 0 },
]);
assert.equal(receivedEvent, rawTouchEvent);

const touchEndSandbox = createSandbox();
let registeredTouchEnd;
touchEndSandbox.root.wx.onTouchEnd = function onTouchEnd(handler) {
  registeredTouchEnd = handler;
};
touchEndSandbox.loadModule('index.js');
let receivedEndTouches;
let receivedEndEvent;
const touchEndRegisterResult = touchEndSandbox.root.__jsbradgeGodotSDK.touch.onTouchEnd(function onBusinessTouchEnd(
  normalizedTouches,
  event,
) {
  receivedEndTouches = normalizedTouches;
  receivedEndEvent = event;
});
assert.equal(touchEndRegisterResult.ok, true);
const rawTouchEndEvent = {
  touches: [],
  changedTouches: [{ identifier: 2, clientX: 4, clientY: 5 }],
};
registeredTouchEnd(rawTouchEndEvent);
assert.deepEqual(JSON.parse(JSON.stringify(receivedEndTouches)), [{ identifier: 2, x: 4, y: 5 }]);
assert.equal(receivedEndEvent, rawTouchEndEvent);

const touchCancelSandbox = createSandbox();
let registeredTouchCancel;
touchCancelSandbox.root.wx.onTouchCancel = function onTouchCancel(handler) {
  registeredTouchCancel = handler;
};
touchCancelSandbox.loadModule('index.js');
let receivedCancelTouches;
let receivedCancelEvent;
const touchCancelRegisterResult = touchCancelSandbox.root.__jsbradgeGodotSDK.touch.onTouchCancel(
  function onBusinessTouchCancel(normalizedTouches, event) {
    receivedCancelTouches = normalizedTouches;
    receivedCancelEvent = event;
  },
);
assert.equal(touchCancelRegisterResult.ok, true);
const rawTouchCancelEvent = {
  touches: [],
  changedTouches: [{ identifier: 3, clientX: 6, clientY: 7 }],
};
registeredTouchCancel(rawTouchCancelEvent);
assert.deepEqual(JSON.parse(JSON.stringify(receivedCancelTouches)), [{ identifier: 3, x: 6, y: 7 }]);
assert.equal(receivedCancelEvent, rawTouchCancelEvent);

console.log('[godot-wechat-sdk] skeleton regression passed');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
