(function (root) {
  'use strict';

  if (typeof require === 'function') {
    require('./godot-sdk/index.js');
    require('./adapter/douyin-godot-adapter.js');
    const { createDouyinTypedAbiBridge } = require('./godot-typed-abi-adapter.js');
    const runtimeRegistry = root.__godottsxDouyinRuntimeRegistry || {};
    root.__godottsxDouyinRuntimeRegistry = runtimeRegistry;
    root.__godottsxDouyinTypedAbiBridge = createDouyinTypedAbiBridge({
      tt: root.tt,
      module: root.__godottsxGodotWasmModule,
      dispatcher: root.__godottsxGodotTypedDispatcher,
      registry: runtimeRegistry,
    });
  }

  root.__godottsxDouyinBooted = true;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { booted: true, platform: 'douyin' };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
