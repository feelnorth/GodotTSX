const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const sdkDir = path.join(repoRoot, 'wechat-host', 'godot-sdk');
const sdkFiles = [
  'index.js',
  'sdk.js',
  'capabilities.js',
  'diagnostics.js',
  'logger.js',
  'fs.js',
  'resource.js',
  'cache.js',
  'storage.js',
  'network.js',
  'canvas.js',
  'touch/index.js',
  'audio/index.js',
  'auth.js',
  'user.js',
  'share.js',
  'media/video.js',
  'media/recorder.js',
  'media/camera.js',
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
        return {};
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

const { context, loadModule, runtimeLogs, root } = createSandbox();
loadModule('index.js');

assert.ok(root.__jsbradgeGodotSDK, 'SDK should mount on globalThis.__jsbradgeGodotSDK');
assert.equal(
  root.GameGlobal.godotNamespace.sdk,
  root.__jsbradgeGodotSDK,
  'SDK should mount on GameGlobal.godotNamespace.sdk',
);

const snapshot = root.__jsbradgeGodotSDK.getSnapshot();
assert.equal(snapshot.version, '0.1.0');
assert.equal(snapshot.platform, 'wechat-minigame');
assert.ok(snapshot.modules.includes('sdk'), 'snapshot modules should include sdk');
assert.ok(snapshot.modules.includes('logger'), 'snapshot modules should include logger');
assert.ok(snapshot.modules.includes('media'), 'snapshot modules should include media');
assert.equal(snapshot.capabilities.storage, true);
assert.equal(snapshot.capabilities.canvas, true);

assert.equal(root.__jsbradgeGodotSDK.storage.setJson('profile', { level: 3 }).ok, true);
assert.deepEqual(JSON.parse(JSON.stringify(root.__jsbradgeGodotSDK.storage.getJson('profile').value)), { level: 3 });
assert.equal(root.__jsbradgeGodotSDK.resource.resolve('user://save.json').value.kind, 'user');
assert.equal(root.__jsbradgeGodotSDK.canvas.getViewport().ok, true);
assert.equal(root.__jsbradgeGodotSDK.auth.authorize({ scope: 'scope.userInfo' }).ok, false);
assert.equal(root.__jsbradgeGodotSDK.user.getUserProfile({ desc: 'test' }).ok, false);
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

console.log('[godot-wechat-sdk] skeleton regression passed');
