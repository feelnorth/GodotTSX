(function (root) {
  'use strict';

  var tt = root.tt || (typeof tt !== 'undefined' ? tt : undefined);
  var gameGlobal = root.GameGlobal || (typeof GameGlobal !== 'undefined' ? GameGlobal : undefined);
  var sdkModule = typeof require === 'function'
    ? require('./sdk.js')
    : root.__jsbradgeGodotDouyinSdkModule;
  var sdk = root.__jsbradgeGodotSDK || sdkModule.createGodotDouyinSdk({
    root: root,
    tt: tt,
    gameGlobal: gameGlobal,
  });

  root.__jsbradgeGodotSDK = sdk;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = sdk;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
