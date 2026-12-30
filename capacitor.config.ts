import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Never change this: iPhone keeps saved solves under this id, so a new one looks like a new, empty app.
  appId: 'io.github.alphawolfx.cubecoach',
  appName: 'Cube Coach',
  webDir: 'dist',
  // The app is always dark, whatever the phone is set to. The same black as --base in src/ui/tokens.css.
  backgroundColor: '#0b0c0d',
  plugins: { SystemBars: { style: 'DARK' } },
};

export default config;
