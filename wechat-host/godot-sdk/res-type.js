(function (root) {
  'use strict';

  var RESOURCE_TYPES = Object.freeze({
    REMOTE: 'remote',
    DATA: 'data',
    USER: 'user',
    CACHE: 'cache',
    TEMP: 'temp',
    PACKAGE: 'package',
  });

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function trimSlashes(value) {
    return String(value || '').replace(/^\/+/, '');
  }

  function normalizeResourcePath(input) {
    return String(input || '').replace(/\\/g, '/').trim();
  }

  function isRemotePath(input) {
    return /^https?:\/\//i.test(normalizeResourcePath(input));
  }

  function isUserDataPath(path) {
    return /^wxfile:\/\/(?:usr|user-data)/i.test(path);
  }

  function classifyResourcePath(input) {
    var path = normalizeResourcePath(input);
    if (!path) {
      return fail('INVALID_RESOURCE_PATH', 'Resource path is required');
    }

    if (isRemotePath(path)) {
      return ok({ type: RESOURCE_TYPES.REMOTE, kind: RESOURCE_TYPES.REMOTE, path: path, url: path });
    }

    if (/^data:/i.test(path)) {
      return ok({ type: RESOURCE_TYPES.DATA, kind: RESOURCE_TYPES.DATA, path: path });
    }

    if (path.indexOf('cache://') === 0) {
      var cacheRelative = trimSlashes(path.slice('cache://'.length));
      return ok({
        type: RESOURCE_TYPES.CACHE,
        kind: RESOURCE_TYPES.CACHE,
        path: path,
        relativePath: cacheRelative,
      });
    }

    if (path.indexOf('user://') === 0) {
      var userRelative = trimSlashes(path.slice('user://'.length));
      return ok({
        type: RESOURCE_TYPES.USER,
        kind: RESOURCE_TYPES.USER,
        path: path,
        relativePath: userRelative,
      });
    }

    if (/^wxfile:\/\/tmp/i.test(path) || /^tmp\//i.test(path) || path.indexOf('temp://') === 0) {
      return ok({
        type: RESOURCE_TYPES.TEMP,
        kind: RESOURCE_TYPES.TEMP,
        path: path,
        relativePath: trimSlashes(path.replace(/^temp:\/\//, '')),
      });
    }

    if (isUserDataPath(path)) {
      return ok({
        type: RESOURCE_TYPES.USER,
        kind: RESOURCE_TYPES.USER,
        path: path,
        localPath: path,
        relativePath: path,
      });
    }

    var packageRelative = trimSlashes(path.replace(/^res:\/\//, '').replace(/^\.\//, ''));
    return ok({
      type: RESOURCE_TYPES.PACKAGE,
      kind: RESOURCE_TYPES.PACKAGE,
      path: path,
      localPath: packageRelative,
      relativePath: packageRelative,
    });
  }

  var exportsObject = {
    RESOURCE_TYPES: RESOURCE_TYPES,
    classifyResourcePath: classifyResourcePath,
    normalizeResourcePath: normalizeResourcePath,
    isRemotePath: isRemotePath,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotResTypeModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
