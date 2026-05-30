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

  function getFs(tt) {
    return tt && typeof tt.getFileSystemManager === 'function' ? tt.getFileSystemManager() : null;
  }

  function createFileSystem(options) {
    var tt = (options || {}).tt || {};
    return {
      writeFile: function (payload) {
        var fs = getFs(tt);
        if (!fs) return response.unavailable('getFileSystemManager');
        try {
          if (typeof fs.writeFileSync === 'function') {
            fs.writeFileSync(payload.filePath, payload.data);
            return response.ok(undefined);
          }
          return response.unavailable('fileSystem.writeFileSync');
        } catch (error) {
          return response.normalizeError(error, 'FILE_WRITE_FAILED');
        }
      },
      readFile: function (payload) {
        var fs = getFs(tt);
        if (!fs) return response.unavailable('getFileSystemManager');
        try {
          if (typeof fs.readFileSync === 'function') {
            return response.ok({ data: fs.readFileSync(payload.filePath) });
          }
          return response.unavailable('fileSystem.readFileSync');
        } catch (error) {
          return response.normalizeError(error, 'FILE_READ_FAILED');
        }
      },
      mkdir: function (payload) {
        var fs = getFs(tt);
        if (!fs) return response.unavailable('getFileSystemManager');
        try {
          if (typeof fs.mkdirSync === 'function') {
            fs.mkdirSync(payload.dirPath);
            return response.ok(undefined);
          }
          return response.unavailable('fileSystem.mkdirSync');
        } catch (error) {
          return response.normalizeError(error, 'DIRECTORY_CREATE_FAILED');
        }
      },
      access: function (payload) {
        var fs = getFs(tt);
        if (!fs) return response.unavailable('getFileSystemManager');
        try {
          if (typeof fs.accessSync === 'function') {
            fs.accessSync(payload.filePath);
            return response.ok(true);
          }
          return response.unavailable('fileSystem.accessSync');
        } catch (error) {
          return response.normalizeError(error, 'FILE_ACCESS_FAILED');
        }
      },
    };
  }

  var exportsObject = { createFileSystem: createFileSystem };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinFileSystemModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
