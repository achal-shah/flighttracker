export interface FlightPosition {
  Latitude: number;
  Longitude: number;
  Heading: number;
  Altitude: number;
  Timestamp: string;
}

export interface FlightPayload {
  ModeSCode: string;
  IcaoType?: string | null;
  Location: string;
  FlightNumber: string;
  Positions: FlightPosition[];
  FirstSeenTimestamp: string;
  UploadedTime: string;
}

export interface DeviceLocation {
  LocationId: string;
  IanaTimeZone: string;
  WindowsTimeZone: string;
  Latitude: number;
  Longitude: number;
}

export interface ProcessedFlight {
  id: string;
  color: string;
  displayName: string;
  modeSCode: string;
  icaoType: string;
  location: string;
  flightNumber: string;
  positions: FlightPosition[];
  firstSeenTimestamp: string;
  lastSeenTimestamp: string | null;
  uploadedTime: string;
  minAltitude: number | null;
  maxAltitude: number | null;
  latestPosition: FlightPosition | null;
  durationSeconds: number | null;
}

export type SortOption = 'firstSeenDesc' | 'firstSeenAsc' | 'flightNumber' | 'maxAltitude';
