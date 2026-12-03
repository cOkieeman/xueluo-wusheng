import { Capacitor, registerPlugin } from '@capacitor/core';

interface CapacitorAppPluginLike {
  addListener(
    ev: 'backButton',
    cb: (info: { canGoBack: boolean }) => void
  ): Promise<{ remove: () => Promise<void> }>;
  exitApp(): Promise<void>;
}

interface CapacitorKeyboardPluginLike {
  addListener(
    ev: 'keyboardWillShow' | 'keyboardDidShow',
    cb: (info: { keyboardHeight: number }) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    ev: 'keyboardWillHide' | 'keyboardDidHide',
    cb: () => void
  ): Promise<{ remove: () => Promise<void> }>;
}

let cachedAppPlugin: CapacitorAppPluginLike | null = null;
let cachedKeyboardPlugin: CapacitorKeyboardPluginLike | null = null;

function getAppPlugin(): CapacitorAppPluginLike | null {
  if (!Capacitor.isPluginAvailable('App')) return null;
  if (!cachedAppPlugin) {
    cachedAppPlugin = registerPlugin<CapacitorAppPluginLike>('App');
  }
  return cachedAppPlugin;
}

function getKeyboardPlugin(): CapacitorKeyboardPluginLike | null {
  if (!Capacitor.isPluginAvailable('Keyboard')) return null;
  if (!cachedKeyboardPlugin) {
    cachedKeyboardPlugin = registerPlugin<CapacitorKeyboardPluginLike>('Keyboard');
  }
  return cachedKeyboardPlugin;
}

export type ShellMode = 'desktop' | 'mobile';

export interface PlatformInfo {
  isNativeAndroid: boolean;
  isNativePlatform: boolean;
  platformName: string;
  deviceId: string;
}

const DEVICE_ID_KEY = 'xueluo_device_id_v1';

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const prefix = Capacitor.isNativePlatform() ? Capacitor.getPlatform() : 'web';
    const next = `dev_${prefix}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return 'dev_ephemeral';
  }
}

export function getPlatformInfo(): PlatformInfo {
  const isNative = Capacitor.isNativePlatform();
  const platformName = Capacitor.getPlatform();
  return {
    isNativeAndroid: isNative && platformName === 'android',
    isNativePlatform: isNative,
    platformName,
    deviceId: getOrCreateDeviceId()
  };
}

/**
 * Tracks mobile soft keyboard height cleanly across Android WebView (visualViewport)
 * and Capacitor Keyboard plugin (when installed in native shell).
 */
export function subscribeKeyboardHeight(onChange: (heightPx: number) => void): () => void {
  const applyHeight = (px: number) => {
    const clamped = Math.max(0, Math.round(px));
    document.documentElement.style.setProperty('--keyboard-height', `${clamped}px`);
    onChange(clamped);
  };

  const vv = window.visualViewport;
  const onViewportResize = () => {
    if (!vv) return;
    const delta = window.innerHeight - vv.height - vv.offsetTop;
    applyHeight(delta > 110 ? delta : 0);
  };

  if (vv) {
    vv.addEventListener('resize', onViewportResize);
    vv.addEventListener('scroll', onViewportResize);
  }

  // Also subscribe to native Capacitor Keyboard plugin when running in Android APK
  let disposed = false;
  const nativeHandles: Array<() => Promise<void>> = [];
  const kbPlugin = getKeyboardPlugin();
  if (kbPlugin) {
    void kbPlugin
      .addListener('keyboardWillShow', (info) => applyHeight(info?.keyboardHeight ?? 0))
      .then((h) => {
        if (disposed) void h.remove();
        else nativeHandles.push(h.remove);
      })
      .catch(() => undefined);
    void kbPlugin
      .addListener('keyboardWillHide', () => applyHeight(0))
      .then((h) => {
        if (disposed) void h.remove();
        else nativeHandles.push(h.remove);
      })
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    if (vv) {
      vv.removeEventListener('resize', onViewportResize);
      vv.removeEventListener('scroll', onViewportResize);
    }
    for (const rem of nativeHandles) {
      void rem().catch(() => undefined);
    }
    applyHeight(0);
  };
}

/**
 * Subscribe to page visibility / app resume so client recovers authoritative state
 * without advancing story time on lock-screen or background sleep.
 */
export function subscribeAppLifecycle(handlers: {
  onResume: () => void;
  onBackground: () => void;
}): () => void {
  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      handlers.onResume();
    } else {
      handlers.onBackground();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', handlers.onResume);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', handlers.onResume);
  };
}

/**
 * Subscribe to Android hardware back button via Capacitor App plugin (when present in APK).
 * Handler returns `true` if it consumed the back press (e.g. closed drawer or stepped back to Title).
 */
export function subscribeAndroidBackButton(onBack: () => boolean): () => void {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return () => undefined;
  }
  const appPlugin = getAppPlugin();
  if (!appPlugin) return () => undefined;

  let disposed = false;
  let removeHandle: (() => Promise<void>) | null = null;

  void appPlugin
    .addListener('backButton', () => {
      const consumed = onBack();
      if (!consumed) {
        void appPlugin.exitApp();
      }
    })
    .then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        removeHandle = handle.remove;
      }
    })
    .catch(() => undefined);

  return () => {
    disposed = true;
    if (removeHandle) {
      void removeHandle();
    }
  };
}
