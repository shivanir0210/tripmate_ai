// Dynamic place image resolver for TripMate AI
// Uses backend-verified image candidates first, then falls back to /api/places/image
// and free Wikimedia/Wikipedia APIs. Never returns unrelated stock photos or caches failures.

const resolvedCache = new Map();
const inFlightRequests = new Map();
const scopeClaims = new Map(); // scopeKey -> Map(url -> placeKey)

export function clearScopeImageClaims(scopeKey) {
  if (!scopeKey) return;
  scopeClaims.delete(scopeKey);
}

export function clearDestinationImageCache(destination = "") {
  const fullSlug = String(destination || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const primaryPart = String(destination || "").split(",")[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const slugs = [...new Set([fullSlug, primaryPart].filter(Boolean))];
  if (slugs.length === 0) return;
  for (const key of resolvedCache.keys()) {
    if (slugs.some((slug) => key.includes(`_${slug}_`))) {
      resolvedCache.delete(key);
    }
  }
  for (const key of scopeClaims.keys()) {
    if (slugs.some((slug) => key.toLowerCase().includes(slug))) {
      scopeClaims.delete(key);
    }
  }
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith("tm_img_urls_") && slugs.some((slug) => k.includes(`_${slug}_`))) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {}
}

export function evictFailedImageUrl(place, city = "", badUrl = "") {
  if (!place || !badUrl) return;
  const cacheKey = buildEntityImageCacheKey(place, (city || "").trim());
  const cached = resolvedCache.get(cacheKey);
  if (Array.isArray(cached)) {
    const remaining = cached.filter((u) => u !== badUrl);
    if (remaining.length > 0) {
      resolvedCache.set(cacheKey, remaining);
    } else {
      resolvedCache.delete(cacheKey);
    }
  }
  try {
    const storageKey = `tm_img_urls_${cacheKey}`;
    const stored = sessionStorage.getItem(storageKey);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        const remaining = parsed.filter((u) => u !== badUrl);
        if (remaining.length > 0) {
          sessionStorage.setItem(storageKey, JSON.stringify(remaining));
        } else {
          sessionStorage.removeItem(storageKey);
        }
      }
    }
  } catch {}
}

export function claimUniqueImageCandidate(scopeKey, placeKey, candidates = [], excludedUrls = new Set()) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  if (!scopeKey || !placeKey) {
    return candidates.find((u) => !excludedUrls.has(u)) || null;
  }
  let claims = scopeClaims.get(scopeKey);
  if (!claims) {
    claims = new Map();
    scopeClaims.set(scopeKey, claims);
  }
  // Free any previous claim held by this card that is now excluded
  for (const [claimedUrl, owner] of claims.entries()) {
    if (owner === placeKey && excludedUrls.has(claimedUrl)) {
      claims.delete(claimedUrl);
    }
  }
  for (const url of candidates) {
    if (!url || excludedUrls.has(url)) continue;
    const currentOwner = claims.get(url);
    if (!currentOwner || currentOwner === placeKey) {
      claims.set(url, placeKey);
      return url;
    }
  }
  return null;
}

const STOP_WORDS = new Set([
  "hotel", "hotels", "restaurant", "restaurants", "temple", "temples", "koil", "kovil",
  "resort", "resorts", "lodge", "lodging", "palace", "viewpoint", "gallery", "museum",
  "cottage", "cottages", "cafe", "inn", "suites", "park", "gardens", "garden",
  "road", "street", "bazaar", "nagar", "colony", "layout", "cross", "center", "centre",
  "main", "new", "old", "east", "west", "north", "south", "central", "hall", "point",
  "grand", "royal", "residency", "guest", "house", "hostel", "tower", "fort",
  "lake", "hill", "hills", "falls", "waterfall", "beach", "tank", "pond", "kulam",
  "holy", "shelter", "india", "tamil", "nadu", "city", "town", "village", "view",
  "the", "and", "for", "near", "in", "at", "with", "by", "of", "from", "to", "a", "an",
  "thirumigu", "tirumigu", "sri", "shri", "arulmigu",
]);

const NON_PHOTO_PATTERN = /\.(svg|pdf|djvu|ogg|ogv|webm|mp3|wav)(\?|$)|flag_of|coat_of_arms|locator_map|location_map|_map\.|blank_map|emblem|logo|icon|symbol|coin/i;

function isHttpUrl(val) {
  return typeof val === "string" && /^https?:\/\//i.test(val.trim());
}

function isPhotoUrl(val) {
  return isHttpUrl(val) && !NON_PHOTO_PATTERN.test(val);
}

export function getDistinctiveKeywords(placeName) {
  if (!placeName) return [];
  const clean = placeName
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/['’]s\b/gi, "")
    .replace(/[–—\-]/g, " ")
    .toLowerCase();

  const words = clean.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  const variants = [];
  for (const w of words) {
    variants.push(w);
    const reduced = w.replace(/aa/g, "a").replace(/ee/g, "e").replace(/oo/g, "o");
    if (reduced !== w) variants.push(reduced);
    if (w.includes("pillar")) variants.push("piller");
    if (w.startsWith("thiru") && w.length > 5) variants.push(w.replace(/^thiru/, "tiru"));
    if (w.startsWith("tiru") && w.length > 4) variants.push(`thiru${w.slice(4)}`);
  }
  return [...new Set(variants)];
}

export function buildEntityImageCacheKey(place, city = "") {
  const category = (place?.category || "place").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const name = (place?.name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const cleanCity = (city || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const coords = Number.isFinite(place?.latitude) && Number.isFinite(place?.longitude)
    ? `${Number(place.latitude).toFixed(4)}_${Number(place.longitude).toFixed(4)}`
    : "nocoords";
  const osmId = (place?.osmId || "").trim().toLowerCase();
  const siteTag = (place?.website || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return `v4_${category}_${name}_${cleanCity}_${coords}_${osmId}_${siteTag}`;
}

/**
 * Returns an ordered array of verified candidate image URLs for a place.
 * Returns [] if no authentic image exists.
 */
export async function getPlaceImageCandidates(place, city = "", options = {}) {
  if (!place || !place.name) return [];
  const { signal } = options;
  if (signal?.aborted) return [];

  // 1. Use pre-resolved backend-verified candidates immediately when imageSource is set
  const preResolved = [];
  if (place.imageSource) {
    if (isPhotoUrl(place.image)) preResolved.push(place.image.trim());
    if (Array.isArray(place.imageCandidates)) {
      for (const url of place.imageCandidates) {
        if (isPhotoUrl(url) && !preResolved.includes(url.trim())) {
          preResolved.push(url.trim());
        }
      }
    }
  }
  if (preResolved.length > 0) {
    return preResolved;
  }

  const cleanCity = (city || "").trim();
  const cacheKey = buildEntityImageCacheKey(place, cleanCity);

  if (resolvedCache.has(cacheKey)) {
    return resolvedCache.get(cacheKey);
  }

  try {
    const stored = sessionStorage.getItem(`tm_img_urls_${cacheKey}`);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        resolvedCache.set(cacheKey, parsed);
        return parsed;
      }
    }
  } catch {}

  let task = inFlightRequests.get(cacheKey);
  if (!task) {
    task = resolveFromBackend(place, cleanCity, signal)
      .then((urls) => {
        if (urls.length > 0) {
          resolvedCache.set(cacheKey, urls);
          try {
            sessionStorage.setItem(`tm_img_urls_${cacheKey}`, JSON.stringify(urls));
          } catch {}
        }
        return urls;
      })
      .finally(() => {
        inFlightRequests.delete(cacheKey);
      });
    inFlightRequests.set(cacheKey, task);
  }

  if (!signal) return task;
  return new Promise((resolve) => {
    const onAbort = () => resolve([]);
    signal.addEventListener("abort", onAbort, { once: true });
    task.then(
      (res) => {
        signal.removeEventListener("abort", onAbort);
        resolve(signal.aborted ? [] : res);
      },
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve([]);
      },
    );
  });
}

export async function getPlaceImage(place, city = "") {
  const candidates = await getPlaceImageCandidates(place, city);
  return candidates[0] || null;
}

const MAX_CONCURRENT_LOOKUPS = 4;
let activeLookups = 0;
const lookupQueue = [];

function withLookupSlot(fn, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      resolve([]);
      return;
    }
    const run = () => {
      if (signal?.aborted) {
        resolve([]);
        const next = lookupQueue.shift();
        if (next) next();
        return;
      }
      activeLookups += 1;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          activeLookups -= 1;
          const next = lookupQueue.shift();
          if (next) next();
        });
    };
    if (activeLookups < MAX_CONCURRENT_LOOKUPS) {
      run();
    } else {
      lookupQueue.push(run);
    }
  });
}

async function resolveFromBackend(place, city, signal) {
  return withLookupSlot(async () => {
    if (signal?.aborted) return [];
    const params = new URLSearchParams({ name: place.name });
    if (city) params.set("city", city);
    if (Number.isFinite(place.latitude)) params.set("latitude", String(place.latitude));
    if (Number.isFinite(place.longitude)) params.set("longitude", String(place.longitude));
    if (place.image) params.set("image", place.image);
    if (place.wikidata) params.set("wikidata", place.wikidata);
    if (place.wikipedia) params.set("wikipedia", place.wikipedia);
    if (place.osmId) params.set("osmId", place.osmId);
    if (place.category) params.set("category", place.category);
    if (place.website) params.set("website", place.website);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) return [];
      const timeoutController = new AbortController();
      const onOuterAbort = () => timeoutController.abort();
      signal?.addEventListener("abort", onOuterAbort, { once: true });
      const timer = setTimeout(() => timeoutController.abort(), 15000);
      try {
        const res = await fetch(`/api/places/image?${params.toString()}`, {
          cache: "no-store",
          signal: timeoutController.signal,
        });
        if (res.ok) {
          const data = await res.json();
          const list = [];
          if (isPhotoUrl(data?.primaryUrl)) list.push(data.primaryUrl);
          if (Array.isArray(data?.candidates)) {
            for (const u of data.candidates) {
              if (isPhotoUrl(u) && !list.includes(u)) list.push(u);
            }
          }
          return list;
        }
        if (res.status < 500) break;
      } catch (err) {
        if (signal?.aborted) break;
        if (attempt === 0 && err?.name !== "AbortError") {
          continue;
        }
        break;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onOuterAbort);
      }
    }
    return [];
  }, signal);
}
