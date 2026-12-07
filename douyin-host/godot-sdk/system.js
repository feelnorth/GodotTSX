(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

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
    function on(apiName, offName, handler) {
      if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
      if (typeof tt[apiName] !== 'function') return response.unavailable(apiName);
      try {
        tt[apiName](handler);
        return response.ok(function unsubscribe() {
          if (typeof tt[offName] === 'function') tt[offName](handler);
        });
      } catch (error) {
        return response.normalizeError(error, 'SYSTEM_EVENT_FAILED');
      }
    }
    return {
      getSystemInfoSync: function () { return response.callHostSync(tt, 'getSystemInfoSync'); },
      getWindowInfo: function () { return response.callHostSync(tt, 'getWindowInfo'); },
      getLaunchOptionsSync: function () { return response.callHostSync(tt, 'getLaunchOptionsSync'); },
      onError: function (handler) { return on('onError', 'offError', handler); },
      offError: function (handler) { return response.callHostSync(tt, 'offError', handler); },
      onUnhandledRejection: function (handler) { return on('onUnhandledRejection', 'offUnhandledRejection', handler); },
      offUnhandledRejection: function (handler) { return response.callHostSync(tt, 'offUnhandledRejection', handler); },
    };
  }

  var exportsObject = { createSystem: createSystem };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinSystemModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
