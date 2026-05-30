(function (root) {
  'use strict';

  function loadShared() {
    if (root.__jsbradgeMiniGameSharedCanvasContext) {
      return root.__jsbradgeMiniGameSharedCanvasContext;
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/canvas-context.js',
        '../mini-game-host/shared-sdk/canvas-context.js',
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
    throw new Error('Shared mini-game canvas context module is unavailable.');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = shared;
  }

  root.__jsbradgeGodotCanvasContextModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
