import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { fetchFlights, fetchLocation } from './api';
import { FlightDetailPanel } from './components/FlightDetailPanel';
import { FlightMap } from './components/FlightMap';
import { LandingView } from './components/LandingView';
import { RegistrationFlag } from './components/RegistrationFlag';
import { buildFlightsPath, parseRoute } from './routing';
import type { DeviceLocation, ProcessedFlight, SortOption } from './types';
import {
  formatAltitude,
  formatCoord,
  formatDateForDaysAgo,
  formatHeading,
  formatHourLabel,
  formatTimeInZone,
  getCurrentHourInZone,
  processFlights,
  sortFlights,
} from './utils';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const LABELED_HOURS = new Set([0, 6, 12, 18, 23]);
const AUTO_REFRESH_SECONDS = 60;
const MOBILE_MEDIA_QUERY = '(max-width: 820px)';

function getIsMobileViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(MOBILE_MEDIA_QUERY).matches
    : false;
}

export function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const route = useMemo(() => parseRoute(pathname), [pathname]);

  const navigateToFlights = useCallback((locationId: string, daysAgo: number) => {
    const nextPath = buildFlightsPath(locationId, daysAgo);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
    }
  }, []);

  if (route.kind === 'home') {
    return <LandingView onNavigate={navigateToFlights} />;
  }

  if (route.kind === 'invalid') {
    return (
      <LandingView
        errorMessage={route.message}
        rawPath={route.rawPath}
        onNavigate={navigateToFlights}
      />
    );
  }

  return (
    <TrackerView
      key={route.locationId}
      locationId={route.locationId}
      daysAgo={route.daysAgo}
      onNavigate={navigateToFlights}
    />
  );
}

interface TrackerViewProps {
  locationId: string;
  daysAgo: number;
  onNavigate: (locationId: string, daysAgo: number) => void;
}

function TrackerView({ locationId, daysAgo, onNavigate }: TrackerViewProps) {
  const [location, setLocation] = useState<DeviceLocation | null>(null);
  const [flights, setFlights] = useState<ProcessedFlight[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [flightsError, setFlightsError] = useState<string | null>(null);
  const [reloadCounter, setReloadCounter] = useState(0);

  const [locationInput, setLocationInput] = useState(locationId);
  const [daysAgoInput, setDaysAgoInput] = useState(String(daysAgo));
  const [inputError, setInputError] = useState<string | null>(null);
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [sliderHour, setSliderHour] = useState<number>(() => new Date().getHours());
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [autoRefreshSeconds, setAutoRefreshSeconds] = useState(AUTO_REFRESH_SECONDS);
  const [autoRefreshTick, setAutoRefreshTick] = useState(0);
  const lastAutoTickRef = useRef(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('firstSeenDesc');
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [selectedPositionIndex, setSelectedPositionIndex] = useState<number | null>(null);

  const [showWaypoints, setShowWaypoints] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [isMobile, setIsMobile] = useState<boolean>(getIsMobileViewport);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => !getIsMobileViewport());
  const [centerTrigger, setCenterTrigger] = useState(0);
  const [fitAllTrigger, setFitAllTrigger] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
      setSidebarOpen(!event.matches);
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (!isMobile || !sidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobile, sidebarOpen]);

  useEffect(() => {
    setLocationInput(locationId);
    setDaysAgoInput(String(daysAgo));
    setInputError(null);
  }, [locationId, daysAgo]);

  useEffect(() => {
    document.title = `Flight Tracker — Location ${locationId} (${daysAgo === 0 ? 'Today' : `${daysAgo}d ago`})`;
  }, [locationId, daysAgo]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function loadLocationData() {
      setLocationError(null);
      try {
        const result = await fetchLocation(locationId, controller.signal);
        if (cancelled) return;
        if (result) {
          setLocation(result);
        } else {
          setLocation(null);
          setLocationError(`Location ${locationId} was not found.`);
        }
      } catch (err) {
        if (cancelled) return;
        setLocation(null);
        setLocationError(
          err instanceof Error ? `Failed to load location: ${err.message}` : 'Failed to load location.',
        );
      }
    }

    void loadLocationData();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [locationId, reloadCounter]);

  useEffect(() => {
    if (selectedHour === null) {
      setSliderHour(getCurrentHourInZone(location?.IanaTimeZone));
    }
  }, [location?.IanaTimeZone, selectedHour, reloadCounter, autoRefreshTick]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const isSilent = autoRefreshTick !== lastAutoTickRef.current;
    lastAutoTickRef.current = autoRefreshTick;

    async function loadFlightsData() {
      if (!isSilent) {
        setLoading(true);
        setFlightsError(null);
        setSelectedFlightId(null);
        setSelectedPositionIndex(null);
      }

      try {
        const result = await fetchFlights(locationId, daysAgo, selectedHour, controller.signal);
        if (cancelled) return;
        setFlights(processFlights(result));
        setFlightsError(null);
      } catch (err) {
        if (cancelled) return;
        if (!isSilent) {
          setFlights([]);
        }
        setFlightsError(
          err instanceof Error ? `Failed to load flights: ${err.message}` : 'Failed to load flights.',
        );
      } finally {
        if (!cancelled && !isSilent) {
          setLoading(false);
        }
      }
    }

    void loadFlightsData();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [locationId, daysAgo, selectedHour, reloadCounter, autoRefreshTick]);

  useEffect(() => {
    if (!autoRefresh) {
      setAutoRefreshSeconds(AUTO_REFRESH_SECONDS);
      return;
    }

    let remaining = AUTO_REFRESH_SECONDS;
    setAutoRefreshSeconds(remaining);

    const intervalId = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = AUTO_REFRESH_SECONDS;
        setAutoRefreshSeconds(remaining);
        if (!document.hidden) {
          setSliderHour(getCurrentHourInZone(location?.IanaTimeZone));
          if (daysAgo !== 0) {
            setSelectedHour(null);
            onNavigate(locationId, 0);
          } else if (selectedHour !== null) {
            setSelectedHour(null);
          } else {
            setAutoRefreshTick((t) => t + 1);
          }
        }
      } else {
        setAutoRefreshSeconds(remaining);
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [autoRefresh, locationId, daysAgo, selectedHour, reloadCounter, location?.IanaTimeZone, onNavigate]);

  const filteredFlights = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = q
      ? flights.filter(
          (f) =>
            f.displayName.toLowerCase().includes(q) ||
            f.flightNumber.toLowerCase().includes(q) ||
            f.modeSCode.toLowerCase().includes(q),
        )
      : flights;
    return sortFlights(matched, sortBy);
  }, [flights, searchQuery, sortBy]);

  const totalPositions = useMemo(
    () => flights.reduce((sum, flight) => sum + flight.positions.length, 0),
    [flights],
  );

  const selectedFlight = useMemo(
    () => flights.find((f) => f.id === selectedFlightId) ?? null,
    [flights, selectedFlightId],
  );

  const timeZone = location?.IanaTimeZone;
  const queryDateLabel = useMemo(
    () => formatDateForDaysAgo(daysAgo, timeZone),
    [daysAgo, timeZone],
  );

  const handleSelectFlight = useCallback((flightId: string | null) => {
    setSelectedFlightId((prev) => {
      const next = prev === flightId ? null : flightId;
      if (next !== prev) {
        setSelectedPositionIndex(null);
      }
      return next;
    });
  }, []);

  const handleSelectFlightFromList = useCallback(
    (flightId: string) => {
      if (isMobile) {
        setSelectedFlightId(flightId);
        setSelectedPositionIndex(null);
        setSidebarOpen(false);
        return;
      }
      handleSelectFlight(flightId);
    },
    [isMobile, handleSelectFlight],
  );

  const handleSelectPosition = useCallback((flightId: string, positionIndex: number) => {
    setSelectedFlightId(flightId);
    setSelectedPositionIndex(positionIndex);
  }, []);

  const commitHour = useCallback((hour: number) => {
    const clamped = Math.max(0, Math.min(23, Math.round(hour)));
    setSliderHour(clamped);
    setSelectedHour((prev) => (prev === clamped ? prev : clamped));
  }, []);

  const handleToggleAutoRefresh = useCallback(() => {
    const next = !autoRefresh;
    setAutoRefresh(next);
    if (next) {
      setSelectedHour(null);
      setSliderHour(getCurrentHourInZone(timeZone));
      if (daysAgo !== 0) {
        onNavigate(locationId, 0);
      }
    }
  }, [autoRefresh, timeZone, daysAgo, locationId, onNavigate]);

  const resetHourToNow = useCallback(() => {
    setSliderHour(getCurrentHourInZone(timeZone));
    setSelectedHour(null);
  }, [timeZone]);

  function handleQuerySubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedLoc = locationInput.trim();
    const trimmedDays = daysAgoInput.trim() || '0';

    if (!/^\d+$/.test(trimmedLoc)) {
      setInputError('Location ID must be numeric.');
      return;
    }
    if (!/^\d+$/.test(trimmedDays)) {
      setInputError('Days ago must be a non-negative integer.');
      return;
    }

    setInputError(null);
    const parsedDays = Number.parseInt(trimmedDays, 10);
    if (trimmedLoc === locationId && parsedDays === daysAgo) {
      setReloadCounter((c) => c + 1);
    } else {
      onNavigate(trimmedLoc, parsedDays);
    }
  }

  function stepDays(delta: number) {
    const nextDays = Math.max(0, daysAgo + delta);
    if (nextDays !== daysAgo) {
      onNavigate(locationId, nextDays);
    }
  }

  return (
    <div className={`ft-shell ${sidebarOpen ? 'sidebar-open' : 'sidebar-closed'}`}>
      <aside className="ft-sidebar" aria-label="Flight list and controls">
        <header className="ft-sidebar-header">
          <div className="ft-brand-row">
            <a
              href="/"
              className="ft-brand"
              onClick={(e) => {
                e.preventDefault();
                window.history.pushState({}, '', '/');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  d="M12 2L14.2 8.8L21 13.5V15.5L14.2 13.3L13.7 18.5L16.3 20.5V22L12 20.7L7.7 22V20.5L10.3 18.5L9.8 13.3L3 15.5V13.5L9.8 8.8L12 2Z"
                  fill="currentColor"
                />
              </svg>
              <span>Tracked Flights</span>
            </a>
            <div className="ft-brand-actions">
              <button
                type="button"
                className={`ft-auto-refresh-btn ${autoRefresh ? 'is-active' : ''}`}
                aria-pressed={autoRefresh}
                onClick={handleToggleAutoRefresh}
                title={
                  autoRefresh
                    ? `Auto-refreshing today's latest hour (next in ${autoRefreshSeconds}s) — click to pause`
                    : "Enable auto-refresh every 1 minute (resets to today's latest hour)"
                }
              >
                <span className="ft-auto-dot" aria-hidden="true" />
                <span>{autoRefresh ? `Auto ${autoRefreshSeconds}s` : 'Auto'}</span>
              </button>
              <button
                type="button"
                className="ft-icon-btn"
                onClick={() => setReloadCounter((c) => c + 1)}
                disabled={loading}
                title="Refresh flight data"
                aria-label="Refresh flight data"
              >
                &#x21bb;
              </button>
              <button
                type="button"
                className="ft-icon-btn ft-mobile-close-btn"
                onClick={() => setSidebarOpen(false)}
                title="Close panel and return to map"
                aria-label="Close panel and return to map"
              >
                &times;
              </button>
            </div>
          </div>

          <form onSubmit={handleQuerySubmit} className="ft-query-form">
            <div className="ft-query-grid">
              <label className="ft-field">
                <span>Location ID</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={locationInput}
                  onChange={(e) => setLocationInput(e.target.value)}
                  placeholder="166244"
                />
              </label>

              <label className="ft-field">
                <span>Days Ago</span>
                <div className="ft-stepper">
                  <button
                    type="button"
                    className="ft-stepper-btn"
                    onClick={() => stepDays(1)}
                    title="Previous day (older)"
                    aria-label="Previous day"
                  >
                    &larr;
                  </button>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={daysAgoInput}
                    onChange={(e) => setDaysAgoInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="ft-stepper-btn"
                    onClick={() => stepDays(-1)}
                    disabled={daysAgo <= 0}
                    title="Next day (newer)"
                    aria-label="Next day"
                  >
                    &rarr;
                  </button>
                </div>
              </label>
            </div>
            <div className="ft-hour-field">
              <div className="ft-hour-header">
                <label htmlFor="ft-hour-slider" className="ft-hour-label">
                  Hour
                </label>
                <div className="ft-hour-meta">
                  <span className="ft-hour-value ft-mono">{formatHourLabel(sliderHour)}</span>
                  {selectedHour !== null && (
                    <button
                      type="button"
                      className="ft-hour-reset"
                      onClick={resetHourToNow}
                      title="Reset to current hour at location"
                    >
                      Now
                    </button>
                  )}
                </div>
              </div>
              <div className="ft-hour-control">
                <button
                  type="button"
                  className="ft-hour-step-btn"
                  onClick={() => commitHour(sliderHour - 1)}
                  disabled={sliderHour <= 0}
                  title="Previous hour"
                  aria-label="Previous hour"
                >
                  &lsaquo;
                </button>
                <div className="ft-hour-track-wrap">
                  <input
                    id="ft-hour-slider"
                    type="range"
                    min={0}
                    max={23}
                    step={1}
                    value={sliderHour}
                    className="ft-hour-slider"
                    aria-label="Hour at location (24-hour clock)"
                    aria-valuetext={formatHourLabel(sliderHour)}
                    onChange={(e) => setSliderHour(Number.parseInt(e.target.value, 10))}
                    onPointerUp={(e) => commitHour(Number.parseInt(e.currentTarget.value, 10))}
                    onKeyUp={(e) => {
                      if (
                        e.key === 'ArrowLeft' ||
                        e.key === 'ArrowRight' ||
                        e.key === 'ArrowUp' ||
                        e.key === 'ArrowDown' ||
                        e.key === 'Home' ||
                        e.key === 'End' ||
                        e.key === 'PageUp' ||
                        e.key === 'PageDown'
                      ) {
                        commitHour(Number.parseInt(e.currentTarget.value, 10));
                      }
                    }}
                  />
                  <div className="ft-hour-ticks" aria-hidden="true">
                    {HOURS.map((h) => (
                      <span
                        key={h}
                        className={`ft-hour-tick ${LABELED_HOURS.has(h) ? 'is-major' : ''} ${h === sliderHour ? 'is-active' : ''}`}
                      >
                        <span className="ft-hour-tick-mark" />
                        {LABELED_HOURS.has(h) && (
                          <span className="ft-hour-tick-num">{String(h).padStart(2, '0')}</span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  className="ft-hour-step-btn"
                  onClick={() => commitHour(sliderHour + 1)}
                  disabled={sliderHour >= 23}
                  title="Next hour"
                  aria-label="Next hour"
                >
                  &rsaquo;
                </button>
              </div>
            </div>
            {inputError && <p className="ft-inline-error">{inputError}</p>}
            <button type="submit" className="ft-btn ft-btn-primary ft-btn-sm">
              {loading ? 'Loading...' : 'Load Flights'}
            </button>
          </form>

          <div className="ft-date-bar">
            <span className="ft-date-label">
              {daysAgo === 0 ? 'Today' : `${daysAgo} ${daysAgo === 1 ? 'day' : 'days'} ago`} &middot; {queryDateLabel}
            </span>
            {location && (
              <span className="ft-tz-label" title={`${location.IanaTimeZone} (${location.WindowsTimeZone})`}>
                {location.IanaTimeZone}
              </span>
            )}
          </div>
        </header>

        <div className="ft-stats-strip">
          <div className="ft-stat-chip">
            <span className="ft-stat-num">{flights.length}</span>
            <span className="ft-stat-caption">{flights.length === 1 ? 'Flight' : 'Flights'}</span>
          </div>
          <div className="ft-stat-chip">
            <span className="ft-stat-num">{totalPositions}</span>
            <span className="ft-stat-caption">{totalPositions === 1 ? 'Position' : 'Positions'}</span>
          </div>
          <div className="ft-stat-chip ft-stat-coords">
            <span className="ft-stat-num ft-mono">
              {location ? `${formatCoord(location.Latitude)}, ${formatCoord(location.Longitude)}` : '—'}
            </span>
            <span className="ft-stat-caption">Center</span>
          </div>
        </div>

        {(locationError || flightsError) && (
          <div className="ft-alerts">
            {locationError && (
              <div className="ft-alert ft-alert-warning" role="alert">
                {locationError}
              </div>
            )}
            {flightsError && (
              <div className="ft-alert ft-alert-error" role="alert">
                {flightsError}
              </div>
            )}
          </div>
        )}

        <div className="ft-list-controls">
          <input
            type="search"
            className="ft-search-input"
            placeholder="Filter flight# or mode S..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Filter flights"
          />
          <select
            className="ft-sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label="Sort flights"
          >
            <option value="firstSeenDesc">Newest first</option>
            <option value="firstSeenAsc">Oldest first</option>
            <option value="flightNumber">Callsign A–Z</option>
            <option value="maxAltitude">Highest altitude</option>
          </select>
        </div>

        <div className="ft-flight-list" role="list">
          {loading ? (
            <div className="ft-empty-state">
              <div className="ft-spinner" />
              <p>Loading flights for location {locationId}...</p>
            </div>
          ) : filteredFlights.length === 0 ? (
            <div className="ft-empty-state">
              <p className="ft-empty-title">
                {flights.length === 0 ? 'No flights recorded' : 'No matching flights'}
              </p>
              <p className="ft-empty-sub">
                {flights.length === 0
                  ? `No data returned for location ${locationId} (${daysAgo === 0 ? 'today' : `${daysAgo} days ago`}).`
                  : 'Try clearing your filter query.'}
              </p>
            </div>
          ) : (
            filteredFlights.map((flight) => {
              const isSelected = flight.id === selectedFlightId;
              const latest = flight.latestPosition;
              return (
                <div
                  key={flight.id}
                  role="listitem"
                  tabIndex={0}
                  className={`ft-flight-card ${isSelected ? 'is-selected' : ''}`}
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => handleSelectFlightFromList(flight.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      handleSelectFlightFromList(flight.id);
                    }
                  }}
                >
                  <div className="ft-flight-card-top">
                    <span className="ft-flight-title">
                      <RegistrationFlag modeSCode={flight.modeSCode} />
                      <span className="ft-swatch" style={{ backgroundColor: flight.color }} />
                      {flight.flightNumber ? (
                        <a
                          href={`https://www.flightaware.com/live/flight/${encodeURIComponent(flight.flightNumber.toUpperCase())}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ft-flight-link"
                          onClick={(e) => e.stopPropagation()}
                          title={`Open ${flight.flightNumber.toUpperCase()} on FlightAware`}
                        >
                          {flight.displayName}
                        </a>
                      ) : (
                        <strong>{flight.displayName}</strong>
                      )}
                    </span>
                    {(flight.icaoType || flight.modeSCode) && (
                      <span className="ft-flight-badges">
                        {flight.icaoType && (
                          <span className="ft-badge" title="Aircraft type">
                            {flight.icaoType.toUpperCase()}
                          </span>
                        )}
                        {flight.modeSCode && (
                          <span className="ft-badge">{flight.modeSCode.toUpperCase()}</span>
                        )}
                      </span>
                    )}
                  </div>
                  <div className="ft-flight-card-meta">
                    <span className="ft-mono">{formatTimeInZone(flight.firstSeenTimestamp, timeZone)}</span>
                    <span>{flight.positions.length} pts</span>
                    <span className="ft-mono">{formatAltitude(flight.maxAltitude)}</span>
                    <span className="ft-mono">{latest ? formatHeading(latest.Heading) : '—'}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <main className="ft-map-stage">
        <FlightMap
          location={location}
          flights={filteredFlights}
          selectedFlightId={selectedFlightId}
          selectedPositionIndex={selectedPositionIndex}
          showWaypoints={showWaypoints}
          showLabels={showLabels}
          centerTrigger={centerTrigger}
          fitAllTrigger={fitAllTrigger}
          onSelectFlight={handleSelectFlight}
          onSelectPosition={handleSelectPosition}
        />

        <div className="ft-map-toolbar" role="toolbar" aria-label="Map controls">
          <button
            type="button"
            className="ft-tool-btn"
            onClick={() => setSidebarOpen((open) => !open)}
            title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {sidebarOpen ? 'Hide Panel' : 'Show Panel'}
          </button>
          <button
            type="button"
            className="ft-tool-btn"
            onClick={() => setCenterTrigger((c) => c + 1)}
            disabled={!location}
            title="Center map on receiver location"
          >
            Center Location
          </button>
          <button
            type="button"
            className="ft-tool-btn"
            onClick={() => setFitAllTrigger((c) => c + 1)}
            disabled={!location && flights.length === 0}
            title="Fit all visible tracks"
          >
            Fit All
          </button>
          <label className="ft-toggle">
            <input
              type="checkbox"
              checked={showWaypoints}
              onChange={(e) => setShowWaypoints(e.target.checked)}
            />
            <span>Waypoints</span>
          </label>
          <label className="ft-toggle">
            <input
              type="checkbox"
              checked={showLabels}
              onChange={(e) => setShowLabels(e.target.checked)}
            />
            <span>Labels</span>
          </label>
          {selectedFlightId && (
            <button
              type="button"
              className="ft-tool-btn ft-tool-btn-accent"
              onClick={() => {
                setSelectedFlightId(null);
                setSelectedPositionIndex(null);
              }}
            >
              Show All Flights
            </button>
          )}
        </div>

        {loading && (
          <div className="ft-map-loading-pill" role="status">
            <span className="ft-spinner ft-spinner-sm" />
            Fetching flight data...
          </div>
        )}

        {selectedFlight && (
          <FlightDetailPanel
            flight={selectedFlight}
            timeZone={timeZone}
            selectedPositionIndex={selectedPositionIndex}
            onSelectPosition={(idx) => setSelectedPositionIndex(idx)}
            onClose={() => {
              setSelectedFlightId(null);
              setSelectedPositionIndex(null);
            }}
          />
        )}
      </main>
    </div>
  );
}
