import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cn.xueluowusheng.client',
  appName: '雪落无声',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#132018',
    webContentsDebuggingEnabled: true
  },
  plugins: {
    CapacitorHttp: {
      enabled: true
    },
    Keyboard: {
      resize: 'none',
      style: 'DARK',
      resizeOnFullScreen: false
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#132018'
    }
  }
};

export default config;
