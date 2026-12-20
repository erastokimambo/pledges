import type { CapacitorConfig } from '@capacitor/cli';

// Android app: the same built web app (dist/) inside a native shell.
// appId is permanent once the first build is uploaded to Google Play.
const config: CapacitorConfig = {
  appId: 'com.mdala.michango',
  appName: 'Velaro Events',
  webDir: 'dist',
  android: {
    // Keep the app on https://localhost so Supabase, cookies and the camera behave like the website.
    allowMixedContent: false,
  },
  plugins: {
    // Scanner UI is drawn by Google's code scanner module, no camera permission prompt needed.
  },
};

export default config;
