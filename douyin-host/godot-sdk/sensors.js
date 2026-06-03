(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../mini-game-host/shared-sdk/' + fileName, '../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createSensors(options) {
    var tt = (options || {}).tt || {};
    function on(apiName, offName, handler) {
      if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
      if (typeof tt[apiName] !== 'function') return response.unavailable(apiName);
      try {
        tt[apiName](handler);
        return response.ok(function unsubscribe() {
          if (typeof tt[offName] === 'function') tt[offName](handler);
        });
      } catch (error) {
        return response.normalizeError(error, 'SENSOR_EVENT_FAILED');
      }
    }
    return {
      onAccelerometerChange: function (handler) { return on('onAccelerometerChange', 'offAccelerometerChange', handler); },
      offAccelerometerChange: function (handler) { return response.callHostSync(tt, 'offAccelerometerChange', handler); },
      startAccelerometer: function (payload) { return response.callHostSync(tt, 'startAccelerometer', payload || {}); },
      stopAccelerometer: function (payload) { return response.callHostSync(tt, 'stopAccelerometer', payload || {}); },
      onDeviceMotionChange: function (handler) { return on('onDeviceMotionChange', 'offDeviceMotionChange', handler); },
      offDeviceMotionChange: function (handler) { return response.callHostSync(tt, 'offDeviceMotionChange', handler); },
      startDeviceMotionListening: function (payload) { return response.callHostSync(tt, 'startDeviceMotionListening', payload || {}); },
      stopDeviceMotionListening: function (payload) { return response.callHostSync(tt, 'stopDeviceMotionListening', payload || {}); },
      onGyroscopeChange: function (handler) { return on('onGyroscopeChange', 'offGyroscopeChange', handler); },
      offGyroscopeChange: function (handler) { return response.callHostSync(tt, 'offGyroscopeChange', handler); },
      startGyroscope: function (payload) { return response.callHostSync(tt, 'startGyroscope', payload || {}); },
      stopGyroscope: function (payload) { return response.callHostSync(tt, 'stopGyroscope', payload || {}); },
    };
  }

  var exportsObject = { createSensors: createSensors };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinSensorsModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
