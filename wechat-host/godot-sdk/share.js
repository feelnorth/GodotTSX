(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createShare(options) {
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

    function callWx(name, params, failCode, source) {
      if (typeof wx[name] !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.' + name + ' is unavailable'));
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
          var result = wx[name](Object.assign({}, params || {}, {
            success: function (response) {
              settle(ok(response || undefined));
            },
            fail: function (error) {
              record(error, failCode, source);
              settle(fail(failCode, messageFromError(error), error));
            },
          }));

          if (!settled && result && typeof result.then === 'function') {
            result.then(function (response) {
              settle(ok(response));
            }, function (error) {
              record(error, failCode, source);
              settle(fail(failCode, messageFromError(error), error));
            });
          } else if (!settled && result === undefined) {
            startNoCallbackTimer(name);
          }
        } catch (error) {
          record(error, failCode, source);
          settle(fail(failCode, messageFromError(error), error));
        }
      });
    }

    return {
      shareAppMessage: function (params) {
        return callWx(
          'shareAppMessage',
          params,
          'WX_SHARE_APP_MESSAGE_FAILED',
          'godot-sdk-share-app-message',
        );
      },
      showShareMenu: function (params) {
        return callWx(
          'showShareMenu',
          params,
          'WX_SHOW_SHARE_MENU_FAILED',
          'godot-sdk-show-share-menu',
        );
      },
    };
  }

  var exportsObject = { createShare: createShare };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotShareModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
