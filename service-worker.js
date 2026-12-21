/**
 * service-worker.js — mode hors ligne du khôlloscope (pages élèves et professeurs).
 *
 * - Fichiers du site (pages, scripts, styles, icônes) : réseau d'abord, avec copie de secours.
 *   Réseau lent (> 4 s) ou absent : on sert la dernière copie. Les mises à jour du site passent donc
 *   toujours dès qu'il y a du réseau ; la copie sert uniquement quand il n'y en a pas.
 * - Polices Google : copie d'abord (elles ne changent pas).
 * - Google Sheets / Apps Script : jamais interceptés (les données sont mémorisées par l'application elle-même,
 *   voir chargerOnglet dans khollescope-commun.js).
 */
const CACHE = 'khollescope-site-v1';
const DELAI_RESEAU_MS = 4000;

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const noms = await caches.keys();
    // Ne supprime que les anciennes copies de ce service worker.
    await Promise.all(noms.filter(n => n.indexOf('khollescope-site-') === 0 && n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Données du classeur et service d'enregistrement : directement sur le réseau.
  if (url.hostname === 'docs.google.com' || url.hostname === 'script.google.com' ||
      url.hostname.endsWith('.googleusercontent.com') || url.hostname.endsWith('.google.com')) return;

  if (url.origin === self.location.origin) {
    event.respondWith(reseauPuisCopie(req));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(copiePuisReseau(req));
  }
});

async function memoriser(cache, req, rep) {
  // Une seule copie par fichier : on retire celles d'une autre version (?v=…).
  const url = new URL(req.url);
  const cles = await cache.keys();
  await Promise.all(cles.filter((k) => {
    const u = new URL(k.url);
    return u.pathname === url.pathname && u.search !== url.search;
  }).map(k => cache.delete(k)));
  await cache.put(req, rep);
}

async function reseauPuisCopie(req) {
  const cache = await caches.open(CACHE);
  const reseau = fetch(req).then((rep) => {
    if (rep && rep.ok) memoriser(cache, req, rep.clone()).catch(() => {});
    return rep;
  });
  reseau.catch(() => {}); // évite une erreur « non gérée » si on a déjà servi la copie
  const delai = new Promise((resolve) => setTimeout(() => resolve(null), DELAI_RESEAU_MS));
  try {
    const rep = await Promise.race([reseau, delai]);
    if (rep) return rep;
  } catch (e) { /* réseau absent : on passe à la copie */ }
  const copie = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }));
  if (copie) return copie;
  return reseau; // aucune copie : on attend le réseau (ou l'erreur habituelle du navigateur)
}

async function copiePuisReseau(req) {
  const cache = await caches.open(CACHE);
  const copie = await cache.match(req);
  if (copie) return copie;
  const rep = await fetch(req);
  if (rep && (rep.ok || rep.type === 'opaque')) cache.put(req, rep.clone()).catch(() => {});
  return rep;
}
