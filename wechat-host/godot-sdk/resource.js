(function (root) {
  'use strict';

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

    function resolve(input) {
      if (!input || typeof input !== 'string') {
        return fail('INVALID_RESOURCE_PATH', 'Resource path is required');
      }

      if (/^https?:\/\//i.test(input)) {
        return ok({ kind: 'remote', url: input, path: input });
      }

      if (input.indexOf('user://') === 0) {
        var userPath = trimSlashes(input.slice('user://'.length));
        return ok({
          kind: 'user',
          path: input,
          localPath: fs && typeof fs.toUserPath === 'function' ? fs.toUserPath(userPath) : userPath,
          relativePath: userPath,
        });
      }

      return ok({
        kind: 'package',
        path: input,
        localPath: input.replace(/^\.\//, ''),
        relativePath: trimSlashes(input),
      });
    }

    return { resolve: resolve };
  }

  var exportsObject = { createResource: createResource };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotResourceModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
