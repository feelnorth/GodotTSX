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
      var normalizedLevel = level || 'info';
      var normalizedPayload = payload || {};

      if (diagnostics && typeof diagnostics.record === 'function') {
        diagnostics.record(normalizedLevel, source, normalizedPayload);
      }

      if (typeof targetRoot.__jsbradgeEmitRuntimeLog === 'function') {
        try {
          targetRoot.__jsbradgeEmitRuntimeLog(normalizedLevel, source, normalizedPayload);
          return normalizedPayload;
        } catch (error) {
          if (diagnostics && typeof diagnostics.recordError === 'function') {
            diagnostics.recordError(error, 'RUNTIME_LOG_EMIT_FAILED', source);
          }
        }
      }

      fallbackConsole(normalizedLevel, normalizedPayload);
      return normalizedPayload;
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
