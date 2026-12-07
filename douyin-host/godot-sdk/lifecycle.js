(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) {
      return root[globalName];
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/' + fileName,
        '../mini-game-host/shared-sdk/' + fileName,
      ];
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          return require(candidates[i]);
        } catch (_) {
          // Try the next source/package layout.
        }
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createLifecycle(options) {
    var tt = (options || {}).tt || {};

    function on(apiName, offName, listener) {
      if (typeof listener !== 'function') {
        return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
      }
      if (typeof tt[apiName] !== 'function') {
        return response.unavailable(apiName);
      }
      tt[apiName](listener);
      return response.ok(function () {
        if (typeof tt[offName] === 'function') {
          tt[offName](listener);
        }
      });
    }

    return {
      onShow: function (listener) { return on('onShow', 'offShow', listener); },
      onHide: function (listener) { return on('onHide', 'offHide', listener); },
      onError: function (listener) { return on('onError', 'offError', listener); },
      onUnhandledRejection: function (listener) { return on('onUnhandledRejection', 'offUnhandledRejection', listener); },
    };
  }

  var exportsObject = { createLifecycle: createLifecycle };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxGodotDouyinLifecycleModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
