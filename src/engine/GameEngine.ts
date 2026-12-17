import * as THREE from 'three';
import { TERRAINS } from '../data/terrains';
import { DIFFICULTIES, DifficultyProfile, EffectiveTruckStats, TRUCKS, getEffectiveTruckStats, truckModelOf } from '../data/trucks';
import {
  CameraMode,
  Gear,
  HudTelemetry,
  LevelConfig,
  MissionResult,
  SettingsData,
  TerrainType,
  TruckClassId,
  TruckModel,
  TruckCustomisation,
  TruckUpgrades,
} from '../data/types';
import { triggerHaptic } from '../utils/storage';
import { audioEngine } from './AudioEngine';
import { PostFx, createPostFx } from './Environment';
import { softSprite } from './Textures';
import { BuiltTruck, buildTruckModel } from './TruckBuilder';
import { BuiltWorld, RouteSample, buildWorldForLevel } from './WorldBuilder';

export interface DrivingInputs {
  steer: number; // -1 (left) to +1 (right)
  throttle: number; // 0..1
  brake: number; // 0..1
}

interface PendingFail {
  reason: string;
  timer: number;
  mode: 'crash' | 'fall' | 'roll' | 'other';
}

const G = 9.81;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Peak launch acceleration (m/s^2) each class can deliver on flat ground. Heavier trucks pick up speed slowly. */
const LAUNCH_ACCEL: Record<TruckModel, number> = {
  small: 1.9,
  medium: 1.35,
  heavy: 1.0,
};
/** Share of tyre grip each class can turn into drive (6x6 heavies drive more wheels than vans). */
const TRACTION_FACTOR: Record<TruckModel, number> = { small: 0.6, medium: 0.7, heavy: 0.95 };
/** Minimum net pull (m/s^2) at full throttle inside a mud pit, so no truck gets permanently stuck. */
const MUD_CRAWL_ACCEL = 0.25;
const WHEEL_RADIUS: Record<TruckModel, number> = { small: 0.44, medium: 0.52, heavy: 0.62 };

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private postFx: PostFx | null = null;

  private level: LevelConfig;
  private settings: SettingsData;
  private stats: EffectiveTruckStats;
  private model: TruckModel;
  private baseEnginePower: number;
  private diff: DifficultyProfile;
  private lastFailMode: PendingFail['mode'] | null = null;
  private lastFailReason = '';
  private revivesUsed = 0;
  private hiddenPaused = false;
  private world: BuiltWorld;
  private truck: BuiltTruck;
  private wheelbase: number;
  private totalMass: number;

  // Vehicle state
  private pos = new THREE.Vector3();
  private heading = 0; // radians, 0 = -Z
  private speed = 0; // signed m/s (+ forward, - reverse)
  private lateralVel = 0;
  private steerAngle = 0;
  private throttleApplied = 0;
  private brakeApplied = 0;
  private pitch = 0;
  private suspPitch = 0;
  private suspRoll = 0;
  private suspBounce = 0;
  private wheelSpin = 0;
  private trailerHeading = 0;
  private rpm = 0.25;

  // Gear system
  private gear: Gear = 'F';
  private shiftingTo: Gear | null = null;
  private shiftTimer = 0;
  private shiftWarning: string | null = null;
  private shiftWarnTimer = 0;

  // Condition
  private fuelPct = 100;
  private damagePct = 0;
  private cargoPct = 100;
  private collisionCooldown = 0;
  private headlightsOn = false;
  private cameraMode: CameraMode = 'third_person';
  private introTimer = 2.2;
  private victoryOrbit = false;
  private victoryTimer = 0;
  private tipTimer = 0;
  private tipRisk = 0;
  private impactFlash = 0;
  private shake = 0;
  private falling = false;
  private fallVy = 0;
  private fallVx = 0;
  private fallVz = 0;
  private rollAnim = 0;
  private scraping = false;
  private pendingFail: PendingFail | null = null;
  private controlsLocked = false;

  // Mission state
  private currentSampleIdx = 2;
  private elapsedSec = 0;
  private parkingHoldTimer = 0;
  private statusBanner: string | null = null;
  private bannerTimer = 0;
  private finished = false;
  private paused = false;
  private lastTerrain: TerrainType;

  // Spray
  private sprayPoints: THREE.Points | null = null;
  private sprayPositions: Float32Array | null = null;
  private sprayCursor = 0;

  private inputs: DrivingInputs = { steer: 0, throttle: 0, brake: 0 };

  private onTelemetry: (t: HudTelemetry) => void;
  private onComplete: (r: MissionResult) => void;
  private rafId: number | null = null;
  private lastTime = 0;
  private hudEmitAccum = 0;
  private disposed = false;
  private qaHook = false;
  public qaDbg: Record<string, number> = {};
  private maxDt = 0.05; // QA: ?qaDt=0.3 lets slow software renderers advance the simulation faster

  private camPosSmooth = new THREE.Vector3();
  private camLookSmooth = new THREE.Vector3();
  private cabinView = false;

  constructor(params: {
    container: HTMLElement;
    level: LevelConfig;
    truckId: TruckClassId;
    customisation: TruckCustomisation;
    upgrades: TruckUpgrades;
    settings: SettingsData;
    onTelemetry: (t: HudTelemetry) => void;
    onComplete: (r: MissionResult) => void;
  }) {
    this.container = params.container;
    this.settings = params.settings;
    this.diff = DIFFICULTIES[params.settings.difficulty] ?? DIFFICULTIES.normal;
    // Difficulty reshapes the mission itself: less time, more traffic
    this.level = {
      ...params.level,
      timeLimitSec:
        params.level.timeLimitSec !== null ? Math.round(params.level.timeLimitSec * this.diff.timeLimitMult) : null,
      trafficCount: params.level.trafficCount > 0 ? params.level.trafficCount + this.diff.extraTraffic : 0,
    };

    this.model = truckModelOf(params.truckId);
    this.onTelemetry = params.onTelemetry;
    this.onComplete = params.onComplete;
    this.cameraMode = params.settings.defaultCamera;
    this.stats = getEffectiveTruckStats(params.truckId, params.upgrades, params.customisation);
    this.wheelbase = TRUCKS[params.truckId].baseStats.wheelbase;
    this.baseEnginePower = TRUCKS[params.truckId].baseStats.enginePower;
    this.totalMass = this.stats.massKg + this.level.cargoWeightTons * 1000 + (this.level.hasTrailer ? 2500 : 0);
    this.lastTerrain = this.level.terrain;

    const q = this.settings.graphicsQuality;
    const touchDevice =
      typeof navigator !== 'undefined' &&
      (navigator.maxTouchPoints > 0 || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));
    // Phone GPUs choke on a full device-pixel framebuffer. Cap harder on touch than on desktop.
    const pixelRatio = touchDevice
      ? q === 'low'
        ? 1
        : Math.min(window.devicePixelRatio || 1, q === 'medium' ? 1.25 : 1.5)
      : q === 'low'
        ? Math.min(window.devicePixelRatio, 1)
        : q === 'medium'
          ? Math.min(window.devicePixelRatio, 1.5)
          : Math.min(window.devicePixelRatio, 2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !touchDevice && q === 'medium',
      powerPreference: touchDevice ? 'default' : 'high-performance',
      alpha: false,
      stencil: false,
      failIfMajorPerformanceCaveat: false,
    });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    this.renderer.shadowMap.enabled = q !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, this.container.clientWidth / Math.max(1, this.container.clientHeight), 0.15, 1500);
    this.scene.add(this.camera);

    this.world = buildWorldForLevel(this.scene, this.level, q, this.renderer);
    this.renderer.toneMappingExposure = this.world.atmosphere.exposure;

    this.truck = buildTruckModel(params.truckId, params.customisation, {
      withTrailer: this.level.hasTrailer,
      enableSpotLights: q !== 'low',
    });
    this.scene.add(this.truck.root);
    if (this.truck.trailerGroup) this.scene.add(this.truck.trailerGroup);

    if (q === 'high') {
      this.postFx = createPostFx(this.renderer, this.scene, this.camera, this.container.clientWidth, this.container.clientHeight, pixelRatio);
      this.postFx.bloom.strength = this.level.weather === 'night' ? 0.6 : 0.26;
    }

    // tyre spray (mud / snow / dust)
    if (q !== 'low') {
      const sprayCount = 110;
      this.sprayPositions = new Float32Array(sprayCount * 3);
      for (let i = 0; i < sprayCount; i++) this.sprayPositions[i * 3 + 1] = -999;
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
      const color = this.level.terrain === 'snow' ? 0xf1f5f9 : this.level.terrain === 'mud' ? 0x5c3d22 : 0xd6b48a;
      this.sprayPoints = new THREE.Points(
        sGeo,
        new THREE.PointsMaterial({ map: softSprite(), color, size: 0.9, transparent: true, opacity: 0.5, depthWrite: false })
      );
      this.sprayPoints.frustumCulled = false;
      this.scene.add(this.sprayPoints);
    }

    this.pos.copy(this.world.startPos);
    this.heading = this.world.startHeading;
    this.trailerHeading = this.heading;
    this.truck.root.position.copy(this.pos);
    this.truck.root.rotation.y = this.heading;

    // QA helper: open the page with ?startT=0.45 to begin partway along the route (bridges, tunnels, cliffs)
    const qaStart = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('startT') : null;
    if (qaStart) {
      const idx = Math.floor(clamp(parseFloat(qaStart) || 0, 0, 0.95) * (this.world.samples.length - 1));
      const s0 = this.world.samples[idx];
      this.pos.copy(s0.point);
      this.heading = Math.atan2(-s0.tangent.x, -s0.tangent.z);
      this.trailerHeading = this.heading;
      this.currentSampleIdx = idx;
      this.introTimer = 0;
    }

    const qaDt = typeof window !== 'undefined' ? parseFloat(new URLSearchParams(window.location.search).get('qaDt') || '') : NaN;
    if (Number.isFinite(qaDt)) this.maxDt = clamp(qaDt, 0.01, 0.5);
    const qaSpeed = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('qaSpeed') : null;
    if (qaSpeed) this.speed = parseFloat(qaSpeed) || 0; // QA: start already moving (m/s) to test crashes and falls

    if (qaStart || qaSpeed) {
      this.qaHook = true;
      (window as unknown as Record<string, unknown>).__tj = this; // QA only (needs ?startT / ?qaSpeed)
    }

    this.setHeadlights(this.level.weather === 'night' || this.level.weather === 'fog' || this.level.weather === 'rain');

    this.camPosSmooth.copy(this.pos).add(new THREE.Vector3(8, 6, 12));
    this.camLookSmooth.copy(this.pos).add(new THREE.Vector3(0, 1.5, 0));
    this.showBanner(`LEVEL ${this.level.id}: ${this.level.name.toUpperCase()}`, 2.6);

    audioEngine.setVolumes(this.settings.soundVolume, this.settings.musicVolume);
    audioEngine.startDrivingLoop(this.level.weather);

    window.addEventListener('resize', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  /* ------------------------------------------------------------------------------------ public API */

  public setInputs(partial: Partial<DrivingInputs>): void {
    if (partial.steer !== undefined) this.inputs.steer = clamp(partial.steer, -1, 1);
    if (partial.throttle !== undefined) {
      this.inputs.throttle = clamp(partial.throttle, 0, 1);
      if (this.inputs.throttle > 0.1 && this.introTimer > 0.15) this.introTimer = 0;
    }
    if (partial.brake !== undefined) this.inputs.brake = clamp(partial.brake, 0, 1);
  }

  public requestGear(target: Gear): void {
    if (this.finished || this.paused || this.controlsLocked) return;
    if (target === this.gear && !this.shiftingTo) return;
    const kmh = this.speed * 3.6;
    if (target === 'R' && this.gear !== 'R' && kmh > 4.2) {
      this.warnShift('Brake to a stop before engaging Reverse (R)');
      return;
    }
    if (target === 'F' && this.gear !== 'F' && kmh < -4.2) {
      this.warnShift('Brake to a stop before engaging Forward (F)');
      return;
    }
    this.shiftingTo = target;
    this.shiftTimer = 0.34; // gearbox delay: no drive torque while shifting
    this.shiftWarning = null;
    audioEngine.playGearShift();
    triggerHaptic(this.settings.hapticsEnabled, 22);
  }

  private warnShift(msg: string): void {
    this.shiftWarning = msg;
    this.shiftWarnTimer = 2.0;
    triggerHaptic(this.settings.hapticsEnabled, [15, 30, 15]);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.introTimer = 0;
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['third_person', 'cabin', 'cinematic'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.setCameraMode(next);
    return next;
  }

  public setHeadlights(on: boolean): void {
    this.headlightsOn = on;
    this.truck.headlightCones.forEach((c) => (c.visible = on));
    this.truck.headlightSpots.forEach((s) => (s.intensity = on ? (this.level.weather === 'night' ? 110 : 48) : 0));
  }

  public toggleHeadlights(): boolean {
    this.setHeadlights(!this.headlightsOn);
    return this.headlightsOn;
  }

  public honkHorn(): void {
    audioEngine.playHorn();
    triggerHaptic(this.settings.hapticsEnabled, 30);
  }

  public setPaused(p: boolean): void {
    this.paused = p;
    if (p) audioEngine.stopDrivingLoop();
    else if (!this.finished && !this.pendingFail) {
      audioEngine.startDrivingLoop(this.level.weather);
      this.lastTime = performance.now();
    }
  }

  public updateSettings(s: SettingsData): void {
    this.settings = s;
    audioEngine.setVolumes(s.soundVolume, s.musicVolume);
  }

  /** True when the last failure can be undone with a "second chance" (one per run). */
  public canRevive(): boolean {
    return this.finished && !this.victoryOrbit && this.lastFailMode !== null && this.revivesUsed < 1;
  }

  /**
   * Second chance (granted after a rewarded ad): put the truck back on the road a little behind
   * where it failed, patch it up and continue the same run.
   */
  public revive(): boolean {
    if (!this.canRevive()) return false;
    this.revivesUsed++;
    const samples = this.world.samples;
    // step back ~12 m so the truck is not facing the wall / edge it just hit
    let idx = this.currentSampleIdx;
    const back = samples[idx].dist - 12;
    while (idx > 2 && samples[idx].dist > back) idx--;
    const s0 = samples[idx];
    this.pos.copy(s0.point);
    this.heading = Math.atan2(-s0.tangent.x, -s0.tangent.z);
    this.trailerHeading = this.heading;
    this.currentSampleIdx = idx;

    this.speed = 0;
    this.lateralVel = 0;
    this.steerAngle = 0;
    this.throttleApplied = 0;
    this.brakeApplied = 0;
    this.pitch = 0;
    this.suspPitch = 0;
    this.suspRoll = 0;
    this.suspBounce = 0;
    this.falling = false;
    this.fallVx = this.fallVy = this.fallVz = 0;
    this.rollAnim = 0;
    this.tipTimer = 0;
    this.tipRisk = 0;
    this.scraping = false;
    this.impactFlash = 0;
    this.shake = 0;
    this.gear = 'F';
    this.shiftingTo = null;
    this.collisionCooldown = 1.5;

    this.damagePct = Math.min(this.damagePct, 55);
    this.cargoPct = Math.max(this.cargoPct, 45);
    this.fuelPct = Math.max(this.fuelPct, 40);
    if (this.level.timeLimitSec !== null && this.elapsedSec > this.level.timeLimitSec - 40) {
      this.level = { ...this.level, timeLimitSec: Math.ceil(this.elapsedSec + 45) };
    }

    this.pendingFail = null;
    this.lastFailMode = null;
    this.finished = false;
    this.controlsLocked = false;
    this.camPosSmooth.copy(this.pos).add(new THREE.Vector3(Math.sin(this.heading) * 10, 5, Math.cos(this.heading) * 10));
    this.camLookSmooth.copy(this.pos);
    this.showBanner('SECOND CHANCE! DRIVE CAREFULLY', 2.4);
    audioEngine.startDrivingLoop(this.level.weather);
    this.lastTime = performance.now();
    return true;
  }

  public get lastFailureReason(): string {
    return this.lastFailReason;
  }

  /** Stop rendering entirely while the app is in the background (saves battery / avoids ANR). */
  private handleVisibility = (): void => {
    if (document.hidden) {
      if (this.rafId !== null) cancelAnimationFrame(this.rafId);
      this.rafId = null;
      this.hiddenPaused = true;
      audioEngine.stopDrivingLoop();
    } else if (this.hiddenPaused && !this.disposed) {
      this.hiddenPaused = false;
      this.lastTime = performance.now();
      if (!this.paused && !this.finished && !this.pendingFail) audioEngine.startDrivingLoop(this.level.weather);
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  private showBanner(text: string, duration = 2.2): void {
    this.statusBanner = text;
    this.bannerTimer = duration;
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postFx?.setSize(w, h, this.renderer.getPixelRatio());
  };

  private findClosestSample(): { sample: RouteSample; lateral: number } {
    const samples = this.world.samples;
    const lo = Math.max(0, this.currentSampleIdx - 18);
    const hi = Math.min(samples.length - 1, this.currentSampleIdx + 24);
    let best = this.currentSampleIdx;
    let bestD = Infinity;
    for (let i = lo; i <= hi; i++) {
      const sp = samples[i].point;
      const dx = this.pos.x - sp.x;
      const dz = this.pos.z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) {
        bestD = d2;
        best = i;
      }
    }
    this.currentSampleIdx = best;
    const sample = samples[best];
    const lateral = (this.pos.x - sample.point.x) * sample.right.x + (this.pos.z - sample.point.z) * sample.right.z;
    return { sample, lateral };
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(this.maxDt, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (!this.paused) this.stepSimulation(dt);
    if (this.postFx) this.postFx.composer.render();
    else this.renderer.render(this.scene, this.camera);
  };

  /* ---------------------------------------------------------------------------------- physics step */

  private stepSimulation(dt: number): void {
    this.introTimer = Math.max(0, this.introTimer - dt);
    this.impactFlash = Math.max(0, this.impactFlash - dt * 1.6);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) this.statusBanner = null;
    }
    if (this.shiftWarnTimer > 0) {
      this.shiftWarnTimer = Math.max(0, this.shiftWarnTimer - dt);
      if (this.shiftWarnTimer === 0) this.shiftWarning = null;
    }

    const beacon = this.world.destZoneMesh.getObjectByName('zoneBeacon');
    if (beacon) {
      beacon.rotation.z += dt * 1.4;
      beacon.position.y = 5.8 + Math.sin(performance.now() * 0.003) * 0.65;
    }
    if (this.truck.beaconLight) this.truck.beaconLight.rotation.y += dt * 7;

    if (this.victoryOrbit) {
      this.victoryTimer += dt;
      this.world.update(dt, this.pos, this.camera);
      this.updateTraffic(dt, false);
      this.updateCamera(dt);
      return;
    }
    if (this.finished) return;

    this.elapsedSec += dt;

    if (this.pendingFail) {
      this.pendingFail.timer -= dt;
      if (this.pendingFail.timer <= 0) {
        this.finishFail();
        return;
      }
    }

    if (this.shiftingTo) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= 0) {
        this.gear = this.shiftingTo;
        this.shiftingTo = null;
      }
    }

    // ---- falling off a cliff: plain ballistic motion, no driving
    if (this.falling) {
      this.stepFall(dt);
      this.world.update(dt, this.pos, this.camera);
      this.updateTraffic(dt, false);
      this.applyTruckTransform(dt);
      this.updateCamera(dt);
      return;
    }

    const live = !this.pendingFail;
    const { sample, lateral } = this.findClosestSample();
    const terrainCfg = TERRAINS[sample.terrain];

    const forwardVec = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    const flatTan = new THREE.Vector3(sample.tangent.x, 0, sample.tangent.z).normalize();
    const slopeSin = clamp(sample.tangent.y * forwardVec.dot(flatTan), -0.4, 0.4);
    const slopeDegrees = Math.asin(slopeSin) * (180 / Math.PI);

    // ---- surface coefficients: terrain x weather x mud pit / ice patch x tyres
    let surfaceGrip = terrainCfg.grip * (0.78 + (this.stats.grip / 100) * 0.34);
    let rollingDrag = terrainCfg.rollingDrag;
    let brakingFactor = terrainCfg.brakingFactor;
    if (this.level.weather === 'rain') { surfaceGrip *= 0.86; brakingFactor *= 0.85; }
    else if (this.level.weather === 'snow') { surfaceGrip *= 0.82; brakingFactor *= 0.8; }
    let isStuckInMud = false;
    if (sample.isMudPit) {
      surfaceGrip *= 0.72;
      rollingDrag += 0.085;
      if (Math.abs(this.speed) < 3.2) isStuckInMud = true;
    }
    if (sample.isIcePatch) { surfaceGrip *= 0.52; brakingFactor *= 0.54; }
    const halfRoad = sample.width * 0.5;
    if (Math.abs(lateral) > halfRoad - 0.6) { rollingDrag += 0.055; surfaceGrip *= 0.78; }

    // ---- inputs with ramping: pedals are never instantaneous
    this.controlsLocked = !live;
    const inThrottle = this.shiftingTo || this.fuelPct <= 0 || this.controlsLocked ? 0 : this.inputs.throttle;
    const inBrake = this.controlsLocked ? 1 : this.inputs.brake;
    this.throttleApplied += clamp(inThrottle - this.throttleApplied, -3 * dt, 1.15 * dt);
    this.brakeApplied += clamp(inBrake - this.brakeApplied, -4 * dt, 2.8 * dt);

    // ---- longitudinal dynamics (power-limited engine, launch-limited, traction-limited)
    const mass = this.totalMass;
    const maxFwd = (this.stats.maxSpeedKmh / 3.6) * (1 - terrainCfg.mudSlowdown * (sample.isMudPit ? 1.15 : 0.45));
    const maxRev = this.stats.maxReverseKmh / 3.6;
    const absV = Math.abs(this.speed);
    const pEff = this.stats.powerKw * 1000 * 0.82;
    // Engine upgrades raise launch pull too (not only top speed), up to +30% at max level.
    const engineUpgradeFactor = clamp(this.stats.enginePower / this.baseEnginePower, 1, 1.3);
    const aLimit = LAUNCH_ACCEL[this.model] * clamp(Math.pow(8500 / mass, 0.25), 0.6, 1.2) * engineUpgradeFactor;
    const aPower = pEff / (Math.max(absV, 1.0) * mass);
    const slopeAlong = this.gear === 'R' ? -slopeSin : slopeSin;
    // aLimit is the *net* launch feel. The drivetrain must also overcome rolling resistance, otherwise
    // heavy trucks (aLimit ~0.8) could never move in mud pits where rolling drag is ~1.5 m/s^2.
    const rollingResist = rollingDrag * G;
    const aNet = Math.min(0.3 * G, aLimit + G * Math.max(0, slopeAlong)) * (this.gear === 'R' ? 0.55 : 1);
    let aEng = Math.min(aPower, aNet + rollingResist);
    let aTraction = surfaceGrip * G * TRACTION_FACTOR[this.model];
    // never a soft-lock: at full throttle any truck can at least crawl forward out of a mud pit, even uphill
    if (sample.isMudPit) {
      aTraction = Math.max(aTraction, (rollingResist + G * Math.max(0, slopeAlong) + MUD_CRAWL_ACCEL) / 0.85);
    }
    let wheelspin = false;
    if (aEng > aTraction) { aEng = aTraction * 0.85; wheelspin = this.throttleApplied > 0.5; }
    aEng *= this.throttleApplied;

    let accel = -G * slopeSin; // gravity along the slope
    if (this.gear === 'F' && !this.shiftingTo) {
      const limiter = clamp((maxFwd - this.speed) / (0.12 * maxFwd), 0, 1);
      accel += aEng * limiter;
      if (this.speed > maxFwd) accel -= (this.speed - maxFwd) * 1.2;
    } else if (this.gear === 'R' && !this.shiftingTo) {
      const limiter = clamp((maxRev + this.speed) / (0.15 * maxRev), 0, 1);
      accel -= aEng * limiter; // reverse gear reduction is already applied in aNet
      if (-this.speed > maxRev) accel += (-this.speed - maxRev) * 1.5;
    }
    const prevSpeed = this.speed;
    this.speed += accel * dt;

    // decelerations that act against the direction of travel (never reverse the motion)
    const massRef = clamp(Math.pow(8500 / mass, 0.3), 0.6, 1.2);
    let decel = rollingDrag * G + (0.5 * 1.2 * 0.75 * (this.truck.width * this.truck.length * 0.35) * this.speed * this.speed) / mass;
    if (this.gear !== 'N' && this.throttleApplied < 0.05 && !this.shiftingTo) {
      decel += (0.25 + 0.5 * Math.min(1, absV / Math.max(5, maxFwd))) * massRef; // engine braking
    }
    const maxBrake = (3.8 + (this.stats.braking / 100) * 3.4) * Math.pow(8500 / mass, 0.28) * brakingFactor;
    const brakeDecel = this.brakeApplied * maxBrake;
    decel += brakeDecel;
    if (this.qaHook) {
      this.qaDbg = { slopeSin, aEng, accel, decel, aTraction, surfaceGrip, maxFwd, aPower, aLimit, brakeDecel, lateral, off: Math.abs(lateral), half: halfRoad, mass };
    }
    const dv = decel * dt;
    if (Math.abs(this.speed) <= dv) this.speed = 0;
    else this.speed -= Math.sign(this.speed) * dv;

    // parking hold (no creeping on flat ground, brake holds on slopes)
    if (this.speed !== 0 && Math.abs(this.speed) < 0.35 && this.throttleApplied < 0.04 && this.gear !== 'N') {
      if (Math.abs(slopeSin) < 0.06 || this.brakeApplied > 0.3) this.speed = 0;
    }
    if (this.brakeApplied > 0.15 && Math.abs(this.speed) < 0.4 && !(this.gear !== 'N' && this.throttleApplied > 0.1)) this.speed = 0;
    if (Math.sign(prevSpeed) !== Math.sign(this.speed) && this.brakeApplied > 0.15 && Math.abs(prevSpeed) < 2.2) this.speed = 0;

    // ---- steering: bicycle model limited by tyre grip (understeer) and by rollover
    const speedKmh = Math.abs(this.speed) * 3.6;
    const steerTarget = clamp(this.controlsLocked ? 0 : this.inputs.steer * this.settings.steeringSensitivity, -1, 1);
    const steerRate = (1.9 + (this.stats.handling / 100) * 1.9) * (Math.abs(steerTarget) < Math.abs(this.steerAngle) ? 1.5 : 1);
    this.steerAngle += clamp(steerTarget - this.steerAngle, -steerRate * dt, steerRate * dt);
    const maxSteerRad = lerp(0.6, 0.13, Math.pow(clamp(speedKmh / 70, 0, 1), 0.8));
    const yawDesired = -(this.speed * Math.tan(this.steerAngle * maxSteerRad)) / this.wheelbase;
    const aLatMax = surfaceGrip * G * 0.62 * (0.85 + (this.stats.handling / 100) * 0.3);
    const yawLimit = aLatMax / Math.max(Math.abs(this.speed), 0.5);
    const yaw = clamp(yawDesired, -yawLimit, yawLimit);
    const excess = Math.abs(yawDesired) - yawLimit;
    if (excess > 0) {
      this.lateralVel += Math.sign(yawDesired) * Math.min(excess, 0.6) * Math.abs(this.speed) * 4.4 * dt; // slides wide
    }
    this.lateralVel *= Math.exp(-dt * (1.4 + surfaceGrip * 3.6));
    this.heading += yaw * dt;
    const isSlipping =
      Math.abs(this.lateralVel) > 0.9 || wheelspin || (this.brakeApplied > 0.7 && surfaceGrip < 0.5 && absV > 5) || (sample.isIcePatch && speedKmh > 18);

    // rollover physics: lateral acceleration vs. the truck's tipping limit (cargo raises the centre of gravity)
    const latAccel = Math.abs(this.speed * yaw);
    const latSigned = -this.speed * yaw;
    const cargoRatio = clamp(this.level.cargoWeightTons / this.stats.cargoCapacityTons, 0, 1.3);
    const rollLimit = (6.6 - 2.6 * cargoRatio) * this.stats.suspensionStability * (this.model === 'small' ? 1.05 : 1);
    this.tipRisk += (clamp(latAccel / rollLimit, 0, 1.4) - this.tipRisk) * Math.min(1, dt * 6);
    if (live) {
      if (latAccel > rollLimit) this.tipTimer += dt * (latAccel / rollLimit) * 1.4;
      else this.tipTimer = Math.max(0, this.tipTimer - dt * 1.5);
      if (this.tipTimer > 1.0) {
        this.beginFail('Your truck rolled over! Slow down in corners, especially with heavy cargo.', 1.3, 'roll');
      }
    }

    // ---- integrate
    this.pos.x += -Math.sin(this.heading) * this.speed * dt + Math.cos(this.heading) * this.lateralVel * dt;
    this.pos.z += -Math.cos(this.heading) * this.speed * dt - Math.sin(this.heading) * this.lateralVel * dt;

    const cur = this.findClosestSample();
    const curSample = cur.sample;
    let lat = cur.lateral;

    // ---- road edges: guardrail, rock wall, soft shoulder or cliff
    this.scraping = false;
    const tw = this.truck.width * 0.5;
    const half = curSample.width * 0.5;
    const side = lat >= 0 ? 1 : -1;
    const edge = side > 0 ? curSample.rightEdge : curSample.leftEdge;
    const off = Math.abs(lat);
    if (live) {
      if (edge === 'cliff') {
        if (off > half + 1.5) {
          this.startFall(side, curSample);
        }
      } else if (edge === 'guard' || edge === 'wall') {
        const limit =
          edge === 'guard'
            ? curSample.isBridge ? half - 0.05 - tw : half + 0.25 - tw
            : curSample.isTunnel ? half + 0.7 - tw : half + 1.4 - tw;
        if (off > limit) {
          const label = edge === 'guard' ? (curSample.isBridge ? 'Bridge parapet' : 'Guardrail') : curSample.isTunnel ? 'Tunnel wall' : 'Rock wall';
          this.hitBarrier(curSample, side, limit, label, dt);
          lat = side * limit;
        }
      } else if (off > half + 6.5) {
        const clampSide = side * (half + 6.5);
        this.pos.x = curSample.point.x + curSample.right.x * clampSide;
        this.pos.z = curSample.point.z + curSample.right.z * clampSide;
        this.speed *= Math.exp(-2.5 * dt); // thick brush slows the truck (time based, not per frame)
      }
    }

    // ---- static obstacles + traffic (two collision circles: nose and tail)
    if (live && !this.falling) {
      this.collideObstacles(forwardVec);
      this.updateTraffic(dt, true);
    } else {
      this.updateTraffic(dt, false);
    }

    // ---- ground following + bumps
    if (!this.falling) {
      const wrecked = this.pendingFail?.mode === 'crash' || this.pendingFail?.mode === 'roll';
      // The body stays planted on the axles. A sine bump here made the truck hop on every surface.
      this.suspBounce = 0;
      // on the pavement follow the road; beyond its edge follow the terrain profile so the truck never hovers
      let targetY = curSample.point.y;
      if (Math.abs(lat) > half && !wrecked) {
        const offY = this.world.groundOffset(this.currentSampleIdx, lat >= 0 ? 1 : -1, Math.abs(lat) - half);
        // a fresh impact must not drop the chassis into the ditch beside the pavement
        targetY += this.collisionCooldown > 0 ? Math.max(0, offY) : offY;
      }
      if (wrecked) {
        // plant the wreck on the road deck; the roll animation lifts the mesh onto its side
        this.suspBounce = Math.max(0, this.suspBounce);
        this.pitch = clamp(this.pitch, -0.1, 0.18);
        if (this.pos.y < curSample.point.y) this.pos.y = curSample.point.y;
        else this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 10);
      } else {
        this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 14);
      }
    }

    // ---- suspension attitude
    const longAccel = (this.speed - prevSpeed) / dt;
    this.suspPitch += (clamp(longAccel * 0.012, -0.07, 0.07) - this.suspPitch) * Math.min(1, dt * 8);
    this.suspRoll += (clamp((latSigned / rollLimit) * 0.2, -0.3, 0.3) - this.suspRoll) * Math.min(1, dt * 6);
    this.pitch += (Math.asin(slopeSin) - this.pitch) * Math.min(1, dt * 8);
    if (this.pendingFail?.mode === 'roll') this.rollAnim = Math.min(1.7, this.rollAnim + dt * 2.2);

    // ---- cargo, fuel, limits
    const rollAngleDeg = Math.abs(this.suspRoll * (180 / Math.PI)) * 2.2;
    if (this.level.isFragile && terrainCfg.bumpiness > 0.22 && speedKmh > 38) {
      this.cargoPct = Math.max(0, this.cargoPct - dt * 2.8 * (1 / this.stats.suspensionStability));
    }
    if (this.scraping && Math.abs(this.speed) > 3) {
      this.damagePct = Math.min(100, this.damagePct + dt * 2.5 * this.diff.damageMult * (1 - this.stats.damageReduction));
      this.shake = Math.max(this.shake, 0.25);
    }
    this.fuelPct = Math.max(
      0,
      this.fuelPct - (0.045 + this.throttleApplied * 0.24) * (1 + this.level.cargoWeightTons / 45) * (140 / this.stats.fuelCapacityLiters) * this.diff.fuelMult * dt
    );
    if (live) {
      if (this.fuelPct <= 0 && Math.abs(this.speed) < 0.2) { this.beginFail('Out of fuel! Upgrade Fuel Efficiency in the Garage.', 0.2, 'other'); }
      else if (this.level.timeLimitSec !== null && this.elapsedSec >= this.level.timeLimitSec) { this.beginFail('Time expired before reaching the destination!', 0.2, 'other'); }
      else if (this.damagePct >= 100) { this.beginFail('Your truck was wrecked! Total damage reached 100%.', 1.0, 'crash'); }
      else if (this.level.isFragile && this.cargoPct <= 10) { this.beginFail('Fragile cargo was destroyed in transit!', 0.4, 'other'); }
    }
    if ((this.pendingFail?.mode === 'crash' || this.pendingFail?.mode === 'roll') && !this.falling && this.pos.y < curSample.point.y) {
      this.pos.y = curSample.point.y;
      this.suspBounce = Math.max(0, this.suspBounce);
    }
    if (curSample.terrain !== this.lastTerrain) {
      this.lastTerrain = curSample.terrain;
      this.showBanner(`ENTERING ${TERRAINS[curSample.terrain].name.toUpperCase()}`, 2.4);
    }

    // ---- RPM from a simulated 6-speed automatic (sawtooth between shifts)
    const ratio = clamp(absV / Math.max(5, maxFwd), 0, 1);
    const gi = Math.min(5, Math.floor(ratio * 6));
    let rpmTarget = absV < 1 ? 0.25 + this.throttleApplied * 0.4 : 0.3 + 0.55 * (ratio * 6 - gi) + this.throttleApplied * 0.14;
    if (this.gear === 'N') rpmTarget = 0.25 + this.throttleApplied * 0.65;
    if (this.shiftingTo) rpmTarget *= 0.7;
    this.rpm += (clamp(rpmTarget, 0.2, 1) - this.rpm) * Math.min(1, dt * 9);

    this.applyTruckTransform(dt);
    this.updateParticles(dt, speedKmh, curSample.terrain);

    // ---- checkpoints
    for (const cp of this.world.checkpoints) {
      if (!cp.hit && live && this.pos.distanceTo(cp.position) < curSample.width * 0.72 + 2.5) {
        cp.hit = true;
        audioEngine.playCheckpoint();
        triggerHaptic(this.settings.hapticsEnabled, 25);
        cp.mesh.visible = false;
        this.showBanner(`CHECKPOINT ${cp.index} / ${this.world.checkpoints.length}`, 1.6);
      }
    }

    // ---- destination bay
    const destDist = this.pos.distanceTo(this.world.destPos);
    const inParkingZone = destDist < 5.8;
    let parkingAlignmentOk = false;
    let parkingDirectionHint: string | null = null;
    if (live && inParkingZone) {
      const headingDelta = Math.abs(Math.atan2(Math.sin(this.heading - this.world.destHeading), Math.cos(this.heading - this.world.destHeading)));
      if (this.level.requireReversePark) {
        const backingAligned = headingDelta < 0.72 && this.gear === 'R';
        const facingOut = Math.abs(headingDelta - Math.PI) < 0.78;
        parkingAlignmentOk = backingAligned || facingOut;
        parkingDirectionHint = !parkingAlignmentOk ? 'Shift to R and reverse cleanly into the dock!' : speedKmh > 2.8 ? 'Hold Brake to complete reverse dock!' : 'Holding steady... Unloading!';
      } else {
        parkingAlignmentOk = headingDelta < 0.85 || Math.abs(headingDelta - Math.PI) < 0.85;
        parkingDirectionHint = speedKmh > 2.8 ? 'Apply Brake to stop inside bay!' : 'Securing delivery...';
      }
      if (parkingAlignmentOk && speedKmh < 3.2) {
        this.parkingHoldTimer += dt;
        if (this.parkingHoldTimer >= 1.05) {
          this.completeMission(destDist);
          return;
        }
      } else this.parkingHoldTimer = Math.max(0, this.parkingHoldTimer - dt * 1.5);
    } else {
      this.parkingHoldTimer = 0;
      if (live && destDist < 26 && this.level.requireReversePark) parkingDirectionHint = 'Pull past bay, stop, shift to R & reverse in!';
    }

    this.world.update(dt, this.pos, this.camera);
    this.updateCamera(dt);

    audioEngine.updateDriving({
      rpmRatio: this.rpm,
      throttle: this.throttleApplied,
      brake: this.brakeApplied,
      speedKmh,
      isSlipping,
      isReversing: this.gear === 'R',
      dt,
    });

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      const distRemaining = Math.max(0, Math.round(this.world.totalLength - curSample.dist));
      this.onTelemetry({
        speedKmh: Math.round(speedKmh),
        rpmRatio: this.rpm,
        gear: this.gear,
        shiftingTo: this.shiftingTo,
        shiftWarning: this.shiftWarning,
        fuelPct: Math.round(this.fuelPct),
        damagePct: Math.round(this.damagePct),
        cargoPct: Math.round(this.cargoPct),
        distanceRemainingM: Math.min(distRemaining, Math.round(destDist)),
        totalDistanceM: Math.round(this.world.totalLength),
        elapsedSec: this.elapsedSec,
        timeRemainingSec: this.level.timeLimitSec !== null ? Math.max(0, this.level.timeLimitSec - this.elapsedSec) : null,
        checkpointsHit: this.world.checkpoints.filter((c) => c.hit).length,
        totalCheckpoints: this.world.checkpoints.length,
        inParkingZone,
        parkingProgress: Math.min(1, this.parkingHoldTimer / 1.05),
        parkingAlignmentOk,
        parkingDirectionHint,
        currentTerrain: curSample.terrain,
        slopeDegrees: Math.round(slopeDegrees),
        headlightsOn: this.headlightsOn,
        cameraMode: this.cameraMode,
        rollAngleDeg: Math.round(rollAngleDeg),
        isStuckInMud,
        isSlipping,
        steerAngleNorm: this.steerAngle,
        statusBanner: this.statusBanner,
        tipRisk: this.tipRisk,
        impactFlash: this.impactFlash,
        isFalling: this.falling,
      });
    }
  }

  /* -------------------------------------------------------------------------------------- collisions */

  private fatalSpeedFor(label: string): number {
    const m = this.diff.fatalSpeedMult;
    if (label === 'Traffic vehicle') return 6 * m; // m/s relative (~22 km/h on Easy-ish)
    if (label === 'Rock wall' || label === 'Tunnel wall') return 7 * m;
    return 8 * m; // ~29 km/h into a fixed object ends the run (less on Normal/Hard)
  }

  /** Applies hull / cargo damage for an impact and ends the mission if it was a fatal crash. */
  private applyCollisionImpact(impactMs: number, label: string): void {
    if (impactMs < 1.2) return;
    if (this.collisionCooldown > 0) return;
    this.collisionCooldown = 0.5;

    const raw = clamp(impactMs * impactMs * 0.42, 3, 100);
    const dmg = raw * this.diff.damageMult * (1 - this.stats.damageReduction);
    this.damagePct = Math.min(100, this.damagePct + dmg);
    this.cargoPct = Math.max(0, this.cargoPct - (this.level.isFragile ? raw * 1.55 : raw * 0.45));
    this.impactFlash = Math.min(1, impactMs / 9);
    this.shake = Math.min(1, impactMs / 8);
    audioEngine.playCollision(Math.min(1, impactMs / 12));
    triggerHaptic(this.settings.vibrationEnabled, [35, 25, 45]);
    this.showBanner(`IMPACT: ${label.toUpperCase()} (-${Math.round(dmg)}% HULL)`, 1.6);

    if (impactMs >= this.fatalSpeedFor(label)) {
      this.damagePct = 100;
      this.beginFail(`Fatal crash! You hit a ${label.toLowerCase()} at ${Math.round(impactMs * 3.6)} km/h.`, 1.1, 'crash');
    }
  }

  private hitBarrier(sample: RouteSample, side: number, limit: number, label: string, dt: number): void {
    // push the truck back inside the barrier and reflect the velocity component that points into it
    const corrected = sample.point.clone().addScaledVector(sample.right, side * limit);
    const forward = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    const right = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
    this.pos.x = corrected.x;
    this.pos.z = corrected.z;
    const vel = forward.clone().multiplyScalar(this.speed).addScaledVector(right, this.lateralVel);
    const inward = sample.right.clone().multiplyScalar(-side);
    const vn = vel.dot(inward);
    if (vn < 0) {
      this.applyCollisionImpact(-vn, label);
      vel.addScaledVector(inward, -vn * 1.15);
    }
    vel.multiplyScalar(Math.exp(-0.45 * dt)); // scraping friction (time based)
    this.speed = vel.dot(forward);
    this.lateralVel = vel.dot(right);
    // nudge the nose back along the road (glancing blow)
    const roadYaw = Math.atan2(-sample.tangent.x, -sample.tangent.z);
    const diff = Math.atan2(Math.sin(roadYaw - this.heading), Math.cos(roadYaw - this.heading));
    this.heading += diff * (1 - Math.exp(-3 * dt));
    this.scraping = true;
  }

  private collideObstacles(forward: THREE.Vector3): void {
    const r = this.truck.width * 0.52;
    const offsets = [this.truck.length * 0.3, -this.truck.length * 0.3];
    for (const obs of this.world.obstacles) {
      if (Math.abs(obs.x - this.pos.x) > 14 || Math.abs(obs.z - this.pos.z) > 14) continue;
      for (const off of offsets) {
        const cx = this.pos.x + forward.x * off;
        const cz = this.pos.z + forward.z * off;
        const dx = cx - obs.x;
        const dz = cz - obs.z;
        const minD = r + obs.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const nz = dz / d;
          this.pos.x += nx * (minD - d + 0.05);
          this.pos.z += nz * (minD - d + 0.05);
          this.resolveHit(nx, nz, 0, 0, 1.2, obs.label);
        }
      }
    }
  }

  /** Reflects the truck velocity about a collision normal (nx,nz) against something moving at (ovx,ovz). */
  private resolveHit(nx: number, nz: number, ovx: number, ovz: number, restitutionScale: number, label: string): void {
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    const vx = fx * this.speed + rx * this.lateralVel - ovx;
    const vz = fz * this.speed + rz * this.lateralVel - ovz;
    const vn = vx * nx + vz * nz;
    if (vn >= 0) return;
    this.applyCollisionImpact(-vn, label);
    const k = -vn * restitutionScale;
    const nvx = fx * this.speed + rx * this.lateralVel + nx * k;
    const nvz = fz * this.speed + rz * this.lateralVel + nz * k;
    this.speed = nvx * fx + nvz * fz;
    this.lateralVel = nvx * rx + nvz * rz;
  }

  private updateTraffic(dt: number, collide: boolean): void {
    const samples = this.world.samples;
    const total = Math.max(1, this.world.totalLength);
    const forward = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    const r = this.truck.width * 0.52;
    const player = this.findClosestSample();
    const playerDist = player.sample.dist;
    const flash = 0.45 + 0.55 * Math.abs(Math.sin(performance.now() * 0.014));
    for (const car of this.world.traffic) {
      // Right-lane traffic travels with the player (positive lane offset). If it is closing
      // on the truck from behind, it brakes, flashes its headlights, and waits to be passed
      // instead of driving through the rear bumper.
      const previewIdx = Math.min(samples.length - 1, Math.max(0, Math.floor(car.t * (samples.length - 1))));
      const carDist = samples[previewIdx].dist;
      const sameWay = car.direction === 1 && car.laneOffset > 0;
      const along = playerDist - carDist; // > 0: player is ahead of this car
      const inLane = Math.abs(player.lateral - car.laneOffset) < 3.6;
      const stopGap = this.truck.length * 0.55 + car.radius + 2.2;
      if (sameWay && inLane && along > -2 && along < 26) {
        const urgency = clamp((stopGap + 7 - along) / 7, 0, 1);
        car.speed = Math.max(0, car.speed - dt * (5 + urgency * 16));
        if (along < stopGap) car.speed = 0;
        car.waiting = true;
      } else if (car.waiting && (along > 12 || along < -4 || !inLane)) {
        car.waiting = false;
      }
      if (!car.waiting) {
        car.speed += (car.baseSpeed - car.speed) * Math.min(1, dt * 0.7);
      }
      if (car.headlight) car.headlight.emissiveIntensity = car.waiting ? 1.4 + flash * 4.2 : 1.5;

      car.t += (car.direction * car.speed * dt) / total;
      if (car.t > 0.9) car.t = 0.1;
      if (car.t < 0.1) car.t = 0.9;
      const s = samples[Math.min(samples.length - 1, Math.max(0, Math.floor(car.t * (samples.length - 1))))];
      const cp = s.point.clone().addScaledVector(s.right, car.laneOffset);
      // hard stop: never place a yielding car inside the truck's rear
      if (car.waiting) {
        const rearX = this.pos.x - forward.x * (this.truck.length * 0.5);
        const rearZ = this.pos.z - forward.z * (this.truck.length * 0.5);
        const bx = cp.x - rearX;
        const bz = cp.z - rearZ;
        const behind = bx * forward.x + bz * forward.z < 1.2;
        const close = bx * bx + bz * bz < (stopGap + 1) * (stopGap + 1);
        if (behind && close) {
          const push = stopGap - Math.sqrt(Math.max(0.01, bx * bx + bz * bz));
          if (push > 0) {
            cp.addScaledVector(s.tangent, -car.direction * push);
            car.speed = 0;
          }
        }
      }
      car.mesh.position.set(cp.x, cp.y + 0.02, cp.z);
      car.mesh.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z) + (car.direction === 1 ? 0 : Math.PI);
      if (!collide || car.waiting) continue;
      const cvx = s.tangent.x * car.direction * car.speed;
      const cvz = s.tangent.z * car.direction * car.speed;
      for (const off of [this.truck.length * 0.3, -this.truck.length * 0.3]) {
        const cx = this.pos.x + forward.x * off;
        const cz = this.pos.z + forward.z * off;
        const dx = cx - cp.x;
        const dz = cz - cp.z;
        const minD = r + car.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const nz = dz / d;
          this.pos.x += nx * (minD - d + 0.1);
          this.pos.z += nz * (minD - d + 0.1);
          this.resolveHit(nx, nz, cvx, cvz, 0.6, 'Traffic vehicle');
        }
      }
    }
  }

  /* ---------------------------------------------------------------------------- falling / failing */

  private startFall(side: number, sample: RouteSample): void {
    if (this.falling) return;
    this.falling = true;
    this.fallVy = 0;
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    this.fallVx = fx * this.speed * 0.8 + sample.right.x * side * 3;
    this.fallVz = fz * this.speed * 0.8 + sample.right.z * side * 3;
    this.rollAnim = 0;
    this.shake = 1;
    this.showBanner('OFF THE EDGE!', 2.5);
    audioEngine.playCollision(1);
    triggerHaptic(this.settings.vibrationEnabled, [60, 30, 90]);
    this.pendingFail = { reason: 'Your truck fell off the mountain!', timer: 2.4, mode: 'fall' };
    audioEngine.stopDrivingLoop();
  }

  private stepFall(dt: number): void {
    this.fallVy -= 21 * dt;
    this.pos.x += this.fallVx * dt;
    this.pos.z += this.fallVz * dt;
    this.pos.y += this.fallVy * dt;
    this.pitch = Math.min(0.9, this.pitch + dt * 0.55);
    this.rollAnim = Math.min(2.6, this.rollAnim + dt * 1.3);
    this.suspBounce *= 0.9;
    if (this.pendingFail) {
      this.pendingFail.timer -= dt;
      if (this.pendingFail.timer <= 0 || this.fallVy < -26) this.finishFail();
    }
  }

  private beginFail(reason: string, delay: number, mode: PendingFail['mode']): void {
    if (this.pendingFail || this.finished) return;
    this.pendingFail = { reason, timer: delay, mode };
    if (mode !== 'other') {
      audioEngine.stopDrivingLoop();
      audioEngine.playCollision(1);
      triggerHaptic(this.settings.vibrationEnabled, [80, 40, 120]);
      this.shake = 1;
      this.impactFlash = 1;
    }
  }

  private finishFail(): void {
    if (this.finished || !this.pendingFail) return;
    this.finished = true;
    const reason = this.pendingFail.reason;
    this.lastFailMode = this.pendingFail.mode;
    this.lastFailReason = reason;
    audioEngine.stopDrivingLoop();
    this.onComplete({
      levelId: this.level.id,
      success: false,
      failReason: reason,
      stars: 0,
      timeSec: Math.round(this.elapsedSec),
      damagePct: Math.round(this.damagePct),
      cargoPct: Math.round(this.cargoPct),
      parkingPrecisionPct: 0,
      checkpointsHit: this.world.checkpoints.filter((c) => c.hit).length,
      totalCheckpoints: this.world.checkpoints.length,
      baseCoins: 0,
      starBonusCoins: 0,
      cleanBonusCoins: 0,
      totalCoinsEarned: 0,
      isNewBest: false,
    });
  }

  /* ---------------------------------------------------------------------------------------- visuals */

  private applyTruckTransform(dt: number): void {
    const root = this.truck.root;
    const rolling = this.pendingFail?.mode === 'roll';
    // Roll around the centre line drops the high side through the road. Lift by the
    // wheel track so the contact patch stays on the surface.
    const rollLift = rolling ? Math.abs(Math.sin(this.rollAnim)) * (this.truck.width * 0.5 + 0.28) : 0;
    root.position.set(this.pos.x, this.pos.y + rollLift, this.pos.z);
    root.rotation.order = 'YXZ';
    root.rotation.y = this.heading;
    root.rotation.x = this.pitch;
    root.rotation.z = rolling || this.falling ? this.rollAnim : 0;
    this.truck.bodyGroup.position.y = this.suspBounce;
    this.truck.bodyGroup.rotation.x = this.suspPitch;
    this.truck.bodyGroup.rotation.z = this.suspRoll;

    this.wheelSpin += (this.speed * dt) / WHEEL_RADIUS[this.model];
    this.truck.allWheelSpinners.forEach((w) => (w.rotation.x = -this.wheelSpin));
    this.truck.frontWheelPivots.forEach((p) => (p.rotation.y = -this.steerAngle * 0.5));
    this.truck.cabinSteerWheel.rotation.z = -this.steerAngle * 2.2;

    this.truck.brakeLightMats.forEach((m) => (m.emissiveIntensity = this.brakeApplied > 0.1 ? 2.6 : 0.35));
    this.truck.reverseLightMats.forEach((m) => (m.emissiveIntensity = this.gear === 'R' ? 2.4 : 0));

    if (this.truck.trailerGroup) {
      this.truck.root.updateMatrixWorld(true);
      const hitchWorld = this.truck.hitchPoint.clone().applyMatrix4(this.truck.root.matrixWorld);
      const trailerLen = 5.4;
      const angleDiff = Math.atan2(Math.sin(this.heading - this.trailerHeading), Math.cos(this.heading - this.trailerHeading));
      this.trailerHeading += (this.speed / trailerLen) * Math.sin(angleDiff) * dt * 1.15;
      if (Math.abs(angleDiff) > 1.15) this.trailerHeading = this.heading - clamp(angleDiff, -1.15, 1.15);
      this.truck.trailerGroup.position.copy(hitchWorld);
      this.truck.trailerGroup.rotation.order = 'YXZ';
      this.truck.trailerGroup.rotation.y = this.trailerHeading;
      this.truck.trailerGroup.rotation.x = this.pitch * 0.7;
      this.truck.trailerGroup.rotation.z = root.rotation.z;
      this.truck.trailerWheels.forEach((tw) => (tw.rotation.x = -this.wheelSpin));
    }
  }

  private updateParticles(_dt: number, speedKmh: number, terrain: TerrainType): void {
    if (this.sprayPoints && this.sprayPositions && speedKmh > 6 && (terrain === 'mud' || terrain === 'snow' || terrain === 'desert')) {
      const count = this.sprayPositions.length / 3;
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? -1 : 1;
        const idx = this.sprayCursor % count;
        this.sprayCursor++;
        const back = this.truck.length * 0.42;
        const sideOff = side * this.truck.width * 0.45;
        this.sprayPositions[idx * 3] = this.pos.x + Math.sin(this.heading) * back + Math.cos(this.heading) * sideOff + (Math.random() - 0.5) * 0.6;
        this.sprayPositions[idx * 3 + 1] = this.pos.y + 0.3 + Math.random() * 0.7;
        this.sprayPositions[idx * 3 + 2] = this.pos.z + Math.cos(this.heading) * back - Math.sin(this.heading) * sideOff + (Math.random() - 0.5) * 0.6;
      }
      (this.sprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  /** Cabin view sits inside the shell. Hide the dark glass and stop the cab from shadowing the eye. */
  private applyCabinView(on: boolean): void {
    if (on === this.cabinView) return;
    this.cabinView = on;
    this.camera.near = on ? 0.05 : 0.15;
    this.camera.updateProjectionMatrix();
    for (const glass of this.truck.cabGlass) glass.visible = !on;
    this.truck.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (on) {
        mesh.userData.castBeforeCabin = mesh.castShadow;
        mesh.castShadow = false;
      } else if (mesh.userData.castBeforeCabin !== undefined) {
        mesh.castShadow = Boolean(mesh.userData.castBeforeCabin);
      }
    });
  }

  private updateCamera(dt: number): void {
    const distScale = this.settings.cameraDistance || 1.0;
    const speedKmh = Math.abs(this.speed) * 3.6;
    const targetFov = 58 + clamp(speedKmh / 80, 0, 1) * 9;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 3);
    this.camera.updateProjectionMatrix();
    this.applyCabinView(this.cameraMode === 'cabin' && this.introTimer <= 0 && !this.victoryOrbit);

    if (this.victoryOrbit) {
      const a = this.heading + this.victoryTimer * 0.75 + 0.6;
      this.camera.position.set(this.pos.x + Math.sin(a) * 13, this.pos.y + 5.2, this.pos.z + Math.cos(a) * 13);
      this.camera.lookAt(this.pos.x, this.pos.y + 1.8, this.pos.z);
      return;
    }

    if (this.introTimer > 0 || this.cameraMode === 'cinematic') {
      const t = this.introTimer > 0 ? (2.2 - this.introTimer) * 0.6 : this.elapsedSec * 0.42;
      const angle = this.heading + 0.55 + Math.sin(t) * 0.85;
      const radius = 12.5 * distScale;
      const target = new THREE.Vector3(this.pos.x + Math.sin(angle) * radius, this.pos.y + 5.4, this.pos.z + Math.cos(angle) * radius);
      this.camPosSmooth.lerp(target, Math.min(1, dt * 4.5));
      this.camLookSmooth.lerp(new THREE.Vector3(this.pos.x, this.pos.y + 1.8, this.pos.z), Math.min(1, dt * 6));
      this.camera.position.copy(this.camPosSmooth);
      this.camera.lookAt(this.camLookSmooth);
      return;
    }

    if (this.cameraMode === 'cabin') {
      const eye = new THREE.Vector3();
      this.truck.cabinCameraAnchor.getWorldPosition(eye);
      const look = new THREE.Vector3(-Math.sin(this.heading), Math.sin(this.pitch) - 0.07, -Math.cos(this.heading));
      this.camera.position.copy(eye);
      this.camera.lookAt(eye.clone().addScaledVector(look, 24));
      return;
    }

    const back = (10.4 + (this.level.hasTrailer ? 3.8 : 0)) * distScale;
    const height = 4.5 * distScale;
    const target = new THREE.Vector3(this.pos.x + Math.sin(this.heading) * back, this.pos.y + height, this.pos.z + Math.cos(this.heading) * back);
    const lookAhead = this.gear === 'R' ? 2.5 : -10;
    const look = new THREE.Vector3(this.pos.x + Math.sin(this.heading) * lookAhead, this.pos.y + 2.0, this.pos.z + Math.cos(this.heading) * lookAhead);
    this.camPosSmooth.lerp(target, Math.min(1, dt * 6.5));
    this.camLookSmooth.lerp(look, Math.min(1, dt * 9.5));
    this.camera.position.copy(this.camPosSmooth);
    if (this.shake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.4;
    }
    this.camera.lookAt(this.camLookSmooth);
  }

  /* -------------------------------------------------------------------------------------- mission end */

  private completeMission(finalDistFromCenter: number): void {
    this.finished = true;
    this.victoryOrbit = true;
    audioEngine.stopDrivingLoop();
    audioEngine.playMissionComplete();
    triggerHaptic(this.settings.hapticsEnabled, [40, 40, 90]);

    const checkpointsHit = this.world.checkpoints.filter((c) => c.hit).length;
    const parkingPrecisionPct = Math.round(clamp((1 - finalDistFromCenter / 6.2) * 100, 40, 100));

    let stars = 1;
    const fragile = this.level.isFragile;
    const goodDamage = this.damagePct <= this.diff.goodDamage;
    const greatDamage = this.damagePct <= this.diff.greatDamage;
    const goodCargo = this.cargoPct >= (fragile ? 80 : 70);
    const greatCargo = this.cargoPct >= (fragile ? 92 : 85);
    const goodTime = this.elapsedSec <= this.level.parTimeSec * this.diff.goodTimeMult;
    const greatTime = this.elapsedSec <= this.level.parTimeSec * this.diff.greatTimeMult;
    const nearlyAll = checkpointsHit >= Math.max(0, this.world.checkpoints.length - 1);
    const allCheckpoints = checkpointsHit >= this.world.checkpoints.length;
    if (goodDamage && goodCargo && (goodTime || nearlyAll)) stars = 2;
    if (greatDamage && greatCargo && greatTime && allCheckpoints) stars = 3;

    const rm = this.diff.rewardMult * (this.revivesUsed > 0 ? 0.75 : 1); // a revived run pays a bit less
    const baseCoins = Math.round(this.level.baseRewardCoins * rm);
    const starBonusCoins = Math.round(stars * 90 * rm);
    const cleanBonusCoins = this.damagePct <= 5 ? Math.round(120 * rm) : 0;

    setTimeout(() => {
      if (this.disposed) return;
      this.onComplete({
        levelId: this.level.id,
        success: true,
        stars,
        timeSec: Math.round(this.elapsedSec),
        damagePct: Math.round(this.damagePct),
        cargoPct: Math.round(this.cargoPct),
        parkingPrecisionPct,
        checkpointsHit,
        totalCheckpoints: this.world.checkpoints.length,
        baseCoins,
        starBonusCoins,
        cleanBonusCoins,
        totalCoinsEarned: baseCoins + starBonusCoins + cleanBonusCoins,
        isNewBest: false,
      });
    }, 1150);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    audioEngine.stopDrivingLoop();
    this.postFx?.dispose();
    this.world.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) this.container.removeChild(this.renderer.domElement);
  }
}
