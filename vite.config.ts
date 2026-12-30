import { defineConfig } from 'vite';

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
