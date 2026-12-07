(function (root) {
  'use strict';

  var resTypeModule = typeof require === 'function'
    ? require('./res-type.js')
    : root.__godottsxGodotResTypeModule;

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function trimSlashes(value) {
    return String(value || '').replace(/^\/+/, '');
  }

  function createResource(options) {
    var settings = options || {};
    var fs = settings.fs;
    var resType = settings.resType || resTypeModule;
    var fileInfo = settings.fileInfo;

    function resolve(input) {
      var classified = resType && typeof resType.classifyResourcePath === 'function'
        ? resType.classifyResourcePath(input)
        : null;
      if (!classified || !classified.ok) {
        return classified || fail('INVALID_RESOURCE_PATH', 'Resource path is required');
      }

      var value = Object.assign({}, classified.value);
      if (value.type === 'remote') {
        value.url = value.url || value.path;
      } else if (value.type === 'user') {
        value.localPath = value.localPath || (fs && typeof fs.toUserPath === 'function'
          ? fs.toUserPath(value.relativePath)
          : value.relativePath);
      } else if (value.type === 'cache') {
        value.localPath = fs && typeof fs.toUserPath === 'function'
          ? fs.toUserPath('cache/' + value.relativePath)
          : value.relativePath;
      } else if (value.type === 'temp') {
        value.localPath = value.path;
      } else if (value.type === 'package') {
        value.localPath = value.localPath || value.path.replace(/^\.\//, '');
      }

      value.kind = value.kind || value.type;
      if (fileInfo && typeof fileInfo.createCacheKey === 'function') {
        value.cacheKey = fileInfo.createCacheKey({
          path: value.localPath || value.path,
          url: value.url,
        });
      }
      return ok(value);
    }

    return { resolve: resolve };
  }

  var exportsObject = { createResource: createResource };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotResourceModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
