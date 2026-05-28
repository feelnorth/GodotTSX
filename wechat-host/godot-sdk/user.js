(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createUser(options) {
    var wx = (options && options.wx) || {};

    function getUserProfile(params) {
      if (typeof wx.getUserProfile !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.getUserProfile is unavailable');
      }

      try {
        wx.getUserProfile(params || {});
        return ok(true);
      } catch (error) {
        return fail('WX_GET_USER_PROFILE_FAILED', error.message || String(error), error);
      }
    }

    return { getUserProfile: getUserProfile };
  }

  var exportsObject = { createUser: createUser };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotUserModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
