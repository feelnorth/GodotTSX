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

  function createCloud() {
    return {
      callFunction: function () { return response.unavailable('cloud.callFunction'); },
      init: function () { return response.unavailable('cloud.init'); },
    };
  }

  var exportsObject = { createCloud: createCloud };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinCloudModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
