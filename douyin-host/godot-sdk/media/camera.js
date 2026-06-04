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

  function createCameraModule(options) {
    var tt = (options || {}).tt || {};
    return {
      createCameraContext: function () {
        if (typeof tt.createCameraContext !== 'function') return response.unavailable('createCameraContext');
        try {
          var nativeCamera = tt.createCameraContext();
          return response.ok(createCameraWrapper(nativeCamera));
        } catch (error) {
          return response.normalizeError(error, 'CAMERA_CREATE_FAILED');
        }
      },
    };
  }

  function createCameraWrapper(nativeCamera) {
    var state = { kind: 'camera', listeningFrame: false, destroyed: false };

    function call(methodName, payload, update) {
      if (state.destroyed) {
        return response.fail('MEDIA_OBJECT_DESTROYED', 'camera has been destroyed', { method: methodName });
      }
      if (!nativeCamera || typeof nativeCamera[methodName] !== 'function') return response.unavailable('camera.' + methodName);
      try {
        var result = nativeCamera[methodName](payload || {});
        if (typeof update === 'function') update();
        return response.ok(result);
      } catch (error) {
        return response.normalizeError(error, 'CAMERA_FAILED');
      }
    }

    return {
      nativeCamera: nativeCamera,
      takePhoto: function (payload) { return call('takePhoto', payload); },
      listenFrameChange: function (payload) { return call('listenFrameChange', payload, function () { state.listeningFrame = true; }); },
      closeFrameChange: function (payload) { return call('closeFrameChange', payload, function () { state.listeningFrame = false; }); },
      destroy: function (payload) { return call('destroy', payload, function () { state.destroyed = true; }); },
      on: function (eventName, handler) { return registerEvent(nativeCamera, eventName, handler); },
      off: function (eventName, handler) { return unregisterEvent(nativeCamera, eventName, handler); },
      getState: function () { return response.ok(Object.assign({}, state)); },
    };
  }

  function registerEvent(rawObject, eventName, handler) {
    if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
    var methodName = 'on' + toMethodSuffix(eventName);
    if (!rawObject || typeof rawObject[methodName] !== 'function') return response.unavailable('camera.' + methodName);
    rawObject[methodName](handler);
    return response.ok(function unsubscribe() {
      unregisterEvent(rawObject, eventName, handler);
    });
  }

  function unregisterEvent(rawObject, eventName, handler) {
    var methodName = 'off' + toMethodSuffix(eventName);
    if (rawObject && typeof rawObject[methodName] === 'function') rawObject[methodName](handler);
    return response.ok(true);
  }

  function toMethodSuffix(eventName) {
    var value = String(eventName || '');
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  var exportsObject = { createCameraModule: createCameraModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinCameraModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
