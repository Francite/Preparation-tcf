/* Préparation TCF — service worker (application installable / PWA)
   IMPORTANT DÉPLOIEMENT : ce fichier doit être publié à la racine du site,
   à côté de index.html (ex. francite.github.io/Preparation-tcf/sw.js),
   pour pouvoir contrôler toute l'application. Tous les chemins sont
   relatifs : le site fonctionne depuis un sous-chemin (GitHub Pages).
   Pour publier une nouvelle version : augmenter VERSION ci-dessous. */
'use strict';

/* Ressources embarquées : servent de secours si un fichier binaire
   (audio, image, icône) n'est pas encore déposé sur l'hébergement. */
try { importScripts('./assets-data.js'); } catch (e) { /* fichier absent : réseau seul */ }

var VERSION = 'tcf-v3-2026-12-13';
var CACHE = 'preparation-tcf-' + VERSION;

var CORE = [
  './',
  './index.html',
  './assets/manifest.webmanifest',
  './assets/icons/icon.svg',
  './assets/icons/icon-maskable.svg',
  './assets/icons/icon-64.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/hero-tcf.webp',
  './assets/competences-tcf.webp',
  './assets/entrainement-tcf.webp',
  './assets/examen-blanc-tcf.webp',
  './assets/parcours-tcf.webp',
  './assets/scenes/scene-candidats.webp',
  './assets/scenes/scene-conversation.webp',
  './assets/scenes/scene-ecoute-lecture.webp',
  './assets/scenes/scene-examen-ecrit.webp',
  './assets/scenes/scene-examen-oral.webp',
  './assets/scenes/scene-paris.webp',
  './assets/scenes/scene-progression.webp',
  './assets/scenes/scene-voyage.webp'
];

/* Les 55 audios originaux : 47 documents + 8 questions sur images */
(function () {
  var i, n;
  for (i = 1; i <= 47; i++) {
    n = (i < 10 ? '0' : '') + i;
    CORE.push('./assets/audio/co-' + n + '.mp3');
  }
  for (i = 1; i <= 8; i++) {
    CORE.push('./assets/audio/img-0' + i + '.mp3');
  }
})();

function mimeFor(path) {
  if (/\.mp3$/.test(path)) return 'audio/mpeg';
  if (/\.png$/.test(path)) return 'image/png';
  if (/\.webp$/.test(path)) return 'image/webp';
  return 'application/octet-stream';
}

/* Réponse construite depuis les données embarquées, ou null si absente. */
function embeddedResponse(url) {
  if (typeof ASSET_DATA === 'undefined') return null;
  var path = url.pathname.replace(/^\//, '');
  var scopePath = new URL('./', self.location.href).pathname.replace(/^\//, '');
  if (scopePath && path.indexOf(scopePath) === 0) path = path.slice(scopePath.length);
  var b64 = ASSET_DATA[path];
  if (!b64) return null;
  var bin = atob(b64);
  var bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    status: 200,
    headers: { 'Content-Type': mimeFor(path), 'Content-Length': String(bytes.length), 'Accept-Ranges': 'bytes' }
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* Un fichier manquant ne doit pas faire échouer toute l'installation :
         on le remplace par sa copie embarquée quand elle existe. */
      return Promise.all(CORE.map(function (url) {
        return cache.add(url).catch(function () {
          var embedded = embeddedResponse(new URL(url, self.location.href));
          return embedded ? cache.put(url, embedded) : null;
        });
      }));
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* La page demande l'activation immédiate quand l'élève accepte la mise à jour. */
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function putInCache(request, response) {
  if (!response || !response.ok || response.type === 'opaque') return response;
  var copy = response.clone();
  caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
  return response;
}

/* Réponse partielle (206) à partir du fichier en cache : indispensable
   pour la lecture audio hors ligne sur certains navigateurs (Safari). */
function rangeResponse(request, cached) {
  var range = request.headers.get('range');
  if (!range) return cached;
  return cached.arrayBuffer().then(function (buffer) {
    var m = /bytes=(\d*)-(\d*)/.exec(range);
    if (!m) return new Response(buffer, { status: 200, headers: cached.headers });
    var start = m[1] === '' ? 0 : parseInt(m[1], 10);
    var end = m[2] === '' ? buffer.byteLength - 1 : Math.min(parseInt(m[2], 10), buffer.byteLength - 1);
    if (start > end || start >= buffer.byteLength) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': 'bytes */' + buffer.byteLength }
      });
    }
    var headers = new Headers(cached.headers);
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + buffer.byteLength);
    headers.set('Content-Length', String(end - start + 1));
    headers.set('Accept-Ranges', 'bytes');
    return new Response(buffer.slice(start, end + 1), { status: 206, headers: headers });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return; /* polices externes : réseau */

  /* Navigation : réseau d'abord (contenu à jour), cache hors ligne. */
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (response) {
        return putInCache('./index.html', response);
      }).catch(function () {
        return caches.match('./index.html', { ignoreSearch: true })
          .then(function (cached) { return cached || caches.match('./'); });
      })
    );
    return;
  }

  /* Fichiers de l'application (images, audios, manifeste, icônes) :
     cache d'abord, mise à jour en arrière-plan. */
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(request).then(function (response) {
        return putInCache(request, response);
      }).catch(function () { return null; });
      if (cached) {
        event.waitUntil(network.catch(function () {}));
        return rangeResponse(request, cached);
      }
      return network.then(function (response) {
        if (response && response.ok) return response;
        /* Fichier absent de l'hébergement (404) ou réseau coupé :
           servir la copie embarquée si elle existe. */
        var embedded = embeddedResponse(url);
        if (embedded) {
          putInCache(request, embedded.clone());
          return rangeResponse(request, embedded);
        }
        if (response) return response;
        return new Response('Hors ligne : ce fichier n\'est pas encore dans le cache.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      });
    })
  );
});
