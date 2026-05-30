(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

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

  function createStorage(options) {
    var tt = (options || {}).tt || {};
    return {
      setJson: function (key, value) {
        try {
          tt.setStorageSync(key, JSON.stringify(value));
          return response.ok(true);
        } catch (error) {
          return response.normalizeError(error, 'STORAGE_SET_FAILED');
        }
      },
      getJson: function (key) {
        try {
          var raw = tt.getStorageSync(key);
          return response.ok(typeof raw === 'string' ? JSON.parse(raw) : raw);
        } catch (error) {
          return response.normalizeError(error, 'STORAGE_GET_FAILED');
        }
      },
      remove: function (key) {
        try {
          tt.removeStorageSync(key);
          return response.ok(true);
        } catch (error) {
          return response.normalizeError(error, 'STORAGE_REMOVE_FAILED');
        }
      },
    };
  }

  var exportsObject = { createStorage: createStorage };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinStorageModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
