(function (root) {
  'use strict';

  function normalizeError(error, fallbackCode) {
    if (!error) {
      return {
        code: fallbackCode || 'UNKNOWN_ERROR',
        message: 'Unknown error',
      };
    }

    if (typeof error === 'string') {
      return {
        code: fallbackCode || 'ERROR',
        message: error,
      };
    }

    return {
      code: error.code || fallbackCode || error.name || 'ERROR',
      message: error.message || String(error),
      stack: error.stack,
      cause: error.cause,
    };
  }

  function createDiagnostics(options) {
    var settings = options || {};
    var limit = settings.limit || 200;
    var entries = [];

    function push(entry) {
      entries.push(entry);
      if (entries.length > limit) {
        entries.shift();
      }
      return entry;
    }

    function record(level, source, payload) {
      return push({
        time: Date.now(),
        level: level || 'info',
        source: source || 'godot-sdk',
        payload: payload || {},
      });
    }

    function recordError(error, fallbackCode, source) {
      return record('error', source || 'godot-sdk', {
        error: normalizeError(error, fallbackCode),
      });
    }

    function getEntries() {
      return entries.slice();
    }

    function clear() {
      entries.length = 0;
    }

    return {
      record: record,
      recordError: recordError,
      getEntries: getEntries,
      clear: clear,
    };
  }

  var exportsObject = {
    createDiagnostics: createDiagnostics,
    normalizeError: normalizeError,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotDiagnosticsModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
