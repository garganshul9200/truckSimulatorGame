import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Play Store package name. Change it BEFORE your first upload - it can never change afterwards.
  appId: 'com.truckjourney3d.game',
  appName: 'Truck Journey 3D',
  webDir: 'dist',
  android: {
    backgroundColor: '#0b0f14',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: false,
      backgroundColor: '#0b0f14',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
  },
};

export default config;
