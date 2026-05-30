(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../../mini-game-host/shared-sdk/' + fileName, '../../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function wrapDecoder(decoder) {
    return {
      start: function () { return call(decoder, 'start'); },
      stop: function () { return call(decoder, 'stop'); },
      remove: function () { return call(decoder, 'remove'); },
    };
  }

  function call(target, method) {
    if (!target || typeof target[method] !== 'function') return response.unavailable('videoDecoder.' + method);
    try { return response.ok(target[method]()); } catch (error) { return response.normalizeError(error, 'VIDEO_DECODER_FAILED'); }
  }

  function createVideoDecoderModule(options) {
    var tt = (options || {}).tt || {};
    return {
      createVideoDecoder: function (payload) {
        if (typeof tt.createVideoDecoder !== 'function') return response.unavailable('createVideoDecoder');
        try { return response.ok(wrapDecoder(tt.createVideoDecoder(payload || {}))); } catch (error) { return response.normalizeError(error, 'VIDEO_DECODER_CREATE_FAILED'); }
      },
    };
  }

  var exportsObject = { createVideoDecoderModule: createVideoDecoderModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinVideoDecoderModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
