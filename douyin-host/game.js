(function (root) {
  'use strict';

  if (typeof require === 'function') {
    require('./godot-sdk/index.js');
    require('./adapter/douyin-godot-adapter.js');
    const { createDouyinTypedAbiBridge } = require('./godot-typed-abi-adapter.js');
    const runtimeRegistry = root.__jsbradgeDouyinRuntimeRegistry || {};
    root.__jsbradgeDouyinRuntimeRegistry = runtimeRegistry;
    root.__jsbradgeDouyinTypedAbiBridge = createDouyinTypedAbiBridge({
      tt: root.tt,
      module: root.__jsbradgeGodotWasmModule,
      dispatcher: root.__jsbradgeGodotTypedDispatcher,
      registry: runtimeRegistry,
    });
  }

  root.__jsbradgeDouyinBooted = true;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { booted: true, platform: 'douyin' };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
