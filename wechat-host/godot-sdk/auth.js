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
      return callWx('authorize', params, 'WX_AUTHORIZE_FAILED', 'godot-sdk-auth-authorize');
    }

    function callWx(name, params, failCode, source) {
      if (typeof wx[name] !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.' + name + ' is unavailable'));
      }
      return new Promise(function (resolve) {
        var settled = false;

        function settle(result) {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        }

        try {
          var task = wx[name](Object.assign({}, params || {}, {
            success: function (response) {
              settle(ok(response || undefined));
            },
            fail: function (error) {
              record(error, failCode, source);
              settle(fail(failCode, messageFromError(error), error));
            },
          }));
          if (!settled && task && typeof task.then === 'function') {
            task.then(function (response) {
              settle(ok(response || undefined));
            }, function (error) {
              record(error, failCode, source);
              settle(fail(failCode, messageFromError(error), error));
            });
          }
        } catch (error) {
          record(error, failCode, source);
          settle(fail(failCode, messageFromError(error), error));
        }
      });
    }

    function callSync(name, failCode, source) {
      if (typeof wx[name] !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.' + name + ' is unavailable');
      }
      try {
        return ok(wx[name]());
      } catch (error) {
        record(error, failCode, source);
        return fail(failCode, messageFromError(error), error);
      }
    }

    return {
      authorize: authorize,
      login: function (params) {
        return callWx('login', params, 'WX_LOGIN_FAILED', 'godot-sdk-auth-login');
      },
      checkSession: function (params) {
        return callWx('checkSession', params, 'WX_CHECK_SESSION_FAILED', 'godot-sdk-auth-check-session');
      },
      getSetting: function (params) {
        return callWx('getSetting', params, 'WX_GET_SETTING_FAILED', 'godot-sdk-auth-get-setting');
      },
      getSystemSetting: function () {
        return callSync('getSystemSetting', 'WX_GET_SYSTEM_SETTING_FAILED', 'godot-sdk-auth-get-system-setting');
      },
    };
  }

  var exportsObject = { createAuth: createAuth };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotAuthModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
