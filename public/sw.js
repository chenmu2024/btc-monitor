
const CACHE_NAME = 'btc-monitor-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Pass through all requests. 
  // For a real-time crypto app, caching API responses is generally bad practice.
  event.respondWith(fetch(event.request));
});
