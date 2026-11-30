// Serve dist/director.html locally under a Content-Security-Policy modelled on claude.ai artifacts (Claude Code docs, "Page
// constraints": scripts only from cdnjs, jsDelivr, unpkg, Tailwind and jQuery CDNs; fetch/XHR/WebSocket only to the page's own
// origin and Google Fonts; no external images, stylesheets or fonts except Google Fonts). If the page works here, the most likely
// artifact breakages have been ruled out. It is a model of that policy, not a copy of it.
//   node tools/serve.mjs [port]            CSP on (default)
//   CSP=off node tools/serve.mjs           no policy, for comparison
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..'), port = Number(process.argv[2] || 8891);
const CDN = 'https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://cdn.tailwindcss.com https://code.jquery.com';
const CSP = [`default-src 'none'`, `script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: ${CDN}`, `style-src 'unsafe-inline' https://fonts.googleapis.com`,
  `font-src https://fonts.gstatic.com data:`, `img-src 'self' data: blob:`, `media-src data: blob:`, `connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com`,
  `worker-src blob:`].join('; ');
http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u === '/' || u === '/director.html') {
    const h = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
    if (process.env.CSP !== 'off') h['content-security-policy'] = CSP;
    r.writeHead(200, h); return r.end(readFileSync(join(HERE, 'dist', 'director.html')));
  }
  const f = u.match(/^\/(gobbler\/(?:thumbs\/)?[\w-]+\.(js|css|json|txt|webp))$/);   // published beside the page
  if (f) try { const b = readFileSync(join(HERE, f[1])); r.writeHead(200, { 'content-type': { js: 'text/javascript', css: 'text/css', json: 'application/json', txt: 'text/plain', webp: 'image/webp' }[f[2]], 'cache-control': 'no-store' }); return r.end(b); } catch (e) { /* 404 */ }
  r.writeHead(404); r.end('not found');
}).listen(port, () => console.log(`director on http://localhost:${port}/ (CSP ${process.env.CSP === 'off' ? 'off' : 'on, modelled on claude.ai artifacts'})`));
