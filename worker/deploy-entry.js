// Board Game Sandbox — API-deploy entry point.
//
// The Wrangler path (see DEPLOY.md) serves web/ via Workers Static Assets
// and uses worker.js directly as the main module. The REST API upload path
// has no static-assets step, so this entry inlines the web assets instead:
// it serves a matching asset first and delegates everything else to the
// real worker's fetch handler. worker.js itself is unchanged.
//
// The Durable Object binding requires the TableObject class to be exported
// from the main module under that exact name — re-exported here.

import worker, { TableObject } from './worker.js';
import ASSETS from './web-assets.js';

export { TableObject };

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

function contentTypeFor(path) {
  const dot = path.lastIndexOf('.');
  return (dot >= 0 && CONTENT_TYPES[path.slice(dot)]) || 'application/octet-stream';
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // The root path serves the app: the manifest keys files by their web/
    // path, so "/" must be translated to "/index.html" for the LOOKUP as
    // well as the content type. (Translating only the content type was the
    // 2026-12-14 regression: "/" fell through to the Worker's 404.)
    const assetPath = url.pathname === '/' ? '/index.html' : url.pathname;
    if (request.method === 'GET' && Object.prototype.hasOwnProperty.call(ASSETS, assetPath)) {
      const stored = ASSETS[assetPath];
      // Binary assets ride base64-marked (see build-web-assets.mjs);
      // decode them back to bytes so e.g. the PWA icons serve as
      // real PNGs, not as text.
      const body = stored.startsWith('base64:')
        ? Uint8Array.from(atob(stored.slice('base64:'.length)), (c) => c.charCodeAt(0))
        : stored;
      return new Response(body, {
        status: 200,
        headers: { 'content-type': contentTypeFor(assetPath) },
      });
    }
    return worker.fetch(request, env, ctx);
  },
};
