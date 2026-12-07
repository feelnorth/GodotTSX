export interface MiniGameSystemInfo {
  readonly platform?: string;
  readonly brand?: string;
  readonly model?: string;
  readonly pixelRatio?: number;
  readonly screenWidth?: number;
  readonly screenHeight?: number;
}

export interface MiniGameTouchPoint {
  readonly identifier?: number;
  readonly x: number;
  readonly y: number;
}

export interface MiniGameAudio {
  readonly src: string;
  play(): void;
  pause(): void;
  stop(): void;
  destroy(): void;
}

export interface MiniGamePlatform {
  readonly name: string;
  getSystemInfo(): MiniGameSystemInfo;
  setStorage<TValue>(key: string, value: TValue): void;
  getStorage<TValue>(key: string): TValue | undefined;
  removeStorage(key: string): void;
  onShow(handler: (payload: object) => void): () => void;
  onHide(handler: (payload: object) => void): () => void;
  onTouchStart(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void;
  onTouchMove(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void;
  onTouchEnd(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void;
  createAudio(src: string): MiniGameAudio;
  resolveAssetPath(path: string): string;
  capability(name: string): boolean;
}

type GodotWechatSdkResult<TValue> = {
  readonly ok?: boolean;
  readonly value?: TValue;
};

type GodotWechatSdkLike = {
  readonly storage?: {
    setJson?: (key: string, value: unknown) => GodotWechatSdkResult<unknown>;
    getJson?: (key: string) => GodotWechatSdkResult<unknown>;
    remove?: (key: string) => GodotWechatSdkResult<unknown>;
  };
  readonly audio?: {
    createAudio?: (src: string) => GodotWechatSdkResult<unknown>;
  };
};

type WxLike = {
  __godottsxGodotSDK?: GodotWechatSdkLike;
  getSystemInfoSync?: () => MiniGameSystemInfo;
  setStorageSync?: (key: string, value: unknown) => void;
  getStorageSync?: (key: string) => unknown;
  removeStorageSync?: (key: string) => void;
  onShow?: (handler: (payload: object) => void) => void;
  offShow?: (handler: (payload: object) => void) => void;
  onHide?: (handler: (payload: object) => void) => void;
  offHide?: (handler: (payload: object) => void) => void;
  onTouchStart?: (handler: (event: { readonly touches?: readonly MiniGameTouchPoint[] }) => void) => void;
  offTouchStart?: (handler: (event: { readonly touches?: readonly MiniGameTouchPoint[] }) => void) => void;
  onTouchMove?: (handler: (event: { readonly touches?: readonly MiniGameTouchPoint[] }) => void) => void;
  offTouchMove?: (handler: (event: { readonly touches?: readonly MiniGameTouchPoint[] }) => void) => void;
  onTouchEnd?: (handler: (event: { readonly changedTouches?: readonly MiniGameTouchPoint[] }) => void) => void;
  offTouchEnd?: (handler: (event: { readonly changedTouches?: readonly MiniGameTouchPoint[] }) => void) => void;
  createInnerAudioContext?: () => {
    src: string;
    play?: () => void;
    pause?: () => void;
    stop?: () => void;
    destroy?: () => void;
  };
  env?: { readonly USER_DATA_PATH?: string };
};

export class MemoryMiniGamePlatform implements MiniGamePlatform {
  readonly name = "memory";
  private readonly storage = new Map<string, unknown>();
  private readonly handlers = new Map<string, Set<(payload: object) => void>>();

  getSystemInfo(): MiniGameSystemInfo {
    return { platform: "memory", screenWidth: 0, screenHeight: 0, pixelRatio: 1 };
  }

  setStorage<TValue>(key: string, value: TValue): void {
    this.storage.set(key, value);
  }

  getStorage<TValue>(key: string): TValue | undefined {
    return this.storage.get(key) as TValue | undefined;
  }

  removeStorage(key: string): void {
    this.storage.delete(key);
  }

  onShow(handler: (payload: object) => void): () => void {
    return this.addHandler("show", handler);
  }

  onHide(handler: (payload: object) => void): () => void {
    return this.addHandler("hide", handler);
  }

  onTouchStart(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void {
    return this.addHandler("touchStart", payload => handler((payload as { touches?: readonly MiniGameTouchPoint[] }).touches ?? []));
  }

  onTouchMove(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void {
    return this.addHandler("touchMove", payload => handler((payload as { touches?: readonly MiniGameTouchPoint[] }).touches ?? []));
  }

  onTouchEnd(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void {
    return this.addHandler("touchEnd", payload => handler((payload as { touches?: readonly MiniGameTouchPoint[] }).touches ?? []));
  }

  createAudio(src: string): MiniGameAudio {
    return new MemoryMiniGameAudio(src);
  }

  resolveAssetPath(path: string): string {
    return path;
  }

  capability(name: string): boolean {
    return ["storage", "lifecycle", "touch", "audio", "assetPath"].includes(name);
  }

  emit(type: "show" | "hide" | "touchStart" | "touchMove" | "touchEnd", payload: object = {}): void {
    for (const handler of this.handlers.get(type) ?? []) {
      handler(payload);
    }
  }

  private addHandler(type: string, handler: (payload: object) => void): () => void {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, new Set());
    }
    this.handlers.get(type)?.add(handler);
    return () => this.handlers.get(type)?.delete(handler);
  }
}

export class WeChatMiniGamePlatform implements MiniGamePlatform {
  readonly name = "wechat";
  private readonly godotSdk: GodotWechatSdkLike | undefined;

  constructor(private readonly wx: WxLike) {
    this.godotSdk = wx.__godottsxGodotSDK ?? findGlobalGodotWechatSdk();
  }

  getSystemInfo(): MiniGameSystemInfo {
    return this.wx.getSystemInfoSync?.() ?? { platform: "wechat" };
  }

  setStorage<TValue>(key: string, value: TValue): void {
    if (this.trySetSdkStorage(key, value)) {
      return;
    }
    this.wx.setStorageSync?.(key, value);
  }

  getStorage<TValue>(key: string): TValue | undefined {
    const sdkResult = this.tryGetSdkStorage<TValue>(key);
    if (sdkResult.ok) {
      return sdkResult.value;
    }
    return this.wx.getStorageSync?.(key) as TValue | undefined;
  }

  removeStorage(key: string): void {
    if (this.tryRemoveSdkStorage(key)) {
      return;
    }
    this.wx.removeStorageSync?.(key);
  }

  onShow(handler: (payload: object) => void): () => void {
    this.wx.onShow?.(handler);
    return () => this.wx.offShow?.(handler);
  }

  onHide(handler: (payload: object) => void): () => void {
    this.wx.onHide?.(handler);
    return () => this.wx.offHide?.(handler);
  }

  onTouchStart(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void {
    const wrapped = (event: { readonly touches?: readonly MiniGameTouchPoint[] }) => handler(event.touches ?? []);
    this.wx.onTouchStart?.(wrapped);
    return () => this.wx.offTouchStart?.(wrapped);
  }

  onTouchMove(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void {
    const wrapped = (event: { readonly touches?: readonly MiniGameTouchPoint[] }) => handler(event.touches ?? []);
    this.wx.onTouchMove?.(wrapped);
    return () => this.wx.offTouchMove?.(wrapped);
  }

  onTouchEnd(handler: (touches: readonly MiniGameTouchPoint[]) => void): () => void {
    const wrapped = (event: { readonly changedTouches?: readonly MiniGameTouchPoint[] }) => handler(event.changedTouches ?? []);
    this.wx.onTouchEnd?.(wrapped);
    return () => this.wx.offTouchEnd?.(wrapped);
  }

  createAudio(src: string): MiniGameAudio {
    const resolvedSrc = this.resolveAssetPath(src);
    const sdkAudio = this.tryCreateSdkAudio(resolvedSrc);
    if (sdkAudio) {
      return sdkAudio;
    }
    const audio = this.wx.createInnerAudioContext?.();
    if (!audio) {
      return new MemoryMiniGameAudio(resolvedSrc);
    }
    audio.src = resolvedSrc;
    return {
      src: audio.src,
      play: () => audio.play?.(),
      pause: () => audio.pause?.(),
      stop: () => audio.stop?.(),
      destroy: () => audio.destroy?.(),
    };
  }

  private trySetSdkStorage(key: string, value: unknown): boolean {
    try {
      return this.godotSdk?.storage?.setJson?.(key, value)?.ok === true;
    } catch (error) {
      return false;
    }
  }

  private tryGetSdkStorage<TValue>(key: string): { readonly ok: boolean; readonly value?: TValue } {
    try {
      const result = this.godotSdk?.storage?.getJson?.(key);
      if (result?.ok === true) {
        return { ok: true, value: result.value as TValue };
      }
    } catch (error) {
      // Fall back to wx storage when the SDK is present but unavailable.
    }
    return { ok: false };
  }

  private tryRemoveSdkStorage(key: string): boolean {
    try {
      return this.godotSdk?.storage?.remove?.(key)?.ok === true;
    } catch (error) {
      return false;
    }
  }

  private tryCreateSdkAudio(src: string): MiniGameAudio | undefined {
    try {
      const result = this.godotSdk?.audio?.createAudio?.(src);
      if (result?.ok === true && isMiniGameAudioLike(result.value)) {
        return result.value;
      }
    } catch (error) {
      // Fall back to wx audio when the SDK is present but unavailable.
    }
    return undefined;
  }

  resolveAssetPath(path: string): string {
    if (/^(https?:|wxfile:|res:|data:)/.test(path)) {
      return path;
    }
    const userDataPath = this.wx.env?.USER_DATA_PATH;
    if (path.startsWith("user://") && userDataPath) {
      return `${userDataPath}/${path.slice("user://".length)}`;
    }
    return path;
  }

  capability(name: string): boolean {
    const hasSdkStorage =
      typeof this.godotSdk?.storage?.setJson === "function" && typeof this.godotSdk?.storage?.getJson === "function";
    const hasWxStorage = typeof this.wx.setStorageSync === "function" && typeof this.wx.getStorageSync === "function";
    const hasSdkAudio = typeof this.godotSdk?.audio?.createAudio === "function";
    const hasWxAudio = typeof this.wx.createInnerAudioContext === "function";
    const capabilities: Record<string, boolean> = {
      storage: hasSdkStorage || hasWxStorage,
      lifecycle: typeof this.wx.onShow === "function" && typeof this.wx.onHide === "function",
      touch: typeof this.wx.onTouchStart === "function",
      audio: hasSdkAudio || hasWxAudio,
      assetPath: true,
    };
    return capabilities[name] ?? false;
  }
}

export function createMiniGamePlatform(wx?: WxLike | null): MiniGamePlatform {
  return wx ? new WeChatMiniGamePlatform(wx) : new MemoryMiniGamePlatform();
}

function findGlobalGodotWechatSdk(): GodotWechatSdkLike | undefined {
  const globalRoot = globalThis as { __godottsxGodotSDK?: GodotWechatSdkLike };
  return globalRoot.__godottsxGodotSDK;
}

function isMiniGameAudioLike(value: unknown): value is MiniGameAudio {
  if (!value || typeof value !== "object") {
    return false;
  }
  const audio = value as Partial<MiniGameAudio>;
  return (
    typeof audio.src === "string" &&
    typeof audio.play === "function" &&
    typeof audio.pause === "function" &&
    typeof audio.stop === "function" &&
    typeof audio.destroy === "function"
  );
}

class MemoryMiniGameAudio implements MiniGameAudio {
  private playing = false;

  constructor(readonly src: string) {}

  play(): void {
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  stop(): void {
    this.playing = false;
  }

  destroy(): void {
    this.playing = false;
  }
}
