import type { FlightPayload, FlightPosition, ProcessedFlight, SortOption } from './types';

// Curated high-contrast palette tuned to stand out cleanly on OpenStreetMap tiles.
export const TRACK_COLORS = [
  '#2563eb', // blue
  '#dc2626', // red
  '#059669', // emerald
  '#d97706', // amber
  '#7c3aed', // violet
  '#0891b2', // cyan
  '#db2777', // pink
  '#4f46e5', // indigo
  '#ea580c', // orange
  '#0d9488', // teal
  '#9333ea', // purple
  '#65a30d', // lime
];

function isValidCoordinate(pos: FlightPosition): boolean {
  return (
    typeof pos.Latitude === 'number' &&
    typeof pos.Longitude === 'number' &&
    Number.isFinite(pos.Latitude) &&
    Number.isFinite(pos.Longitude) &&
    pos.Latitude >= -90 &&
    pos.Latitude <= 90 &&
    pos.Longitude >= -180 &&
    pos.Longitude <= 180
  );
}

function parseMs(timestamp: string | null | undefined): number {
  if (!timestamp) return Number.NaN;
  return Date.parse(timestamp);
}

export function processFlights(rawFlights: FlightPayload[]): ProcessedFlight[] {
  const sortedRaw = [...rawFlights].sort((a, b) => {
    const aMs = parseMs(a.FirstSeenTimestamp);
    const bMs = parseMs(b.FirstSeenTimestamp);
    if (Number.isNaN(aMs) && Number.isNaN(bMs)) return 0;
    if (Number.isNaN(aMs)) return 1;
    if (Number.isNaN(bMs)) return -1;
    return aMs - bMs;
  });

  return sortedRaw.map((flight, index) => {
    const validPositions = (Array.isArray(flight.Positions) ? flight.Positions : [])
      .filter(isValidCoordinate)
      .sort((a, b) => parseMs(a.Timestamp) - parseMs(b.Timestamp));

    let minAltitude: number | null = null;
    let maxAltitude: number | null = null;

    for (const pos of validPositions) {
      if (typeof pos.Altitude === 'number' && Number.isFinite(pos.Altitude)) {
        minAltitude = minAltitude === null ? pos.Altitude : Math.min(minAltitude, pos.Altitude);
        maxAltitude = maxAltitude === null ? pos.Altitude : Math.max(maxAltitude, pos.Altitude);
      }
    }

    const firstPos = validPositions[0] ?? null;
    const latestPos = validPositions[validPositions.length - 1] ?? null;
    const startMs = parseMs(firstPos?.Timestamp ?? flight.FirstSeenTimestamp);
    const endMs = parseMs(latestPos?.Timestamp);
    const durationSeconds =
      !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs
        ? Math.round((endMs - startMs) / 1000)
        : null;

    const flightNumber = (flight.FlightNumber ?? '').trim();
    const modeSCode = (flight.ModeSCode ?? '').trim();
    const icaoType = typeof flight.IcaoType === 'string' ? flight.IcaoType.trim() : '';
    const displayName = flightNumber || modeSCode.toUpperCase() || `Flight ${index + 1}`;
    const id = `${modeSCode || 'nomodes'}-${flightNumber || 'noflight'}-${flight.FirstSeenTimestamp || index}`;

    return {
      id,
      color: TRACK_COLORS[index % TRACK_COLORS.length],
      displayName,
      modeSCode,
      icaoType,
      location: flight.Location ?? '',
      flightNumber,
      positions: validPositions,
      firstSeenTimestamp: flight.FirstSeenTimestamp ?? firstPos?.Timestamp ?? '',
      lastSeenTimestamp: latestPos?.Timestamp ?? null,
      uploadedTime: flight.UploadedTime ?? '',
      minAltitude,
      maxAltitude,
      latestPosition: latestPos,
      durationSeconds,
    };
  });
}

export function sortFlights(flights: ProcessedFlight[], sortBy: SortOption): ProcessedFlight[] {
  const copy = [...flights];
  copy.sort((a, b) => {
    switch (sortBy) {
      case 'firstSeenAsc':
        return (parseMs(a.firstSeenTimestamp) || 0) - (parseMs(b.firstSeenTimestamp) || 0);
      case 'flightNumber':
        return a.displayName.localeCompare(b.displayName);
      case 'maxAltitude':
        return (b.maxAltitude ?? -Infinity) - (a.maxAltitude ?? -Infinity);
      case 'firstSeenDesc':
      default:
        return (parseMs(b.firstSeenTimestamp) || 0) - (parseMs(a.firstSeenTimestamp) || 0);
    }
  });
  return copy;
}

export function formatTimeInZone(isoString: string | null | undefined, timeZone?: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timeZone || undefined,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  }
}

export function formatDateTimeInZone(isoString: string | null | undefined, timeZone?: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timeZone || undefined,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function getCurrentHourInZone(timeZone?: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || undefined,
      hour: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const hourPart = parts.find((p) => p.type === 'hour')?.value;
    const parsed = hourPart ? Number.parseInt(hourPart, 10) : Number.NaN;
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 23) {
      return parsed;
    }
  } catch {
    // Fall back to local hour if timezone is invalid.
  }
  return new Date().getHours();
}

export function formatHourLabel(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const h24 = `${String(h).padStart(2, '0')}:00`;
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h24} (${h12} ${suffix})`;
}

export function formatDateForDaysAgo(daysAgo: number, timeZone?: string): string {
  const target = new Date(Date.now() - daysAgo * 86_400_000);
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timeZone || undefined,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(target);
  } catch {
    return target.toDateString();
  }
}

export function formatAltitude(altitude: number | null | undefined): string {
  if (altitude === null || altitude === undefined || !Number.isFinite(altitude)) return '—';
  return `${Math.round(altitude).toLocaleString()} ft`;
}

export function formatHeading(heading: number | null | undefined): string {
  if (heading === null || heading === undefined || !Number.isFinite(heading)) return '—';
  const normalized = ((heading % 360) + 360) % 360;
  return `${normalized.toFixed(1)}° ${headingToCardinal(normalized)}`;
}

export function headingToCardinal(heading: number): string {
  const normalized = ((heading % 360) + 360) % 360;
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const index = Math.round(normalized / 45) % 8;
  return directions[index];
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours}h ${remMins}m`;
}

export function formatCoord(value: number): string {
  return value.toFixed(5);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
