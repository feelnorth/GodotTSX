(function (root) {
  'use strict';

  var methodsModule = typeof require === 'function'
    ? require('./wx-api-methods.js')
    : root.__jsbradgeGodotWxApiMethodsModule;

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createMethodMap(methods) {
    var map = Object.create(null);
    for (var i = 0; i < methods.length; i += 1) {
      map[methods[i]] = true;
    }
    return map;
  }

  function toWxApiName(methodName) {
    var stripped = String(methodName || '').replace(/^WX_?/, '');
    if (!stripped) {
      return '';
    }
    var compact = stripped.replace(/_([A-Za-z0-9])/g, function (_, character) {
      return character.toUpperCase();
    });
    return compact.charAt(0).toLowerCase() + compact.slice(1);
  }

  function wrapTask(taskId, task) {
    if (!task || typeof task !== 'object') {
      return task;
    }

    return {
      id: taskId,
      nativeTask: task,
      abort: function () {
        return callTask(task, 'abort');
      },
      onProgressUpdate: function (listener) {
        return callTask(task, 'onProgressUpdate', listener);
      },
      offProgressUpdate: function (listener) {
        return callTask(task, 'offProgressUpdate', listener);
      },
      onHeadersReceived: function (listener) {
        return callTask(task, 'onHeadersReceived', listener);
      },
      offHeadersReceived: function (listener) {
        return callTask(task, 'offHeadersReceived', listener);
      },
    };
  }

  function callTask(task, methodName, payload) {
    if (!task || typeof task[methodName] !== 'function') {
      return fail('WX_TASK_API_UNAVAILABLE', 'Task API is unavailable: ' + methodName);
    }

    try {
      return ok(task[methodName](payload));
    } catch (error) {
      return fail('WX_TASK_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function createWxApi(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var methods = (methodsModule && methodsModule.METHODS ? methodsModule.METHODS : []).slice();
    var methodMap = createMethodMap(methods);
    var tasks = Object.create(null);
    var nextTaskId = 1;

    function hasMethod(name) {
      return ok(methodMap[String(name || '')] === true);
    }

    function getCoverage() {
      return ok({
        total: methods.length,
        methods: methods.slice(),
      });
    }

    function registerTask(id, task) {
      var taskId = id || ('task-' + nextTaskId);
      nextTaskId += 1;
      tasks[taskId] = task;
      return ok(wrapTask(taskId, task));
    }

    function invoke(name, payload) {
      var methodName = String(name || '');
      if (methodMap[methodName] !== true) {
        return fail('WX_API_METHOD_UNKNOWN', 'Puerts WX method is not declared: ' + methodName);
      }

      var taskResult = invokeTaskMethod(methodName, payload);
      if (taskResult) {
        return taskResult;
      }

      var wxApiName = toWxApiName(methodName);
      if (!wxApiName || typeof wx[wxApiName] !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: ' + wxApiName, { method: methodName });
      }

      try {
        var result = wx[wxApiName](payload || {});
        if (result && /Task$/.test(wxApiName)) {
          return registerTask(null, result);
        }
        return ok(result);
      } catch (error) {
        return fail('WX_API_FAILED', error && error.message ? error.message : String(error), error);
      }
    }

    function invokeTaskMethod(methodName, payload) {
      var match = methodName.match(/^WX_(Download|Upload|Request|Socket)?Task([A-Za-z0-9_]+)$/);
      if (!match) {
        return null;
      }

      var taskId = payload && (payload.taskId || payload.id);
      var task = taskId ? tasks[taskId] : null;
      if (!task) {
        return fail('WX_TASK_NOT_FOUND', 'Task is not registered: ' + taskId);
      }

      var action = match[2];
      var apiName = action.charAt(0).toLowerCase() + action.slice(1);
      return callTask(task, apiName, payload && payload.value);
    }

    return {
      methods: methods.slice(),
      hasMethod: hasMethod,
      getCoverage: getCoverage,
      registerTask: registerTask,
      invoke: invoke,
      toWxApiName: function (name) {
        return ok(toWxApiName(name));
      },
    };
  }

  var exportsObject = { createWxApi: createWxApi };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotWxApiModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
