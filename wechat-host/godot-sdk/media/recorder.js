(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createRecorder(options) {
    var wx = (options && options.wx) || {};

    function getRecorderManager() {
      if (typeof wx.getRecorderManager !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.getRecorderManager is unavailable');
      }
      try {
        return ok(wx.getRecorderManager());
      } catch (error) {
        return fail('WX_GET_RECORDER_MANAGER_FAILED', error.message || String(error), error);
      }
    }

    return { getRecorderManager: getRecorderManager };
  }

  var exportsObject = { createRecorder: createRecorder };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotRecorderModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
