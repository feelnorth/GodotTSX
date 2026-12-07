(function (root) {
  'use strict';

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  var counters = Object.create(null);

  function nextTaskId(type) {
    var name = type || 'task';
    counters[name] = (counters[name] || 0) + 1;
    return name + '-' + counters[name];
  }

  function registerTaskEvent(nativeTask, onName, offName, handler) {
    if (!nativeTask || typeof nativeTask[onName] !== 'function') {
      return fail('TASK_EVENT_UNAVAILABLE', onName + ' is unavailable', { event: onName });
    }
    nativeTask[onName](handler);
    return ok(function unsubscribe() {
      if (nativeTask && typeof nativeTask[offName] === 'function') {
        nativeTask[offName](handler);
      }
    });
  }

  function createMiniGameTask(options) {
    var settings = options || {};
    var type = settings.type || 'task';
    var nativeTask = settings.nativeTask || null;
    var state = {
      id: settings.id || nextTaskId(type),
      type: type,
      aborted: false,
    };

    return ok({
      id: state.id,
      type: state.type,
      nativeTask: nativeTask,
      promise: settings.promise,
      abort: function () {
        state.aborted = true;
        if (nativeTask && typeof nativeTask.abort === 'function') {
          nativeTask.abort();
        }
        return ok(undefined);
      },
      onHeadersReceived: function (handler) {
        return registerTaskEvent(nativeTask, 'onHeadersReceived', 'offHeadersReceived', handler);
      },
      offHeadersReceived: function (handler) {
        if (nativeTask && typeof nativeTask.offHeadersReceived === 'function') {
          nativeTask.offHeadersReceived(handler);
        }
        return ok(undefined);
      },
      onProgressUpdate: function (handler) {
        return registerTaskEvent(nativeTask, 'onProgressUpdate', 'offProgressUpdate', handler);
      },
      offProgressUpdate: function (handler) {
        if (nativeTask && typeof nativeTask.offProgressUpdate === 'function') {
          nativeTask.offProgressUpdate(handler);
        }
        return ok(undefined);
      },
      getState: function () {
        return ok(Object.assign({}, state));
      },
    });
  }

  var exportsObject = {
    nextTaskId: nextTaskId,
    registerTaskEvent: registerTaskEvent,
    createMiniGameTask: createMiniGameTask,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGameSharedTask = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
