(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../mini-game-host/shared-sdk/' + fileName, '../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createSystem(options) {
    var tt = (options || {}).tt || {};
    return {
      getSystemInfoSync: function () { return response.callHostSync(tt, 'getSystemInfoSync'); },
      getWindowInfo: function () { return response.callHostSync(tt, 'getWindowInfo'); },
      getLaunchOptionsSync: function () { return response.callHostSync(tt, 'getLaunchOptionsSync'); },
      onError: function (handler) { return response.callHostSync(tt, 'onError', handler); },
      offError: function (handler) { return response.callHostSync(tt, 'offError', handler); },
      onUnhandledRejection: function (handler) { return response.callHostSync(tt, 'onUnhandledRejection', handler); },
      offUnhandledRejection: function (handler) { return response.callHostSync(tt, 'offUnhandledRejection', handler); },
    };
  }

  var exportsObject = { createSystem: createSystem };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinSystemModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
