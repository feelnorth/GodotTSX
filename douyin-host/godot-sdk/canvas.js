(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) {
      return root[globalName];
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/' + fileName,
        '../mini-game-host/shared-sdk/' + fileName,
      ];
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          return require(candidates[i]);
        } catch (_) {
          // Try the next source/package layout.
        }
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createCanvas(options) {
    var tt = (options || {}).tt || {};
    return {
      createCanvas: function () {
        if (typeof tt.createCanvas !== 'function') {
          return response.unavailable('createCanvas');
        }
        try {
          return response.ok(tt.createCanvas());
        } catch (error) {
          return response.normalizeError(error, 'CANVAS_CREATE_FAILED');
        }
      },
      getViewport: function () {
        var info = typeof tt.getSystemInfoSync === 'function' ? tt.getSystemInfoSync() : {};
        return response.ok({
          width: info.screenWidth || info.windowWidth || 0,
          height: info.screenHeight || info.windowHeight || 0,
          pixelRatio: info.pixelRatio || 1,
        });
      },
    };
  }

  var exportsObject = { createCanvas: createCanvas };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxGodotDouyinCanvasModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
