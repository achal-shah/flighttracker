import { useState, type FormEvent } from 'react';

interface LandingViewProps {
  errorMessage?: string;
  rawPath?: string;
  onNavigate: (locationId: string, daysAgo: number) => void;
}

export function LandingView({ errorMessage, rawPath, onNavigate }: LandingViewProps) {
  const [locationId, setLocationId] = useState('166244');
  const [daysAgo, setDaysAgo] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedLoc = locationId.trim();
    const trimmedDays = daysAgo.trim() || '0';

    if (!/^\d+$/.test(trimmedLoc)) {
      setFormError('Location ID must contain digits only.');
      return;
    }
    if (!/^\d+$/.test(trimmedDays)) {
      setFormError('Days ago must be a non-negative whole number.');
      return;
    }

    setFormError(null);
    onNavigate(trimmedLoc, Number.parseInt(trimmedDays, 10));
  }

  return (
    <main className="ft-landing">
      <div className="ft-landing-card">
        <div className="ft-landing-brand">
          <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
            <path
              d="M12 2L14.2 8.8L21 13.5V15.5L14.2 13.3L13.7 18.5L16.3 20.5V22L12 20.7L7.7 22V20.5L10.3 18.5L9.8 13.3L3 15.5V13.5L9.8 8.8L12 2Z"
              fill="currentColor"
            />
          </svg>
          <h1>Flight Tracker</h1>
        </div>

        <p className="ft-landing-copy">
          Visualize recorded ADS-B flight tracks on OpenStreetMap using a location ID and days ago offset.
        </p>

        {errorMessage && (
          <div className="ft-alert ft-alert-error" role="alert">
            <strong>Invalid route</strong>
            {rawPath ? ` (${rawPath})` : ''}: {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="ft-landing-form">
          <label className="ft-field">
            <span>Location ID</span>
            <input
              type="text"
              inputMode="numeric"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              placeholder="e.g. 166244"
              required
            />
          </label>

          <label className="ft-field">
            <span>Days Ago</span>
            <input
              type="number"
              min="0"
              step="1"
              value={daysAgo}
              onChange={(e) => setDaysAgo(e.target.value)}
              placeholder="0"
            />
          </label>

          {formError && <p className="ft-inline-error">{formError}</p>}

          <button type="submit" className="ft-btn ft-btn-primary">
            View Flights
          </button>
        </form>

        <div className="ft-landing-examples">
          <span>URL format:</span>
          <code>/Flights/[location id]/[days ago]</code>
          <div className="ft-example-links">
            <button
              type="button"
              className="ft-chip-btn"
              onClick={() => onNavigate('166244', 0)}
            >
              /Flights/166244/0
            </button>
            <button
              type="button"
              className="ft-chip-btn"
              onClick={() => onNavigate('166244', 7)}
            >
              /Flights/166244/7
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
