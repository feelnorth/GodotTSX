#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "wechat-host", "godot-sdk");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const matrixPath = path.join(root, "docs", "project", "puerts-commercial-gap-matrix.md");
const puertsSdkPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "build-minigame",
  "2_Basketball",
  "minigame",
  "unity-sdk",
  "sdk.js",
);

const requiredFiles = [
  "response.js",
  "util.js",
  "utils.js",
  "canvas-context.js",
  "wx-api-methods.js",
  "wx-api.js",
  "ad.js",
  "cloud.js",
  "game-club.js",
  "chat.js",
  "bluetooth/index.js",
  "TCPSocket/index.js",
  "UDPSocket/index.js",
  "gyroscope/index.js",
];

for (const fileName of requiredFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse`);
}

const puertsMethods = extractPuertsMethods();
assert.equal(puertsMethods.length, 303, "Puerts reference method count should stay explicit.");

const sdk = loadSdk(createWxMock());
const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageD.platformExtensions, true);
assert.equal(snapshot.stageE.commercialAcceptance, false);
assert.equal(sdk.wxApi.getCoverage().value.total, puertsMethods.length);
const semanticCoverage = sdk.wxApi.getSemanticCoverage().value;
assert.equal(semanticCoverage.total, puertsMethods.length);
assert.equal(semanticCoverage.methodTableOnlyCount, 0);
assert.equal(semanticCoverage.commercialClosed, true);
assert.equal(semanticCoverage.byMethod.WX_ShowToast.status, "semantic");
assert.equal(semanticCoverage.byMethod.WX_OpenBluetoothAdapter.status, "semantic");
assert.equal(semanticCoverage.byMethod.WX_CreateImageData.status, "godotReplacement");
assert.equal(semanticCoverage.byMethod.WX_RequestMidasPayment.status, "explicitUnavailable");
for (const method of [
  "WX_OnAudioInterruptionBegin",
  "WX_OffAudioInterruptionBegin",
  "WX_OnNetworkStatusChange",
  "WX_OffNetworkStatusChange",
  "WX_GetBatteryInfoSync",
  "WX_GetBatteryInfo",
  "WX_GetClipboardData",
  "WX_SetClipboardData",
  "WX_GetScreenBrightness",
  "WX_SetScreenBrightness",
  "WX_VibrateShort",
  "WX_ChooseImage",
  "WX_ChooseMedia",
  "WX_PreviewImage",
  "WX_PreviewMedia",
  "WX_CompressImage",
  "WX_SaveImageToPhotosAlbum",
  "WX_ScanCode",
  "WX_OpenPrivacyContract",
  "WX_NavigateToMiniProgram",
  "WX_RequestSubscribeMessage",
  "WX_GetAccountInfoSync",
  "WX_GetNetworkType",
  "WX_ReportEvent",
  "WX_SetInnerAudioOption",
  "WX_OnKeyDown",
  "WX_OffKeyDown",
  "WX_SetPreferredFramesPerSecond",
  "WX_ExitMiniProgram",
  "WXFeedbackButtonSetProperty",
  "WX_OnBackgroundFetchData",
  "WX_OnMessage",
  "WX_OnAddToFavorites_Resolve",
  "WX_OnCopyUrl_Resolve",
  "WX_OnHandoff_Resolve",
  "WX_OnGameLiveStateChange_Resolve",
]) {
  assert.equal(semanticCoverage.byMethod[method].status, "semantic", `${method} should be a semantic wxApi wrapper`);
}
for (const method of puertsMethods) {
  assert.equal(sdk.wxApi.hasMethod(method).value, true, `${method} should exist in Godot wxApi surface`);
  assert.ok(semanticCoverage.byMethod[method], `${method} should have semantic coverage status`);
}

assert.equal(sdk.response.ok({ ready: true }).ok, true);
assert.equal(sdk.canvasContext.createCanvasContext({ id: "main", type: "2d" }).ok, true);
assert.equal(sdk.canvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
assert.equal(sdk.ad.createRewardedVideoAd({ adUnitId: "ad" }).ok, true);
assert.equal(sdk.cloud.callFunction({ name: "hello" }).ok, true);
assert.equal(sdk.bluetooth.openBluetoothAdapter({}).ok, true);
assert.equal(sdk.tcpSocket.createTCPSocket().ok, true);
assert.equal(sdk.udpSocket.createUDPSocket().ok, true);
assert.equal(sdk.sensors.startGyroscope({}).ok, true);
assert.equal(sdk.gameClub.createGameClubButton({}).ok, true);
assert.equal(sdk.chat.joinVoIPChat({ groupId: "g" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_ShowToast", { title: "ok" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_OpenBluetoothAdapter", {}).ok, true);
let audioInterruptionCount = 0;
const onAudioInterruption = () => { audioInterruptionCount += 1; };
assert.equal(sdk.wxApi.invoke("WX_OnAudioInterruptionBegin", onAudioInterruption).ok, true);
sdk.__wxMock.trigger("audioInterruptionBegin", {});
assert.equal(audioInterruptionCount, 1);
assert.equal(sdk.wxApi.invoke("WX_OffAudioInterruptionBegin", onAudioInterruption).ok, true);
sdk.__wxMock.trigger("audioInterruptionBegin", {});
assert.equal(audioInterruptionCount, 1);
let networkStatusCount = 0;
const onNetworkStatus = () => { networkStatusCount += 1; };
assert.equal(sdk.wxApi.invoke("WX_OnNetworkStatusChange", onNetworkStatus).ok, true);
sdk.__wxMock.trigger("networkStatusChange", {});
assert.equal(networkStatusCount, 1);
assert.equal(sdk.wxApi.invoke("WX_OffNetworkStatusChange", onNetworkStatus).ok, true);
assert.equal(sdk.wxApi.invoke("WX_GetBatteryInfoSync", {}).value.level, 88);
assert.equal(sdk.wxApi.invoke("WX_SetClipboardData", { data: "abc" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_GetClipboardData", {}).value.data, "abc");
assert.equal(sdk.wxApi.invoke("WX_ChooseImage", { count: 1 }).value.tempFilePaths[0], "wxfile://tmp/image.png");
assert.equal(sdk.wxApi.invoke("WX_PreviewImage", { urls: ["wxfile://tmp/image.png"] }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_OpenPrivacyContract", {}).ok, true);
assert.equal(sdk.wxApi.invoke("WX_RequestSubscribeMessage", { tmplIds: ["id"] }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_GetAccountInfoSync", {}).value.miniProgram.appId, "wx-test");
assert.equal(sdk.wxApi.invoke("WX_GetNetworkType", {}).value.networkType, "wifi");
assert.equal(sdk.wxApi.invoke("WX_ReportEvent", { eventId: "startup" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_SetInnerAudioOption", { mixWithOther: true }).ok, true);
let keyDownCount = 0;
const onKeyDown = () => { keyDownCount += 1; };
assert.equal(sdk.wxApi.invoke("WX_OnKeyDown", onKeyDown).ok, true);
sdk.__wxMock.trigger("keyDown", {});
assert.equal(keyDownCount, 1);
assert.equal(sdk.wxApi.invoke("WX_OffKeyDown", onKeyDown).ok, true);
sdk.__wxMock.trigger("keyDown", {});
assert.equal(keyDownCount, 1);
const feedbackButton = sdk.wxApi.invoke("WX_CreateFeedbackButton", { text: "反馈" }).value;
assert.match(feedbackButton.id, /^feedback-button-/);
assert.equal(sdk.wxApi.invoke("WXFeedbackButtonSetProperty", { id: feedbackButton.id, key: "style", value: "{\"left\":12}" }).ok, true);
assert.equal(feedbackButton.nativeObject.style.left, 12);
assert.equal(sdk.wxApi.invoke("WX_OnCopyUrl_Resolve", { query: "from=share" }).ok, true);
let copyUrlCount = 0;
assert.equal(sdk.wxApi.invoke("WX_OnCopyUrl", () => { copyUrlCount += 1; }).ok, true);
assert.deepEqual(sdk.__wxMock.trigger("copyUrl", {}), [{ query: "from=share" }]);
assert.equal(copyUrlCount, 1);
let messageCount = 0;
assert.equal(sdk.wxApi.invoke("WX_OnMessage", () => { messageCount += 1; }).ok, true);
sdk.__wxMock.trigger("message", {});
assert.equal(messageCount, 1);
assert.equal(sdk.wxApi.invoke("WX_NotInPuerts", {}).ok, false);

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.doesNotMatch(matrix, /\|\s*必须实现\s*\|/);
assert.doesNotMatch(matrix, /\|\s*微信平台通用但后置\s*\|/);
assert.match(matrix, /\| `sdk\.js` \|[^|]*wx-api\.js/);
assert.match(matrix, /\| `canvas-context\.js` \|[^|]*canvas-context\.js/);
assert.match(matrix, /\| `ad\.js` \|[^|]*ad\.js/);
assert.match(matrix, /\| `TCPSocket\/index\.js` \|[^|]*TCPSocket\/index\.js/);

const forbidden = [
  "drawBasketball",
  "direct visual overlay",
  "marker fallback",
  "wechat-canvas-visual-ready",
];
for (const file of walkJsFiles(sdkDir)) {
  const source = fs.readFileSync(file, "utf8");
  for (const token of forbidden) {
    assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
  }
}

const boundary = scanCommercialBoundary({ rootDir: packageDir, commercial: true });
assert.equal(
  boundary.ok,
  true,
  `WeChat commercial package boundary violations:\n${JSON.stringify(boundary.violations, null, 2)}`,
);

run("npm", ["run", "test:puerts-commercial-gap"]);
console.log("WeChat commercial final acceptance regression passed.");

function extractPuertsMethods() {
  const source = fs.readFileSync(puertsSdkPath, "utf8");
  return Array.from(new Set(Array.from(source.matchAll(/\b(WX_?[A-Za-z0-9_]+)\s*\(/g)).map(match => match[1]))).sort();
}

function loadSdk(wx) {
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    wx,
    GameGlobal: {},
    globalThis: null,
  });
  context.globalThis = context;
  const cache = new Map();

  function load(fileName) {
    const normalizedName = fileName.replace(/^\.\//, "");
    if (cache.has(normalizedName)) {
      return cache.get(normalizedName).exports;
    }
    const filePath = path.join(sdkDir, normalizedName);
    const module = { exports: {} };
    cache.set(normalizedName, module);
    const previous = { module: context.module, exports: context.exports, require: context.require };
    context.module = module;
    context.exports = module.exports;
    context.require = request => load(request);
    new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }).runInContext(context);
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
    return module.exports;
  }

  load("index.js");
  context.__jsbradgeGodotSDK.__wxMock = wx;
  return context.__jsbradgeGodotSDK;
}

function createWxMock() {
  const handlers = Object.create(null);
  let clipboardData = "";
  function on(name, handler) {
    handlers[name] = handlers[name] || [];
    handlers[name].push(handler);
  }
  function off(name, handler) {
    handlers[name] = (handlers[name] || []).filter(item => item !== handler);
  }
  return {
    env: { USER_DATA_PATH: "wxfile://usr" },
    trigger(name, payload) {
      return (handlers[name] || []).slice().map(handler => handler(payload));
    },
    showToast(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "showToast:ok" });
      return { errMsg: "showToast:ok" };
    },
    openBluetoothAdapter(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "openBluetoothAdapter:ok" });
      return { errMsg: "openBluetoothAdapter:ok" };
    },
    createRewardedVideoAd() { return createNativeObject("rewardedVideoAd", ["load", "show", "destroy"]); },
    cloud: {
      callFunction(options) {
        if (options && typeof options.success === "function") options.success({ result: { ok: true } });
        return { errMsg: "callFunction:ok" };
      },
    },
    createTCPSocket() { return createNativeObject("tcp", ["connect", "write", "close"]); },
    createUDPSocket() { return createNativeObject("udp", ["bind", "send", "close"]); },
    startGyroscope(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "startGyroscope:ok" });
      return { errMsg: "startGyroscope:ok" };
    },
    createGameClubButton() { return createNativeObject("gameClubButton", ["show", "hide", "destroy"]); },
    joinVoIPChat(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "joinVoIPChat:ok" });
      return { errMsg: "joinVoIPChat:ok" };
    },
    onAudioInterruptionBegin(handler) { on("audioInterruptionBegin", handler); },
    offAudioInterruptionBegin(handler) { off("audioInterruptionBegin", handler); },
    onNetworkStatusChange(handler) { on("networkStatusChange", handler); },
    offNetworkStatusChange(handler) { off("networkStatusChange", handler); },
    getBatteryInfoSync() { return { level: 88, isCharging: true }; },
    getBatteryInfo(options) {
      const result = { level: 88, isCharging: true };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    setClipboardData(options) {
      clipboardData = options && options.data ? String(options.data) : "";
      if (options && typeof options.success === "function") options.success({ errMsg: "setClipboardData:ok" });
      return { errMsg: "setClipboardData:ok" };
    },
    getClipboardData(options) {
      const result = { data: clipboardData };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    getScreenBrightness(options) {
      const result = { value: 0.75 };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    setScreenBrightness(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "setScreenBrightness:ok" });
      return { errMsg: "setScreenBrightness:ok" };
    },
    vibrateShort(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "vibrateShort:ok" });
      return { errMsg: "vibrateShort:ok" };
    },
    chooseImage(options) {
      const result = { tempFilePaths: ["wxfile://tmp/image.png"] };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    chooseMedia(options) {
      const result = { tempFiles: [{ tempFilePath: "wxfile://tmp/video.mp4" }] };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    previewImage(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "previewImage:ok" });
      return { errMsg: "previewImage:ok" };
    },
    previewMedia(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "previewMedia:ok" });
      return { errMsg: "previewMedia:ok" };
    },
    compressImage(options) {
      const result = { tempFilePath: "wxfile://tmp/compressed.png" };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    saveImageToPhotosAlbum(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "saveImageToPhotosAlbum:ok" });
      return { errMsg: "saveImageToPhotosAlbum:ok" };
    },
    scanCode(options) {
      const result = { result: "ok" };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    openPrivacyContract(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "openPrivacyContract:ok" });
      return { errMsg: "openPrivacyContract:ok" };
    },
    navigateToMiniProgram(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "navigateToMiniProgram:ok" });
      return { errMsg: "navigateToMiniProgram:ok" };
    },
    requestSubscribeMessage(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "requestSubscribeMessage:ok" });
      return { errMsg: "requestSubscribeMessage:ok" };
    },
    getAccountInfoSync() { return { miniProgram: { appId: "wx-test" } }; },
    getNetworkType(options) {
      const result = { networkType: "wifi" };
      if (options && typeof options.success === "function") options.success(result);
      return result;
    },
    reportEvent() { return { errMsg: "reportEvent:ok" }; },
    setInnerAudioOption(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "setInnerAudioOption:ok" });
      return { errMsg: "setInnerAudioOption:ok" };
    },
    onKeyDown(handler) { on("keyDown", handler); },
    offKeyDown(handler) { off("keyDown", handler); },
    setPreferredFramesPerSecond() { return { errMsg: "setPreferredFramesPerSecond:ok" }; },
    exitMiniProgram(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "exitMiniProgram:ok" });
      return { errMsg: "exitMiniProgram:ok" };
    },
    createFeedbackButton(options) {
      return { text: options && options.text, style: {}, show() {}, hide() {}, destroy() {} };
    },
    onCopyUrl(handler) { on("copyUrl", handler); },
    offCopyUrl(handler) { off("copyUrl", handler); },
    onAddToFavorites(handler) { on("addToFavorites", handler); },
    offAddToFavorites(handler) { off("addToFavorites", handler); },
    onHandoff(handler) { on("handoff", handler); },
    offHandoff(handler) { off("handoff", handler); },
    onGameLiveStateChange(handler) { on("gameLiveStateChange", handler); },
    offGameLiveStateChange(handler) { off("gameLiveStateChange", handler); },
    onBackgroundFetchData(handler) { on("backgroundFetchData", handler); },
    onMessage(handler) { on("message", handler); },
    createCanvas() { return { getContext() { return {}; } }; },
    getFileSystemManager() { return {}; },
    createInnerAudioContext() { return {}; },
    getStorageSync() {},
    setStorageSync() {},
    removeStorageSync() {},
    onTouchStart() {},
  };
}

function createNativeObject(kind, methods) {
  const object = { kind };
  for (const method of methods) {
    object[method] = () => ({ errMsg: `${method}:ok` });
  }
  return object;
}

function walkJsFiles(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      result.push(fullPath);
    }
  }
  return result;
}

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}
