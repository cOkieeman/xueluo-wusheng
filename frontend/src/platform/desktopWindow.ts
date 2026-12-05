export interface DesktopWindowState {
  maximized: boolean;
  alwaysOnTop: boolean;
}

export interface XueluoDesktopBridge {
  readonly isElectron: true;
  readonly platform: string;
  health(): Promise<{ ok?: boolean; engine?: string; sqlite_file?: string; message?: string }>;
  rpc(method: string, args?: unknown[]): Promise<{ ok: boolean; data?: unknown; error?: unknown }>;
  listModels(input: {
    provider: string;
    base_url: string;
    api_key?: string;
  }): Promise<{ ok: boolean; models: Array<{ id: string; label?: string }>; message: string }>;
  getBuiltinModelStatus?(): Promise<{
    available: boolean;
    label: string;
    provider: 'openai_compatible' | 'gemini' | 'anthropic' | null;
    model: string | null;
    active: boolean;
    active_id: string | null;
    profiles: Array<{
      id: string;
      label: string;
      provider: 'openai_compatible' | 'gemini' | 'anthropic';
      model: string;
      active: boolean;
    }>;
  }>;
  activateBuiltinModel?(profileId?: string): Promise<{ ok: boolean; data?: unknown; error?: unknown }>;
  exportDiagnostics?(campaignId: string): Promise<{ ok: boolean; data?: unknown; error?: string }>;
  subscribeEvents(
    campaignId: string,
    afterCursor: number,
    onEvent: (ev: unknown) => void
  ): () => void;
  windowControl: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<DesktopWindowState | undefined>;
    close(): Promise<void>;
    toggleAlwaysOnTop(): Promise<DesktopWindowState | undefined>;
    getWindowState(): Promise<DesktopWindowState>;
    onWindowStateChange(cb: (state: DesktopWindowState) => void): () => void;
  };
  files?: {
    saveText(opts: {
      title?: string;
      defaultName: string;
      content: string;
      filters?: Array<{ name: string; extensions: string[] }>;
    }): Promise<{ canceled: boolean; filePath?: string }>;
    saveBinary?(opts: {
      title?: string;
      defaultName: string;
      base64: string;
      filters?: Array<{ name: string; extensions: string[] }>;
    }): Promise<{ canceled: boolean; filePath?: string }>;
    openText(opts: {
      title?: string;
      filters?: Array<{ name: string; extensions: string[] }>;
    }): Promise<{ canceled: boolean; filePath?: string; content?: string }>;
    openDataFolder(): Promise<{ ok: boolean; path?: string }>;
  };
}

declare global {
  interface Window {
    xueluoDesktop?: XueluoDesktopBridge;
  }
}

export function getDesktopBridge(): XueluoDesktopBridge | null {
  return typeof window !== 'undefined' && window.xueluoDesktop?.isElectron
    ? window.xueluoDesktop
    : null;
}

export function isElectronDesktop(): boolean {
  return getDesktopBridge() !== null;
}
