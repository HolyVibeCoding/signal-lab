import { HeadingSource, SensorDiagnostics } from '../types/beacon';
import { normalizeDeg, shortestAngleDelta } from './routeMath';

export interface SensorCallbacks {
  onHeading: (headingDeg: number, source: HeadingSource, diagnostics: SensorDiagnostics) => void;
  onStep: (headingDeg: number) => void;
  onDiagnostics: (diagnostics: SensorDiagnostics) => void;
}

/**
 * Robust 3D Indoor IMU Fusion Engine tuned for pocketed Android phones (Samsung A04, etc.):
 * - Fuses `deviceorientationabsolute` (true compass), `deviceorientation` (relative compass),
 *   and `devicemotion.rotationRate` projected onto the real gravity vector (works upside-down,
 *   sideways, or tilted inside a pocket — even when the phone lacks a magnetometer!).
 * - Automatically detects frozen/stuck compass streams and falls back to live gyro yaw.
 * - Includes a hysteresis peak step detector tuned for pocket carry.
 */
export class BeaconSensorEngine {
  private callbacks: SensorCallbacks;
  private running = false;
  private cleanupFns: Array<() => void> = [];

  // Heading state
  private rawHeadingDeg = 0;
  private headingOffsetDeg = 0;
  private relativeHeadingDeg = 0;
  private activeSource: HeadingSource = 'none';

  // Compass movement trackers (detect frozen/missing magnetometer)
  private absSeen = false;
  private absMoving = false;
  private absFirstDeg: number | null = null;
  private absLastChangeMs = 0;
  private absSin = 0;
  private absCos = 1;
  private absHasSample = false;

  private relSeen = false;
  private relMoving = false;
  private relFirstDeg: number | null = null;
  private relLastChangeMs = 0;
  private relSin = 0;
  private relCos = 1;
  private relHasSample = false;

  // 3D Gyroscope + Gravity vector tracker (pocket-orientation invariant!)
  private gyroSeen = false;
  private gyroMoving = false;
  private gyroLastMoveMs = 0;
  private gyroYawDeg = 0;
  private lastMotionPerfMs = 0;
  private motionCount = 0;
  private motionWindowStartMs = 0;
  private motionSampleHz = 0;

  // Low-pass gravity vector (in W3C DeviceMotion coords, accelerationIncludingGravity points UP)
  private gravX = 0;
  private gravY = 0;
  private gravZ = 9.81;
  private gravInit = false;

  // Hysteresis pocket step detector
  private accelSeen = false;
  private gravMag = 9.81;
  private stepArmed = true;
  private lastStepPerfMs = 0;

  private gpsActive = false;
  private gpsAccuracyM = 0;
  private permissionState: 'idle' | 'granted' | 'denied' = 'idle';
  private diagTimer: number | null = null;

  constructor(callbacks: SensorCallbacks) {
    this.callbacks = callbacks;
  }

  public getHeading(): number {
    return this.relativeHeadingDeg;
  }

  public setGpsStatus(active: boolean, accuracyM: number): void {
    this.gpsActive = active;
    this.gpsAccuracyM = accuracyM;
    this.emitDiagnostics();
  }

  public calibrateZero(): void {
    this.headingOffsetDeg = this.rawHeadingDeg;
    this.relativeHeadingDeg = 0;
    this.gyroYawDeg = 0;
    if (this.activeSource === 'none') {
      this.activeSource = 'manual';
    }
    this.callbacks.onHeading(0, this.activeSource, this.getDiagnostics());
  }

  /** Applies manual desk-testing turn (e.g. -90°, +45°, +90°) when standing still or without compass. */
  public applyManualTurn(deltaDeg: number): number {
    return this.applyExternalDelta(deltaDeg, 'manual');
  }

  /** Applies relative turn delta from Optical Camera or manual/pocket buttons. */
  public applyExternalDelta(deltaDeg: number, source: HeadingSource): number {
    this.rawHeadingDeg = normalizeDeg(this.rawHeadingDeg + deltaDeg);
    this.gyroYawDeg = normalizeDeg(this.gyroYawDeg + deltaDeg);
    this.relativeHeadingDeg = normalizeDeg(this.relativeHeadingDeg + deltaDeg);
    this.activeSource = source;
    this.callbacks.onHeading(this.relativeHeadingDeg, source, this.getDiagnostics());
    return this.relativeHeadingDeg;
  }

  /** Applies absolute outdoor bearing from consecutive high-accuracy GPS points. */
  public applyExternalAbsoluteHeading(absDeg: number, source: HeadingSource): number {
    const clean = normalizeDeg(absDeg);
    this.rawHeadingDeg = clean;
    this.gyroYawDeg = clean;
    this.relativeHeadingDeg = clean;
    this.activeSource = source;
    this.callbacks.onHeading(clean, source, this.getDiagnostics());
    return clean;
  }

  public getDiagnostics(): SensorDiagnostics {
    return {
      activeSource: this.activeSource,
      absCompassSeen: this.absSeen,
      absCompassMoving: this.absMoving,
      relCompassSeen: this.relSeen,
      relCompassMoving: this.relMoving,
      gyroSeen: this.gyroSeen,
      gyroMoving: this.gyroMoving,
      accelSeen: this.accelSeen,
      gpsActive: this.gpsActive,
      gpsAccuracyM: this.gpsAccuracyM,
      permissionState: this.permissionState,
      motionSampleHz: this.motionSampleHz,
    };
  }

  private emitDiagnostics(): void {
    this.callbacks.onDiagnostics(this.getDiagnostics());
  }

  private updateCompass(
    deg: number,
    isAbs: boolean,
    nowMs: number
  ): void {
    const norm = normalizeDeg(deg);
    const rad = (norm * Math.PI) / 180;

    if (isAbs) {
      this.absSeen = true;
      if (this.absFirstDeg === null) {
        this.absFirstDeg = norm;
      } else if (Math.abs(shortestAngleDelta(this.absFirstDeg, norm)) >= 3.5) {
        this.absMoving = true;
        this.absLastChangeMs = nowMs;
      }
      if (!this.absHasSample) {
        this.absSin = Math.sin(rad);
        this.absCos = Math.cos(rad);
        this.absHasSample = true;
      } else {
        this.absSin = this.absSin * 0.72 + Math.sin(rad) * 0.28;
        this.absCos = this.absCos * 0.72 + Math.cos(rad) * 0.28;
      }

      if (this.absMoving) {
        const smooth = normalizeDeg((Math.atan2(this.absSin, this.absCos) * 180) / Math.PI);
        this.commitHeading(smooth, 'compass-abs');
      } else if (this.activeSource === 'none') {
        const smooth = normalizeDeg((Math.atan2(this.absSin, this.absCos) * 180) / Math.PI);
        this.commitHeading(smooth, 'compass-abs');
      }
    } else {
      this.relSeen = true;
      if (this.relFirstDeg === null) {
        this.relFirstDeg = norm;
      } else if (Math.abs(shortestAngleDelta(this.relFirstDeg, norm)) >= 3.5) {
        this.relMoving = true;
        this.relLastChangeMs = nowMs;
      }
      if (!this.relHasSample) {
        this.relSin = Math.sin(rad);
        this.relCos = Math.cos(rad);
        this.relHasSample = true;
      } else {
        this.relSin = this.relSin * 0.72 + Math.sin(rad) * 0.28;
        this.relCos = this.relCos * 0.72 + Math.cos(rad) * 0.28;
      }

      // Only use relative compass if absolute compass isn't actively moving
      if (!this.absMoving && (this.relMoving || this.activeSource === 'none')) {
        const smooth = normalizeDeg((Math.atan2(this.relSin, this.relCos) * 180) / Math.PI);
        this.commitHeading(smooth, 'compass-rel');
      }
    }
  }

  private commitHeading(rawDeg: number, source: HeadingSource): void {
    const prevRel = this.relativeHeadingDeg;
    this.rawHeadingDeg = normalizeDeg(rawDeg);
    this.activeSource = source;

    const nextRel =
      source === 'gyro'
        ? normalizeDeg(this.gyroYawDeg)
        : normalizeDeg(this.rawHeadingDeg - this.headingOffsetDeg);

    // Keep gyro yaw aligned when compass IS actively updating so seamless handoff works
    if (source === 'compass-abs' || source === 'compass-rel') {
      this.gyroYawDeg = nextRel;
    }

    if (Math.abs(shortestAngleDelta(prevRel, nextRel)) >= 1.2) {
      this.relativeHeadingDeg = nextRel;
      this.callbacks.onHeading(nextRel, source, this.getDiagnostics());
    }
  }

  public async requestPermissions(): Promise<boolean> {
    let granted = true;
    try {
      if (typeof DeviceMotionEvent !== 'undefined') {
        const dm = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
        if (typeof dm?.requestPermission === 'function') {
          const res = await dm.requestPermission();
          if (res !== 'granted') granted = false;
        }
      }
      if (typeof DeviceOrientationEvent !== 'undefined') {
        const doEvt = DeviceOrientationEvent as unknown as {
          requestPermission?: () => Promise<string>;
        };
        if (typeof doEvt?.requestPermission === 'function') {
          const res = await doEvt.requestPermission();
          if (res !== 'granted') granted = false;
        }
      }
    } catch {
      // Android Chrome auto-grants over HTTPS without requestPermission
    }
    this.permissionState = granted ? 'granted' : 'denied';
    this.emitDiagnostics();
    return granted;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastMotionPerfMs = 0;
    this.motionWindowStartMs = performance.now();
    this.motionCount = 0;
    this.stepArmed = true;

    const onAbs = (e: DeviceOrientationEvent) => {
      const webkit = (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading;
      if (typeof webkit === 'number' && Number.isFinite(webkit)) {
        this.updateCompass(webkit, true, performance.now());
      } else if (typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
        // W3C alpha increases counter-clockwise -> compass heading (clockwise from north) = 360 - alpha
        this.updateCompass(360 - e.alpha, true, performance.now());
      }
    };

    const onRel = (e: DeviceOrientationEvent) => {
      const webkit = (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading;
      if (typeof webkit === 'number' && Number.isFinite(webkit)) {
        this.updateCompass(webkit, true, performance.now());
      } else if (typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
        this.updateCompass(360 - e.alpha, false, performance.now());
      }
    };

    const onMotion = (e: DeviceMotionEvent) => {
      const now = performance.now();
      const dt =
        this.lastMotionPerfMs > 0
          ? Math.min(0.12, Math.max(0.002, (now - this.lastMotionPerfMs) / 1000))
          : 0.02;
      this.lastMotionPerfMs = now;

      this.motionCount += 1;
      if (now - this.motionWindowStartMs >= 1000) {
        this.motionSampleHz = this.motionCount;
        this.motionCount = 0;
        this.motionWindowStartMs = now;
      }

      // 1. Update gravity/UP vector for orientation-independent yaw projection
      const acc = e.accelerationIncludingGravity;
      if (acc && acc.x !== null && acc.y !== null && acc.z !== null) {
        this.accelSeen = true;
        if (!this.gravInit) {
          this.gravX = acc.x;
          this.gravY = acc.y;
          this.gravZ = acc.z;
          this.gravInit = true;
        } else {
          this.gravX = this.gravX * 0.9 + acc.x * 0.1;
          this.gravY = this.gravY * 0.9 + acc.y * 0.1;
          this.gravZ = this.gravZ * 0.9 + acc.z * 0.1;
        }

        // Hysteresis pocket step detector
        const mag = Math.hypot(acc.x, acc.y, acc.z);
        this.gravMag = this.gravMag * 0.92 + mag * 0.08;
        const linearDelta = mag - this.gravMag;

        if (linearDelta < 0.55) {
          this.stepArmed = true;
        }
        if (this.stepArmed && linearDelta > 1.42 && now - this.lastStepPerfMs > 290) {
          this.stepArmed = false;
          this.lastStepPerfMs = now;
          this.callbacks.onStep(this.relativeHeadingDeg);
        }
      }

      // 2. 3D Gravity-Projected Gyroscope Yaw Integration
      // W3C mapping: beta = rotX, gamma = rotY, alpha = rotZ (deg/s)
      const rot = e.rotationRate;
      if (
        rot &&
        typeof rot.alpha === 'number' &&
        typeof rot.beta === 'number' &&
        typeof rot.gamma === 'number' &&
        Number.isFinite(rot.alpha) &&
        Number.isFinite(rot.beta) &&
        Number.isFinite(rot.gamma)
      ) {
        this.gyroSeen = true;
        const gLen = Math.hypot(this.gravX, this.gravY, this.gravZ) || 9.81;
        const ux = this.gravX / gLen;
        const uy = this.gravY / gLen;
        const uz = this.gravZ / gLen;

        // Turning RIGHT (clockwise from above) produces NEGATIVE rotation around UP vector
        const yawRateDegSec = -(rot.beta * ux + rot.gamma * uy + rot.alpha * uz);

        // Deadband suppresses tiny gyro bias drift while standing still
        if (Math.abs(yawRateDegSec) > 3.2) {
          this.gyroMoving = true;
          this.gyroLastMoveMs = now;

          const compassRecentlyLive =
            (this.absMoving && now - this.absLastChangeMs < 1500) ||
            (this.relMoving && now - this.relLastChangeMs < 1500);

          // Integrate gyro yaw continuously, and take over immediately whenever compass is missing or frozen!
          this.gyroYawDeg = normalizeDeg(this.gyroYawDeg + yawRateDegSec * dt);
          if (!compassRecentlyLive) {
            this.rawHeadingDeg = this.gyroYawDeg;
            this.commitHeading(this.gyroYawDeg, 'gyro');
          }
        } else if (now - this.gyroLastMoveMs > 3000) {
          this.gyroMoving = false;
        }
      }
    };

    window.addEventListener('deviceorientationabsolute', onAbs as EventListener, true);
    window.addEventListener('deviceorientation', onRel, true);
    window.addEventListener('devicemotion', onMotion, true);

    this.cleanupFns.push(() => {
      window.removeEventListener('deviceorientationabsolute', onAbs as EventListener, true);
      window.removeEventListener('deviceorientation', onRel, true);
      window.removeEventListener('devicemotion', onMotion, true);
    });

    this.diagTimer = window.setInterval(() => {
      this.emitDiagnostics();
    }, 900);
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];
    if (this.diagTimer !== null) {
      window.clearInterval(this.diagTimer);
      this.diagTimer = null;
    }
    this.emitDiagnostics();
  }
}
