(function (root) {
  'use strict';

  function loadShared() {
    if (root.__godottsxMiniGameSharedUtils) {
      return root.__godottsxMiniGameSharedUtils;
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/utils.js',
        '../mini-game-host/shared-sdk/utils.js',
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
    throw new Error('Shared mini-game utils module is unavailable.');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = shared;
  }

  root.__godottsxGodotUtilsModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
