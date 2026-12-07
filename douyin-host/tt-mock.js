(function (root) {
  'use strict';

  function createTask() {
    var handlers = Object.create(null);
    return {
      abort: function () {},
      onHeadersReceived: function (handler) { handlers.headers = handler; },
      offHeadersReceived: function () { delete handlers.headers; },
      onProgressUpdate: function (handler) { handlers.progress = handler; },
      offProgressUpdate: function () { delete handlers.progress; },
      __handlers: handlers,
    };
  }

  function createSocketMock() {
    var handlers = Object.create(null);
    return {
      connect: function () {},
      bind: function () { return 0; },
      send: function () {},
      close: function () {},
      onMessage: function (handler) { handlers.message = handler; },
      offMessage: function () { delete handlers.message; },
      onClose: function (handler) { handlers.close = handler; },
      offClose: function () { delete handlers.close; },
      __handlers: handlers,
    };
  }

  function createTtMock() {
    var storage = Object.create(null);
    var files = Object.create(null);
    var callbacks = Object.create(null);

    function createFsManager() {
      return {
        writeFileSync: function (filePath, data) { files[filePath] = data || ''; },
        readFileSync: function (filePath) { return files[filePath] || ''; },
        readFile: function (options) {
          if (!Object.prototype.hasOwnProperty.call(files, options.filePath)) {
            if (options && typeof options.fail === 'function') options.fail({ errMsg: 'file not found: ' + options.filePath });
            return;
          }
          if (options && typeof options.success === 'function') options.success({ data: files[options.filePath] });
        },
        mkdirSync: function (dirPath) { files[dirPath] = files[dirPath] || ''; },
        accessSync: function (filePath) {
          if (!Object.prototype.hasOwnProperty.call(files, filePath)) throw new Error('file not found: ' + filePath);
        },
        getFileInfo: function (options) {
          var data = files[options.filePath] || '';
          if (options && typeof options.success === 'function') options.success({ size: data.length, digest: 'mock-digest' });
          return { size: data.length, digest: 'mock-digest' };
        },
      };
    }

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
      getWindowInfo: function () {
        return {
          windowWidth: 960,
          windowHeight: 540,
          pixelRatio: 1,
        };
      },
      getLaunchOptionsSync: function () {
        return {
          scene: 'douyin-devtools',
          query: {},
          referrerInfo: {},
        };
      },
      onError: function (handler) {
        callbacks.error = handler;
      },
      offError: function () {
        delete callbacks.error;
      },
      onUnhandledRejection: function (handler) {
        callbacks.unhandledRejection = handler;
      },
      offUnhandledRejection: function () {
        delete callbacks.unhandledRejection;
      },
      getLogManager: function () {
        return {
          log: function () {},
          info: function () {},
          warn: function () {},
          error: function () {},
        };
      },
      getRealtimeLogManager: function () {
        return {
          info: function () {},
          warn: function () {},
          error: function () {},
          setFilterMsg: function () {},
          addFilterMsg: function () {},
        };
      },
      getUpdateManager: function () {
        return {
          onCheckForUpdate: function (handler) { callbacks.updateCheck = handler; },
          offCheckForUpdate: function () { delete callbacks.updateCheck; },
          onUpdateReady: function (handler) { callbacks.updateReady = handler; },
          offUpdateReady: function () { delete callbacks.updateReady; },
          onUpdateFailed: function (handler) { callbacks.updateFailed = handler; },
          offUpdateFailed: function () { delete callbacks.updateFailed; },
          applyUpdate: function () {},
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
        var handlers = Object.create(null);
        return {
          src: '',
          loop: false,
          destroyed: false,
          play: function () {},
          pause: function () {},
          stop: function () {},
          seek: function () {},
          destroy: function () { this.destroyed = true; },
          onPlay: function (handler) { handlers.play = handler; },
          offPlay: function () { delete handlers.play; },
          onPause: function (handler) { handlers.pause = handler; },
          offPause: function () { delete handlers.pause; },
          onStop: function (handler) { handlers.stop = handler; },
          offStop: function () { delete handlers.stop; },
          onEnded: function (handler) { handlers.ended = handler; },
          offEnded: function () { delete handlers.ended; },
          onError: function (handler) { handlers.error = handler; },
          offError: function () { delete handlers.error; },
          onWaiting: function (handler) { handlers.waiting = handler; },
          offWaiting: function () { delete handlers.waiting; },
          onCanplay: function (handler) { handlers.canplay = handler; },
          offCanplay: function () { delete handlers.canplay; },
          onSeeking: function (handler) { handlers.seeking = handler; },
          offSeeking: function () { delete handlers.seeking; },
          onSeeked: function (handler) { handlers.seeked = handler; },
          offSeeked: function () { delete handlers.seeked; },
          __handlers: handlers,
        };
      },
      request: function (options) {
        if (options && typeof options.success === 'function') {
          options.success({ statusCode: 200, data: {} });
        }
        return createTask();
      },
      downloadFile: function (options) {
        if (options && typeof options.success === 'function') {
          options.success({ statusCode: 200, tempFilePath: 'ttfile://tmp/file.bin' });
        }
        return createTask();
      },
      uploadFile: function (options) {
        if (options && typeof options.success === 'function') {
          options.success({ statusCode: 200, data: '{}' });
        }
        return createTask();
      },
      getFileSystemManager: function () {
        return createFsManager();
      },
      createVideo: function () {
        var handlers = Object.create(null);
        return {
          play: function () {},
          pause: function () {},
          stop: function () {},
          seek: function () {},
          requestFullScreen: function () {},
          exitFullScreen: function () {},
          destroy: function () {},
          onEnded: function (handler) { handlers.ended = handler; },
          offEnded: function () { delete handlers.ended; },
          onError: function (handler) { handlers.error = handler; },
          offError: function () { delete handlers.error; },
          onTimeUpdate: function (handler) { handlers.timeUpdate = handler; },
          offTimeUpdate: function () { delete handlers.timeUpdate; },
          __handlers: handlers,
        };
      },
      getRecorderManager: function () {
        return {
          onStart: function (handler) { callbacks.recorderStart = handler; },
          offStart: function () { delete callbacks.recorderStart; },
          onStop: function (handler) { callbacks.recorderStop = handler; },
          offStop: function () { delete callbacks.recorderStop; },
          onPause: function (handler) { callbacks.recorderPause = handler; },
          offPause: function () { delete callbacks.recorderPause; },
          onResume: function (handler) { callbacks.recorderResume = handler; },
          offResume: function () { delete callbacks.recorderResume; },
          onError: function (handler) { callbacks.recorderError = handler; },
          offError: function () { delete callbacks.recorderError; },
          onFrameRecorded: function (handler) { callbacks.recorderFrameRecorded = handler; },
          offFrameRecorded: function () { delete callbacks.recorderFrameRecorded; },
          onInterruptionBegin: function (handler) { callbacks.recorderInterruptionBegin = handler; },
          offInterruptionBegin: function () { delete callbacks.recorderInterruptionBegin; },
          onInterruptionEnd: function (handler) { callbacks.recorderInterruptionEnd = handler; },
          offInterruptionEnd: function () { delete callbacks.recorderInterruptionEnd; },
          start: function () {},
          pause: function () {},
          resume: function () {},
          stop: function () {},
        };
      },
      createCameraContext: function () {
        var handlers = Object.create(null);
        return {
          listenFrameChange: function () {},
          closeFrameChange: function () {},
          destroy: function () {},
          takePhoto: function (options) {
            if (options && typeof options.success === 'function') options.success({ tempImagePath: 'ttfile://tmp/photo.jpg' });
          },
          onStop: function (handler) { handlers.stop = handler; },
          offStop: function () { delete handlers.stop; },
          onCameraFrame: function (handler) { handlers.cameraFrame = handler; },
          offCameraFrame: function () { delete handlers.cameraFrame; },
          onAuthCancel: function (handler) { handlers.authCancel = handler; },
          offAuthCancel: function () { delete handlers.authCancel; },
          __handlers: handlers,
        };
      },
      getGameRecorderManager: function () {
        return {
          start: function () {},
          stop: function () {},
          onStart: function (handler) { callbacks.gameRecorderStart = handler; },
          offStart: function () { delete callbacks.gameRecorderStart; },
        };
      },
      createVideoDecoder: function () {
        return {
          start: function () {},
          stop: function () {},
          remove: function () {},
        };
      },
      loadFont: function () {
        return 'GodotFont';
      },
      authorize: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      getUserInfo: function (options) {
        if (options && typeof options.success === 'function') options.success({ userInfo: { nickName: 'tester' } });
      },
      shareAppMessage: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      showShareMenu: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      getOpenDataContext: function () {
        return { kind: 'douyin-open-data-context', postMessage: function () {} };
      },
      createRewardedVideoAd: function () {
        var handlers = Object.create(null);
        return {
          show: function () { return Promise.resolve({}); },
          load: function () { return Promise.resolve({}); },
          onClose: function (handler) { handlers.close = handler; },
          offClose: function () { delete handlers.close; },
          __handlers: handlers,
        };
      },
      createInterstitialAd: function () {
        var handlers = Object.create(null);
        return {
          show: function () { return Promise.resolve({}); },
          load: function () { return Promise.resolve({}); },
          onClose: function (handler) { handlers.close = handler; },
          offClose: function () { delete handlers.close; },
          __handlers: handlers,
        };
      },
      openBluetoothAdapter: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      closeBluetoothAdapter: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      createBLEConnection: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      closeBLEConnection: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      createTCPSocket: function () {
        return createSocketMock();
      },
      createUDPSocket: function () {
        return createSocketMock();
      },
      showKeyboard: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      hideKeyboard: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      onKeyboardInput: function (handler) {
        callbacks.keyboardInput = handler;
      },
      offKeyboardInput: function () {
        delete callbacks.keyboardInput;
      },
      onKeyboardConfirm: function (handler) {
        callbacks.keyboardConfirm = handler;
      },
      offKeyboardConfirm: function () {
        delete callbacks.keyboardConfirm;
      },
      onKeyboardComplete: function (handler) {
        callbacks.keyboardComplete = handler;
      },
      offKeyboardComplete: function () {
        delete callbacks.keyboardComplete;
      },
      onAccelerometerChange: function (handler) {
        callbacks.accelerometer = handler;
      },
      offAccelerometerChange: function () {
        delete callbacks.accelerometer;
      },
      startAccelerometer: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      stopAccelerometer: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      onDeviceMotionChange: function (handler) {
        callbacks.deviceMotion = handler;
      },
      offDeviceMotionChange: function () {
        delete callbacks.deviceMotion;
      },
      startDeviceMotionListening: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      stopDeviceMotionListening: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      onGyroscopeChange: function (handler) {
        callbacks.gyroscope = handler;
      },
      offGyroscopeChange: function () {
        delete callbacks.gyroscope;
      },
      startGyroscope: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      stopGyroscope: function (options) {
        if (options && typeof options.success === 'function') options.success({});
      },
      __callbacks: callbacks,
    };
  }

  var exportsObject = { createTtMock: createTtMock };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxDouyinTtMock = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
