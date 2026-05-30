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

  function createFileInfo(options) {
    var tt = (options || {}).tt || {};
    return {
      getFileInfo: function (payload) {
        if (!tt || typeof tt.getFileSystemManager !== 'function') return response.unavailable('getFileSystemManager');
        var fs = tt.getFileSystemManager();
        if (!fs || typeof fs.getFileInfo !== 'function') return response.unavailable('fileSystem.getFileInfo');
        var captured = null;
        try {
          var result = fs.getFileInfo(Object.assign({}, payload || {}, {
            success: function (info) { captured = info; },
          }));
          return sharedResource.describeFile(Object.assign({}, captured || result || {}, { path: payload && payload.filePath }));
        } catch (error) {
          return response.normalizeError(error, 'FILE_INFO_FAILED');
        }
      },
    };
  }

  var exportsObject = { createFileInfo: createFileInfo };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinFileInfoModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
