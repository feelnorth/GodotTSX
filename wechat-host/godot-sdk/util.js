(function (root) {
  'use strict';

  function loadShared() {
    if (root.__jsbradgeMiniGameSharedUtil) {
      return root.__jsbradgeMiniGameSharedUtil;
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/util.js',
        '../mini-game-host/shared-sdk/util.js',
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
    throw new Error('Shared mini-game util module is unavailable.');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = shared;
  }

  root.__jsbradgeGodotUtilModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
