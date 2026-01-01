
const CACHE_NAME = 'btc-monitor-v1';

// Install event
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

// Activate event
self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

// Fetch event - Basic pass-through
self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request).catch(() => {
      // Simple fallback or ignore offline for now as this is a realtime app
      return new Response("Offline - Check Internet Connection");
    })
  );
});
