(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../mini-game-host/shared-sdk/' + fileName, '../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createKeyboard(options) {
    var tt = (options || {}).tt || {};
    function on(apiName, offName, handler) {
      if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
      if (typeof tt[apiName] !== 'function') return response.unavailable(apiName);
      try {
        tt[apiName](handler);
        return response.ok(function unsubscribe() {
          if (typeof tt[offName] === 'function') tt[offName](handler);
        });
      } catch (error) {
        return response.normalizeError(error, 'KEYBOARD_EVENT_FAILED');
      }
    }
    return {
      showKeyboard: function (payload) { return response.callHostSync(tt, 'showKeyboard', payload || {}); },
      hideKeyboard: function (payload) { return response.callHostSync(tt, 'hideKeyboard', payload || {}); },
      onKeyboardInput: function (handler) { return on('onKeyboardInput', 'offKeyboardInput', handler); },
      offKeyboardInput: function (handler) { return response.callHostSync(tt, 'offKeyboardInput', handler); },
      onKeyboardConfirm: function (handler) { return on('onKeyboardConfirm', 'offKeyboardConfirm', handler); },
      offKeyboardConfirm: function (handler) { return response.callHostSync(tt, 'offKeyboardConfirm', handler); },
      onKeyboardComplete: function (handler) { return on('onKeyboardComplete', 'offKeyboardComplete', handler); },
      offKeyboardComplete: function (handler) { return response.callHostSync(tt, 'offKeyboardComplete', handler); },
    };
  }

  var exportsObject = { createKeyboard: createKeyboard };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinKeyboardModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
