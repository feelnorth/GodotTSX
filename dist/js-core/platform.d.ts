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
declare type GodotWechatSdkResult<TValue> = {
    readonly ok?: boolean;
    readonly value?: TValue;
};
declare type GodotWechatSdkLike = {
    readonly storage?: {
        setJson?: (key: string, value: unknown) => GodotWechatSdkResult<unknown>;
        getJson?: (key: string) => GodotWechatSdkResult<unknown>;
        remove?: (key: string) => GodotWechatSdkResult<unknown>;
    };
    readonly audio?: {
        createAudio?: (src: string) => GodotWechatSdkResult<MiniGameAudio>;
    };
};
declare type WxLike = {
    __jsbradgeGodotSDK?: GodotWechatSdkLike;
    getSystemInfoSync?: () => MiniGameSystemInfo;
    setStorageSync?: (key: string, value: unknown) => void;
    getStorageSync?: (key: string) => unknown;
    removeStorageSync?: (key: string) => void;
    onShow?: (handler: (payload: object) => void) => void;
    offShow?: (handler: (payload: object) => void) => void;
    onHide?: (handler: (payload: object) => void) => void;
    offHide?: (handler: (payload: object) => void) => void;
    onTouchStart?: (handler: (event: {
        readonly touches?: readonly MiniGameTouchPoint[];
    }) => void) => void;
    offTouchStart?: (handler: (event: {
        readonly touches?: readonly MiniGameTouchPoint[];
    }) => void) => void;
    onTouchMove?: (handler: (event: {
        readonly touches?: readonly MiniGameTouchPoint[];
    }) => void) => void;
    offTouchMove?: (handler: (event: {
        readonly touches?: readonly MiniGameTouchPoint[];
    }) => void) => void;
    onTouchEnd?: (handler: (event: {
        readonly changedTouches?: readonly MiniGameTouchPoint[];
    }) => void) => void;
    offTouchEnd?: (handler: (event: {
        readonly changedTouches?: readonly MiniGameTouchPoint[];
    }) => void) => void;
    createInnerAudioContext?: () => {
        src: string;
        play?: () => void;
        pause?: () => void;
        stop?: () => void;
        destroy?: () => void;
    };
    env?: {
        readonly USER_DATA_PATH?: string;
    };
};
export declare class MemoryMiniGamePlatform implements MiniGamePlatform {
    readonly name = "memory";
    private readonly storage;
    private readonly handlers;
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
    emit(type: "show" | "hide" | "touchStart" | "touchMove" | "touchEnd", payload?: object): void;
    private addHandler;
}
export declare class WeChatMiniGamePlatform implements MiniGamePlatform {
    private readonly wx;
    readonly name = "wechat";
    private readonly godotSdk;
    constructor(wx: WxLike);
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
    private trySetSdkStorage;
    private tryGetSdkStorage;
    private tryRemoveSdkStorage;
    private tryCreateSdkAudio;
    resolveAssetPath(path: string): string;
    capability(name: string): boolean;
}
export declare function createMiniGamePlatform(wx?: WxLike | null): MiniGamePlatform;
export {};
