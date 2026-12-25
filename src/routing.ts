export type ParsedRoute =
  | { kind: 'home' }
  | { kind: 'flights'; locationId: string; daysAgo: number }
  | { kind: 'invalid'; message: string; rawPath: string };

const DIGITS_ONLY = /^\d+$/;

export function parseRoute(pathname: string): ParsedRoute {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/') {
    return { kind: 'home' };
  }

  const parts = normalized.split('/').filter(Boolean);
  if (parts[0].toLowerCase() !== 'flights') {
    return {
      kind: 'invalid',
      rawPath: pathname,
      message: 'Expected URL format: /Flights/[location id] or /Flights/[location id]/[days ago].',
    };
  }

  if (parts.length < 2) {
    return {
      kind: 'invalid',
      rawPath: pathname,
      message: 'Missing location ID. Use /Flights/[location id] or /Flights/[location id]/[days ago].',
    };
  }

  if (parts.length > 3) {
    return {
      kind: 'invalid',
      rawPath: pathname,
      message: 'Too many path segments. Expected /Flights/[location id]/[days ago].',
    };
  }

  const locationId = parts[1];
  if (!DIGITS_ONLY.test(locationId)) {
    return {
      kind: 'invalid',
      rawPath: pathname,
      message: `Location ID "${locationId}" must be a numeric value.`,
    };
  }

  if (parts.length === 2) {
    return { kind: 'flights', locationId, daysAgo: 0 };
  }

  const daysAgoRaw = parts[2];
  if (!DIGITS_ONLY.test(daysAgoRaw)) {
    return {
      kind: 'invalid',
      rawPath: pathname,
      message: `Days ago "${daysAgoRaw}" must be a non-negative integer.`,
    };
  }

  const daysAgo = Number.parseInt(daysAgoRaw, 10);
  if (!Number.isSafeInteger(daysAgo) || daysAgo < 0) {
    return {
      kind: 'invalid',
      rawPath: pathname,
      message: `Days ago "${daysAgoRaw}" is out of range.`,
    };
  }

  return { kind: 'flights', locationId, daysAgo };
}

export function buildFlightsPath(locationId: string, daysAgo: number): string {
  return `/Flights/${locationId}/${Math.max(0, Math.floor(daysAgo))}`;
}
