import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { TerrainType, WeatherType } from '../data/types';

/* -------------------------------------------------------------------------------------------------
 * Sky, atmosphere presets, reflection environment and post-processing.
 * ------------------------------------------------------------------------------------------------- */

export interface Atmosphere {
  top: THREE.Color;
  horizon: THREE.Color;
  ground: THREE.Color;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  envIntensity: number;
  cloudCover: number;
  haze: number;
  night: number;
  fogDensity: number;
  exposure: number;
}

function sunVector(elevationDeg: number, azimuthDeg: number): THREE.Vector3 {
  const el = (elevationDeg * Math.PI) / 180;
  const az = (azimuthDeg * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
}

export function getAtmosphere(weather: WeatherType, terrain: TerrainType, seed: number): Atmosphere {
  const az = (seed * 47) % 360;
  const c = (hex: string): THREE.Color => new THREE.Color(hex);

  if (weather === 'night') {
    return {
      top: c('#02040c'), horizon: c('#0c1730'), ground: c('#05070d'),
      sunDir: sunVector(32, az), sunColor: c('#8fa6d9'), sunIntensity: 0.45,
      hemiSky: c('#2b4170'), hemiGround: c('#101624'), hemiIntensity: 0.5,
      envIntensity: 0.32, cloudCover: 0.25, haze: 0.25, night: 1, fogDensity: 0.0075, exposure: 1.3,
    };
  }
  if (weather === 'rain') {
    return {
      top: c('#3d4753'), horizon: c('#7b8794'), ground: c('#4a5058'),
      sunDir: sunVector(40, az), sunColor: c('#cfd8e3'), sunIntensity: 0.9,
      hemiSky: c('#9fb0c2'), hemiGround: c('#404a45'), hemiIntensity: 0.75,
      envIntensity: 0.55, cloudCover: 0.97, haze: 0.6, night: 0, fogDensity: 0.0085, exposure: 1.05,
    };
  }
  if (weather === 'snow') {
    return {
      top: c('#7f93a8'), horizon: c('#d5dee8'), ground: c('#dfe7ef'),
      sunDir: sunVector(34, az), sunColor: c('#eef3fa'), sunIntensity: 1.2,
      hemiSky: c('#c4d2e2'), hemiGround: c('#e6edf5'), hemiIntensity: 0.95,
      envIntensity: 0.7, cloudCover: 0.88, haze: 0.7, night: 0, fogDensity: 0.0095, exposure: 1.0,
    };
  }
  if (weather === 'fog') {
    return {
      top: c('#93a5b6'), horizon: c('#c7d1da'), ground: c('#aab5bf'),
      sunDir: sunVector(30, az), sunColor: c('#f2f5f8'), sunIntensity: 1.0,
      hemiSky: c('#b7c5d3'), hemiGround: c('#7f8a85'), hemiIntensity: 0.9,
      envIntensity: 0.6, cloudCover: 0.7, haze: 0.95, night: 0, fogDensity: 0.0145, exposure: 1.05,
    };
  }
  if (terrain === 'desert') {
    return {
      top: c('#2f78c4'), horizon: c('#f0d7a6'), ground: c('#c99b63'),
      sunDir: sunVector(52, az), sunColor: c('#fff0d2'), sunIntensity: 3.4,
      hemiSky: c('#cfe0f5'), hemiGround: c('#b88a55'), hemiIntensity: 0.55,
      envIntensity: 0.6, cloudCover: 0.2, haze: 0.5, night: 0, fogDensity: 0.0024, exposure: 0.95,
    };
  }
  return {
    top: c('#2d6bd1'), horizon: c(terrain === 'mountain' ? '#c3d7ea' : '#bcd8f0'), ground: c('#5a7a4a'),
    sunDir: sunVector(terrain === 'mountain' ? 36 : 42, az), sunColor: c('#fff4e0'), sunIntensity: 3.2,
    hemiSky: c('#bcd4f2'), hemiGround: c('#4b5a3a'), hemiIntensity: 0.5,
    envIntensity: 0.55, cloudCover: terrain === 'mountain' ? 0.55 : 0.42, haze: 0.35, night: 0,
    fogDensity: terrain === 'mountain' ? 0.0028 : 0.0021, exposure: 0.95,
  };
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // always at the far plane
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 groundColor;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform float cloudCover;
uniform float haze;
uniform float night;
uniform float time;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.3, 1.0);
  vec3 col = mix(horizonColor, topColor, pow(max(h, 0.0), 0.5));
  col = mix(col, groundColor, smoothstep(0.0, -0.12, d.y));

  vec3 sd = normalize(sunDir);
  float s = max(dot(d, sd), 0.0);
  float glow = pow(s, 6.0) * 0.18 + pow(s, 28.0) * 0.3;
  col += sunColor * glow * (1.0 - night * 0.9) * (1.0 - cloudCover * 0.6);
  float disc = smoothstep(0.9993, 0.9998, s);
  col += sunColor * disc * (night > 0.5 ? 1.2 : 6.0) * (1.0 - cloudCover * 0.75);

  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.18) * 0.7 + vec2(time * 0.006, time * 0.002);
    float c = fbm(uv * 1.5);
    float dens = smoothstep(1.0 - cloudCover, 1.0 - cloudCover + 0.32, c);
    float lit = 0.6 + 0.5 * clamp(dot(vec3(0.0, 1.0, 0.0), sd), 0.0, 1.0);
    vec3 cloudCol = mix(vec3(1.0), vec3(0.5, 0.55, 0.62), cloudCover * 0.8) * lit * (1.0 - night * 0.88);
    cloudCol += sunColor * pow(s, 5.0) * 0.25 * (1.0 - night);
    col = mix(col, cloudCol, dens * smoothstep(0.0, 0.2, d.y) * 0.95);
  }

  if (night > 0.01 && d.y > 0.02) {
    vec2 sp = d.xz / (d.y + 0.3) * 60.0;
    float star = step(0.9972, hash(floor(sp)));
    float tw = 0.6 + 0.4 * sin(time * 2.0 + hash(floor(sp)) * 40.0);
    col += vec3(star * tw) * night * smoothstep(0.02, 0.3, d.y) * (1.0 - cloudCover * 0.8);
  }

  col = mix(col, horizonColor, haze * (1.0 - smoothstep(0.0, 0.32, h)));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SkyDome {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private time = 0;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color() },
        horizonColor: { value: new THREE.Color() },
        groundColor: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunColor: { value: new THREE.Color() },
        cloudCover: { value: 0.4 },
        haze: { value: 0.3 },
        night: { value: 0 },
        time: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(800, 40, 20), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  apply(a: Atmosphere): void {
    const u = this.material.uniforms;
    u.topColor.value.copy(a.top);
    u.horizonColor.value.copy(a.horizon);
    u.groundColor.value.copy(a.ground);
    u.sunDir.value.copy(a.sunDir);
    u.sunColor.value.copy(a.sunColor);
    u.cloudCover.value = a.cloudCover;
    u.haze.value = a.haze;
    u.night.value = a.night;
  }

  update(cameraPos: THREE.Vector3, dt: number): void {
    this.time += dt;
    this.material.uniforms.time.value = this.time;
    this.mesh.position.copy(cameraPos);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Renders the sky into a PMREM cube so metal, paint, glass and wet roads reflect the real sky. */
export function buildEnvironmentMap(renderer: THREE.WebGLRenderer, a: Atmosphere): THREE.Texture {
  const sky = new SkyDome();
  sky.apply(a);
  const envScene = new THREE.Scene();
  envScene.add(sky.mesh);
  // a little bounce light from the ground so undersides are not black
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(envScene, 0.02);
  pm.dispose();
  sky.dispose();
  return rt.texture;
}

export interface PostFx {
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  setSize: (w: number, h: number, pixelRatio: number) => void;
  dispose: () => void;
}

export function createPostFx(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  pixelRatio: number
): PostFx {
  const target = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.32, 0.6, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return {
    composer,
    bloom,
    setSize: (w, h, pr) => {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
    },
    dispose: () => {
      composer.dispose();
      target.dispose();
    },
  };
}
