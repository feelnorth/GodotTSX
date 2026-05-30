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

  function createVideoModule(options) {
    var tt = (options || {}).tt || {};
    return {
      createVideo: function (payload) {
        if (typeof tt.createVideo !== 'function') return response.unavailable('createVideo');
        try {
          var nativeVideo = tt.createVideo(payload || {});
          return response.ok({
            nativeVideo: nativeVideo,
            play: function () { if (nativeVideo.play) nativeVideo.play(); return response.ok(true); },
            pause: function () { if (nativeVideo.pause) nativeVideo.pause(); return response.ok(true); },
            destroy: function () { if (nativeVideo.destroy) nativeVideo.destroy(); return response.ok(true); },
          });
        } catch (error) {
          return response.normalizeError(error, 'VIDEO_CREATE_FAILED');
        }
      },
    };
  }

  var exportsObject = { createVideoModule: createVideoModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinVideoModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
