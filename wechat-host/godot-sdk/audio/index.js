(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createAudioModule(options) {
    var wx = (options && options.wx) || {};

    function createAudio(src) {
      if (typeof wx.createInnerAudioContext !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.createInnerAudioContext is unavailable');
      }

      try {
        var audio = wx.createInnerAudioContext();
        if (src !== undefined && audio) {
          audio.src = src;
        }
        return ok(audio);
      } catch (error) {
        return fail('WX_CREATE_AUDIO_FAILED', error.message || String(error), error);
      }
    }

    return { createAudio: createAudio };
  }

  var exportsObject = { createAudioModule: createAudioModule };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotAudioModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
