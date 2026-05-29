(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createUser(options) {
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

    function getUserProfile(params) {
      return callWx('getUserProfile', params, 'WX_USER_PROFILE_FAILED', 'godot-sdk-user-profile');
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

    return {
      getUserProfile: getUserProfile,
      getUserInfo: function (params) {
        return callWx('getUserInfo', params, 'WX_USER_INFO_FAILED', 'godot-sdk-user-info');
      },
    };
  }

  var exportsObject = { createUser: createUser };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotUserModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
