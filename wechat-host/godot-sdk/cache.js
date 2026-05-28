(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createCache(options) {
    var settings = options || {};
    var fs = settings.fs;
    var network = settings.network;

    function safeKey(cacheKey) {
      return String(cacheKey || '').replace(/[^a-zA-Z0-9._-]/g, '_');
    }

    function getCachePath(cacheKey) {
      if (!cacheKey) {
        return fail('INVALID_CACHE_KEY', 'Cache key is required');
      }
      if (!fs || typeof fs.toUserPath !== 'function') {
        return fail('FS_UNAVAILABLE', 'File system module is unavailable');
      }
      return ok(fs.toUserPath('cache/' + safeKey(cacheKey)));
    }

    function downloadToCache(resource) {
      if (!resource || !resource.url) {
        return Promise.resolve(fail('INVALID_CACHE_RESOURCE', 'Cache resource url is required'));
      }
      if (!network || typeof network.downloadFile !== 'function') {
        return Promise.resolve(fail('NETWORK_UNAVAILABLE', 'Network module is unavailable'));
      }

      var cachePathResult = getCachePath(resource.cacheKey || resource.url);
      if (!cachePathResult.ok) {
        return Promise.resolve(cachePathResult);
      }

      var cachePath = cachePathResult.value;
      if (typeof fs.mkdirp !== 'function') {
        return Promise.resolve(fail('FS_UNAVAILABLE', 'File system mkdirp is unavailable'));
      }
      var cacheDirResult = fs.mkdirp(fs.toUserPath('cache'));
      if (!cacheDirResult.ok) {
        return Promise.resolve(cacheDirResult);
      }

      return network.downloadFile({ url: resource.url, filePath: cachePath }).then(function (result) {
        if (!result.ok) {
          return result;
        }
        return ok({
          cachePath: cachePath,
          tempFilePath: (result.value && result.value.tempFilePath) || cachePath,
        });
      });
    }

    return {
      getCachePath: getCachePath,
      downloadToCache: downloadToCache,
    };
  }

  var exportsObject = { createCache: createCache };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotCacheModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
