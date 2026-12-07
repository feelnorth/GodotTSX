(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createFileSystem(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var diagnostics = settings.diagnostics;
    var manager = typeof wx.getFileSystemManager === 'function' ? wx.getFileSystemManager() : null;
    var userDataPath = wx.env && wx.env.USER_DATA_PATH ? wx.env.USER_DATA_PATH : 'wxfile://usr';

    function record(error, code, source) {
      if (diagnostics && typeof diagnostics.recordError === 'function') {
        diagnostics.recordError(error, code, source);
      }
    }

    function unavailable(apiName) {
      return fail('WX_API_UNAVAILABLE', apiName + ' is unavailable');
    }

    function getUserDataPath() {
      return userDataPath;
    }

    function toUserPath(path) {
      var suffix = String(path || '').replace(/^user:\/\//, '').replace(/^\/+/, '');
      return suffix ? userDataPath + '/' + suffix : userDataPath;
    }

    function callSync(methodName, args, successValue, source) {
      if (!manager || typeof manager[methodName] !== 'function') {
        return unavailable('FileSystemManager.' + methodName);
      }

      try {
        var result = manager[methodName].apply(manager, args || []);
        return ok(successValue === undefined ? result : successValue);
      } catch (error) {
        record(error, 'FS_' + methodName.toUpperCase() + '_FAILED', source || 'godot-sdk-fs');
        return fail('FS_' + methodName.toUpperCase() + '_FAILED', error.message || String(error), error);
      }
    }

    function exists(path) {
      if (!manager || typeof manager.accessSync !== 'function') {
        return unavailable('FileSystemManager.accessSync');
      }

      try {
        manager.accessSync(path);
        return ok(true);
      } catch (error) {
        return ok(false);
      }
    }

    function readFile(path, encoding) {
      var args = encoding === null ? [path] : [path, encoding || 'utf8'];
      return callSync('readFileSync', args, undefined, 'godot-sdk-fs-read');
    }

    function writeFile(path, data, encoding) {
      return callSync('writeFileSync', [path, data, encoding || 'utf8'], true, 'godot-sdk-fs-write');
    }

    function mkdirp(path) {
      if (!manager || typeof manager.mkdirSync !== 'function') {
        return unavailable('FileSystemManager.mkdirSync');
      }

      try {
        manager.mkdirSync(path, true);
        return ok(true);
      } catch (error) {
        record(error, 'FS_MKDIRP_FAILED', 'godot-sdk-fs-mkdirp');
        return fail('FS_MKDIRP_FAILED', error.message || String(error), error);
      }
    }

    function stat(path) {
      return callSync('statSync', [path], undefined, 'godot-sdk-fs-stat');
    }

    function unlink(path) {
      return callSync('unlinkSync', [path], true, 'godot-sdk-fs-unlink');
    }

    return {
      getUserDataPath: getUserDataPath,
      toUserPath: toUserPath,
      exists: exists,
      readFile: readFile,
      writeFile: writeFile,
      mkdirp: mkdirp,
      stat: stat,
      unlink: unlink,
    };
  }

  var exportsObject = { createFileSystem: createFileSystem };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotFileSystemModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
