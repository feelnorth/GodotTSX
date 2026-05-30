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
          return response.ok({
            nativeCamera: nativeCamera,
            takePhoto: function (payload) {
              if (!nativeCamera || typeof nativeCamera.takePhoto !== 'function') return response.unavailable('camera.takePhoto');
              return response.ok(nativeCamera.takePhoto(payload || {}));
            },
          });
        } catch (error) {
          return response.normalizeError(error, 'CAMERA_CREATE_FAILED');
        }
      },
    };
  }

  var exportsObject = { createCameraModule: createCameraModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinCameraModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
