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
      return fail('WX_BLUETOOTH_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function createBluetooth(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var api = {
      isSupported: function () {
        return ok({
          adapter: typeof wx.openBluetoothAdapter === 'function',
          ble: typeof wx.createBLEConnection === 'function',
        });
      },
    };

    [
      'openBluetoothAdapter',
      'closeBluetoothAdapter',
      'getBluetoothAdapterState',
      'startBluetoothDevicesDiscovery',
      'stopBluetoothDevicesDiscovery',
      'getBluetoothDevices',
      'getConnectedBluetoothDevices',
      'createBLEConnection',
      'closeBLEConnection',
      'getBLEDeviceServices',
      'getBLEDeviceCharacteristics',
      'readBLECharacteristicValue',
      'writeBLECharacteristicValue',
      'notifyBLECharacteristicValueChange',
      'onBluetoothAdapterStateChange',
      'offBluetoothAdapterStateChange',
      'onBluetoothDeviceFound',
      'offBluetoothDeviceFound',
      'onBLEConnectionStateChange',
      'offBLEConnectionStateChange',
      'onBLECharacteristicValueChange',
      'offBLECharacteristicValueChange',
    ].forEach(function (apiName) {
      api[apiName] = function (payload) {
        return callWx(wx, apiName, payload);
      };
    });

    return api;
  }

  var exportsObject = { createBluetooth: createBluetooth };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotBluetoothModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
