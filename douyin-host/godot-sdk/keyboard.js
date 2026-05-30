(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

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
    return {
      showKeyboard: function (payload) { return response.callHostSync(tt, 'showKeyboard', payload || {}); },
      hideKeyboard: function (payload) { return response.callHostSync(tt, 'hideKeyboard', payload || {}); },
      onKeyboardInput: function (handler) { return response.callHostSync(tt, 'onKeyboardInput', handler); },
      offKeyboardInput: function (handler) { return response.callHostSync(tt, 'offKeyboardInput', handler); },
      onKeyboardConfirm: function (handler) { return response.callHostSync(tt, 'onKeyboardConfirm', handler); },
      offKeyboardConfirm: function (handler) { return response.callHostSync(tt, 'offKeyboardConfirm', handler); },
      onKeyboardComplete: function (handler) { return response.callHostSync(tt, 'onKeyboardComplete', handler); },
      offKeyboardComplete: function (handler) { return response.callHostSync(tt, 'offKeyboardComplete', handler); },
    };
  }

  var exportsObject = { createKeyboard: createKeyboard };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinKeyboardModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
