(function (root) {
  'use strict';

  function detectCapabilities(tt) {
    return {
      lifecycle: !!(tt && tt.onShow && tt.onHide),
      storage: !!(tt && tt.setStorageSync && tt.getStorageSync),
      touch: !!(tt && tt.onTouchStart),
      canvas: !!(tt && tt.createCanvas),
      audio: !!(tt && tt.createInnerAudioContext),
      network: !!(tt && tt.request),
      downloadFile: !!(tt && tt.downloadFile),
      uploadFile: !!(tt && tt.uploadFile),
      fileSystem: !!(tt && tt.getFileSystemManager),
      system: !!(tt && tt.getSystemInfoSync),
      windowInfo: !!(tt && tt.getWindowInfo),
      launchOptions: !!(tt && tt.getLaunchOptionsSync),
      logger: !!(tt && tt.getLogManager),
      realtimeLogger: !!(tt && tt.getRealtimeLogManager),
      update: !!(tt && tt.getUpdateManager),
      keyboard: !!(tt && tt.showKeyboard && tt.onKeyboardInput),
      accelerometer: !!(tt && tt.onAccelerometerChange),
      deviceMotion: !!(tt && tt.startDeviceMotionListening),
      gyroscope: !!(tt && tt.onGyroscopeChange),
    };
  }

  var exportsObject = { detectCapabilities: detectCapabilities };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
