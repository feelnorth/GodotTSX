(function (root) {
  'use strict';

  function isFunction(value) {
    return typeof value === 'function';
  }

  function hasAnyFunction(target, names) {
    if (!target) {
      return false;
    }

    for (var index = 0; index < names.length; index += 1) {
      if (isFunction(target[names[index]])) {
        return true;
      }
    }

    return false;
  }

  function detectCapabilities(wx, rootObject) {
    var host = rootObject || root || {};
    var api = wx || host.wx || {};

    return {
      filesystem: hasAnyFunction(api, ['getFileSystemManager']),
      storage: hasAnyFunction(api, ['getStorageSync', 'setStorageSync', 'removeStorageSync', 'clearStorageSync']),
      touch: hasAnyFunction(api, ['onTouchStart', 'onTouchMove', 'onTouchEnd', 'onTouchCancel']),
      canvas: hasAnyFunction(api, ['createCanvas', 'createOffscreenCanvas']) || !!host.canvas,
      webgl: hasAnyFunction(api, ['createOffscreenCanvas']) || !!host.WebGLRenderingContext,
      audio: hasAnyFunction(api, ['createInnerAudioContext', 'createAudioContext']),
      network: hasAnyFunction(api, ['request']),
      downloadFile: hasAnyFunction(api, ['downloadFile']),
      uploadFile: hasAnyFunction(api, ['uploadFile']),
      userInfo: hasAnyFunction(api, ['getUserInfo', 'getUserProfile']),
      share: hasAnyFunction(api, ['shareAppMessage', 'showShareMenu', 'onShareAppMessage']),
      recorder: hasAnyFunction(api, ['getRecorderManager']),
      camera: hasAnyFunction(api, ['createCameraContext']),
      video: hasAnyFunction(api, ['createVideo', 'createVideoContext']),
    };
  }

  var exportsObject = {
    detectCapabilities: detectCapabilities,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
