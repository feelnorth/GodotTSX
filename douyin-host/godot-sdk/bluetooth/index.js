(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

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

  function createBluetooth(options) {
    var tt = (options || {}).tt || {};
    return {
      openBluetoothAdapter: function (payload) { return response.callHostAsync(tt, 'openBluetoothAdapter', payload || {}); },
      closeBluetoothAdapter: function (payload) { return response.callHostAsync(tt, 'closeBluetoothAdapter', payload || {}); },
      createBLEConnection: function (payload) { return response.callHostAsync(tt, 'createBLEConnection', payload || {}); },
      closeBLEConnection: function (payload) { return response.callHostAsync(tt, 'closeBLEConnection', payload || {}); },
    };
  }

  var exportsObject = { createBluetooth: createBluetooth };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinBluetoothModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
