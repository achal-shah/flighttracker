import icaoHexRanges from './data/icaoHexRanges.json';

export interface RegistrationCountry {
  country: string;
  code: string;
}

interface ParsedHexRange extends RegistrationCountry {
  start: number;
  end: number;
}

const PARSED_HEX_RANGES: ParsedHexRange[] = icaoHexRanges.map((entry) => ({
  start: Number.parseInt(entry.start, 16),
  end: Number.parseInt(entry.end, 16),
  country: entry.country,
  code: entry.code,
}));

const FLAG_CACHE_NAME = 'flighttracker-flags-v1';

const resolvedFlagCache = new Map<string, string | null>();
const inflightFlagRequests = new Map<string, Promise<string | null>>();

export function lookupCountryByModeSCode(modeSCode: string): RegistrationCountry | null {
  const normalized = modeSCode.trim().toUpperCase();
  if (!/^[0-9A-F]{1,6}$/.test(normalized)) return null;

  const value = Number.parseInt(normalized, 16);
  for (const range of PARSED_HEX_RANGES) {
    if (value < range.start) break;
    if (value <= range.end) {
      return { country: range.country, code: range.code };
    }
  }

  return null;
}

export function getFlagUrl(code: string): string {
  return `https://flagcdn.com/w40/${encodeURIComponent(code.toLowerCase())}.png`;
}

export function getCachedFlagSrc(code: string): string | null | undefined {
  return resolvedFlagCache.get(code.toLowerCase());
}

export function markFlagLoadFailed(code: string): void {
  resolvedFlagCache.set(code.toLowerCase(), null);
}

export function loadFlagSrc(code: string): Promise<string | null> {
  const key = code.toLowerCase();
  if (resolvedFlagCache.has(key)) {
    return Promise.resolve(resolvedFlagCache.get(key) ?? null);
  }

  const existing = inflightFlagRequests.get(key);
  if (existing) {
    return existing;
  }

  const url = getFlagUrl(key);
  const promise = (async (): Promise<string | null> => {
    try {
      const cache =
        typeof window !== 'undefined' && 'caches' in window
          ? await window.caches.open(FLAG_CACHE_NAME)
          : null;

      let response = cache ? await cache.match(url) : undefined;
      if (!response) {
        response = await fetch(url, { mode: 'cors' });
        if (!response.ok) {
          resolvedFlagCache.set(key, null);
          return null;
        }
        if (cache) {
          await cache.put(url, response.clone());
        }
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      resolvedFlagCache.set(key, objectUrl);
      return objectUrl;
    } catch {
      // Fall back to direct URL if Cache API or CORS fetch is unavailable.
      resolvedFlagCache.set(key, url);
      return url;
    } finally {
      inflightFlagRequests.delete(key);
    }
  })();

  inflightFlagRequests.set(key, promise);
  return promise;
}
