(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code || 'UNKNOWN_ERROR', message: message || 'Unknown error', detail: detail };
  }

  function messageFromError(error) {
    if (!error) {
      return 'Unknown error';
    }
    if (typeof error === 'string') {
      return error;
    }
    if (error.errMsg) {
      return String(error.errMsg);
    }
    if (error.message) {
      return String(error.message);
    }
    return String(error);
  }

  function normalizeError(error, code) {
    if (error && error.ok === false) {
      return error;
    }
    return fail(code || 'PLATFORM_API_FAILED', messageFromError(error), error);
  }

  function unavailable(apiName) {
    return fail('PLATFORM_API_UNAVAILABLE', 'Platform API is unavailable: ' + apiName, { apiName: apiName });
  }

  function callHostSync(host, apiName, payload) {
    if (!host || typeof host[apiName] !== 'function') {
      return unavailable(apiName);
    }
    try {
      return ok(host[apiName](payload));
    } catch (error) {
      return normalizeError(error, 'PLATFORM_API_FAILED');
    }
  }

  function callHostAsync(host, apiName, payload) {
    if (!host || typeof host[apiName] !== 'function') {
      return unavailable(apiName);
    }

    var options = Object.assign({}, payload || {});
    return ok(new Promise(function (resolve, reject) {
      var originalSuccess = options.success;
      var originalFail = options.fail;

      options.success = function (result) {
        if (typeof originalSuccess === 'function') {
          originalSuccess(result);
        }
        resolve(result);
      };

      options.fail = function (error) {
        if (typeof originalFail === 'function') {
          originalFail(error);
        }
        reject(normalizeError(error, 'PLATFORM_API_FAILED'));
      };

      try {
        var result = host[apiName](options);
        if (result !== undefined && result !== null && typeof result.then === 'function') {
          result.then(resolve, reject);
        }
      } catch (error) {
        reject(normalizeError(error, 'PLATFORM_API_FAILED'));
      }
    }));
  }

  var exportsObject = {
    ok: ok,
    fail: fail,
    messageFromError: messageFromError,
    normalizeError: normalizeError,
    unavailable: unavailable,
    callHostSync: callHostSync,
    callHostAsync: callHostAsync,
    callWxSync: callHostSync,
    callWxAsync: callHostAsync,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGameSharedResponse = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
