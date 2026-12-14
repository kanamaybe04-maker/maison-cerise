'use strict';

const RELEASE = {
  "version": "dad5905ceb76a96b0279",
  "files": {
    "index.html": "aa6b11a0ac06dfbdaee565c9400fc104f93ca9eed3b25ddcd45453d5e82ec1a6",
    "manifest.webmanifest": "6b981c9d48e79060241a54955798ed2faed10569c7bfd65f47b6b1377d2cc9c0",
    "mc-storage.js": "9db2c63eac7e8d03a10629ca574dfc75604ac6aa8af300139a8a0b401ca16cf8",
    "mc-content.js": "3d36d94923a4a1b9eca77595913770f10aae601b6a9193b1005f41f93b8a4068",
    "mc-app.js": "e54e44568188a0636e8d4d94b24199fb5156e291de372be6aa045f6f4b36361d",
    "icon-180.png": "1f1a7d768fe6c72c64060b8dd7396a4e281b6a4f1a8a95c4173f98e5b8f89572",
    "icon-192.png": "1142786e401b4840a553813c083e12bb5bfd49f964c4467e0230a265ddafdfb6",
    "icon-512.png": "6bb210e63db1ec6f49d51e57ddff2dc7664353fc36f1b2cd915585889170f8ea"
  }
};
const scope = new URL(self.registration.scope);
const prefix = `maison-cerise-assets:${scope.pathname}:`;
const cacheName = prefix + RELEASE.version;
const resources = new Map(Object.entries(RELEASE.files).map(([name, digest]) => [new URL(name, scope).href, digest]));
const index = new URL('index.html', scope).href;

self.addEventListener('message', event => {
  if (event.data === 'apply-maison-cerise-update') event.waitUntil(self.skipWaiting());
});

async function checkAsset(asset, digest) {
  const response = await fetch(asset, { cache: 'reload', credentials: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error(`Unable to download ${asset}`);
  const bytes = await response.clone().arrayBuffer();
  const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  if (actual !== digest) throw new Error(`Incomplete release: ${asset}`);
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await Promise.all([...resources].map(async ([asset, digest]) => {
        await cache.put(asset, await checkAsset(asset, digest));
      }));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const target = new URL(request.url);
  if (target.origin !== scope.origin) return;
  let asset = target.href;
  if (request.mode === 'navigate' && (target.pathname === scope.pathname || target.pathname === new URL(index).pathname)) asset = index;
  if (!resources.has(asset)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(asset) ?? await checkAsset(asset, resources.get(asset));
  })());
});
