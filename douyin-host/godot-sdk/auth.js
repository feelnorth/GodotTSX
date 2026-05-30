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

  function createAuth(options) {
    var tt = (options || {}).tt || {};
    return {
      authorize: function (payload) { return response.callHostAsync(tt, 'authorize', payload || {}); },
      getSetting: function (payload) { return response.callHostAsync(tt, 'getSetting', payload || {}); },
    };
  }

  var exportsObject = { createAuth: createAuth };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinAuthModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
