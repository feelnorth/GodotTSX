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

  function wrapRecorder(manager) {
    return {
      onStart: function (handler) { return on(manager, 'onStart', 'offStart', handler); },
      onStop: function (handler) { return on(manager, 'onStop', 'offStop', handler); },
      onPause: function (handler) { return on(manager, 'onPause', 'offPause', handler); },
      onResume: function (handler) { return on(manager, 'onResume', 'offResume', handler); },
      onError: function (handler) { return on(manager, 'onError', 'offError', handler); },
      onFrameRecorded: function (handler) { return on(manager, 'onFrameRecorded', 'offFrameRecorded', handler); },
      onInterruptionBegin: function (handler) { return on(manager, 'onInterruptionBegin', 'offInterruptionBegin', handler); },
      onInterruptionEnd: function (handler) { return on(manager, 'onInterruptionEnd', 'offInterruptionEnd', handler); },
      start: function (payload) { return call(manager, 'start', payload || {}); },
      pause: function () { return call(manager, 'pause'); },
      resume: function () { return call(manager, 'resume'); },
      stop: function () { return call(manager, 'stop'); },
    };
  }

  function on(target, onName, offName, handler) {
    if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
    if (!target || typeof target[onName] !== 'function') return response.unavailable('recorder.' + onName);
    try {
      target[onName](handler);
      return response.ok(function unsubscribe() {
        if (typeof target[offName] === 'function') target[offName](handler);
      });
    } catch (error) {
      return response.normalizeError(error, 'RECORDER_FAILED');
    }
  }

  function call(target, method, payload) {
    if (!target || typeof target[method] !== 'function') return response.unavailable('recorder.' + method);
    try { return response.ok(target[method](payload)); } catch (error) { return response.normalizeError(error, 'RECORDER_FAILED'); }
  }

  function createRecorderModule(options) {
    var tt = (options || {}).tt || {};
    return {
      getRecorderManager: function () {
        if (typeof tt.getRecorderManager !== 'function') return response.unavailable('getRecorderManager');
        return response.ok(wrapRecorder(tt.getRecorderManager()));
      },
    };
  }

  var exportsObject = { createRecorderModule: createRecorderModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinRecorderModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
