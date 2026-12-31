/**
 * SCORCHLINE — WebGL2 Render Engine (12-Technique + High-Efficiency Edition)
 *
 * Features:
 *   - ACES Filmic tone mapping + per-route exposure + subtle warm-highlight /
 *     cool-shadow desert/storm color grading folded into ONE OutputPass (zero extra pass!)
 *   - Texel-snapped PCFShadowMap (`shadow.radius = 3.0` soft penumbra!) with tight
 *     frustum following active car (`±52m` Med, `±68m` High, `±78m` Ultra; off on Low)
 *   - Throttled shadow-map updates for static Garage frames (saves GPU cycles!)
 *   - Half/third-res `UnrealBloomPass` (`threshold: 1.05, strength: 0.42..0.48`)
 *     on Medium/High/Ultra (0 composer passes on Low — HDR additive halos still glow!)
 *   - Capped DPR + `setDynamicRenderScale(scale)` (0.6..1.0) without context recreation
 *   - Instant procedural wasteland PMREM + async Poly Haven 1K HDRI upgrade
 *   - Shared GPU atmosphere uniforms pushed to `MaterialEnhancer` automatically
 *   - `renderFrame(scene, camera, frameDeltaMs?, onBeforeMainPass?)` for planar water reflections
 *   - `getRendererStats()` returning draw calls, triangles, geometries, textures, programs, scale
 */

import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ASSET_BASE_URL, GRAPHICS_PRESETS } from '../core/constants';
import { clamp } from '../core/math';
import type { GraphicsPreset, RouteLightingPalette, Vec3 } from '../core/types';
import { updateSharedAtmosphere } from './MaterialEnhancer';

export type HdriKey =
  | 'wasteland_clouds_1k'
  | 'industrial_sunset_1k'
  | 'desert_clear_1k'
  | 'storm_overcast_1k'
  | 'monsoon_dusk_1k';

export interface RendererStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  renderScale: number;
}

export interface RenderEngineOptions {
  canvas?: HTMLCanvasElement;
  container?: HTMLElement;
  preset?: GraphicsPreset;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onPresetAutoDowngraded?: (nextPreset: GraphicsPreset) => void;
}

const PRESET_DPR_CAP: Readonly<Record<GraphicsPreset, number>> = {
  low: 1.0,
  medium: 1.15,
  high: 1.35,
  ultra: 1.75,
};

const PRESET_BLOOM_SCALE: Readonly<Record<GraphicsPreset, number>> = {
  low: 0,
  medium: 0.35,
  high: 0.5,
  ultra: 0.5,
};

const PRESET_SHADOW_FRUSTUM: Readonly<Record<GraphicsPreset, number>> = {
  low: 0,
  medium: 104, // ±52m tight frustum
  high: 136,   // ±68m
  ultra: 156,  // ±78m
};

const PRESET_SHADOW_SIZE: Readonly<Record<GraphicsPreset, number>> = {
  low: 0,
  medium: 1024,
  high: 2048,
  ultra: 2048,
};

export class RenderEngine {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly headlightLeft: THREE.SpotLight;
  public readonly headlightRight: THREE.SpotLight;

  private preset: GraphicsPreset;
  private container: HTMLElement | null;
  private pmrem: THREE.PMREMGenerator;
  private currentEnvRT: THREE.WebGLRenderTarget | null = null;
  private hdriCache = new Map<string, THREE.WebGLRenderTarget>();
  private hdrLoader = new HDRLoader();
  private activeHdriToken = 0;

  // Dynamic resolution scaling (0.6..1.0)
  private dynamicRenderScale = 1.0;
  private lastSceneDrawCalls = 0;
  private lastSceneTriangles = 0;

  // Efficient half/third-res selective bloom composer
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private useComposer = false;
  private gradeWarm = new THREE.Color(1.04, 1.0, 0.94);
  private gradeCool = new THREE.Color(0.95, 0.98, 1.04);
  private gradeContrast = 1.05;

  // Static-frame shadow throttling (garage idle frames)
  private shadowAutoUpdate = true;
  private staticShadowFrames = 0;

  // Dynamic headlight flag (Night/Storm/Tunnel events)
  private routeWantsHeadlights = false;

  // Rolling frame-time guard for automatic bloom fallback on extreme low-end hardware
  private frameTimeSumMs = 0;
  private frameTimeCount = 0;
  private autoDowngradeCallback?: (nextPreset: GraphicsPreset) => void;

  // Context loss listeners
  private contextLost = false;
  private readonly handleLost: (e: Event) => void;
  private readonly handleRestored: () => void;
  private readonly handleResizeBound: () => void;

  // Scratch vectors (zero-alloc hot loop)
  private readonly _sunDir = new THREE.Vector3(0.55, 0.58, -0.6).normalize();
  private readonly _leadTarget = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _lightMatrix = new THREE.Matrix4();
  private readonly _lightInv = new THREE.Matrix4();

  constructor(options: RenderEngineOptions = {}) {
    this.preset = options.preset ?? 'medium';
    this.container = options.container ?? null;
    this.autoDowngradeCallback = options.onPresetAutoDowngraded;
    const cfg = GRAPHICS_PRESETS[this.preset];

    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: !cfg.bloomEnabled && cfg.antialias,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = cfg.shadowsEnabled && PRESET_SHADOW_SIZE[this.preset] > 0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    if (!options.canvas && this.container) {
      this.container.appendChild(this.renderer.domElement);
    }
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1f140d);
    this.scene.fog = new THREE.FogExp2(0x8e5c39, 0.0014);

    const w = this.getViewportWidth();
    const h = this.getViewportHeight();
    this.camera = new THREE.PerspectiveCamera(62, Math.max(w / Math.max(h, 1), 0.5), 0.25, 5200);

    // Primary shadow-casting sun directional light (soft penumbra radius = 3.0!)
    this.sunLight = new THREE.DirectionalLight(0xffcb8c, 3.0);
    this.sunLight.position.set(80, 95, -90);
    this.sunLight.castShadow = this.renderer.shadowMap.enabled;
    this.sunLight.shadow.radius = 3.0;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight, this.sunLight.target);

    // Warm desert sky / bounce hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(0xdca874, 0x3b2416, 0.95);
    this.scene.add(this.hemiLight);

    // Player headlight SpotLights (only active on High/Ultra + dark/storm events!)
    this.headlightLeft = new THREE.SpotLight(0xffe1a8, 0, 72, Math.PI * 0.21, 0.55, 1.35);
    this.headlightRight = new THREE.SpotLight(0xffe1a8, 0, 72, Math.PI * 0.21, 0.55, 1.35);
    this.scene.add(
      this.headlightLeft,
      this.headlightLeft.target,
      this.headlightRight,
      this.headlightRight.target,
    );

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this.installProceduralEnvironment(0x523c2f, 0xd18a52, 0x3a2417, 0xffd28a);

    this.applyPreset(this.preset);
    this.resize();

    // Context-loss / restore recovery
    this.handleLost = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      options.onContextLost?.();
    };
    this.handleRestored = () => {
      this.contextLost = false;
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.pmrem.compileEquirectangularShader();
      this.installProceduralEnvironment(0x523c2f, 0xd18a52, 0x3a2417, 0xffd28a);
      this.applyPreset(this.preset);
      options.onContextRestored?.();
    };
    this.handleResizeBound = () => this.resize();

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleRestored, false);
    window.addEventListener('resize', this.handleResizeBound);
  }

  private getViewportWidth(): number {
    return this.container?.clientWidth || window.innerWidth || 1280;
  }

  private getViewportHeight(): number {
    return this.container?.clientHeight || window.innerHeight || 720;
  }

  public getPreset(): GraphicsPreset {
    return this.preset;
  }

  public getRenderScale(): number {
    return this.dynamicRenderScale;
  }

  public isContextLost(): boolean {
    return this.contextLost;
  }

  public getRendererStats(): RendererStats {
    const info = this.renderer.info;
    return {
      drawCalls: this.useComposer ? this.lastSceneDrawCalls : info.render.calls,
      triangles: this.useComposer ? this.lastSceneTriangles : info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs ? info.programs.length : 0,
      renderScale: this.dynamicRenderScale,
    };
  }

  /** Smooth dynamic resolution scaling (0.60..1.00) with zero context recreation. */
  public setDynamicRenderScale(scale: number): void {
    const clamped = clamp(scale, 0.6, 1.0);
    if (Math.abs(clamped - this.dynamicRenderScale) < 0.015) return;
    this.dynamicRenderScale = clamped;
    this.resize();
  }

  /** Resize renderer, camera projection, and half-res bloom EffectComposer cleanly. */
  public resize(): void {
    const w = Math.max(1, this.getViewportWidth());
    const h = Math.max(1, this.getViewportHeight());
    const dprCap = PRESET_DPR_CAP[this.preset];
    const nativeDpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const effectiveRatio = Math.max(0.5, nativeDpr * this.dynamicRenderScale);

    this.renderer.setPixelRatio(effectiveRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    if (this.composer) {
      this.composer.setPixelRatio(effectiveRatio);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      const bs = Math.max(0.25, PRESET_BLOOM_SCALE[this.preset] || 0.4);
      const bw = Math.max(64, Math.floor(w * bs));
      const bh = Math.max(64, Math.floor(h * bs));
      this.bloomPass.setSize(bw, bh);
    }
  }

  /** Apply any of the 4 graphics presets dynamically at runtime. */
  public applyPreset(preset: GraphicsPreset): void {
    this.preset = preset;
    const cfg = GRAPHICS_PRESETS[preset];
    const shadowSize = PRESET_SHADOW_SIZE[preset];
    const shadowFrustum = PRESET_SHADOW_FRUSTUM[preset];
    const shadowsOn = cfg.shadowsEnabled && shadowSize > 0;

    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;
    if (shadowsOn) {
      const half = shadowFrustum * 0.5;
      this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.sunLight.shadow.radius = 3.0;
      this.sunLight.shadow.camera.left = -half;
      this.sunLight.shadow.camera.right = half;
      this.sunLight.shadow.camera.top = half;
      this.sunLight.shadow.camera.bottom = -half;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 320;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
      this.renderer.shadowMap.needsUpdate = true;
    }

    // Always comfortably past the 2800..3200m sky dome!
    this.camera.far = preset === 'low' ? 3800 : preset === 'medium' ? 4200 : preset === 'high' ? 4800 : 5400;
    this.camera.updateProjectionMatrix();

    this.refreshHeadlightPower();

    // Half/third-res selective bloom on Medium/High/Ultra (0 composer passes on Low!)
    const bloomScale = PRESET_BLOOM_SCALE[preset];
    if (bloomScale > 0 && (cfg.bloomEnabled || preset === 'medium' || preset === 'high')) {
      this.initComposerSafe(bloomScale);
    } else {
      this.useComposer = false;
    }

    this.resize();
  }

  private initComposerSafe(bloomScale: number): void {
    try {
      const w = Math.max(1, this.getViewportWidth());
      const h = Math.max(1, this.getViewportHeight());
      if (!this.composer) {
        this.composer = new EffectComposer(this.renderer);
        const renderPass = new RenderPass(this.scene, this.camera);
        // Snapshot exact main-scene drawCalls/triangles before OutputPass overwrites info.render!
        const origRender = renderPass.render.bind(renderPass);
        renderPass.render = (r, wb, rb, dt, mask) => {
          origRender(r, wb, rb, dt, mask);
          this.lastSceneDrawCalls = r.info.render.calls;
          this.lastSceneTriangles = r.info.render.triangles;
        };
        this.composer.addPass(renderPass);

        const bw = Math.max(64, Math.floor(w * bloomScale));
        const bh = Math.max(64, Math.floor(h * bloomScale));
        this.bloomPass = new UnrealBloomPass(new THREE.Vector2(bw, bh), 0.44, 0.42, 1.05);
        this.composer.addPass(this.bloomPass);

        this.outputPass = new OutputPass();
        // Inject subtle filmic S-curve + warm-highlight / cool-shadow color grading
        // directly inside OutputPass so there is ZERO extra full-screen pass!
        this.outputPass.uniforms['uGradeWarm'] = { value: this.gradeWarm };
        this.outputPass.uniforms['uGradeCool'] = { value: this.gradeCool };
        this.outputPass.uniforms['uGradeContrast'] = { value: this.gradeContrast };
        this.outputPass.material.fragmentShader = this.outputPass.material.fragmentShader
          .replace(
            'uniform sampler2D tDiffuse;',
            `uniform sampler2D tDiffuse;
uniform vec3 uGradeWarm;
uniform vec3 uGradeCool;
uniform float uGradeContrast;`,
          )
          .replace(
            '#ifdef SRGB_TRANSFER',
            `// Filmic split-tone & gentle S-curve contrast (zero extra pass)
float slLuma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
vec3 slTint = mix(uGradeCool, uGradeWarm, smoothstep(0.18, 0.82, slLuma));
gl_FragColor.rgb *= slTint;
gl_FragColor.rgb = clamp(mix(vec3(0.5), gl_FragColor.rgb, uGradeContrast), 0.0, 1.0);
gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * gl_FragColor.rgb * (3.0 - 2.0 * gl_FragColor.rgb), 0.12);
#ifdef SRGB_TRANSFER`,
          );
        this.outputPass.material.needsUpdate = true;
        this.composer.addPass(this.outputPass);
      } else if (this.bloomPass) {
        this.bloomPass.strength = this.preset === 'medium' ? 0.4 : 0.46;
        this.bloomPass.radius = this.preset === 'medium' ? 0.38 : 0.44;
        this.bloomPass.threshold = 1.05;
        this.bloomPass.setSize(Math.max(64, Math.floor(w * bloomScale)), Math.max(64, Math.floor(h * bloomScale)));
      }
      this.useComposer = true;
    } catch {
      this.useComposer = false;
    }
  }

  /**
   * Build an instant zero-network procedural wasteland environment cubemap via PMREM
   * so chrome superchargers, rims, and clearcoat steel gleam on frame 0.
   */
  public installProceduralEnvironment(
    skyTopHex: number,
    skyHorizonHex: number,
    groundHex: number,
    sunHex: number,
  ): void {
    const envScene = new THREE.Scene();

    const domeGeom = new THREE.SphereGeometry(40, 24, 16);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: new THREE.Color(skyTopHex) },
        uHorizon: { value: new THREE.Color(skyHorizonHex) },
        uGround: { value: new THREE.Color(groundHex) },
        uSun: { value: new THREE.Color(sunHex) },
        uSunDir: { value: this._sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSun;
        uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = h >= 0.0
            ? mix(uHorizon, uTop, pow(h, 0.55))
            : mix(uHorizon * 0.72, uGround, pow(-h, 0.45));
          float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSun * (pow(sunAmt, 16.0) * 0.85 + pow(sunAmt, 96.0) * 2.2);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(domeGeom, domeMat));

    const rt = this.pmrem.fromScene(envScene, 0.02);
    domeGeom.dispose();
    domeMat.dispose();

    if (this.currentEnvRT && !this.isCachedHdri(this.currentEnvRT)) {
      this.currentEnvRT.dispose();
    }
    this.currentEnvRT = rt;
    this.scene.environment = rt.texture;
  }

  private isCachedHdri(rt: THREE.WebGLRenderTarget): boolean {
    for (const v of this.hdriCache.values()) {
      if (v === rt) return true;
    }
    return false;
  }

  /**
   * Async optional upgrade to one of the 5 verified 1K CC0 Poly Haven HDRIs
   * in `public/assets/textures/hdri/`. Safe if offline or missing.
   */
  public loadHDRIEnvironment(hdri: HdriKey | string): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    const url = hdri.includes('/') || hdri.endsWith('.hdr')
      ? hdri
      : `${ASSET_BASE_URL}/textures/hdri/${hdri}.hdr`;

    const cached = this.hdriCache.get(url);
    if (cached) {
      this.currentEnvRT = cached;
      this.scene.environment = cached.texture;
      return Promise.resolve(true);
    }

    const token = ++this.activeHdriToken;
    return new Promise((resolve) => {
      this.hdrLoader.load(
        url,
        (dataTex) => {
          dataTex.mapping = THREE.EquirectangularReflectionMapping;
          const rt = this.pmrem.fromEquirectangular(dataTex);
          dataTex.dispose();
          this.hdriCache.set(url, rt);
          if (token === this.activeHdriToken) {
            if (this.currentEnvRT && !this.isCachedHdri(this.currentEnvRT)) {
              this.currentEnvRT.dispose();
            }
            this.currentEnvRT = rt;
            this.scene.environment = rt.texture;
          }
          resolve(true);
        },
        undefined,
        () => resolve(false),
      );
    });
  }

  /** Configure lighting rig, exposure, fog, color grading, and shared Fresnel/SSS uniforms. */
  public applyRouteLighting(palette: RouteLightingPalette, preferredHdri?: HdriKey): void {
    this._sunDir.set(palette.sunDir[0], palette.sunDir[1], palette.sunDir[2]).normalize();
    this.sunLight.color.setHex(palette.sunColor);
    this.sunLight.intensity = palette.sunIntensity;
    this.hemiLight.color.setHex(palette.hemiSky);
    this.hemiLight.groundColor.setHex(palette.hemiGround);
    this.hemiLight.intensity = palette.hemiIntensity;
    this.renderer.toneMappingExposure = clamp(palette.exposure, 1.0, 1.14);

    // Enable live shadow updates during active races
    this.shadowAutoUpdate = true;
    this.renderer.shadowMap.autoUpdate = true;

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(palette.fogColor);
      this.scene.fog.density = palette.fogDensity;
    } else {
      this.scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);
    }
    this.scene.background = new THREE.Color(palette.skyHorizon);

    // Route-aware subtle filmic split-tone color grading
    const storm = palette.weather === 'twilight_ash_storm' || palette.weather === 'alpine_sleet_mist' || palette.weather === 'storm_front';
    if (storm) {
      this.gradeWarm.setRGB(1.01, 1.0, 1.02);
      this.gradeCool.setRGB(0.92, 0.96, 1.06);
      this.gradeContrast = 1.06;
    } else {
      this.gradeWarm.setRGB(1.05, 1.0, 0.92);
      this.gradeCool.setRGB(0.95, 0.97, 1.03);
      this.gradeContrast = 1.05;
    }

    // Push shared atmosphere uniforms to MaterialEnhancer (Fresnel rim + SSS flags!)
    updateSharedAtmosphere(
      this._sunDir,
      storm ? 0x8bc8ff : palette.sunColor,
      storm ? 0.85 : 0.72,
      palette.fogColor,
      palette.fogDensity,
      palette.sunColor,
    );

    this.routeWantsHeadlights = Boolean(palette.ambientHeadlights);
    this.refreshHeadlightPower();

    this.installProceduralEnvironment(palette.skyTop, palette.skyHorizon, palette.skyBottom, palette.sunColor);
    if (preferredHdri) {
      void this.loadHDRIEnvironment(preferredHdri);
    }
  }

  /** Temporarily boost fog density during sandstorm gusts (1.0× clear → 2.2× gale). */
  public setStormFogScale(fogDensityBase: number, scale: number): void {
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = fogDensityBase * scale;
    }
  }

  public setGarageEnvironment(): void {
    this.routeWantsHeadlights = false;
    this.refreshHeadlightPower();
    this.scene.background = new THREE.Color(0x140e0a);
    this.scene.fog = new THREE.FogExp2(0x160f0b, 0.022);
    this.renderer.toneMappingExposure = 1.08;
    this.sunLight.intensity = 1.45;
    this.sunLight.position.set(10, 14, 10);
    this.sunLight.target.position.set(0, 0.8, 0);
    this.hemiLight.color.setHex(0xd4a272);
    this.hemiLight.groundColor.setHex(0x211812);
    this.hemiLight.intensity = 0.82;

    this.gradeWarm.setRGB(1.05, 1.0, 0.93);
    this.gradeCool.setRGB(0.92, 0.97, 1.06);
    this.gradeContrast = 1.07;

    // Showcase warm amber key + cool steel rim in Garage so Fresnel, SSS & chrome pop!
    updateSharedAtmosphere([0.65, 0.52, -0.55], 0x7ac4ff, 0.9, 0x160f0b, 0.022, 0xffcc88);

    // Throttle redundant shadow-map updates after stabilizing static Garage scene
    this.shadowAutoUpdate = false;
    this.staticShadowFrames = 4;
    this.renderer.shadowMap.autoUpdate = true;

    this.installProceduralEnvironment(0x2c221c, 0x805a3c, 0x18120e, 0xffcc88);
    void this.loadHDRIEnvironment('industrial_sunset_1k');
  }

  /** Force a one-shot shadow-map refresh (call when swapping vehicles in Garage). */
  public requestShadowUpdate(): void {
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
      this.staticShadowFrames = Math.max(this.staticShadowFrames, 2);
    }
  }

  private refreshHeadlightPower(): void {
    const cfg = GRAPHICS_PRESETS[this.preset];
    // Only player gets SpotLight pair on High/Ultra dark/storm routes (0 on Low/Med!)
    const on = cfg.headlightSpotlights && (this.preset === 'high' || this.preset === 'ultra') && this.routeWantsHeadlights;
    this.headlightLeft.intensity = on ? 58 : 0;
    this.headlightRight.intensity = on ? 58 : 0;
  }

  /**
   * Align sun shadow frustum ahead of player velocity vector (`+28 m`) with
   * texel-snapping so shadows stay rock-solid without shimmering edges!
   */
  public updateShadowFollow(playerPos: Vec3, playerForward: Vec3): void {
    const shadowSize = PRESET_SHADOW_SIZE[this.preset];
    const shadowFrustum = PRESET_SHADOW_FRUSTUM[this.preset];
    this._leadTarget.set(
      playerPos.x + playerForward.x * 28,
      playerPos.y,
      playerPos.z + playerForward.z * 28,
    );

    if (this.renderer.shadowMap.enabled && shadowSize > 0 && shadowFrustum > 0) {
      const worldUnitsPerTexel = shadowFrustum / shadowSize;
      this._right.set(0, 1, 0).cross(this._sunDir);
      if (this._right.lengthSq() < 1e-4) this._right.set(1, 0, 0);
      this._right.normalize();
      this._up.crossVectors(this._sunDir, this._right).normalize();
      this._lightMatrix.makeBasis(this._right, this._up, this._sunDir);
      this._lightInv.copy(this._lightMatrix).transpose();

      this._leadTarget.applyMatrix4(this._lightInv);
      this._leadTarget.x = Math.floor(this._leadTarget.x / worldUnitsPerTexel) * worldUnitsPerTexel;
      this._leadTarget.y = Math.floor(this._leadTarget.y / worldUnitsPerTexel) * worldUnitsPerTexel;
      this._leadTarget.applyMatrix4(this._lightMatrix);
    }

    this.sunLight.target.position.copy(this._leadTarget);
    this.sunLight.position.copy(this._leadTarget).addScaledVector(this._sunDir, 130);
    this.sunLight.target.updateMatrixWorld();
  }

  /** Attach SpotLight headlights to active player vehicle transform (only visible on High/Ultra dark routes). */
  public updatePlayerHeadlights(pos: Vec3, fwd: Vec3, right: Vec3): void {
    if (this.headlightLeft.intensity <= 0.01) return;
    this.headlightLeft.position.set(pos.x - right.x * 0.65 + fwd.x * 2.1, pos.y + 0.85, pos.z - right.z * 0.65 + fwd.z * 2.1);
    this.headlightLeft.target.position.set(pos.x - right.x * 0.4 + fwd.x * 28, pos.y - 0.1, pos.z - right.z * 0.4 + fwd.z * 28);
    this.headlightRight.position.set(pos.x + right.x * 0.65 + fwd.x * 2.1, pos.y + 0.85, pos.z + right.z * 0.65 + fwd.z * 2.1);
    this.headlightRight.target.position.set(pos.x + right.x * 0.4 + fwd.x * 28, pos.y - 0.1, pos.z + right.z * 0.4 + fwd.z * 28);
    this.headlightLeft.target.updateMatrixWorld();
    this.headlightRight.target.updateMatrixWorld();
  }

  /**
   * Render one frame with optional pre-main-pass hook (e.g. `waterSystem.updateReflection(...)`).
   * Automatically throttles static Garage shadow-map re-rasterization and guards bloom fallback.
   */
  public renderFrame(
    scene: THREE.Scene,
    camera: THREE.Camera,
    frameDeltaMs?: number,
    onBeforeMainPass?: () => void,
  ): void {
    if (this.contextLost) return;

    if (!this.shadowAutoUpdate) {
      if (this.staticShadowFrames > 0) {
        this.staticShadowFrames--;
        this.renderer.shadowMap.autoUpdate = true;
      } else {
        this.renderer.shadowMap.autoUpdate = false;
      }
    }

    onBeforeMainPass?.();

    const useMainComposer = this.useComposer && this.composer && scene === this.scene && camera === this.camera;
    if (useMainComposer && this.composer) {
      try {
        this.composer.render();
      } catch {
        this.useComposer = false;
        this.renderer.render(scene, camera);
      }
    } else {
      this.renderer.render(scene, camera);
    }

    // Gentle emergency bloom disable on Ultra only if rolling frame time stays awful
    if (frameDeltaMs !== undefined && this.preset === 'ultra' && this.useComposer) {
      this.frameTimeSumMs += frameDeltaMs;
      this.frameTimeCount++;
      if (this.frameTimeCount >= 120) {
        const avg = this.frameTimeSumMs / this.frameTimeCount;
        this.frameTimeSumMs = 0;
        this.frameTimeCount = 0;
        if (avg > 45.0) {
          this.useComposer = false;
          this.autoDowngradeCallback?.('high');
        }
      }
    }
  }

  /** Convenience wrapper rendering `this.scene` / `this.camera`. */
  public render(frameDeltaMs?: number): void {
    this.renderFrame(this.scene, this.camera, frameDeltaMs);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResizeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleRestored);

    for (const rt of this.hdriCache.values()) rt.dispose();
    this.hdriCache.clear();
    if (this.currentEnvRT) {
      this.currentEnvRT.dispose();
      this.currentEnvRT = null;
    }
    this.pmrem.dispose();
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.outputPass) {
      this.outputPass.dispose();
      this.outputPass = null;
    }
    this.renderer.dispose();
    if (this.container && this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
