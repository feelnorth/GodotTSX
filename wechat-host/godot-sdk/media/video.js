(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createVideo(options) {
    var wx = (options && options.wx) || {};

    function createVideoInstance(params) {
      if (typeof wx.createVideo !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.createVideo is unavailable');
      }
      try {
        return ok(wx.createVideo(params || {}));
      } catch (error) {
        return fail('WX_CREATE_VIDEO_FAILED', error.message || String(error), error);
      }
    }

    return { createVideo: createVideoInstance };
  }

  var exportsObject = { createVideo: createVideo };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotVideoModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
