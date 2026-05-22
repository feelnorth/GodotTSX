export function createWxMock() {
  const storage = new Map();
  const showHandlers = [];
  const hideHandlers = [];
  const touchStartHandlers = [];
  const touchMoveHandlers = [];
  const touchEndHandlers = [];
  const audioContexts = [];

  return {
    env: {
      USER_DATA_PATH: "wxfile://user-data",
    },
    getSystemInfoSync() {
      return {
        platform: "devtools",
        brand: "mock",
        model: "wechat-mock",
        pixelRatio: 2,
        screenWidth: 750,
        screenHeight: 1334,
      };
    },
    onShow(handler) {
      showHandlers.push(handler);
    },
    offShow(handler) {
      removeHandler(showHandlers, handler);
    },
    onHide(handler) {
      hideHandlers.push(handler);
    },
    offHide(handler) {
      removeHandler(hideHandlers, handler);
    },
    onTouchStart(handler) {
      touchStartHandlers.push(handler);
    },
    offTouchStart(handler) {
      removeHandler(touchStartHandlers, handler);
    },
    onTouchMove(handler) {
      touchMoveHandlers.push(handler);
    },
    offTouchMove(handler) {
      removeHandler(touchMoveHandlers, handler);
    },
    onTouchEnd(handler) {
      touchEndHandlers.push(handler);
    },
    offTouchEnd(handler) {
      removeHandler(touchEndHandlers, handler);
    },
    setStorageSync(key, value) {
      storage.set(key, value);
    },
    getStorageSync(key) {
      return storage.get(key);
    },
    removeStorageSync(key) {
      storage.delete(key);
    },
    createInnerAudioContext() {
      const audio = createAudioMock();
      audioContexts.push(audio);
      return audio;
    },
    triggerShow(payload = {}) {
      for (const handler of showHandlers) {
        handler(payload);
      }
    },
    triggerHide(payload = {}) {
      for (const handler of hideHandlers) {
        handler(payload);
      }
    },
    triggerTouchStart(touches = []) {
      for (const handler of touchStartHandlers) {
        handler({ touches });
      }
    },
    triggerTouchMove(touches = []) {
      for (const handler of touchMoveHandlers) {
        handler({ touches });
      }
    },
    triggerTouchEnd(changedTouches = []) {
      for (const handler of touchEndHandlers) {
        handler({ changedTouches });
      }
    },
    get handlerCounts() {
      return {
        show: showHandlers.length,
        hide: hideHandlers.length,
        touchStart: touchStartHandlers.length,
        touchMove: touchMoveHandlers.length,
        touchEnd: touchEndHandlers.length,
      };
    },
    get audioContexts() {
      return audioContexts.slice();
    },
  };
}

function removeHandler(handlers, handler) {
  const index = handlers.indexOf(handler);
  if (index >= 0) {
    handlers.splice(index, 1);
  }
}

function createAudioMock() {
  return {
    src: "",
    playing: false,
    destroyed: false,
    play() {
      this.playing = true;
    },
    pause() {
      this.playing = false;
    },
    stop() {
      this.playing = false;
    },
    destroy() {
      this.playing = false;
      this.destroyed = true;
    },
  };
}
