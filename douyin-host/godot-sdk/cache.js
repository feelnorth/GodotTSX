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

  function createCache() {
    var records = Object.create(null);
    function keyFor(resourcePath) {
      return sharedResource.createCacheKey(resourcePath);
    }
    return {
      put: function (resourcePath, record) {
        var key = keyFor(resourcePath);
        if (!key.ok) return key;
        records[key.value] = Object.assign({ resourcePath: resourcePath, cacheKey: key.value }, record || {});
        return response.ok(records[key.value]);
      },
      get: function (resourcePath) {
        var key = keyFor(resourcePath);
        if (!key.ok) return key;
        return records[key.value] ? response.ok(records[key.value]) : response.fail('CACHE_MISS', 'Cache record is not found', { resourcePath: resourcePath });
      },
      remove: function (resourcePath) {
        var key = keyFor(resourcePath);
        if (!key.ok) return key;
        delete records[key.value];
        return response.ok(true);
      },
      list: function () {
        return response.ok(Object.keys(records).map(function (key) { return records[key]; }));
      },
      clear: function () {
        records = Object.create(null);
        return response.ok(true);
      },
    };
  }

  var exportsObject = { createCache: createCache };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinCacheModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
