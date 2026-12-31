/**
 * Build and dev server. The result is a folder of plain files that works without a server of our own.
 */
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** The version shown in the app. package.json is the only place that holds it; CHANGELOG.md says what it means. */
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** The app never talks to a server: the browser blocks every connection it did not ship with. */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// A fixed port matters: the browser remembers the keyboard permission per address.
const server = { host: 'localhost', port: 5820, strictPort: true };

export default defineConfig({
  server,
  preview: server,
  define: { APP_VERSION: JSON.stringify(version) },
  build: { target: 'es2023', modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
  plugins: [
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
      ],
    },
  ],
});
