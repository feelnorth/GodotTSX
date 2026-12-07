(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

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
        eventHandlers[eventName] = eventHandlers[eventName] || [];
        eventHandlers[eventName].push(handler);
        if (audio && typeof audio[nativeOnName] === 'function') {
          audio[nativeOnName](handler);
        }
        return response.ok(function unsubscribe() {
          removeHandler(eventHandlers[eventName], handler);
          if (eventHandlers[eventName] && eventHandlers[eventName].length === 0) {
            delete eventHandlers[eventName];
          }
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
      return wrapper.destroy();
    }

    function getAudio(id) {
      var wrapper = audios[id];
      if (!wrapper) {
        return response.fail('AUDIO_NOT_FOUND', 'Audio object does not exist', { id: id });
      }
      return response.ok(wrapper);
    }

    function removeHandler(handlers, handler) {
      if (!handlers) {
        return;
      }
      var index = handlers.indexOf(handler);
      if (index >= 0) {
        handlers.splice(index, 1);
      }
    }

    return {
      createAudio: function (input) {
        if (typeof tt.createInnerAudioContext !== 'function') {
          return response.unavailable('createInnerAudioContext');
        }
        try {
          var params = typeof input === 'string' ? { src: input } : Object.assign({}, input || {});
          var audio = tt.createInnerAudioContext();
          audio.src = params.src || '';
          if (params.loop !== undefined) {
            audio.loop = !!params.loop;
          }
          var id = 'audio-' + nextId;
          var eventHandlers = Object.create(null);
          var state = {
            id: id,
            src: audio.src,
            loop: !!audio.loop,
            playing: false,
            destroyed: false,
          };
          nextId += 1;

          function ensureAlive() {
            if (state.destroyed) {
              return response.fail('AUDIO_DESTROYED', 'Audio object has been destroyed', { id: id });
            }
            return response.ok(true);
          }

          function callAudio(methodName, args, update) {
            var alive = ensureAlive();
            if (!alive.ok) {
              return alive;
            }
            if (audio && typeof audio[methodName] === 'function') {
              audio[methodName].apply(audio, args || []);
            }
            if (typeof update === 'function') {
              update();
            }
            return response.ok(true);
          }

          var wrapper = {
            id: id,
            nativeObject: audio,
            setSource: function (src) {
              var alive = ensureAlive();
              if (!alive.ok) {
                return alive;
              }
              state.src = String(src || '');
              audio.src = state.src;
              return response.ok(true);
            },
            play: function () {
              return callAudio('play', [], function () { state.playing = true; });
            },
            pause: function () {
              return callAudio('pause', [], function () { state.playing = false; });
            },
            stop: function () {
              return callAudio('stop', [], function () { state.playing = false; });
            },
            seek: function (position) {
              return callAudio('seek', [position]);
            },
            destroy: function () {
              if (!state.destroyed && audio && typeof audio.destroy === 'function') {
                audio.destroy();
              }
              state.destroyed = true;
              state.playing = false;
              delete audios[id];
              return response.ok(true);
            },
            onPlay: createEventMethod(audio, eventHandlers, 'play', 'onPlay', 'offPlay'),
            onPause: createEventMethod(audio, eventHandlers, 'pause', 'onPause', 'offPause'),
            onStop: createEventMethod(audio, eventHandlers, 'stop', 'onStop', 'offStop'),
            onEnded: createEventMethod(audio, eventHandlers, 'ended', 'onEnded', 'offEnded'),
            onError: createEventMethod(audio, eventHandlers, 'error', 'onError', 'offError'),
            onWaiting: createEventMethod(audio, eventHandlers, 'waiting', 'onWaiting', 'offWaiting'),
            onCanplay: createEventMethod(audio, eventHandlers, 'canplay', 'onCanplay', 'offCanplay'),
            onSeeking: createEventMethod(audio, eventHandlers, 'seeking', 'onSeeking', 'offSeeking'),
            onSeeked: createEventMethod(audio, eventHandlers, 'seeked', 'onSeeked', 'offSeeked'),
            getState: function () {
              state.src = audio.src;
              state.loop = !!audio.loop;
              return response.ok(Object.assign({}, state));
            },
          };
          audios[id] = wrapper;
          return response.ok(wrapper);
        } catch (error) {
          return response.normalizeError(error, 'AUDIO_CREATE_FAILED');
        }
      },
      listAudio: function () {
        return response.ok(Object.keys(audios).sort().map(function (id) {
          return audios[id].getState().value;
        }));
      },
      getAudio: getAudio,
      destroyAudio: destroyAudio,
    };
  }

  var exportsObject = { createAudioModule: createAudioModule };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxGodotDouyinAudioModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
