import type { DeviceLocation, FlightPayload } from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    signal,
  });

  if (!response.ok) {
    let detail = '';
    try {
      const text = await response.text();
      if (text) {
        detail = `: ${text.slice(0, 200)}`;
      }
    } catch {
      // ignore body read failures
    }
    throw new Error(`HTTP ${response.status} ${response.statusText}${detail}`);
  }

  const text = await response.text();
  if (!text.trim()) {
    return null as T;
  }

  return JSON.parse(text) as T;
}

export async function fetchLocation(
  locationId: string,
  signal?: AbortSignal,
): Promise<DeviceLocation | null> {
  const url = `${API_BASE}/api/locations/${encodeURIComponent(locationId)}`;
  const data = await fetchJson<DeviceLocation | null>(url, signal);

  if (
    !data ||
    typeof data.Latitude !== 'number' ||
    typeof data.Longitude !== 'number' ||
    Number.isNaN(data.Latitude) ||
    Number.isNaN(data.Longitude)
  ) {
    return null;
  }

  return data;
}

export async function fetchFlights(
  locationId: string,
  daysAgo: number,
  hour?: number | null,
  signal?: AbortSignal,
): Promise<FlightPayload[]> {
  const base = `${API_BASE}/api/Flights/${encodeURIComponent(locationId)}/${encodeURIComponent(String(daysAgo))}`;
  const url =
    hour !== undefined && hour !== null
      ? `${base}/${encodeURIComponent(String(hour))}`
      : base;
  const data = await fetchJson<FlightPayload[] | null>(url, signal);
  return Array.isArray(data) ? data : [];
}
