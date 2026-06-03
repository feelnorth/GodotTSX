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
    var audios = Object.create(null);
    var nextId = 1;

    function createEventMethod(audio, eventHandlers, eventName, nativeOnName, nativeOffName) {
      return function (handler) {
        if (typeof handler !== 'function') {
          return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
        }
        eventHandlers[eventName] = handler;
        if (audio && typeof audio[nativeOnName] === 'function') {
          audio[nativeOnName](handler);
        }
        return response.ok(function unsubscribe() {
          delete eventHandlers[eventName];
          if (audio && typeof audio[nativeOffName] === 'function') {
            audio[nativeOffName](handler);
          }
        });
      };
    }

    function destroyAudio(id) {
      var wrapper = audios[id];
      if (!wrapper) {
        return response.ok(false);
      }
      if (wrapper.nativeObject && typeof wrapper.nativeObject.destroy === 'function') {
        wrapper.nativeObject.destroy();
      }
      delete audios[id];
      return response.ok(true);
    }

    return {
      createAudio: function (src) {
        if (typeof tt.createInnerAudioContext !== 'function') {
          return response.unavailable('createInnerAudioContext');
        }
        try {
          var audio = tt.createInnerAudioContext();
          audio.src = src || '';
          var id = 'audio-' + nextId;
          var eventHandlers = Object.create(null);
          nextId += 1;
          var wrapper = {
            id: id,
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
              return destroyAudio(id);
            },
            onPlay: createEventMethod(audio, eventHandlers, 'play', 'onPlay', 'offPlay'),
            onEnded: createEventMethod(audio, eventHandlers, 'ended', 'onEnded', 'offEnded'),
            onError: createEventMethod(audio, eventHandlers, 'error', 'onError', 'offError'),
            getState: function () {
              return response.ok({ id: id, src: audio.src, destroyed: !audios[id] });
            },
          };
          audios[id] = wrapper;
          return response.ok(wrapper);
        } catch (error) {
          return response.normalizeError(error, 'AUDIO_CREATE_FAILED');
        }
      },
      listAudio: function () {
        return response.ok(Object.keys(audios).map(function (id) { return audios[id]; }));
      },
      destroyAudio: destroyAudio,
    };
  }

  var exportsObject = { createAudioModule: createAudioModule };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinAudioModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
