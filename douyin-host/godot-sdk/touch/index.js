(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) {
      return root[globalName];
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../../mini-game-host/shared-sdk/' + fileName,
        '../../mini-game-host/shared-sdk/' + fileName,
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

  function createTouch(options) {
    var tt = (options || {}).tt || {};

    function on(apiName, offName, listener) {
      if (typeof listener !== 'function') {
        return response.fail('INVALID_TOUCH_LISTENER', 'Touch listener is required');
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
      onTouchStart: function (listener) { return on('onTouchStart', 'offTouchStart', listener); },
      onTouchMove: function (listener) { return on('onTouchMove', 'offTouchMove', listener); },
      onTouchEnd: function (listener) { return on('onTouchEnd', 'offTouchEnd', listener); },
      onTouchCancel: function (listener) { return on('onTouchCancel', 'offTouchCancel', listener); },
    };
  }

  var exportsObject = { createTouch: createTouch };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinTouchModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
