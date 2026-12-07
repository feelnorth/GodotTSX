(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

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

  function wrapGameRecorder(manager) {
    return {
      start: function (payload) { return call(manager, 'start', payload || {}); },
      stop: function () { return call(manager, 'stop'); },
      onStart: function (handler) { return on(manager, 'onStart', 'offStart', handler); },
    };
  }

  function on(target, onName, offName, handler) {
    if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
    if (!target || typeof target[onName] !== 'function') return response.unavailable('gameRecorder.' + onName);
    try {
      target[onName](handler);
      return response.ok(function unsubscribe() {
        if (typeof target[offName] === 'function') target[offName](handler);
      });
    } catch (error) {
      return response.normalizeError(error, 'GAME_RECORDER_FAILED');
    }
  }

  function call(target, method, payload) {
    if (!target || typeof target[method] !== 'function') return response.unavailable('gameRecorder.' + method);
    try { return response.ok(target[method](payload)); } catch (error) { return response.normalizeError(error, 'GAME_RECORDER_FAILED'); }
  }

  function createGameRecorderModule(options) {
    var tt = (options || {}).tt || {};
    return {
      getGameRecorderManager: function () {
        if (typeof tt.getGameRecorderManager !== 'function') return response.unavailable('getGameRecorderManager');
        return response.ok(wrapGameRecorder(tt.getGameRecorderManager()));
      },
    };
  }

  var exportsObject = { createGameRecorderModule: createGameRecorderModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinGameRecorderModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
