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

  function createResource() {
    return {
      describeResource: function (resourcePath) {
        var classified = sharedResource.classifyResourcePath(resourcePath);
        if (!classified.ok) return classified;
        var cacheKey = sharedResource.createCacheKey(resourcePath);
        if (!cacheKey.ok) return cacheKey;
        return {
          ok: true,
          value: {
            path: classified.value.path,
            kind: classified.value.kind,
            cacheKey: cacheKey.value,
          },
        };
      },
    };
  }

  var exportsObject = { createResource: createResource };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinResourceModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
