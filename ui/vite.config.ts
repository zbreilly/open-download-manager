import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

/**
 * The themes built into the app are read from the repository's own
 * .odmtheme files (../themes), so there is one copy of each:
 *
 *   import profile from '…/x.odmtheme?profile'   the profile: small, part of the main bundle
 *   import('…/x.odmtheme?assets')                its pictures and fonts: large, so a chunk
 *                                                of its own, loaded when the theme is used
 */
function odmTheme(): Plugin {
  return {
    name: 'odm-theme',
    enforce: 'pre',
    load(id) {
      const m = /^(.+\.odmtheme)\?(profile|assets)$/.exec(id);
      if (!m) return null;
      this.addWatchFile(m[1]);
      const file = JSON.parse(readFileSync(m[1], 'utf8'));
      const part = m[2] === 'profile' ? file.profile : file.assets;
      if (!part || typeof part !== 'object') this.error(`${m[1]} is not a theme file`);
      // no source map: it would only repeat megabytes of base64
      return { code: `export default ${JSON.stringify(part)};`, map: { mappings: '' } };
    },
  };
}

export default defineConfig({
  plugins: [odmTheme(), svelte()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { target: 'safari15', outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
