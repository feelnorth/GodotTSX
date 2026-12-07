(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');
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

  function createTexture() {
    function classifyTextureSource(texturePath) {
      return sharedResource.classifyResourcePath(texturePath);
    }

    function assertNoBusinessRedraw(plan) {
      var value = plan || {};
      var forbiddenKeys = ['gameplay', 'businessCanvas', 'drawLoop'];
      for (var i = 0; i < forbiddenKeys.length; i += 1) {
        if (Object.prototype.hasOwnProperty.call(value, forbiddenKeys[i])) {
          return response.fail('TEXTURE_BUSINESS_REDRAW_FORBIDDEN', 'Texture plans cannot carry gameplay redraw fields', {
            key: forbiddenKeys[i],
          });
        }
      }
      var text = JSON.stringify(value);
      var forbiddenText = ['Basket' + 'ball', 'draw' + 'Basket' + 'ball'];
      for (var j = 0; j < forbiddenText.length; j += 1) {
        if (text.indexOf(forbiddenText[j]) >= 0) {
          return response.fail('TEXTURE_BUSINESS_REDRAW_FORBIDDEN', 'Texture plans cannot carry gameplay redraw fields', {
            token: forbiddenText[j],
          });
        }
      }
      return response.ok(true);
    }

    return {
      classifyTextureSource: classifyTextureSource,
      assertNoBusinessRedraw: assertNoBusinessRedraw,
      createTextureDescriptor: function (texturePath) {
        var boundary = assertNoBusinessRedraw({ source: texturePath });
        if (!boundary.ok) return boundary;
        var cacheKey = sharedResource.createCacheKey(texturePath);
        if (!cacheKey.ok) return cacheKey;
        var classified = classifyTextureSource(texturePath);
        if (!classified.ok) return classified;
        return response.ok({
          kind: 'godot-resource',
          source: texturePath,
          resourceType: classified.value.kind,
          cacheKey: cacheKey.value,
        });
      },
    };
  }

  var exportsObject = { createTexture: createTexture };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinTextureModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
