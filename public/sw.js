/* Kurulabilir uygulama için en küçük servis çalışanı. Hiçbir şeyi önbelleğe almaz, güncellemeler hemen gelir. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function () { /* ağdan olduğu gibi */ });
