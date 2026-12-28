import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// HTTPS=1 (npm run dev:https) serves over https with a self-signed certificate, because
// phones only allow microphone access (voice chat) on secure pages.
const https = process.env.HTTPS === '1';

/**
 * Dev server only: the four-layouts test page (layouts.html) shows the site in four frames, and in
 * each the frame's own script (src/layoutsFrame.ts) runs before the site's. Outside those frames
 * that script does nothing. The build never has it, and index.html itself is unchanged.
 */
function layoutsFrameScript(): Plugin {
  return {
    name: 'layouts-frame-script',
    apply: 'serve',
    transformIndexHtml(_html, ctx) {
      if (path.basename(ctx.filename) !== 'index.html') return;
      return [{ tag: 'script', attrs: { type: 'module', src: '/src/layoutsFrame.ts' }, injectTo: 'head-prepend' }];
    },
  };
}

export default defineConfig({
  root: here,
  plugins: [layoutsFrameScript(), ...(https ? [basicSsl({ name: 'tank-you-dev' })] : [])],
  server: {
    // Listen on the LAN so a phone on the same Wi-Fi can join.
    host: true,
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
      '/stats': { target: 'http://localhost:8787' },
      '/admin': { target: 'http://localhost:8787' },
      '/api': { target: 'http://localhost:8787' },
    },
  },
  preview: {
    host: true,
    port: 4173,
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },
  build: {
    // The oldest browsers the built page is written for: Vite's own list, but Safari 15 for its
    // 16.4 (Claude's call, 2026-12-28; test/browserSupport.test.ts has the rest of the promise). For
    // 16.4 it wrote `max-width: 600px` as `width<=600px`, which an iPad or iPhone that stops at
    // iOS 15 ignores, and with it nearly every phone-size and sideways rule.
    target: ['chrome111', 'edge111', 'firefox114', 'safari15', 'ios15'],
    outDir: path.join(here, 'dist'),
    emptyOutDir: true,
    // Fonts always stay files. Vite folds small files into the CSS as data: addresses, and the
    // page's own security header (font-src 'self', static.ts) refuses a font that arrives that way.
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              // The chat filter's word lists get their own file, so it stays cached through game
              // updates and only downloads again when the lists themselves change.
              name: 'chat-filter',
              test: /[\\/]node_modules[\\/]obscenity[\\/]|[\\/]shared[\\/]src[\\/]chatFilter\.ts$/,
              // Only those: the small files it uses are the first page's too, which would then
              // fetch the word lists with them.
              includeDependenciesRecursively: false,
            },
            // The solitaire games' bank of deals (98 KB zipped), so it isn't downloaded again each
            // time their screen changes.
            { name: 'solitaire-deals', test: /[\\/]client[\\/]src[\\/]solitaireDeals\.json$/ },
            // What names and the filter share, on its own, so an update doesn't rename the filter's file.
            { name: 'look-alike', test: /[\\/]shared[\\/]src[\\/](lookAlike|chatModes)\.ts$/ },
          ],
        },
      },
    },
  },
});
