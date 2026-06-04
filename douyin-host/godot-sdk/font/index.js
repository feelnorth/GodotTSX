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

  function createFont(options) {
    var tt = (options || {}).tt || {};
    return {
      loadFont: function (fontPath) {
        if (typeof tt.loadFont === 'function') {
          try {
            return response.ok({ family: tt.loadFont(fontPath), source: fontPath });
          } catch (error) {
            return response.normalizeError(error, 'FONT_LOAD_FAILED');
          }
        }
        return response.ok({ family: 'GodotFont', source: fontPath, replacement: 'godot-runtime' });
      },
      getTextLineHeight: function (options) {
        var params = options || {};
        var fontSize = Number(params.fontSize) || 16;
        return response.ok({
          lineHeight: Math.ceil(fontSize * 1.2),
          fallback: true,
          replacement: 'godot-runtime',
        });
      },
      measureText: function (options) {
        var params = options || {};
        var text = String(params.text || '');
        var fontSize = Number(params.fontSize) || 16;
        return response.ok({
          width: text.length * fontSize * 0.5,
          metrics: null,
          fallback: true,
          replacement: 'godot-runtime',
        });
      },
    };
  }

  var exportsObject = { createFont: createFont };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinFontModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
