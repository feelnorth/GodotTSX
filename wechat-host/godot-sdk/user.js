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

    function callbackNotInvoked(apiName) {
      return fail(
        'WX_CALLBACK_NOT_INVOKED',
        'wx.' + apiName + ' did not invoke success or fail callback.',
        { api: apiName },
      );
    }

    function getUserProfile(params) {
      if (typeof wx.getUserProfile !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.getUserProfile is unavailable'));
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
          var task = wx.getUserProfile(Object.assign({}, params || {}, {
            success: function (response) {
              settle(ok(response || undefined));
            },
            fail: function (error) {
              record(error, 'WX_USER_PROFILE_FAILED', 'godot-sdk-user-profile');
              settle(fail('WX_USER_PROFILE_FAILED', messageFromError(error), error));
            },
          }));
          if (!settled && task && typeof task.then === 'function') {
            task.then(function (response) {
              settle(ok(response || undefined));
            }, function (error) {
              record(error, 'WX_USER_PROFILE_FAILED', 'godot-sdk-user-profile');
              settle(fail('WX_USER_PROFILE_FAILED', messageFromError(error), error));
            });
          } else if (!settled && task === undefined) {
            settle(callbackNotInvoked('getUserProfile'));
          }
        } catch (error) {
          record(error, 'WX_USER_PROFILE_FAILED', 'godot-sdk-user-profile');
          settle(fail('WX_USER_PROFILE_FAILED', messageFromError(error), error));
        }
      });
    }

    return { getUserProfile: getUserProfile };
  }

  var exportsObject = { createUser: createUser };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotUserModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
