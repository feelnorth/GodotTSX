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
    var noCallbackTimeoutMs = 30;

    function messageFromError(error) {
      return (error && (error.errMsg || error.message)) || String(error);
    }

    function record(error, code, source) {
      if (diagnostics && typeof diagnostics.recordError === 'function') {
        diagnostics.recordError(error, code, source);
      }
    }

    function callbackNotInvoked(apiName) {
      return fail(
        'WX_CALLBACK_NOT_INVOKED',
        'wx.' + apiName + ' did not invoke success or fail callback.',
        { api: apiName },
      );
    }

    function authorize(params) {
      if (typeof wx.authorize !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.authorize is unavailable'));
      }

      return new Promise(function (resolve) {
        var settled = false;
        var noCallbackTimer = null;

        function settle(result) {
          if (!settled) {
            settled = true;
            if (noCallbackTimer !== null) {
              clearTimeout(noCallbackTimer);
              noCallbackTimer = null;
            }
            resolve(result);
          }
        }

        function startNoCallbackTimer(apiName) {
          noCallbackTimer = setTimeout(function () {
            settle(callbackNotInvoked(apiName));
          }, noCallbackTimeoutMs);
        }

        try {
          var task = wx.authorize(Object.assign({}, params || {}, {
            success: function (response) {
              settle(ok(response || undefined));
            },
            fail: function (error) {
              record(error, 'WX_AUTHORIZE_FAILED', 'godot-sdk-auth-authorize');
              settle(fail('WX_AUTHORIZE_FAILED', messageFromError(error), error));
            },
          }));
          if (!settled && task && typeof task.then === 'function') {
            task.then(function (response) {
              settle(ok(response || undefined));
            }, function (error) {
              record(error, 'WX_AUTHORIZE_FAILED', 'godot-sdk-auth-authorize');
              settle(fail('WX_AUTHORIZE_FAILED', messageFromError(error), error));
            });
          } else if (!settled && task === undefined) {
            startNoCallbackTimer('authorize');
          }
        } catch (error) {
          record(error, 'WX_AUTHORIZE_FAILED', 'godot-sdk-auth-authorize');
          settle(fail('WX_AUTHORIZE_FAILED', messageFromError(error), error));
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
