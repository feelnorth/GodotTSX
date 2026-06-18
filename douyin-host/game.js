(function (root) {
  'use strict';

  if (typeof require === 'function') {
    require('./godot-sdk/index.js');
    require('./adapter/douyin-godot-adapter.js');
    const { createDouyinTypedAbiBridge } = require('./godot-typed-abi-adapter.js');
    root.__jsbradgeDouyinTypedAbiBridge = createDouyinTypedAbiBridge({
      tt: root.tt,
      module: root.__jsbradgeGodotWasmModule,
      dispatcher: root.__jsbradgeGodotTypedDispatcher,
    });
  }

  root.__jsbradgeDouyinBooted = true;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { booted: true, platform: 'douyin' };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
