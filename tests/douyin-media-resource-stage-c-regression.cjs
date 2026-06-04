#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const tt = ttMock.createTtMock();
const sdk = loadSdk(tt);

for (const fileName of [
  "fs.js",
  "res-type.js",
  "file-info.js",
  "resource.js",
  "cache.js",
  "media/video.js",
  "media/recorder.js",
  "media/camera.js",
  "media/game-recorder.js",
  "media/video-decoder.js",
  "font/index.js",
  "texture.js",
]) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }));
}

const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinC.mediaResource, true);
for (const name of ["fs", "resType", "fileInfo", "resource", "cache", "video", "recorder", "camera", "gameRecorder", "videoDecoder", "font", "texture"]) {
  assert.ok(snapshot.modules.includes(name), `${name} module should be exposed.`);
}

assert.equal(sdk.fs.writeFile({ filePath: "ttfile://usr/save.json", data: "{}" }).ok, true);
assert.equal(sdk.fs.readFile({ filePath: "ttfile://usr/save.json" }).value.data, "{}");
assert.equal(sdk.fs.mkdir({ dirPath: "ttfile://usr/cache" }).ok, true);
assert.equal(sdk.fs.access({ filePath: "ttfile://usr/save.json" }).ok, true);
const missingAccess = sdk.fs.access({ filePath: "ttfile://usr/missing.json" });
assert.equal(missingAccess.ok, false);
assert.equal(missingAccess.code, "FILE_ACCESS_FAILED");
assert.equal(sdk.fileInfo.getFileInfo({ filePath: "ttfile://usr/save.json" }).value.size, 2);
const noFsSdk = loadSdk({});
assert.equal(noFsSdk.fs.readFile({ filePath: "ttfile://usr/save.json" }).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(noFsSdk.fileInfo.getFileInfo({ filePath: "ttfile://usr/save.json" }).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(sdk.resType.classify("res://scenes/main.tscn").value.kind, "package");
assert.equal(sdk.resource.describeResource("res://scenes/main.tscn").value.cacheKey.startsWith("asset:"), true);
assert.equal(sdk.resource.describeResource("unknown://asset.bin").code, "RESOURCE_PATH_UNKNOWN");
assert.equal(sdk.cache.put("res://a.png", { filePath: "ttfile://usr/a.png" }).ok, true);
assert.equal(sdk.cache.get("res://a.png").value.filePath, "ttfile://usr/a.png");
assert.equal(sdk.cache.get("res://missing.png").code, "CACHE_MISS");
assert.equal(sdk.cache.list().value.length, 1);
assert.equal(sdk.cache.remove("res://a.png").ok, true);
assert.equal(sdk.cache.get("res://a.png").code, "CACHE_MISS");
assert.equal(sdk.cache.put("res://b.png", { filePath: "ttfile://usr/b.png" }).ok, true);
assert.equal(sdk.cache.clear().ok, true);
assert.equal(sdk.cache.list().value.length, 0);

const audio = sdk.audio.createAudio("res://click.mp3").value;
const offAudioPlay = audio.onPlay(() => {});
assert.equal(offAudioPlay.ok, true);
assert.equal(typeof offAudioPlay.value, "function");
assert.equal(typeof audio.nativeObject.__handlers.play, "function");
offAudioPlay.value();
assert.equal(audio.nativeObject.__handlers.play, undefined);
const offAudioPause = audio.onPause(() => {});
assert.equal(offAudioPause.ok, true);
assert.equal(typeof audio.nativeObject.__handlers.pause, "function");
offAudioPause.value();
assert.equal(audio.nativeObject.__handlers.pause, undefined);
const offAudioStop = audio.onStop(() => {});
assert.equal(offAudioStop.ok, true);
assert.equal(typeof audio.nativeObject.__handlers.stop, "function");
offAudioStop.value();
assert.equal(audio.nativeObject.__handlers.stop, undefined);
assert.equal(audio.setSource("res://next.mp3").ok, true);
assert.equal(audio.getState().value.src, "res://next.mp3");
assert.equal(audio.play().ok, true);
assert.equal(audio.getState().value.playing, true);
assert.equal(audio.pause().ok, true);
assert.equal(audio.getState().value.playing, false);
assert.equal(audio.seek(1.25).ok, true);
assert.equal(sdk.audio.listAudio().value.length, 1);
assert.equal(sdk.audio.getAudio(audio.id).value.id, audio.id);
assert.equal(sdk.audio.destroyAudio(audio.id).ok, true);
assert.equal(audio.play().code, "AUDIO_DESTROYED");
assert.equal(sdk.audio.getAudio(audio.id).code, "AUDIO_NOT_FOUND");

assert.equal(sdk.font.loadFont("res://fonts/main.ttf").value.family, "GodotFont");
assert.equal(sdk.font.getTextLineHeight({ fontSize: 20 }).value.lineHeight, 24);
assert.equal(sdk.font.measureText({ text: "AB", fontSize: 20 }).value.width, 20);
assert.equal(sdk.texture.classifyTextureSource("res://textures/ball.png").value.kind, "package");
assert.equal(sdk.texture.createTextureDescriptor("res://textures/ball.png").value.kind, "godot-resource");
assert.equal(sdk.texture.assertNoBusinessRedraw({ gameplay: true }).code, "TEXTURE_BUSINESS_REDRAW_FORBIDDEN");
const video = sdk.video.createVideo({ src: "res://intro.mp4" }).value;
const offVideoEnded = video.on("ended", () => {});
assert.equal(offVideoEnded.ok, true);
assert.equal(typeof video.nativeVideo.__handlers.ended, "function");
offVideoEnded.value();
assert.equal(video.nativeVideo.__handlers.ended, undefined);
assert.equal(video.play().ok, true);
assert.equal(video.pause().ok, true);
assert.equal(video.seek(3.5).ok, true);
assert.equal(video.destroy().ok, true);
assert.equal(video.play().code, "MEDIA_OBJECT_DESTROYED");
const recorder = sdk.recorder.getRecorderManager().value;
const offRecorderStart = recorder.onStart(() => {});
assert.equal(offRecorderStart.ok, true);
assert.equal(typeof offRecorderStart.value, "function");
assert.equal(typeof tt.__callbacks.recorderStart, "function");
offRecorderStart.value();
assert.equal(tt.__callbacks.recorderStart, undefined);
const offRecorderPause = recorder.onPause(() => {});
assert.equal(offRecorderPause.ok, true);
assert.equal(typeof tt.__callbacks.recorderPause, "function");
offRecorderPause.value();
assert.equal(tt.__callbacks.recorderPause, undefined);
assert.equal(recorder.pause().ok, true);
assert.equal(recorder.resume().ok, true);
assert.equal(recorder.stop().ok, true);
assert.equal(sdk.camera.createCameraContext().ok, true);
const camera = sdk.camera.createCameraContext().value;
const offCameraStop = camera.on("stop", () => {});
assert.equal(offCameraStop.ok, true);
assert.equal(typeof camera.nativeCamera.__handlers.stop, "function");
offCameraStop.value();
assert.equal(camera.nativeCamera.__handlers.stop, undefined);
assert.equal(camera.listenFrameChange().ok, true);
assert.equal(camera.closeFrameChange().ok, true);
assert.equal(camera.destroy().ok, true);
const gameRecorder = sdk.gameRecorder.getGameRecorderManager().value;
const offGameRecorderStart = gameRecorder.onStart(() => {});
assert.equal(offGameRecorderStart.ok, true);
assert.equal(typeof offGameRecorderStart.value, "function");
assert.equal(typeof tt.__callbacks.gameRecorderStart, "function");
offGameRecorderStart.value();
assert.equal(tt.__callbacks.gameRecorderStart, undefined);
assert.equal(gameRecorder.start({ duration: 10 }).ok, true);
assert.equal(sdk.videoDecoder.createVideoDecoder({ source: "res://intro.mp4" }).ok, true);

console.log("Douyin media resource stage C regression passed.");

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  loadInContext(path.join(sdkDir, "index.js"), cache, context);
  return context.__jsbradgeGodotSDK;
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  return loadInContext(filePath, new Map(), context);
}

function loadInContext(filePath, cache, context) {
  const resolvedPath = path.resolve(filePath);
  const normalized = path.relative(root, resolvedPath).replace(/\\/g, "/");
  if (cache.has(normalized)) return cache.get(normalized).exports;
  const module = { exports: {} };
  cache.set(normalized, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => loadInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  try {
    new vm.Script(fs.readFileSync(resolvedPath, "utf8"), { filename: resolvedPath }).runInContext(context);
  } finally {
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
  }
  return module.exports;
}
