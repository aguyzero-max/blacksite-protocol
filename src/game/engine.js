// ============================================================================
// BLACKSITE PROTOCOL — Rendering engine (Three.js r170)
// ============================================================================
// Handles the WebGL renderer, dusk sky shader, IBL environment, sun/atrium
// shadow lights, pooled interior point lights, and the EffectComposer stack:
//
//   RenderPass → SSAOPass* → UnrealBloomPass → OutputPass → TacticalGradePass
//   (* SSAO is enabled on High / Ultra only)
//
// TacticalGradePass is a custom ShaderMaterial (vignette, film grain, chromatic
// aberration, damage pulse, flash-blind and desaturation) — see shader below.
// ============================================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ------------------------------------------------------------------ quality
export const QUALITY_PRESETS = {
  low: { label: 'LOW', pixelRatio: 0.75, shadows: false, shadowSize: 512, bloom: false, bloomStrength: 0.35, ssao: false, msaa: 0, lights: 4, grain: 0.035, aniso: 2, envIntensity: 0.8 },
  medium: { label: 'MEDIUM', pixelRatio: 1.0, shadows: true, shadowSize: 1024, bloom: true, bloomStrength: 0.34, ssao: false, msaa: 0, lights: 5, grain: 0.03, aniso: 4, envIntensity: 0.85 },
  high: { label: 'HIGH', pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5), shadows: true, shadowSize: 2048, bloom: true, bloomStrength: 0.42, ssao: true, msaa: 4, lights: 6, grain: 0.028, aniso: 8, envIntensity: 0.9 },
  ultra: { label: 'ULTRA', pixelRatio: Math.min(window.devicePixelRatio || 1, 2.0), shadows: true, shadowSize: 2048, bloom: true, bloomStrength: 0.48, ssao: true, msaa: 4, lights: 8, grain: 0.024, aniso: 16, envIntensity: 0.95 },
};

// ------------------------------------------------------ custom post shader
const TacticalGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.03 },
    uChroma: { value: 0.0 },
    uDamage: { value: 0.0 },
    uBlind: { value: 0.0 },
    uDesat: { value: 0.0 },
    uLowHealth: { value: 0.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uChroma, uDamage, uBlind, uDesat, uLowHealth;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r = length(c);

      // Chromatic aberration grows toward the screen edges.
      float ca = uChroma * (0.0012 + r * r * 0.011) + uLowHealth * (0.0004 + r * r * 0.003);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;

      // Optional desaturation (eliminated / round-end tilt).
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(lum), clamp(uDesat, 0.0, 1.0));

      // Low-health pulse: desaturate edges and tint them red.
      float edge = smoothstep(0.22, 0.72, r);
      col = mix(col, vec3(lum) * vec3(1.05, 0.84, 0.82), uLowHealth * edge * 0.55);
      col = mix(col, vec3(0.55, 0.02, 0.015), clamp(uDamage, 0.0, 1.0) * edge * 0.82);

      // Tactical vignette.
      col *= 1.0 - uVignette * smoothstep(0.28, 0.82, r);

      // Film grain.
      float n1 = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 713.0);
      float n2 = hash(uv * vec2(480.0, 270.0) - fract(uTime * 0.5) * 311.0);
      col += ((n1 * 0.65 + n2 * 0.35) - 0.5) * uGrain;

      // Flashbang whiteout.
      col = mix(col, vec3(1.0, 0.975, 0.9), clamp(uBlind, 0.0, 1.0));

      // Subtle scanline temperature shift for the tactical HUD feel.
      col *= 1.0 - 0.015 * step(0.5, fract(gl_FragCoord.y * 0.5));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

// --------------------------------------------------------------- sky shader
const SkyShader = {
  uniforms: {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.55, 0.16, 0.45).normalize() },
  },
  vertexShader: /* glsl */`
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */`
    uniform float uTime;
    uniform vec3 uSunDir;
    varying vec3 vDir;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
      return v;
    }

    void main() {
      vec3 d = normalize(vDir);
      float h = clamp(d.y, -0.15, 1.0);

      // Dusk gradient: ember horizon → violet mid → deep navy zenith.
      vec3 zenith = vec3(0.012, 0.030, 0.075);
      vec3 mid = vec3(0.105, 0.115, 0.235);
      vec3 horizon = vec3(0.62, 0.26, 0.19);
      vec3 col = mix(horizon, mid, smoothstep(0.0, 0.28, h));
      col = mix(col, zenith, smoothstep(0.2, 0.8, h));

      // Sun disc + warm scattering at the horizon.
      float sd = max(dot(d, normalize(uSunDir)), 0.0);
      col += vec3(1.0, 0.45, 0.18) * pow(sd, 22.0) * 0.55;
      col += vec3(1.0, 0.78, 0.48) * pow(sd, 320.0) * 4.0;
      col += vec3(0.55, 0.20, 0.28) * pow(1.0 - abs(d.y), 9.0) * 0.35;

      // Layered cloud deck projected onto a dome.
      if (d.y > 0.015) {
        vec2 p = d.xz / (d.y + 0.22) * 1.35 + vec2(uTime * 0.004, 0.0);
        float n = fbm(p * 1.5);
        float n2 = fbm(p * 3.1 + 5.0);
        float cloud = smoothstep(0.50, 0.82, n * 0.72 + n2 * 0.34) * smoothstep(0.015, 0.22, d.y);
        vec3 cloudCol = mix(vec3(0.08, 0.09, 0.16), vec3(0.85, 0.42, 0.30), pow(sd, 2.5) * 0.8 + 0.08);
        col = mix(col, cloudCol, cloud * 0.62);
      }

      // Sparse stars in the clearer upper sky.
      if (d.y > 0.25) {
        vec2 sp = d.xz / (d.y + 0.4) * 46.0;
        vec2 id = floor(sp);
        float st = hash(id);
        float tw = 0.6 + 0.4 * sin(uTime * 2.0 + st * 50.0);
        float star = step(0.992, st) * smoothstep(0.28, 0.012, length(fract(sp) - 0.5)) * tw;
        col += vec3(0.7, 0.8, 1.0) * star * smoothstep(0.25, 0.6, d.y) * 0.75;
      }

      // Below the horizon fade to a dark haze.
      col = mix(col, vec3(0.018, 0.026, 0.042), smoothstep(0.0, -0.12, d.y));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    this.renderer.setClearColor(0x0a111b, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x111c2a, 0.0062);
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.035, 320);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(26, 13, 28);
    this.camera.lookAt(0, 4.5, 0);
    this.scene.add(this.camera);

    this.quality = 'high';
    this.clock = new THREE.Clock();
    this.time = 0;
    this.screenFX = { damage: 0, blind: 0, chroma: 0, desat: 0, lowHealth: 0 };
    this._world = null;
    this._attract = true;

    this._setupEnvironment();
    this._setupSky();
    this._setupLights();
    this._setupComposer('high');
    window.addEventListener('resize', () => this.resize());
  }

  // -------------------------------------------------------------- environment
  _setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.roomEnv = room;
    this.envTex = pmrem.fromScene(room, 0.035).texture;
    pmrem.dispose();
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.9;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
  }

  async setOptionalHDRI(hdrTex) {
    if (!hdrTex) return false;
    this.envTex = hdrTex;
    this.scene.environment = hdrTex;
    return true;
  }

  // ---------------------------------------------------------------------- sky
  _setupSky() {
    const geo = new THREE.SphereGeometry(260, 40, 24);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: SkyShader.uniforms,
      vertexShader: SkyShader.vertexShader,
      fragmentShader: SkyShader.fragmentShader,
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true,
    });
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  // ------------------------------------------------------------------- lights
  _setupLights() {
    this.hemi = new THREE.HemisphereLight(0x9bbdff, 0x2a2220, 0.42);
    this.scene.add(this.hemi);

    // Low warm sun from the south-west; main exterior shadow caster.
    this.sun = new THREE.DirectionalLight(0xffc08b, 2.25);
    this.sun.position.set(-30, 30, 26);
    this.sun.target.position.set(0, 2, 0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 120;
    this.sun.shadow.camera.left = -36;
    this.sun.shadow.camera.right = 36;
    this.sun.shadow.camera.top = 34;
    this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun, this.sun.target);

    // Cool volumetric shaft through the atrium skylight.
    this.atriumSpot = new THREE.SpotLight(0xc4e0ff, 520, 26, 0.52, 0.7, 1.9);
    this.atriumSpot.position.set(0.3, 10.3, 7.0);
    this.atriumSpot.target.position.set(0, 0, 7.0);
    this.atriumSpot.castShadow = false;
    this.scene.add(this.atriumSpot, this.atriumSpot.target);

    // Pooled point lights — repositioned to the nearest fixtures each frame.
    this.lightPool = [];
    for (let i = 0; i < 8; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 12, 2);
      l.castShadow = false;
      this.scene.add(l);
      this.lightPool.push(l);
    }
    this.poolCount = 6;

    // Subtle fill light attached to the camera so the viewmodel never goes black.
    this.viewLight = new THREE.PointLight(0xffe6cc, 0.65, 2.6, 2);
    this.viewLight.position.set(0.12, 0.05, 0.15);
    this.camera.add(this.viewLight);
  }

  attachWorld(world) {
    this._world = world;
    this.updateLightPool(this.camera.position);
  }

  updateLightPool(focus) {
    const w = this._world;
    if (!w) return;
    const fixtures = w.lightFixtures;
    const n = Math.min(this.poolCount, this.lightPool.length);
    for (let i = 0; i < this.lightPool.length; i++) this.lightPool[i].intensity = 0;
    if (!fixtures || !fixtures.length) return;
    const scored = [];
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      const dx = f.pos.x - focus.x, dz = f.pos.z - focus.z, dy = Math.abs(f.pos.y - focus.y);
      const d = Math.sqrt(dx * dx + dz * dz);
      scored.push({ i, s: d + dy * 2.4 - (dy < 1.8 ? 1.5 : 0) });
    }
    scored.sort((a, b) => a.s - b.s);
    for (let k = 0; k < n; k++) {
      const f = fixtures[scored[k].i];
      const l = this.lightPool[k];
      l.position.copy(f.pos);
      l.color.copy(f.color);
      l.intensity = f.intensity;
      l.distance = f.distance;
    }
  }

  // ------------------------------------------------------------------ quality
  applyQuality(name) {
    const q = QUALITY_PRESETS[name] ? name : 'high';
    this.quality = q;
    const cfg = QUALITY_PRESETS[q];
    this.cfg = cfg;
    this.poolCount = cfg.lights;
    this.renderer.setPixelRatio(cfg.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = cfg.shadows;
    this.sun.castShadow = cfg.shadows;
    if (this.sun.shadow.mapSize.x !== cfg.shadowSize) {
      this.sun.shadow.mapSize.set(cfg.shadowSize, cfg.shadowSize);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    this.scene.environmentIntensity = cfg.envIntensity;
    this._setupComposer(q);
    this.screenFX.grain = cfg.grain;
    this.resize();
  }

  _setupComposer(q) {
    const cfg = QUALITY_PRESETS[q];
    if (this.composer) {
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
      this.composer = null;
    }
    const w = window.innerWidth, h = window.innerHeight;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: cfg.msaa });
    const composer = new EffectComposer(this.renderer, rt);
    composer.setPixelRatio(cfg.pixelRatio);
    composer.setSize(w, h);

    const renderPass = new RenderPass(this.scene, this.camera);
    composer.addPass(renderPass);

    let ssaoPass = null;
    if (cfg.ssao) {
      ssaoPass = new SSAOPass(this.scene, this.camera, w, h);
      ssaoPass.kernelRadius = 7;
      ssaoPass.minDistance = 0.0025;
      ssaoPass.maxDistance = 0.11;
      composer.addPass(ssaoPass);
    }

    let bloomPass = null;
    if (cfg.bloom) {
      bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), cfg.bloomStrength, 0.55, 0.86);
      composer.addPass(bloomPass);
    }

    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    const gradePass = new ShaderPass(TacticalGradeShader);
    gradePass.renderToScreen = true;
    composer.addPass(gradePass);

    this.composer = composer;
    this.passes = { renderPass, ssaoPass, bloomPass, outputPass, gradePass };
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const cfg = this.cfg || QUALITY_PRESETS[this.quality];
    this.renderer.setPixelRatio(cfg.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(cfg.pixelRatio);
      this.composer.setSize(w, h);
      if (this.passes?.bloomPass) this.passes.bloomPass.resolution.set(w, h);
    }
  }

  // ------------------------------------------------------------------ effects
  setScreenFX(fx) { Object.assign(this.screenFX, fx); }

  /** Render one frame. */
  render(dt) {
    this.time += dt;
    this.skyMat.uniforms.uTime.value = this.time;
    // Keep the sky dome centred on the camera so the horizon never shifts.
    this.sky.position.copy(this.camera.position);

    const fx = this.screenFX;
    if (this.passes?.gradePass) {
      const u = this.passes.gradePass.uniforms;
      u.uTime.value = this.time;
      u.uVignette.value = 0.44;
      u.uGrain.value = this.menuGrain ?? this.cfg?.grain ?? 0.028;
      u.uChroma.value = fx.chroma;
      u.uDamage.value = fx.damage;
      u.uBlind.value = fx.blind;
      u.uDesat.value = fx.desat;
      u.uLowHealth.value = fx.lowHealth;
    }
    if (this.composer) this.composer.render(dt);
  }
}
