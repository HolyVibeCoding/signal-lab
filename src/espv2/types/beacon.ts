export type AppTab = 'map' | 'beacon' | 'route';

export type MapOrientation = 'north' | 'heading';

export type HeadingSource =
  | 'compass-abs'
  | 'compass-rel'
  | 'gyro'
  | 'optical'
  | 'gps'
  | 'manual'
  | 'none';

export interface BeaconData {
  id: string;
  ownerId: string;
  code: string;
  deviceName: string;
  headingDeg: number;
  relX: number;
  relZ: number;
  steps: number;
  lat: number;
  lng: number;
  gpsAccuracyM: number;
  gpsActive: boolean;
  imuActive: boolean;
  updatedAtMs: number;
}

export interface RoutePoint {
  x: number;
  z: number;
  headingDeg: number;
  steps: number;
  t: number;
}

export type TurnDirection = 'forward' | 'right' | 'left' | 'back';

export interface RouteSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  distM: number;
  headingDeg: number;
  turnDeg: number;
  dir: TurnDirection;
  label: string;
  instruction: string;
}

export interface SensorDiagnostics {
  activeSource: HeadingSource;
  absCompassSeen: boolean;
  absCompassMoving: boolean;
  relCompassSeen: boolean;
  relCompassMoving: boolean;
  gyroSeen: boolean;
  gyroMoving: boolean;
  accelSeen: boolean;
  gpsActive: boolean;
  gpsAccuracyM: number;
  permissionState: 'idle' | 'granted' | 'denied';
  motionSampleHz: number;
}
