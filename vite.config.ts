// ARA Driving: deployed under /ara-driving/ on the same Pages host as the hub, so it shares the player profile.
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  test: { include: ['schemas/**/*.test.ts', 'src/**/*.test.ts'] },
});
