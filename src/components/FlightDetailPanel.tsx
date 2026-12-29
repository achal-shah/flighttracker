import type { ProcessedFlight } from '../types';
import {
  formatAltitude,
  formatCoord,
  formatDateTimeInZone,
  formatDuration,
  formatHeading,
  formatTimeInZone,
} from '../utils';

interface FlightDetailPanelProps {
  flight: ProcessedFlight;
  timeZone?: string;
  selectedPositionIndex: number | null;
  onSelectPosition: (index: number) => void;
  onClose: () => void;
}

export function FlightDetailPanel({
  flight,
  timeZone,
  selectedPositionIndex,
  onSelectPosition,
  onClose,
}: FlightDetailPanelProps) {
  const altitudeRange =
    flight.minAltitude !== null && flight.maxAltitude !== null
      ? flight.minAltitude === flight.maxAltitude
        ? formatAltitude(flight.minAltitude)
        : `${Math.round(flight.minAltitude).toLocaleString()}–${Math.round(flight.maxAltitude).toLocaleString()} ft`
      : '—';

  return (
    <section className="ft-detail-panel" aria-label={`Details for flight ${flight.displayName}`}>
      <div className="ft-detail-header">
        <div className="ft-detail-title">
          <span className="ft-swatch ft-swatch-lg" style={{ backgroundColor: flight.color }} />
          <div>
            <h2>{flight.displayName}</h2>
            <div className="ft-detail-meta">
              {flight.icaoType && (
                <span className="ft-badge" title="Aircraft type">
                  {flight.icaoType.toUpperCase()}
                </span>
              )}
              {flight.modeSCode && <span className="ft-badge">{flight.modeSCode.toUpperCase()}</span>}
              <span>{flight.positions.length} {flight.positions.length === 1 ? 'position' : 'positions'}</span>
              <span>Duration: {formatDuration(flight.durationSeconds)}</span>
            </div>
          </div>
        </div>
        <button type="button" className="ft-icon-btn" onClick={onClose} title="Close flight details" aria-label="Close flight details">
          &times;
        </button>
      </div>

      <div className="ft-detail-stats">
        <div>
          <span className="ft-stat-label">First Seen</span>
          <span className="ft-stat-value">{formatDateTimeInZone(flight.firstSeenTimestamp, timeZone)}</span>
        </div>
        <div>
          <span className="ft-stat-label">Altitude Range</span>
          <span className="ft-stat-value">{altitudeRange}</span>
        </div>
        <div>
          <span className="ft-stat-label">Latest Heading</span>
          <span className="ft-stat-value">
            {flight.latestPosition ? formatHeading(flight.latestPosition.Heading) : '—'}
          </span>
        </div>
        <div>
          <span className="ft-stat-label">Uploaded</span>
          <span className="ft-stat-value">{formatDateTimeInZone(flight.uploadedTime, timeZone)}</span>
        </div>
      </div>

      {flight.positions.length > 0 && (
        <div className="ft-positions-wrap">
          <table className="ft-positions-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Time</th>
                <th>Altitude</th>
                <th>Heading</th>
                <th>Coordinates</th>
              </tr>
            </thead>
            <tbody>
              {flight.positions.map((pos, idx) => {
                const isActive = idx === selectedPositionIndex;
                return (
                  <tr
                    key={`${pos.Timestamp}-${idx}`}
                    className={isActive ? 'is-active' : undefined}
                    onClick={() => onSelectPosition(idx)}
                    title="Click to highlight this position on the map"
                  >
                    <td className="ft-mono">{idx + 1}</td>
                    <td className="ft-mono">{formatTimeInZone(pos.Timestamp, timeZone)}</td>
                    <td className="ft-mono">{formatAltitude(pos.Altitude)}</td>
                    <td className="ft-mono">{formatHeading(pos.Heading)}</td>
                    <td className="ft-mono">
                      {formatCoord(pos.Latitude)}, {formatCoord(pos.Longitude)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
