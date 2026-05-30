(function (root) {
  'use strict';

  function createTtMock() {
    var storage = Object.create(null);
    var callbacks = Object.create(null);

    return {
      env: { USER_DATA_PATH: 'ttfile://usr' },
      getSystemInfoSync: function () {
        return {
          platform: 'devtools',
          screenWidth: 960,
          screenHeight: 540,
          windowWidth: 960,
          windowHeight: 540,
          pixelRatio: 1,
          brand: 'devtools',
        };
      },
      setStorageSync: function (key, value) {
        storage[key] = value;
      },
      getStorageSync: function (key) {
        return storage[key];
      },
      removeStorageSync: function (key) {
        delete storage[key];
      },
      onShow: function (handler) {
        callbacks.show = handler;
      },
      offShow: function () {
        delete callbacks.show;
      },
      onHide: function (handler) {
        callbacks.hide = handler;
      },
      offHide: function () {
        delete callbacks.hide;
      },
      onTouchStart: function (handler) {
        callbacks.touchstart = handler;
      },
      offTouchStart: function () {
        delete callbacks.touchstart;
      },
      onTouchMove: function (handler) {
        callbacks.touchmove = handler;
      },
      offTouchMove: function () {
        delete callbacks.touchmove;
      },
      onTouchEnd: function (handler) {
        callbacks.touchend = handler;
      },
      offTouchEnd: function () {
        delete callbacks.touchend;
      },
      onTouchCancel: function (handler) {
        callbacks.touchcancel = handler;
      },
      offTouchCancel: function () {
        delete callbacks.touchcancel;
      },
      createCanvas: function () {
        return {
          width: 960,
          height: 540,
          getContext: function () {
            return {};
          },
        };
      },
      createInnerAudioContext: function () {
        return {
          src: '',
          play: function () {},
          pause: function () {},
          stop: function () {},
          destroy: function () {},
        };
      },
      request: function (options) {
        if (options && typeof options.success === 'function') {
          options.success({ statusCode: 200, data: {} });
        }
        return { abort: function () {} };
      },
      downloadFile: function (options) {
        if (options && typeof options.success === 'function') {
          options.success({ statusCode: 200, tempFilePath: 'ttfile://tmp/file.bin' });
        }
        return { abort: function () {} };
      },
      uploadFile: function (options) {
        if (options && typeof options.success === 'function') {
          options.success({ statusCode: 200, data: '{}' });
        }
        return { abort: function () {} };
      },
      getFileSystemManager: function () {
        return {};
      },
      __callbacks: callbacks,
    };
  }

  var exportsObject = { createTtMock: createTtMock };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeDouyinTtMock = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
