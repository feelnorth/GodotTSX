(function (root) {
  'use strict';

  if (typeof require === 'function') {
    require('./godot-sdk/index.js');
    require('./adapter/douyin-godot-adapter.js');
  }

  root.__jsbradgeDouyinBooted = true;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { booted: true, platform: 'douyin' };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
