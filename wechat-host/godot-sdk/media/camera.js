(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createCamera(options) {
    var wx = (options && options.wx) || {};

    function createCameraInstance() {
      if (typeof wx.createCameraContext !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.createCameraContext is unavailable');
      }
      try {
        return ok(wx.createCameraContext());
      } catch (error) {
        return fail('WX_CREATE_CAMERA_FAILED', error.message || String(error), error);
      }
    }

    return { createCamera: createCameraInstance };
  }

  var exportsObject = { createCamera: createCamera };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotCameraModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
