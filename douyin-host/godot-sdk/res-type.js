(function (root) {
  'use strict';

  var sharedResource = loadShared('resource.js', '__godottsxMiniGameSharedResource');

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

  function createResType() {
    return {
      classify: function (resourcePath) {
        return sharedResource.classifyResourcePath(resourcePath);
      },
    };
  }

  var exportsObject = { createResType: createResType };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinResTypeModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
