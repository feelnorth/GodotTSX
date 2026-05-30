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
      fileSystem: !!(tt && tt.getFileSystemManager),
    };
  }

  var exportsObject = { detectCapabilities: detectCapabilities };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
