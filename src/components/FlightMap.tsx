import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { DeviceLocation, FlightPosition, ProcessedFlight } from '../types';
import {
  escapeHtml,
  formatAltitude,
  formatCoord,
  formatDateTimeInZone,
  formatHeading,
} from '../utils';

interface FlightMapProps {
  location: DeviceLocation | null;
  flights: ProcessedFlight[];
  selectedFlightId: string | null;
  selectedPositionIndex: number | null;
  showWaypoints: boolean;
  showLabels: boolean;
  centerTrigger: number;
  fitAllTrigger: number;
  onSelectFlight: (flightId: string | null) => void;
  onSelectPosition: (flightId: string, positionIndex: number) => void;
}

const FALLBACK_CENTER: [number, number] = [39.8283, -98.5795];
const FALLBACK_ZOOM = 4;
const LOCATION_ZOOM = 10;
const DESCENT_THRESHOLD_FT = 100;

function isDescendingFlight(flight: ProcessedFlight): boolean {
  if (flight.positions.length < 2) return false;
  const startAlt = flight.positions[0].Altitude;
  const endAlt = flight.positions[flight.positions.length - 1].Altitude;
  if (!Number.isFinite(startAlt) || !Number.isFinite(endAlt)) return false;
  return startAlt - endAlt > DESCENT_THRESHOLD_FT;
}

function createAircraftIcon(color: string, heading: number, isSelected: boolean): L.DivIcon {
  const size = isSelected ? 30 : 24;
  const stroke = isSelected ? '#0f172a' : '#ffffff';
  const strokeWidth = isSelected ? 1.8 : 1.4;
  const rotation = Number.isFinite(heading) ? heading : 0;

  return L.divIcon({
    className: 'ft-aircraft-icon',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
    html: `
      <div class="ft-aircraft-marker ${isSelected ? 'is-selected' : ''}" style="width:${size}px;height:${size}px;transform:rotate(${rotation}deg);">
        <svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">
          <path
            d="M12 2L14.2 8.8L21 13.5V15.5L14.2 13.3L13.7 18.5L16.3 20.5V22L12 20.7L7.7 22V20.5L10.3 18.5L9.8 13.3L3 15.5V13.5L9.8 8.8L12 2Z"
            fill="${color}"
            stroke="${stroke}"
            stroke-width="${strokeWidth}"
            stroke-linejoin="round"
          />
        </svg>
      </div>
    `,
  });
}

function createLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'ft-location-icon',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
    html: `
      <div class="ft-location-marker">
        <span class="ft-location-pulse"></span>
        <span class="ft-location-core"></span>
      </div>
    `,
  });
}

function buildPositionPopupHtml(
  flight: ProcessedFlight,
  pos: FlightPosition,
  index: number,
  timeZone?: string,
): string {
  const label = escapeHtml(flight.displayName);
  const modeS = flight.modeSCode ? escapeHtml(flight.modeSCode.toUpperCase()) : '—';
  const timeLocal = escapeHtml(formatDateTimeInZone(pos.Timestamp, timeZone));
  const alt = escapeHtml(formatAltitude(pos.Altitude));
  const hdg = escapeHtml(formatHeading(pos.Heading));
  const coords = `${formatCoord(pos.Latitude)}, ${formatCoord(pos.Longitude)}`;

  return `
    <div class="ft-popup">
      <div class="ft-popup-header">
        <span class="ft-popup-swatch" style="background:${flight.color}"></span>
        <strong>${label}</strong>
        <span class="ft-popup-tag">${modeS}</span>
      </div>
      <div class="ft-popup-subtitle">Point ${index + 1} of ${flight.positions.length}</div>
      <dl class="ft-popup-grid">
        <dt>Time</dt><dd>${timeLocal}</dd>
        <dt>Altitude</dt><dd>${alt}</dd>
        <dt>Heading</dt><dd>${hdg}</dd>
        <dt>Position</dt><dd class="ft-mono">${coords}</dd>
      </dl>
    </div>
  `;
}

export function FlightMap({
  location,
  flights,
  selectedFlightId,
  selectedPositionIndex,
  showWaypoints,
  showLabels,
  centerTrigger,
  fitAllTrigger,
  onSelectFlight,
  onSelectPosition,
}: FlightMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const locationLayerRef = useRef<L.LayerGroup | null>(null);
  const tracksLayerRef = useRef<L.LayerGroup | null>(null);
  const highlightLayerRef = useRef<L.LayerGroup | null>(null);
  const lastCenteredLocationKeyRef = useRef<string | null>(null);
  const lastFittedFlightIdRef = useRef<string | null>(null);

  const onSelectFlightRef = useRef(onSelectFlight);
  onSelectFlightRef.current = onSelectFlight;

  const onSelectPositionRef = useRef(onSelectPosition);
  onSelectPositionRef.current = onSelectPosition;

  // Initialize Leaflet map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: FALLBACK_CENTER,
      zoom: FALLBACK_ZOOM,
      zoomControl: false,
      zoomSnap: 0.25,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomright', imperial: true, metric: true }).addTo(map);

    locationLayerRef.current = L.layerGroup().addTo(map);
    tracksLayerRef.current = L.layerGroup().addTo(map);
    highlightLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', () => {
      onSelectFlightRef.current(null);
    });

    mapRef.current = map;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize({ animate: false, pan: true });
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      locationLayerRef.current = null;
      tracksLayerRef.current = null;
      highlightLayerRef.current = null;
      lastCenteredLocationKeyRef.current = null;
    };
  }, []);

  // Update location marker and auto-center when location changes
  useEffect(() => {
    const map = mapRef.current;
    const layer = locationLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (!location) return;

    const marker = L.marker([location.Latitude, location.Longitude], {
      icon: createLocationIcon(),
      zIndexOffset: 200,
    });

    const popupHtml = `
      <div class="ft-popup">
        <div class="ft-popup-header">
          <span class="ft-popup-swatch" style="background:#0f172a"></span>
          <strong>Location ${escapeHtml(location.LocationId)}</strong>
        </div>
        <dl class="ft-popup-grid">
          <dt>Coordinates</dt><dd class="ft-mono">${formatCoord(location.Latitude)}, ${formatCoord(location.Longitude)}</dd>
          <dt>IANA TZ</dt><dd>${escapeHtml(location.IanaTimeZone || '—')}</dd>
          <dt>Windows TZ</dt><dd>${escapeHtml(location.WindowsTimeZone || '—')}</dd>
        </dl>
      </div>
    `;
    marker.bindPopup(popupHtml);
    marker.addTo(layer);

    const locKey = `${location.LocationId}:${location.Latitude}:${location.Longitude}`;
    if (lastCenteredLocationKeyRef.current !== locKey) {
      map.setView([location.Latitude, location.Longitude], LOCATION_ZOOM, { animate: false });
      lastCenteredLocationKeyRef.current = locKey;
    }
  }, [location]);

  // Manual recenter button
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !location || centerTrigger === 0) return;
    map.flyTo([location.Latitude, location.Longitude], Math.max(map.getZoom(), LOCATION_ZOOM), {
      duration: 0.6,
    });
  }, [centerTrigger, location]);

  // Manual fit-all button
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitAllTrigger === 0) return;

    const coords: [number, number][] = [];
    if (location) {
      coords.push([location.Latitude, location.Longitude]);
    }
    for (const flight of flights) {
      for (const pos of flight.positions) {
        coords.push([pos.Latitude, pos.Longitude]);
      }
    }

    if (coords.length === 0) return;
    if (coords.length === 1) {
      map.flyTo(coords[0], LOCATION_ZOOM, { duration: 0.6 });
      return;
    }

    map.invalidateSize({ animate: false, pan: true });
    map.flyToBounds(L.latLngBounds(coords), {
      paddingTopLeft: [24, 60],
      paddingBottomRight: [24, 24],
      maxZoom: 14,
      duration: 0.6,
    });
  }, [fitAllTrigger, flights, location]);

  // Draw flight tracks, waypoints, start rings, and latest aircraft markers
  useEffect(() => {
    const layer = tracksLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    const hasSelection = selectedFlightId !== null;
    const timeZone = location?.IanaTimeZone;

    // Render unselected flights first so the selected flight always renders on top.
    const orderedFlights = [...flights].sort((a, b) => {
      const aSelected = a.id === selectedFlightId ? 1 : 0;
      const bSelected = b.id === selectedFlightId ? 1 : 0;
      return aSelected - bSelected;
    });

    for (const flight of orderedFlights) {
      if (flight.positions.length === 0) continue;

      const isSelected = flight.id === selectedFlightId;
      const isDimmed = hasSelection && !isSelected;
      const shouldShowLabel = showLabels || isSelected;
      const labelAtStart = shouldShowLabel && isDescendingFlight(flight);
      const latLngs: [number, number][] = flight.positions.map((p) => [p.Latitude, p.Longitude]);

      if (latLngs.length >= 2) {
        // Soft contrast halo for selected track
        if (isSelected) {
          L.polyline(latLngs, {
            color: '#ffffff',
            weight: 8,
            opacity: 0.9,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false,
          }).addTo(layer);
        }

        const polyline = L.polyline(latLngs, {
          color: flight.color,
          weight: isSelected ? 4.5 : 2.8,
          opacity: isDimmed ? 0.25 : 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        });

        polyline.on('click', (event) => {
          L.DomEvent.stopPropagation(event);
          onSelectFlightRef.current(flight.id);
        });

        polyline.bindTooltip(escapeHtml(flight.displayName), {
          sticky: true,
          direction: 'top',
          offset: [0, -6],
        });

        polyline.addTo(layer);

        // Start point ring
        const startPos = flight.positions[0];
        const startMarker = L.circleMarker([startPos.Latitude, startPos.Longitude], {
          radius: isSelected ? 5 : 4,
          color: flight.color,
          weight: 2,
          fillColor: '#ffffff',
          fillOpacity: isDimmed ? 0.25 : 1,
          opacity: isDimmed ? 0.25 : 0.95,
        });
        startMarker.bindPopup(buildPositionPopupHtml(flight, startPos, 0, timeZone));
        startMarker.on('click', (event) => {
          L.DomEvent.stopPropagation(event);
          onSelectPositionRef.current(flight.id, 0);
        });
        if (labelAtStart) {
          startMarker.bindTooltip(escapeHtml(flight.displayName), {
            permanent: true,
            direction: 'right',
            offset: [8, 0],
            className: `ft-callsign-label ${isSelected ? 'is-selected' : ''}`,
          });
        }
        startMarker.addTo(layer);
      }

      // Intermediate waypoints (or all waypoints when selected)
      if (showWaypoints || isSelected) {
        const lastIndex = flight.positions.length - 1;
        flight.positions.forEach((pos, idx) => {
          if (idx === 0 && latLngs.length >= 2 && !isSelected) return;
          if (idx === lastIndex) return;

          const dot = L.circleMarker([pos.Latitude, pos.Longitude], {
            radius: isSelected ? 4.5 : 3,
            color: isSelected ? '#ffffff' : flight.color,
            weight: isSelected ? 1.8 : 1,
            fillColor: flight.color,
            fillOpacity: isDimmed ? 0.2 : 0.95,
            opacity: isDimmed ? 0.2 : 1,
          });
          dot.bindPopup(buildPositionPopupHtml(flight, pos, idx, timeZone));
          dot.on('click', (event) => {
            L.DomEvent.stopPropagation(event);
            onSelectPositionRef.current(flight.id, idx);
          });
          dot.addTo(layer);
        });
      }

      // Latest position aircraft marker
      const lastIndex = flight.positions.length - 1;
      const latest = flight.positions[lastIndex];
      const aircraftMarker = L.marker([latest.Latitude, latest.Longitude], {
        icon: createAircraftIcon(flight.color, latest.Heading, isSelected),
        opacity: isDimmed ? 0.3 : 1,
        zIndexOffset: isSelected ? 1000 : 100,
      });

      aircraftMarker.bindPopup(buildPositionPopupHtml(flight, latest, lastIndex, timeZone));
      aircraftMarker.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        onSelectFlightRef.current(flight.id);
      });

      if (shouldShowLabel && !labelAtStart) {
        aircraftMarker.bindTooltip(escapeHtml(flight.displayName), {
          permanent: true,
          direction: 'right',
          offset: [12, 0],
          className: `ft-callsign-label ${isSelected ? 'is-selected' : ''}`,
        });
      }

      aircraftMarker.addTo(layer);
    }
  }, [flights, selectedFlightId, showWaypoints, showLabels, location?.IanaTimeZone]);

  // Fit bounds when user selects a flight (skip re-flying on background refreshes)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!selectedFlightId) {
      lastFittedFlightIdRef.current = null;
      return;
    }

    if (lastFittedFlightIdRef.current === selectedFlightId) return;

    const flight = flights.find((f) => f.id === selectedFlightId);
    if (!flight || flight.positions.length === 0) return;

    lastFittedFlightIdRef.current = selectedFlightId;

    if (flight.positions.length === 1) {
      const only = flight.positions[0];
      map.flyTo([only.Latitude, only.Longitude], Math.max(map.getZoom(), 12), { duration: 0.5 });
      return;
    }

    const bounds = L.latLngBounds(flight.positions.map((p) => [p.Latitude, p.Longitude] as [number, number]));
    map.flyToBounds(bounds, {
      paddingTopLeft: [60, 60],
      paddingBottomRight: [60, 220],
      maxZoom: 14,
      duration: 0.5,
    });
  }, [selectedFlightId, flights]);

  // Highlight a specific waypoint when clicked in the detail table
  useEffect(() => {
    const map = mapRef.current;
    const layer = highlightLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (!selectedFlightId || selectedPositionIndex === null) return;

    const flight = flights.find((f) => f.id === selectedFlightId);
    const pos = flight?.positions[selectedPositionIndex];
    if (!flight || !pos) return;

    const ring = L.circleMarker([pos.Latitude, pos.Longitude], {
      radius: 10,
      color: '#0f172a',
      weight: 2.5,
      fillColor: flight.color,
      fillOpacity: 0.35,
    });
    ring.bindPopup(buildPositionPopupHtml(flight, pos, selectedPositionIndex, location?.IanaTimeZone));
    ring.addTo(layer);
    ring.openPopup();
    map.panTo([pos.Latitude, pos.Longitude], { animate: true });
  }, [selectedFlightId, selectedPositionIndex, flights, location?.IanaTimeZone]);

  return <div ref={containerRef} className="ft-map-canvas" aria-label="Flight tracks map" />;
}
