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
      if (typeof wx.getUserProfile !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.getUserProfile is unavailable'));
      }

      return new Promise(function (resolve) {
        try {
          wx.getUserProfile(Object.assign({}, params || {}, {
            success: function (response) {
              resolve(ok(response || undefined));
            },
            fail: function (error) {
              resolve(fail('WX_USER_PROFILE_FAILED', messageFromError(error), error));
            },
          }));
        } catch (error) {
          record(error, 'WX_USER_PROFILE_FAILED', 'godot-sdk-user-profile');
          resolve(fail('WX_USER_PROFILE_FAILED', messageFromError(error), error));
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
