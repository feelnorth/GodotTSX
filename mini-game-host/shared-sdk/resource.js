(function (root) {
  'use strict';

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function classifyResourcePath(resourcePath) {
    var value = String(resourcePath || '');
    if (/^https?:\/\//.test(value)) return ok({ path: value, kind: 'remote' });
    if (value.indexOf('res://') === 0) return ok({ path: value, kind: 'package' });
    if (value.indexOf('user://') === 0) return ok({ path: value, kind: 'user' });
    if (value.indexOf('ttfile://tmp') === 0 || value.indexOf('wxfile://tmp') === 0) return ok({ path: value, kind: 'temporary' });
    if (value.indexOf('ttfile://') === 0 || value.indexOf('wxfile://') === 0) return ok({ path: value, kind: 'host' });
    return fail('RESOURCE_PATH_UNKNOWN', 'Resource path kind is unknown', { path: value });
  }

  function createCacheKey(resourcePath) {
    var classified = classifyResourcePath(resourcePath);
    if (!classified.ok) return classified;
    return ok('asset:' + classified.value.kind + ':' + classified.value.path);
  }

  function describeFile(file) {
    var input = file || {};
    return ok({
      path: input.path || input.filePath || '',
      size: Number(input.size || 0),
      digest: input.digest || input.hash || '',
    });
  }

  var exportsObject = {
    classifyResourcePath: classifyResourcePath,
    createCacheKey: createCacheKey,
    describeFile: describeFile,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGameSharedResource = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
