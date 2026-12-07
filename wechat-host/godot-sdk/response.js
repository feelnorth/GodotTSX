(function (root) {
  'use strict';

  function loadShared() {
    if (root.__godottsxMiniGameSharedResponse) {
      return root.__godottsxMiniGameSharedResponse;
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/response.js',
        '../mini-game-host/shared-sdk/response.js',
      ];
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          return require(candidates[i]);
        } catch (_) {
          // Try the next source/package layout.
        }
      }
    }
    return null;
  }

  var shared = loadShared();
  if (!shared) {
    throw new Error('Shared mini-game response module is unavailable.');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = shared;
  }

  root.__godottsxGodotResponseModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
