(function (root) {
  'use strict';

  function createLogger(options) {
    var settings = options || {};
    var targetRoot = settings.root || root || {};
    var diagnostics = settings.diagnostics;
    var source = settings.source || 'godot-sdk';
    var consoleObject = settings.console || targetRoot.console;

    function fallbackConsole(level, payload) {
      if (!consoleObject) {
        return;
      }

      var method = consoleObject[level] || consoleObject.log;
      if (typeof method === 'function') {
        method.call(consoleObject, '[godot-sdk]', payload);
      }
    }

    function emit(level, payload) {
      var safeLevel = level || 'info';
      var safeSource = source || 'godot-sdk';
      var safePayload = payload || {};

      if (typeof targetRoot.__jsbradgeEmitRuntimeLog === 'function') {
        try {
          targetRoot.__jsbradgeEmitRuntimeLog(safeLevel, safeSource, safePayload);
          return safePayload;
        } catch (error) {
          if (diagnostics && typeof diagnostics.recordError === 'function') {
            var entry = diagnostics.recordError(error, undefined, 'godot-sdk-log-forward-failed');
            if (entry && entry.payload) {
              entry.payload.source = safeSource;
            }
          }
        }
      }

      fallbackConsole(safeLevel, safePayload);
      return safePayload;
    }

    return {
      debug: function (payload) {
        return emit('debug', payload);
      },
      info: function (payload) {
        return emit('info', payload);
      },
      warn: function (payload) {
        return emit('warn', payload);
      },
      error: function (payload) {
        return emit('error', payload);
      },
      emit: emit,
    };
  }

  var exportsObject = {
    createLogger: createLogger,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotLoggerModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
