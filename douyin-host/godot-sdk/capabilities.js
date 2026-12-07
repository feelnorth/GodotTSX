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
      recorder: !!(tt && tt.getRecorderManager),
      camera: !!(tt && tt.createCameraContext),
      video: !!(tt && tt.createVideo),
      gameRecorder: !!(tt && tt.getGameRecorderManager),
      videoDecoder: !!(tt && tt.createVideoDecoder),
      font: !!(tt && tt.loadFont),
      texture: true,
      auth: !!(tt && tt.authorize),
      user: !!(tt && tt.getUserInfo),
      share: !!(tt && tt.shareAppMessage),
      openData: !!(tt && tt.getOpenDataContext),
      ad: !!(tt && tt.createRewardedVideoAd),
      cloud: !!(tt && tt.cloud),
      bluetooth: !!(tt && tt.openBluetoothAdapter),
      tcpSocket: !!(tt && tt.createTCPSocket),
      udpSocket: !!(tt && tt.createUDPSocket),
    };
  }

  var exportsObject = { detectCapabilities: detectCapabilities };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxGodotDouyinCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
