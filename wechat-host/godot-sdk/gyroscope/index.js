(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function callWx(wx, apiName, payload) {
    if (!wx || typeof wx[apiName] !== 'function') {
      return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: ' + apiName, { apiName: apiName });
    }
    try {
      return ok(wx[apiName](payload || {}));
    } catch (error) {
      return fail('WX_SENSOR_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function createSensors(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var api = {
      isSupported: function () {
        return ok({
          gyroscope: typeof wx.startGyroscope === 'function',
          accelerometer: typeof wx.startAccelerometer === 'function',
          compass: typeof wx.startCompass === 'function',
          deviceMotion: typeof wx.startDeviceMotionListening === 'function',
        });
      },
    };

    [
      'startGyroscope',
      'stopGyroscope',
      'onGyroscopeChange',
      'offGyroscopeChange',
      'startAccelerometer',
      'stopAccelerometer',
      'onAccelerometerChange',
      'offAccelerometerChange',
      'startCompass',
      'stopCompass',
      'onCompassChange',
      'offCompassChange',
      'startDeviceMotionListening',
      'stopDeviceMotionListening',
      'onDeviceMotionChange',
      'offDeviceMotionChange',
    ].forEach(function (apiName) {
      api[apiName] = function (payload) {
        return callWx(wx, apiName, payload);
      };
    });

    return api;
  }

  var exportsObject = { createSensors: createSensors };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotSensorsModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
