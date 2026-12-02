// Find businesses to call: Google Places Text Search (New) with your own key, or a fake list in mock mode.
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import type { Candidate } from './tasks';
import { isE164, toE164 } from './format';

export interface Here { lat: number; lng: number; label?: string }

/** Resolve to `fallback` if `p` takes longer than `ms` — nothing in the app may hang forever. */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
}

/** fetch with a hard time limit. */
async function fetchT(url: string, init: RequestInit, ms: number): Promise<Response | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); } catch { return null; } finally { clearTimeout(t); }
}

/** Current location (asks permission once). Falls back to null; callers then use the profile's home area. */
export async function getHere(): Promise<Here | null> {
  try {
    if (Platform.OS === 'web') return null;
    const perm = await withTimeout(Location.requestForegroundPermissionsAsync(), 15000, null);
    if (!perm?.granted) return null;
    const pos = (await withTimeout(Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000 }), 3000, null)) ??
      (await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 8000, null));
    if (!pos) return null;
    const here: Here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const g = (await withTimeout(Location.reverseGeocodeAsync({ latitude: here.lat, longitude: here.lng }), 4000, []))[0];
    here.label = [g?.district || g?.subregion, g?.city].filter(Boolean).join(', ') || undefined;
    return here;
  } catch {
    return null;
  }
}

let hereCache: { at: number; p: Promise<Here | null> } | null = null;
/** Location, fetched once and reused for 10 minutes; start it early (app open, mic tap) so nothing waits on GPS. */
export function prefetchHere(): Promise<Here | null> {
  if (Platform.OS === 'web') return Promise.resolve(null);
  if (!hereCache || Date.now() - hereCache.at > 10 * 60_000) {
    const entry = { at: Date.now(), p: getHere() };
    hereCache = entry;
    void entry.p.then((v) => { if (!v && hereCache === entry) hereCache = null; });
  }
  return hereCache.p;
}

function km(a: Here, b: { latitude: number; longitude: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.latitude - a.lat) * rad, dLng = (b.longitude - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Rank: open now, rating weighted by review count, then distance. */
export function rank(list: Candidate[]): Candidate[] {
  const score = (c: Candidate) =>
    (c.openNow === false ? -5 : c.openNow ? 1 : 0) +
    (c.rating ?? 3.5) * Math.min(1, Math.log10((c.ratingCount ?? 1) + 1) / 2) -
    (c.distanceKm ?? 3) * 0.15;
  return list.slice().sort((a, b) => score(b) - score(a));
}

/**
 * Google Places API (New) Text Search. Phone numbers put the request in the Enterprise tier
 * (~1,000 free requests/month, then ~$35 per 1,000 — check Google's pricing page).
 */
const PRICE: Record<string, string> = { PRICE_LEVEL_INEXPENSIVE: '₹', PRICE_LEVEL_MODERATE: '₹₹', PRICE_LEVEL_EXPENSIVE: '₹₹₹', PRICE_LEVEL_VERY_EXPENSIVE: '₹₹₹₹' };

/** keepNoPhone (demo mode): also return places without a listed number; the caller fills one in. */
export async function searchPlaces(query: string, key: string, here: Here | null, area?: string, keepNoPhone = false): Promise<Candidate[]> {
  const textQuery = here ? query : `${query} near ${area || 'me'}`;
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': [
        'places.id', 'places.displayName', 'places.internationalPhoneNumber', 'places.nationalPhoneNumber',
        'places.rating', 'places.userRatingCount', 'places.formattedAddress', 'places.location',
        'places.currentOpeningHours.openNow', 'places.businessStatus', 'places.websiteUri', 'places.googleMapsUri',
        'places.priceLevel', 'places.regularOpeningHours.weekdayDescriptions', 'places.primaryTypeDisplayName',
      ].join(','),
    },
    body: JSON.stringify({
      textQuery,
      maxResultCount: 12,
      // 15 km: small towns often have the nearest clinic or restaurant a few km away.
      ...(here ? { locationBias: { circle: { center: { latitude: here.lat, longitude: here.lng }, radius: 15000 } } } : {}),
    }),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google Places: ${body?.error?.message ?? 'HTTP ' + res.status}`);
  const out: Candidate[] = [];
  for (const p of body?.places ?? []) {
    if (p?.businessStatus && p.businessStatus !== 'OPERATIONAL') continue;
    const phone = toE164(String(p?.internationalPhoneNumber ?? p?.nationalPhoneNumber ?? ''));
    if (!isE164(phone) && !keepNoPhone) continue; // can't call without a number
    // Google lists hours Monday-first; JS getDay() is Sunday=0.
    const week: string[] | undefined = p?.regularOpeningHours?.weekdayDescriptions;
    const hoursToday = week?.length === 7 ? week[(new Date().getDay() + 6) % 7] : undefined;
    out.push({
      id: p.id ?? phone,
      name: p?.displayName?.text ?? 'Business',
      phone: isE164(phone) ? phone : '',
      website: p?.websiteUri,
      mapsUrl: p?.googleMapsUri,
      hoursToday,
      priceLevel: PRICE[p?.priceLevel as string],
      kind: p?.primaryTypeDisplayName?.text,
      source: 'places',
      address: p?.formattedAddress,
      rating: p?.rating,
      ratingCount: p?.userRatingCount,
      openNow: p?.currentOpeningHours?.openNow,
      distanceKm: here && p?.location ? Math.round(km(here, p.location) * 10) / 10 : undefined,
      state: 'queued',
    });
  }
  return rank(out);
}

// ---------- keyless: OpenStreetMap (Overpass) ----------

// Business type -> OSM tags. Anything else falls back to a name search.
const OSM_TAGS: [RegExp, string[]][] = [
  [/car ?wash|car spa|car clean|car care/i, ['amenity=car_wash']],
  [/dentist|dental|teeth/i, ['amenity=dentist', 'healthcare=dentist']],
  [/doctor|clinic|physician|hospital/i, ['amenity=clinic', 'amenity=doctors', 'amenity=hospital']],
  [/restaurant|table|dinner|lunch|cafe|food/i, ['amenity=restaurant', 'amenity=cafe']],
  [/salon|hair|barber|beauty|spa|parlou?r/i, ['shop=hairdresser', 'shop=beauty']],
  [/plumber/i, ['craft=plumber']],
  [/electrician/i, ['craft=electrician']],
  [/mechanic|garage|car service|car repair|service cent/i, ['shop=car_repair']],
  [/pharmacy|chemist|medical store|medicine/i, ['amenity=pharmacy']],
  [/hotel|stay|room/i, ['tourism=hotel', 'tourism=guest_house']],
  [/gym|fitness/i, ['leisure=fitness_centre']],
  [/vet|pet/i, ['amenity=veterinary', 'shop=pet']],
  [/bakery|cake/i, ['shop=bakery']],
  [/laundry|dry ?clean/i, ['shop=laundry', 'shop=dry_cleaning']],
];

// Public OpenStreetMap servers; all are asked at once and the first good answer wins.
const OVERPASS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

/** Places found on the map but without a phone number (so Callwala can name them and ask you). */
export let lastNoPhone: string[] = [];

async function overpass(query: string): Promise<any | null> {
  const body = 'data=' + encodeURIComponent(query);
  return new Promise((resolve) => {
    let left = OVERPASS.length;
    const done = (v: any) => { if (v) resolve(v); else if (--left === 0) resolve(null); };
    for (const url of OVERPASS) {
      void fetchT(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }, 15000)
        .then(async (r) => (r && r.ok ? r.json().catch(() => null) : null))
        .then((j) => done(j && Array.isArray(j.elements) ? j : null));
    }
  });
}

function osmQuery(query: string, here: Here, radius: number) {
  const tags = OSM_TAGS.find(([re]) => re.test(query))?.[1] ?? [];
  const around = `(around:${radius},${here.lat},${here.lng})`;
  const safe = query.replace(/[^\p{L}\p{N} ]/gu, '').trim();
  const parts = [
    ...tags.map((t) => { const [k, v] = t.split('='); return `nwr["${k}"="${v}"]${around};`; }),
    safe ? `nwr["name"~"${safe}",i]${around};` : '',
  ].join('');
  return `[out:json][timeout:12];(${parts});out tags center 80;`;
}

/** Free, no key: businesses with a phone number on OpenStreetMap near you. Coverage varies by city. */
export async function searchOSM(query: string, here: Here): Promise<Candidate[]> {
  lastNoPhone = [];
  for (const radius of [5000, 15000, 40000]) { // towns and villages: look further out
    const body = await overpass(osmQuery(query, here, radius));
    if (!body) return []; // no map server answered in time
    const out: Candidate[] = [];
    const seen = new Set<string>();
    for (const el of body?.elements ?? []) {
      const t = el?.tags ?? {};
      const raw = String(t.phone ?? t['contact:phone'] ?? t['contact:mobile'] ?? t.mobile ?? '').split(/[;,/]/)[0];
      const phone = toE164(raw);
      if (t.name && !isE164(phone) && lastNoPhone.length < 5 && !lastNoPhone.includes(String(t.name))) lastNoPhone.push(String(t.name));
      if (!t.name || !isE164(phone) || seen.has(phone)) continue;
      seen.add(phone);
      const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
      out.push({
        id: `osm-${el.type}-${el.id}`,
        name: String(t.name),
        phone,
        source: 'places',
        address: [t['addr:street'], t['addr:suburb'] ?? t['addr:city']].filter(Boolean).join(', ') || undefined,
        distanceKm: lat != null ? Math.round(km(here, { latitude: lat, longitude: lon }) * 10) / 10 : undefined,
        state: 'queued',
      });
    }
    if (out.length) return out.sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  }
  return [];
}

/** Turn a place name ("Koramangala, Bengaluru") into coordinates, free (OpenStreetMap Nominatim). */
export async function geocode(place: string): Promise<Here | null> {
  try {
    const res = await fetchT(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(place)}`, {
      headers: { 'User-Agent': 'Callwala/1.7 (open-source app)' },
    }, 8000);
    if (!res || !res.ok) return null;
    const [hit] = await res.json();
    return hit ? { lat: Number(hit.lat), lng: Number(hit.lon), label: place } : null;
  } catch {
    return null;
  }
}

/** Mock mode: plausible fake businesses. Their numbers are never dialed (mock calls are fake). */
export function mockPlaces(query: string): Candidate[] {
  const base = query.replace(/\b\w/g, (c) => c.toUpperCase());
  const names = [`Shine ${base}`, `${base} Express`, `Sparkle ${base} Studio`, `City ${base} Hub`];
  return names.map((name, i) => ({
    id: `mock-place-${i}`,
    name,
    phone: `+9190000000${10 + i}`,
    source: 'places' as const,
    address: ['Koramangala', 'HSR Layout', 'Indiranagar', 'BTM Layout'][i],
    rating: [4.6, 4.4, 4.7, 4.1][i],
    ratingCount: [812, 230, 95, 1400][i],
    distanceKm: [1.2, 2.4, 3.1, 3.8][i],
    openNow: true,
    state: 'queued' as const,
  }));
}
