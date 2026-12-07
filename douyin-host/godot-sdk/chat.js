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

  function createChat() {
    return {
      joinVoIPChat: function () { return response.unavailable('chat.joinVoIPChat'); },
      updateVoIPChatMuteConfig: function () { return response.unavailable('chat.updateVoIPChatMuteConfig'); },
    };
  }

  var exportsObject = { createChat: createChat };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinChatModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
