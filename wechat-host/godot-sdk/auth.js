(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createAuth(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var diagnostics = settings.diagnostics;

    function messageFromError(error) {
      return (error && (error.errMsg || error.message)) || String(error);
    }

    function record(error, code, source) {
      if (diagnostics && typeof diagnostics.recordError === 'function') {
        diagnostics.recordError(error, code, source);
      }
    }

    function authorize(params) {
      if (typeof wx.authorize !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.authorize is unavailable'));
      }

      return new Promise(function (resolve) {
        try {
          wx.authorize(Object.assign({}, params || {}, {
            success: function (response) {
              resolve(ok(response || undefined));
            },
            fail: function (error) {
              resolve(fail('WX_AUTHORIZE_FAILED', messageFromError(error), error));
            },
          }));
        } catch (error) {
          record(error, 'WX_AUTHORIZE_FAILED', 'godot-sdk-auth-authorize');
          resolve(fail('WX_AUTHORIZE_FAILED', messageFromError(error), error));
        }
      });
    }

    return { authorize: authorize };
  }

  var exportsObject = { createAuth: createAuth };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotAuthModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
