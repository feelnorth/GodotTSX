(function (root) {
  'use strict';

  var nextTaskId = 1;

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function messageFromError(error) {
    return (error && (error.errMsg || error.message)) || String(error);
  }

  function recordError(diagnostics, error, code, source) {
    if (diagnostics && typeof diagnostics.recordError === 'function') {
      diagnostics.recordError(error, code, source);
    }
  }

  function unavailable(apiName) {
    return fail('WX_API_UNAVAILABLE', 'wx.' + apiName + ' is unavailable', { api: apiName });
  }

  function callWxAsync(wx, apiName, params, options) {
    var settings = options || {};
    var diagnostics = settings.diagnostics;
    var failCode = settings.failCode || 'WX_' + String(apiName).toUpperCase() + '_FAILED';
    var source = settings.source || 'godot-sdk-' + apiName;
    var normalizeSuccess = settings.normalizeSuccess || function (response) {
      return ok(response || undefined);
    };

    if (!wx || typeof wx[apiName] !== 'function') {
      return Promise.resolve(unavailable(apiName));
    }

    return new Promise(function (resolve) {
      var settled = false;

      function settle(result) {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      }

      var requestParams = Object.assign({}, params || {}, {
        success: function (response) {
          settle(normalizeSuccess(response));
        },
        fail: function (error) {
          recordError(diagnostics, error, failCode, source);
          settle(fail(failCode, messageFromError(error), error));
        },
      });

      try {
        var result = wx[apiName](requestParams);
        if (!settled && result && typeof result.then === 'function') {
          result.then(function (response) {
            settle(normalizeSuccess(response));
          }, function (error) {
            recordError(diagnostics, error, failCode, source);
            settle(fail(failCode, messageFromError(error), error));
          });
        }
      } catch (error) {
        recordError(diagnostics, error, failCode, source);
        settle(fail(failCode, messageFromError(error), error));
      }
    });
  }

  function createEventRegistry() {
    var handlers = [];

    function add(handler) {
      if (typeof handler !== 'function') {
        return fail('INVALID_EVENT_HANDLER', 'Event handler must be a function');
      }
      handlers.push(handler);
      return ok(function unsubscribe() {
        remove(handler);
      });
    }

    function remove(handler) {
      var index = handlers.indexOf(handler);
      if (index >= 0) {
        handlers.splice(index, 1);
      }
      return ok(undefined);
    }

    function emit(payload) {
      handlers.slice().forEach(function (handler) {
        handler(payload);
      });
    }

    function clear() {
      handlers.length = 0;
    }

    return {
      add: add,
      remove: remove,
      emit: emit,
      clear: clear,
      size: function () {
        return handlers.length;
      },
    };
  }

  function createTaskId(prefix) {
    var safePrefix = prefix || 'task';
    var id = safePrefix + '-' + nextTaskId;
    nextTaskId += 1;
    return id;
  }

  function createTaskWrapper(rawTask, options) {
    var settings = options || {};
    var state = {
      id: settings.id || createTaskId(settings.type || 'task'),
      type: settings.type || 'task',
      aborted: false,
      completed: false,
    };

    function makeEventPair(onName, offName) {
      return function register(handler) {
        if (!rawTask || typeof rawTask[onName] !== 'function') {
          return fail('WX_TASK_EVENT_UNAVAILABLE', onName + ' is unavailable', {
            taskId: state.id,
            event: onName,
          });
        }
        rawTask[onName](handler);
        return ok(function unsubscribe() {
          if (rawTask && typeof rawTask[offName] === 'function') {
            rawTask[offName](handler);
          }
        });
      };
    }

    return {
      id: state.id,
      type: state.type,
      rawTask: rawTask,
      promise: settings.promise || Promise.resolve(ok(undefined)),
      abort: function () {
        state.aborted = true;
        if (rawTask && typeof rawTask.abort === 'function') {
          rawTask.abort();
        }
        return ok(undefined);
      },
      onHeadersReceived: makeEventPair('onHeadersReceived', 'offHeadersReceived'),
      offHeadersReceived: function (handler) {
        if (rawTask && typeof rawTask.offHeadersReceived === 'function') {
          rawTask.offHeadersReceived(handler);
        }
        return ok(undefined);
      },
      onProgressUpdate: makeEventPair('onProgressUpdate', 'offProgressUpdate'),
      offProgressUpdate: function (handler) {
        if (rawTask && typeof rawTask.offProgressUpdate === 'function') {
          rawTask.offProgressUpdate(handler);
        }
        return ok(undefined);
      },
      getState: function () {
        return ok(Object.assign({}, state));
      },
      markCompleted: function () {
        state.completed = true;
        return ok(undefined);
      },
    };
  }

  var exportsObject = {
    ok: ok,
    fail: fail,
    messageFromError: messageFromError,
    recordError: recordError,
    unavailable: unavailable,
    callWxAsync: callWxAsync,
    createEventRegistry: createEventRegistry,
    createTaskId: createTaskId,
    createTaskWrapper: createTaskWrapper,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotCommonModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
