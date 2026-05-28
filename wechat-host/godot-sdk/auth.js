(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createAuth(options) {
    var wx = (options && options.wx) || {};

    function authorize(params) {
      if (typeof wx.authorize !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.authorize is unavailable');
      }

      try {
        wx.authorize(params || {});
        return ok(true);
      } catch (error) {
        return fail('WX_AUTHORIZE_FAILED', error.message || String(error), error);
      }
    }

    return { authorize: authorize };
  }

  var exportsObject = { createAuth: createAuth };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotAuthModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
