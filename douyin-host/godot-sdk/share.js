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

  function createShare(options) {
    var tt = (options || {}).tt || {};
    return {
      shareAppMessage: function (payload) { return response.callHostAsync(tt, 'shareAppMessage', payload || {}); },
      showShareMenu: function (payload) { return response.callHostAsync(tt, 'showShareMenu', payload || {}); },
    };
  }

  var exportsObject = { createShare: createShare };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinShareModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
