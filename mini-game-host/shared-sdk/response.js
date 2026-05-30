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

  var exportsObject = {
    ok: ok,
    fail: fail,
    messageFromError: messageFromError,
    normalizeError: normalizeError,
    unavailable: unavailable,
    callHostSync: callHostSync,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameSharedResponse = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
