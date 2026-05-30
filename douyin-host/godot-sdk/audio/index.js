(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) {
      return root[globalName];
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../../mini-game-host/shared-sdk/' + fileName,
        '../../mini-game-host/shared-sdk/' + fileName,
      ];
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          return require(candidates[i]);
        } catch (_) {
          // Try the next source/package layout.
        }
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createAudioModule(options) {
    var tt = (options || {}).tt || {};
    return {
      createAudio: function (src) {
        if (typeof tt.createInnerAudioContext !== 'function') {
          return response.unavailable('createInnerAudioContext');
        }
        try {
          var audio = tt.createInnerAudioContext();
          audio.src = src || '';
          return response.ok({
            nativeObject: audio,
            src: audio.src,
            play: function () {
              if (audio.play) {
                audio.play();
              }
              return response.ok(true);
            },
            pause: function () {
              if (audio.pause) {
                audio.pause();
              }
              return response.ok(true);
            },
            stop: function () {
              if (audio.stop) {
                audio.stop();
              }
              return response.ok(true);
            },
            destroy: function () {
              if (audio.destroy) {
                audio.destroy();
              }
              return response.ok(true);
            },
          });
        } catch (error) {
          return response.normalizeError(error, 'AUDIO_CREATE_FAILED');
        }
      },
    };
  }

  var exportsObject = { createAudioModule: createAudioModule };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinAudioModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
