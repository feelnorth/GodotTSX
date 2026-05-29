(function (root) {
  'use strict';

  var nextAudioId = 1;

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createAudioModule(options) {
    var wx = (options && options.wx) || {};
    var audios = {};
    var interruptionBegin = createRegistry();
    var interruptionEnd = createRegistry();
    var interruptionBeginBound = false;
    var interruptionEndBound = false;

    function createAudio(input) {
      if (typeof wx.createInnerAudioContext !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.createInnerAudioContext is unavailable');
      }

      try {
        var params = typeof input === 'string' ? { src: input } : Object.assign({}, input || {});
        var rawAudio = wx.createInnerAudioContext();
        var state = {
          id: 'audio-' + nextAudioId,
          src: params.src || '',
          loop: !!params.loop,
          playing: false,
          destroyed: false,
        };
        nextAudioId += 1;
        if (params.src !== undefined && rawAudio) {
          rawAudio.src = params.src;
        }
        if (params.loop !== undefined && rawAudio) {
          rawAudio.loop = !!params.loop;
        }
        var wrapper = createAudioWrapper(rawAudio, state);
        audios[state.id] = wrapper;
        return ok(wrapper);
      } catch (error) {
        return fail('WX_CREATE_AUDIO_FAILED', error.message || String(error), error);
      }
    }

    function createAudioWrapper(rawAudio, state) {
      var events = {};

      function ensureAlive() {
        if (state.destroyed) {
          return fail('AUDIO_DESTROYED', 'Audio object has been destroyed', { id: state.id });
        }
        return ok(undefined);
      }

      function emit(eventName, payload) {
        var handlers = events[eventName] || [];
        handlers.slice().forEach(function (handler) {
          handler(payload);
        });
      }

      function bindRaw(onName, eventName, update) {
        if (!rawAudio || typeof rawAudio[onName] !== 'function') {
          return;
        }
        rawAudio[onName](function (payload) {
          if (typeof update === 'function') {
            update(payload);
          }
          emit(eventName, payload);
        });
      }

      bindRaw('onPlay', 'play', function () {
        state.playing = true;
      });
      bindRaw('onPause', 'pause', function () {
        state.playing = false;
      });
      bindRaw('onStop', 'stop', function () {
        state.playing = false;
      });
      bindRaw('onEnded', 'ended', function () {
        state.playing = false;
      });
      bindRaw('onError', 'error');
      bindRaw('onWaiting', 'waiting');
      bindRaw('onCanplay', 'canplay');
      bindRaw('onSeeking', 'seeking');
      bindRaw('onSeeked', 'seeked');

      function on(eventName, handler) {
        if (typeof handler !== 'function') {
          return fail('INVALID_EVENT_HANDLER', 'Event handler must be a function');
        }
        var name = String(eventName || '');
        events[name] = events[name] || [];
        events[name].push(handler);
        return ok(function unsubscribe() {
          off(name, handler);
        });
      }

      function off(eventName, handler) {
        var handlers = events[String(eventName || '')] || [];
        removeHandler(handlers, handler);
        return ok(undefined);
      }

      function callRaw(methodName, args, stateUpdate) {
        var alive = ensureAlive();
        if (!alive.ok) {
          return alive;
        }
        if (rawAudio && typeof rawAudio[methodName] === 'function') {
          rawAudio[methodName].apply(rawAudio, args || []);
        }
        if (typeof stateUpdate === 'function') {
          stateUpdate();
        }
        return ok(undefined);
      }

      return {
        id: state.id,
        rawAudio: rawAudio,
        setSource: function (src) {
          var alive = ensureAlive();
          if (!alive.ok) {
            return alive;
          }
          state.src = String(src || '');
          if (rawAudio) {
            rawAudio.src = state.src;
          }
          return ok(undefined);
        },
        play: function () {
          return callRaw('play', [], function () {
            state.playing = true;
          });
        },
        pause: function () {
          return callRaw('pause', [], function () {
            state.playing = false;
          });
        },
        stop: function () {
          return callRaw('stop', [], function () {
            state.playing = false;
          });
        },
        seek: function (position) {
          return callRaw('seek', [position]);
        },
        destroy: function () {
          if (!state.destroyed && rawAudio && typeof rawAudio.destroy === 'function') {
            rawAudio.destroy();
          }
          state.destroyed = true;
          state.playing = false;
          delete audios[state.id];
          return ok(undefined);
        },
        on: on,
        off: off,
        onPlay: function (handler) { return on('play', handler); },
        onPause: function (handler) { return on('pause', handler); },
        onStop: function (handler) { return on('stop', handler); },
        onEnded: function (handler) { return on('ended', handler); },
        onError: function (handler) { return on('error', handler); },
        onWaiting: function (handler) { return on('waiting', handler); },
        onCanplay: function (handler) { return on('canplay', handler); },
        getState: function () {
          return ok(Object.assign({}, state));
        },
      };
    }

    function getAudio(id) {
      var audio = audios[id];
      if (!audio) {
        return fail('AUDIO_NOT_FOUND', 'Audio object does not exist', { id: id });
      }
      return ok(audio);
    }

    function listAudio() {
      return ok(Object.keys(audios).sort().map(function (id) {
        return audios[id].getState().value;
      }));
    }

    function destroyAudio(id) {
      var audio = getAudio(id);
      if (!audio.ok) {
        return audio;
      }
      return audio.value.destroy();
    }

    function destroyAll() {
      Object.keys(audios).forEach(function (id) {
        audios[id].destroy();
      });
      return ok(undefined);
    }

    function onInterruptionBegin(handler) {
      if (!interruptionBeginBound && typeof wx.onAudioInterruptionBegin === 'function') {
        wx.onAudioInterruptionBegin(function (payload) {
          interruptionBegin.emit(payload);
        });
        interruptionBeginBound = true;
      }
      return interruptionBegin.add(handler);
    }

    function onInterruptionEnd(handler) {
      if (!interruptionEndBound && typeof wx.onAudioInterruptionEnd === 'function') {
        wx.onAudioInterruptionEnd(function (payload) {
          interruptionEnd.emit(payload);
        });
        interruptionEndBound = true;
      }
      return interruptionEnd.add(handler);
    }

    return {
      createAudio: createAudio,
      getAudio: getAudio,
      listAudio: listAudio,
      destroyAudio: destroyAudio,
      destroyAll: destroyAll,
      onInterruptionBegin: onInterruptionBegin,
      onInterruptionEnd: onInterruptionEnd,
    };
  }

  function createRegistry() {
    var handlers = [];
    return {
      add: function (handler) {
        if (typeof handler !== 'function') {
          return fail('INVALID_EVENT_HANDLER', 'Event handler must be a function');
        }
        handlers.push(handler);
        return ok(function unsubscribe() {
          removeHandler(handlers, handler);
        });
      },
      emit: function (payload) {
        handlers.slice().forEach(function (handler) {
          handler(payload);
        });
      },
    };
  }

  function removeHandler(handlers, handler) {
    var index = handlers.indexOf(handler);
    if (index >= 0) {
      handlers.splice(index, 1);
    }
  }

  var exportsObject = { createAudioModule: createAudioModule };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotAudioModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
