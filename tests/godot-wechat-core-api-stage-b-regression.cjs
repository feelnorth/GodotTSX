const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const sdkDir = path.join(repoRoot, 'wechat-host', 'godot-sdk');

const stageBFiles = [
  'common.js',
  'lifecycle.js',
  'update.js',
  'keyboard.js',
  'open-data.js',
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

for (const fileName of stageBFiles) {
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

function createNativeTask(kind) {
  const headersHandlers = [];
  const progressHandlers = [];

  return {
    kind: `${kind}-native-task`,
    aborted: false,
    abort() {
      this.aborted = true;
    },
    onHeadersReceived(handler) {
      headersHandlers.push(handler);
    },
    offHeadersReceived(handler) {
      removeHandler(headersHandlers, handler);
    },
    onProgressUpdate(handler) {
      progressHandlers.push(handler);
    },
    offProgressUpdate(handler) {
      removeHandler(progressHandlers, handler);
    },
    triggerHeaders(payload) {
      for (const handler of headersHandlers.slice()) {
        handler(payload);
      }
    },
    triggerProgress(payload) {
      for (const handler of progressHandlers.slice()) {
        handler(payload);
      }
    },
  };
}

function createUpdateManagerMock() {
  const checkHandlers = [];
  const readyHandlers = [];
  const failedHandlers = [];

  return {
    kind: 'update-manager',
    applied: false,
    onCheckForUpdate(handler) {
      checkHandlers.push(handler);
    },
    onUpdateReady(handler) {
      readyHandlers.push(handler);
    },
    onUpdateFailed(handler) {
      failedHandlers.push(handler);
    },
    applyUpdate() {
      this.applied = true;
    },
    triggerCheck(payload = { hasUpdate: true }) {
      for (const handler of checkHandlers.slice()) {
        handler(payload);
      }
    },
    triggerReady(payload = {}) {
      for (const handler of readyHandlers.slice()) {
        handler(payload);
      }
    },
    triggerFailed(payload = { errMsg: 'update failed' }) {
      for (const handler of failedHandlers.slice()) {
        handler(payload);
      }
    },
  };
}

function createSandbox() {
  const storage = new Map();
  const showHandlers = [];
  const hideHandlers = [];
  const memoryWarningHandlers = [];
  const windowResizeHandlers = [];
  const keyboardInputHandlers = [];
  const keyboardConfirmHandlers = [];
  const keyboardCompleteHandlers = [];
  const keyboardHeightHandlers = [];
  const shareAppMessageHandlers = [];
  const openDataMessages = [];
  const sharedCanvas = { width: 1, height: 1 };
  const updateManager = createUpdateManagerMock();

  const wx = {
    lastRequestTask: null,
    lastDownloadTask: null,
    lastUploadTask: null,
    keyboardState: { visible: false, value: '' },
    updateManager,
    env: {
      USER_DATA_PATH: 'wxfile://user-data',
    },
    getSystemInfoSync() {
      return {
        platform: 'devtools',
        brand: 'mock-brand',
        model: 'mock-phone',
        pixelRatio: 2,
        screenWidth: 960,
        screenHeight: 540,
        windowWidth: 960,
        windowHeight: 540,
      };
    },
    getSystemInfo(options) {
      options.success(this.getSystemInfoSync());
      options.complete && options.complete({ errMsg: 'getSystemInfo:ok' });
    },
    getWindowInfo() {
      return { windowWidth: 960, windowHeight: 540, pixelRatio: 2 };
    },
    getDeviceInfo() {
      return { brand: 'mock-brand', model: 'mock-phone', system: 'mock-os' };
    },
    getLaunchOptionsSync() {
      return { scene: 1001, query: { from: 'launch' } };
    },
    getEnterOptionsSync() {
      return { scene: 1007, query: { from: 'enter' } };
    },
    onShow(handler) {
      showHandlers.push(handler);
    },
    offShow(handler) {
      removeHandler(showHandlers, handler);
    },
    onHide(handler) {
      hideHandlers.push(handler);
    },
    offHide(handler) {
      removeHandler(hideHandlers, handler);
    },
    onMemoryWarning(handler) {
      memoryWarningHandlers.push(handler);
    },
    offMemoryWarning(handler) {
      removeHandler(memoryWarningHandlers, handler);
    },
    onWindowResize(handler) {
      windowResizeHandlers.push(handler);
    },
    offWindowResize(handler) {
      removeHandler(windowResizeHandlers, handler);
    },
    triggerShow(payload = {}) {
      for (const handler of showHandlers.slice()) {
        handler(payload);
      }
    },
    triggerHide(payload = {}) {
      for (const handler of hideHandlers.slice()) {
        handler(payload);
      }
    },
    triggerMemoryWarning(payload = {}) {
      for (const handler of memoryWarningHandlers.slice()) {
        handler(payload);
      }
    },
    triggerWindowResize(payload = {}) {
      for (const handler of windowResizeHandlers.slice()) {
        handler(payload);
      }
    },
    request(options) {
      const task = createNativeTask('request');
      this.lastRequestTask = task;
      setTimeout(() => {
        options.success({ statusCode: 200, data: { ok: true }, header: { trace: 'request' } });
        options.complete && options.complete({ errMsg: 'request:ok' });
      }, 0);
      return task;
    },
    downloadFile(options) {
      const task = createNativeTask('download');
      this.lastDownloadTask = task;
      setTimeout(() => {
        options.success({ statusCode: 200, tempFilePath: options.filePath || 'tmp/a.bin' });
        options.complete && options.complete({ errMsg: 'downloadFile:ok' });
      }, 0);
      return task;
    },
    uploadFile(options) {
      const task = createNativeTask('upload');
      this.lastUploadTask = task;
      setTimeout(() => {
        options.success({ statusCode: 200, data: '{"ok":true}' });
        options.complete && options.complete({ errMsg: 'uploadFile:ok' });
      }, 0);
      return task;
    },
    getLogManager(options) {
      return createManagerMock('log-manager', options);
    },
    getRealtimeLogManager() {
      return createManagerMock('realtime-log-manager', {});
    },
    getUpdateManager() {
      return updateManager;
    },
    showKeyboard(options) {
      this.keyboardState = {
        visible: true,
        value: options.defaultValue || '',
        maxLength: options.maxLength,
        multiple: !!options.multiple,
      };
      options.success && options.success({ errMsg: 'showKeyboard:ok' });
      options.complete && options.complete({ errMsg: 'showKeyboard:ok' });
    },
    hideKeyboard(options = {}) {
      this.keyboardState.visible = false;
      options.success && options.success({ errMsg: 'hideKeyboard:ok' });
      options.complete && options.complete({ errMsg: 'hideKeyboard:ok' });
    },
    updateKeyboard(options) {
      this.keyboardState.value = options.value || '';
      options.success && options.success({ errMsg: 'updateKeyboard:ok' });
      options.complete && options.complete({ errMsg: 'updateKeyboard:ok' });
    },
    onKeyboardInput(handler) {
      keyboardInputHandlers.push(handler);
    },
    offKeyboardInput(handler) {
      removeHandler(keyboardInputHandlers, handler);
    },
    onKeyboardConfirm(handler) {
      keyboardConfirmHandlers.push(handler);
    },
    offKeyboardConfirm(handler) {
      removeHandler(keyboardConfirmHandlers, handler);
    },
    onKeyboardComplete(handler) {
      keyboardCompleteHandlers.push(handler);
    },
    offKeyboardComplete(handler) {
      removeHandler(keyboardCompleteHandlers, handler);
    },
    onKeyboardHeightChange(handler) {
      keyboardHeightHandlers.push(handler);
    },
    offKeyboardHeightChange(handler) {
      removeHandler(keyboardHeightHandlers, handler);
    },
    triggerKeyboardInput(payload) {
      for (const handler of keyboardInputHandlers.slice()) {
        handler(payload);
      }
    },
    triggerKeyboardConfirm(payload) {
      for (const handler of keyboardConfirmHandlers.slice()) {
        handler(payload);
      }
    },
    triggerKeyboardComplete(payload) {
      for (const handler of keyboardCompleteHandlers.slice()) {
        handler(payload);
      }
    },
    triggerKeyboardHeightChange(payload) {
      for (const handler of keyboardHeightHandlers.slice()) {
        handler(payload);
      }
    },
    getOpenDataContext() {
      return {
        canvas: sharedCanvas,
        postMessage(message) {
          openDataMessages.push(message);
        },
      };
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
    getFileSystemManager() {
      return {};
    },
    createCanvas() {
      return { width: 960, height: 540, getContext: () => ({}) };
    },
    createInnerAudioContext() {
      return { src: '', play() {}, pause() {}, stop() {}, destroy() {} };
    },
    login(options) {
      options.success({ code: 'mock-code', errMsg: 'login:ok' });
      options.complete && options.complete({ errMsg: 'login:ok' });
    },
    checkSession(options) {
      options.success({ errMsg: 'checkSession:ok' });
      options.complete && options.complete({ errMsg: 'checkSession:ok' });
    },
    authorize(options) {
      options.success({ errMsg: 'authorize:ok', scope: options.scope });
    },
    getSetting(options) {
      options.success({ authSetting: { 'scope.userInfo': true } });
      options.complete && options.complete({ errMsg: 'getSetting:ok' });
    },
    getSystemSetting() {
      return { bluetoothEnabled: true, locationEnabled: true };
    },
    getUserInfo(options) {
      options.success({ userInfo: { nickName: 'tester' } });
      options.complete && options.complete({ errMsg: 'getUserInfo:ok' });
    },
    getUserProfile(options) {
      options.success({ userInfo: { nickName: 'profile-tester' }, desc: options.desc });
      options.complete && options.complete({ errMsg: 'getUserProfile:ok' });
    },
    showShareMenu(options) {
      options.success && options.success({ errMsg: 'showShareMenu:ok' });
      options.complete && options.complete({ errMsg: 'showShareMenu:ok' });
    },
    hideShareMenu(options) {
      options.success && options.success({ errMsg: 'hideShareMenu:ok' });
      options.complete && options.complete({ errMsg: 'hideShareMenu:ok' });
    },
    updateShareMenu(options) {
      options.success && options.success({ errMsg: 'updateShareMenu:ok' });
      options.complete && options.complete({ errMsg: 'updateShareMenu:ok' });
    },
    shareAppMessage(options) {
      options.success && options.success({ errMsg: 'shareAppMessage:ok' });
    },
    onShareAppMessage(handler) {
      shareAppMessageHandlers.push(handler);
    },
    offShareAppMessage(handler) {
      removeHandler(shareAppMessageHandlers, handler);
    },
    triggerShareAppMessage(payload = {}) {
      return shareAppMessageHandlers.map((handler) => handler(payload));
    },
    get openDataMessages() {
      return openDataMessages.slice();
    },
    get sharedCanvas() {
      return sharedCanvas;
    },
  };

  const root = {
    console,
    setTimeout,
    clearTimeout,
    GameGlobal: {},
    wx,
    __godottsxEmitRuntimeLog() {},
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

  return { root, wx, loadModule };
}

async function main() {
  const { root, wx, loadModule } = createSandbox();
  loadModule('index.js');
  const sdk = root.__godottsxGodotSDK;

  assert.ok(sdk.lifecycle, 'sdk.lifecycle should exist');
  assert.ok(sdk.update, 'sdk.update should exist');
  assert.ok(sdk.keyboard, 'sdk.keyboard should exist');
  assert.ok(sdk.openData, 'sdk.openData should exist');
  assert.ok(sdk.modules.includes('common'));
  assert.ok(sdk.modules.includes('lifecycle'));
  assert.ok(sdk.modules.includes('keyboard'));
  assert.ok(sdk.modules.includes('openData'));
  assert.equal(sdk.getSnapshot().stageB.coreApi, true);

  assert.equal(sdk.lifecycle.getSystemInfoSync().value.platform, 'devtools');
  assert.equal((await sdk.lifecycle.getSystemInfo()).value.windowWidth, 960);
  assert.equal(sdk.lifecycle.getWindowInfo().value.windowWidth, 960);
  assert.equal(sdk.lifecycle.getDeviceInfo().value.model, 'mock-phone');
  assert.equal(sdk.lifecycle.getLaunchOptionsSync().value.scene, 1001);
  assert.equal(sdk.lifecycle.getEnterOptionsSync().value.scene, 1007);

  let showCount = 0;
  const offShow = sdk.lifecycle.onShow(() => {
    showCount += 1;
  });
  assert.equal(offShow.ok, true);
  wx.triggerShow({ scene: 1001 });
  assert.equal(showCount, 1);
  offShow.value();
  wx.triggerShow({ scene: 1001 });
  assert.equal(showCount, 1);

  let hideCount = 0;
  const offHide = sdk.lifecycle.onHide(() => {
    hideCount += 1;
  });
  wx.triggerHide({});
  assert.equal(hideCount, 1);
  offHide.value();
  wx.triggerHide({});
  assert.equal(hideCount, 1);

  let memoryCount = 0;
  const offMemory = sdk.lifecycle.onMemoryWarning(() => {
    memoryCount += 1;
  });
  wx.triggerMemoryWarning({ level: 15 });
  assert.equal(memoryCount, 1);
  offMemory.value();
  wx.triggerMemoryWarning({ level: 15 });
  assert.equal(memoryCount, 1);

  let resizeWidth = 0;
  const offResize = sdk.lifecycle.onWindowResize((event) => {
    resizeWidth = event.windowWidth;
  });
  wx.triggerWindowResize({ windowWidth: 1280, windowHeight: 720 });
  assert.equal(resizeWidth, 1280);
  offResize.value();
  wx.triggerWindowResize({ windowWidth: 640, windowHeight: 360 });
  assert.equal(resizeWidth, 1280);

  const requestTask = sdk.network.createRequestTask({ url: 'https://example.test/request' }).value;
  assert.match(requestTask.id, /^request-/);
  let requestHeaderCount = 0;
  const offRequestHeaders = requestTask.onHeadersReceived(() => {
    requestHeaderCount += 1;
  });
  wx.lastRequestTask.triggerHeaders({ header: { trace: 'request' } });
  assert.equal(requestHeaderCount, 1);
  offRequestHeaders.value();
  wx.lastRequestTask.triggerHeaders({ header: { trace: 'ignored' } });
  assert.equal(requestHeaderCount, 1);
  requestTask.abort();
  assert.equal(wx.lastRequestTask.aborted, true);
  assert.equal((await requestTask.promise).ok, true);

  const downloadTask = sdk.network.createDownloadTask({ url: 'https://example.test/a.bin' }).value;
  assert.match(downloadTask.id, /^download-/);
  let downloadProgressCount = 0;
  const offDownloadProgress = downloadTask.onProgressUpdate(() => {
    downloadProgressCount += 1;
  });
  wx.lastDownloadTask.triggerProgress({ progress: 30 });
  assert.equal(downloadProgressCount, 1);
  offDownloadProgress.value();
  wx.lastDownloadTask.triggerProgress({ progress: 90 });
  assert.equal(downloadProgressCount, 1);
  downloadTask.abort();
  assert.equal(wx.lastDownloadTask.aborted, true);
  assert.equal((await downloadTask.promise).ok, true);

  const uploadTask = sdk.network.createUploadTask({
    url: 'https://example.test/upload',
    filePath: 'tmp/a.bin',
    name: 'file',
  }).value;
  assert.match(uploadTask.id, /^upload-/);
  let uploadProgressCount = 0;
  const offUploadProgress = uploadTask.onProgressUpdate(() => {
    uploadProgressCount += 1;
  });
  wx.lastUploadTask.triggerProgress({ progress: 50 });
  assert.equal(uploadProgressCount, 1);
  offUploadProgress.value();
  wx.lastUploadTask.triggerProgress({ progress: 100 });
  assert.equal(uploadProgressCount, 1);
  assert.equal((await uploadTask.promise).ok, true);

  const logManager = sdk.logger.getLogManager({ level: 0 });
  assert.equal(logManager.ok, true);
  assert.equal(logManager.value.kind, 'log-manager');
  logManager.value.info('hello');
  assert.deepEqual(logManager.value.entries[0], ['info', 'hello']);

  const realtimeLogManager = sdk.logger.getRealtimeLogManager();
  assert.equal(realtimeLogManager.ok, true);
  assert.equal(realtimeLogManager.value.kind, 'realtime-log-manager');

  const updateManager = sdk.update.getUpdateManager();
  assert.equal(updateManager.ok, true);
  assert.equal(updateManager.value.kind, 'update-manager');
  let updateReadyCount = 0;
  const offUpdateReady = updateManager.value.onUpdateReady(() => {
    updateReadyCount += 1;
  });
  wx.updateManager.triggerReady();
  assert.equal(updateReadyCount, 1);
  offUpdateReady.value();
  updateManager.value.applyUpdate();
  assert.equal(wx.updateManager.applied, true);

  assert.equal(sdk.keyboard.showKeyboard({ defaultValue: 'abc', maxLength: 12 }).ok, true);
  assert.equal(sdk.keyboard.getState().value.visible, true);
  let keyboardInputValue = '';
  const offKeyboardInput = sdk.keyboard.onKeyboardInput((event) => {
    keyboardInputValue = event.value;
  });
  wx.triggerKeyboardInput({ value: 'abcd' });
  assert.equal(keyboardInputValue, 'abcd');
  offKeyboardInput.value();
  wx.triggerKeyboardInput({ value: 'ignored' });
  assert.equal(keyboardInputValue, 'abcd');
  assert.equal(sdk.keyboard.updateKeyboard({ value: 'abcde' }).ok, true);
  assert.equal(sdk.keyboard.getState().value.value, 'abcde');
  assert.equal(sdk.keyboard.hideKeyboard().ok, true);
  assert.equal(sdk.keyboard.getState().value.visible, false);

  assert.equal(sdk.openData.postMessage({ type: 'ping' }).ok, true);
  assert.deepEqual(wx.openDataMessages[0], { type: 'ping' });
  const showOpenData = sdk.openData.show({ x: 0, y: 0, width: 100, height: 80 });
  assert.equal(showOpenData.ok, true);
  assert.equal(showOpenData.value.visible, true);
  assert.equal(wx.sharedCanvas.width, 100);
  assert.equal(wx.sharedCanvas.height, 80);
  const hideOpenData = sdk.openData.hide();
  assert.equal(hideOpenData.value.visible, false);
  assert.equal(wx.openDataMessages.at(-1).type, 'WXDestroy');

  assert.equal((await sdk.auth.login()).value.code, 'mock-code');
  assert.equal((await sdk.auth.checkSession()).ok, true);
  assert.equal((await sdk.auth.getSetting()).value.authSetting['scope.userInfo'], true);
  assert.equal(sdk.auth.getSystemSetting().value.bluetoothEnabled, true);
  assert.equal((await sdk.user.getUserInfo()).value.userInfo.nickName, 'tester');
  assert.equal((await sdk.user.getUserProfile({ desc: 'profile' })).value.userInfo.nickName, 'profile-tester');
  assert.equal((await sdk.share.hideShareMenu()).ok, true);
  assert.equal((await sdk.share.updateShareMenu({ withShareTicket: true })).ok, true);

  let shareCallbackCount = 0;
  const offShare = sdk.share.onShareAppMessage(() => {
    shareCallbackCount += 1;
    return { title: 'share-title' };
  });
  assert.equal(offShare.ok, true);
  assert.deepEqual(wx.triggerShareAppMessage()[0], { title: 'share-title' });
  assert.equal(shareCallbackCount, 1);
  offShare.value();
  wx.triggerShareAppMessage();
  assert.equal(shareCallbackCount, 1);

  console.log('[godot-wechat-core-api-stage-b] regression passed');
}

function createManagerMock(kind, options) {
  const entries = [];
  return {
    kind,
    options,
    entries,
    debug(value) {
      entries.push(['debug', value]);
    },
    info(value) {
      entries.push(['info', value]);
    },
    log(value) {
      entries.push(['log', value]);
    },
    warn(value) {
      entries.push(['warn', value]);
    },
    error(value) {
      entries.push(['error', value]);
    },
  };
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
