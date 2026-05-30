(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');
  var sharedResource = loadShared('resource.js', '__jsbradgeMiniGameSharedResource');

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

  function createTexture() {
    return {
      createTextureDescriptor: function (texturePath) {
        var cacheKey = sharedResource.createCacheKey(texturePath);
        if (!cacheKey.ok) return cacheKey;
        return response.ok({
          kind: 'godot-resource',
          source: texturePath,
          cacheKey: cacheKey.value,
        });
      },
    };
  }

  var exportsObject = { createTexture: createTexture };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinTextureModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
