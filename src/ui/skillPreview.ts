import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HeroId } from '../data/types';
import { ModelKey, ModelRegistry } from '../render/modelLoader';

// Shared Single-Context True 3D Sculta Mini-Dojo Preview Renderer
// Strictly ONE lazy offscreen WebGLRenderer reused across the entire app lifecycle (zero context leaks, zero frame cost when modal closed)

const PREVIEW_W = 384;
const PREVIEW_H = 176;

export interface PreviewBindEntry {
  canvas: HTMLCanvasElement;
  targetId: string;
  nextLevel: number;
}

interface PreviewSlot {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  targetId: string;
  nextLevel: number;
}

const HERO_TO_MODEL: Record<HeroId, ModelKey> = {
  hero_zero: 'striker_zero',
  hero_prism: 'striker_prism',
  hero_specter: 'striker_specter',
};

interface DojoContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  floorMat: THREE.ShaderMaterial;

  heroActors: Record<HeroId, THREE.Group>;
  heroGhosts: Record<HeroId, THREE.Group[]>;
  heroFootRing: THREE.Mesh;
  heroClockRing: THREE.Mesh;

  hulks: THREE.Group[];
  crawlers: THREE.Group[];
  cubes: THREE.Group[];
  drones: THREE.Group[];

  // Shared 3D VFX props
  slashes: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }>;
  haloSaws: THREE.Mesh[];
  beams: Array<{ core: THREE.Mesh; sheath: THREE.Mesh; sheathMat: THREE.MeshBasicMaterial; flare: THREE.Mesh }>;
  scorchStrip: THREE.Mesh;
  prismWall: THREE.Group;
  geodesicShield: THREE.Group;
  shieldRippleRing: THREE.Mesh;

  missiles: THREE.Mesh[];
  missileRibbons: Array<{ line: THREE.Line; buf: Float32Array; mat: THREE.LineBasicMaterial }>;
  pulseBolts: THREE.Mesh[];
  enemyOrbs: THREE.Group[];
  singularityGroup: THREE.Group;
  lightningLine: THREE.Line;
  lightningBuf: Float32Array;

  shockRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>;
  sparksInstanced: THREE.InstancedMesh;
  goldGems: THREE.Mesh[];
  healPillars: THREE.Mesh[];
}

export class SkillPreviewAnimator {
  private slots: PreviewSlot[] = [];
  private rafId: number | null = null;
  private startTs = 0;
  private heroId: HeroId = 'hero_zero';
  private dojo: DojoContext | null = null;
  private readonly dummy = new THREE.Object3D();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly dirVec = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly colScratch = new THREE.Color();

  constructor(private readonly models: ModelRegistry) {}

  bind(entries: PreviewBindEntry[], heroId: HeroId): void {
    this.stop();
    this.heroId = heroId;
    this.slots = [];

    for (const e of entries) {
      const ctx = e.canvas.getContext('2d');
      if (ctx) {
        this.slots.push({
          canvas: e.canvas,
          ctx,
          targetId: e.targetId,
          nextLevel: Math.max(1, e.nextLevel || 1),
        });
      }
    }
    if (this.slots.length === 0) return;

    this.ensureDojo();
    this.startTs = performance.now();
    this.renderAllSlots(0.32);

    const loop = (now: number) => {
      const elapsedSec = (now - this.startTs) / 1000;
      const phase = (elapsedSec % 2.0) / 2.0; // 2.0s crisp action cycle
      this.renderAllSlots(phase);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.slots = [];
  }

  private ensureDojo(): DojoContext {
    if (this.dojo) return this.dojo;

    const offscreen = document.createElement('canvas');
    offscreen.width = PREVIEW_W;
    offscreen.height = PREVIEW_H;

    const renderer = new THREE.WebGLRenderer({
      canvas: offscreen,
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(PREVIEW_W, PREVIEW_H, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.setClearColor(0x050a16, 1);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060c1a);

    // Crucial for PBR metallic Sculta models: studio IBL PMREM environment so dark titanium & mecha armor bevels gleam!
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environmentIntensity = 1.45;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(35, PREVIEW_W / PREVIEW_H, 0.2, 50);
    camera.position.set(0, 5.85, 6.55);
    camera.lookAt(0, 0.65, 0);

    // High-contrast 3-point studio lighting so Sculta mecha bevels shine crisply in miniature
    const hemi = new THREE.HemisphereLight(0xa4d8ff, 0x162442, 1.85);
    const key = new THREE.DirectionalLight(0xffffff, 2.9);
    key.position.set(4.5, 9.5, 6.5);
    const rim = new THREE.DirectionalLight(0x48eeff, 2.2);
    rim.position.set(-5.5, 5.0, -5.0);
    const warmFill = new THREE.DirectionalLight(0xffbe55, 1.15);
    warmFill.position.set(3.5, 3.5, 4.0);
    scene.add(hemi, key, rim, warmFill);

    // Custom GLSL Obsidian Cyber-Circuit Dojo Floor
    const floorGeo = new THREE.PlaneGeometry(22, 14);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAccent: { value: new THREE.Color(0x00e8ff) },
        uPulseCenter: { value: new THREE.Vector2(0, 0) },
        uPulseRadius: { value: 0 },
        uPulseStrength: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWp;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vWp;
        uniform float uTime;
        uniform vec3 uAccent;
        uniform vec2 uPulseCenter;
        uniform float uPulseRadius;
        uniform float uPulseStrength;

        float gridLine(vec2 p, float scale, float w) {
          vec2 g = abs(fract(p * scale - 0.5) - 0.5) / max(0.0001, scale);
          return 1.0 - smoothstep(0.0, w, min(g.x, g.y));
        }

        void main() {
          vec2 p = vWp.xz;
          float fade = 1.0 - smoothstep(3.2, 8.8, length(p * vec2(0.7, 1.1)));
          vec3 base = vec3(0.018, 0.032, 0.068);
          float g1 = gridLine(p + vec2(uTime * 0.4, 0.0), 0.75, 0.035);
          float g2 = gridLine(p + vec2(uTime * 0.4, 0.0), 0.25, 0.055);
          vec3 gridCol = vec3(0.03, 0.14, 0.24) * g1 + uAccent * 0.28 * g2;

          float d = length(p - uPulseCenter);
          float ring = (1.0 - smoothstep(0.0, 0.45, abs(d - uPulseRadius))) * uPulseStrength;
          vec3 col = base + (gridCol + uAccent * ring * 1.15) * fade;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    scene.add(floorMesh);

    // 1. Pre-clone 3 Strikers + 3 Holographic Ghosts per Striker
    const heroIds: HeroId[] = ['hero_zero', 'hero_prism', 'hero_specter'];
    const heroActors = {} as Record<HeroId, THREE.Group>;
    const heroGhosts = {} as Record<HeroId, THREE.Group[]>;

    for (const hid of heroIds) {
      const mKey = HERO_TO_MODEL[hid];
      const actor = this.models.instantiateSceneClone(mKey);
      actor.visible = false;
      scene.add(actor);
      heroActors[hid] = actor;

      const gList: THREE.Group[] = [];
      for (let g = 0; g < 3; g++) {
        const ghostMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(0x00eeff).multiplyScalar(1.5),
          transparent: true,
          opacity: 0.48 - g * 0.12,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const gc = this.models.instantiateSceneClone(mKey);
        gc.traverse((o) => {
          if (o instanceof THREE.Mesh) o.material = ghostMat;
        });
        gc.visible = false;
        scene.add(gc);
        gList.push(gc);
      }
      heroGhosts[hid] = gList;
    }

    const footRingGeo = new THREE.RingGeometry(0.55, 0.72, 24);
    footRingGeo.rotateX(-Math.PI / 2);
    const heroFootRing = new THREE.Mesh(
      footRingGeo,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x00f0ff).multiplyScalar(1.6),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    scene.add(heroFootRing);

    // Clockwork segmented ring for p_clock
    const clockGeo = new THREE.RingGeometry(0.92, 1.28, 12);
    clockGeo.rotateX(-Math.PI / 2);
    const heroClockRing = new THREE.Mesh(
      clockGeo,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x00ffcc).multiplyScalar(1.9),
        wireframe: true,
        transparent: true,
        opacity: 0.9,
        toneMapped: false,
      })
    );
    heroClockRing.visible = false;
    scene.add(heroClockRing);

    // 2. Pre-clone Real 3D Enemies & Drone Bits
    const makeClones = (key: ModelKey, count: number, scaleMult = 1.0): THREE.Group[] => {
      const arr: THREE.Group[] = [];
      for (let i = 0; i < count; i++) {
        const c = this.models.instantiateSceneClone(key);
        c.scale.setScalar(scaleMult);
        // Clone materials on preview enemies so hit-flash emissive tweaks are isolated per enemy!
        c.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
            o.material = o.material.clone();
            o.userData.baseEmissiveHex = o.material.emissive.getHex();
            o.userData.baseEmissiveInt = o.material.emissiveIntensity;
          }
        });
        c.visible = false;
        scene.add(c);
        arr.push(c);
      }
      return arr;
    };

    const hulks = makeClones('enemy_hulk', 3, 0.92);
    const crawlers = makeClones('enemy_crawler', 4, 1.05);
    const cubes = makeClones('enemy_cube', 4, 0.95);
    const drones = makeClones('drone_bit', 6, 1.35);

    // 3. Crescent 3D Blade Slashes
    const slashGeo = new THREE.RingGeometry(0.85, 2.05, 32, 1, -Math.PI * 0.42, Math.PI * 0.84);
    slashGeo.rotateX(-Math.PI / 2);
    const slashes: DojoContext['slashes'] = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uColor: { value: new THREE.Color(0x00f0ff) },
          uOpacity: { value: 1.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() {
            vPos = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          varying vec2 vPos;
          uniform vec3 uColor;
          uniform float uOpacity;
          void main() {
            float r = length(vPos);
            float rn = clamp((r - 0.85) / 1.2, 0.0, 1.0);
            float ang = abs(atan(vPos.y, vPos.x)) / (3.14159 * 0.42);
            float tip = pow(max(0.0001, 1.0 - clamp(ang, 0.0, 1.0)), 0.7);
            float body = pow(max(0.0001, sin(rn * 3.14159)), 1.3);
            float rim = smoothstep(0.68, 0.92, rn) * (1.0 - smoothstep(0.94, 1.0, rn));
            vec3 col = (uColor * 1.9 * body + vec3(2.4) * rim) * tip;
            gl_FragColor = vec4(col, clamp((body * 0.85 + rim) * tip * uOpacity, 0.0, 0.96));
          }
        `,
      });
      const mesh = new THREE.Mesh(slashGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      slashes.push({ mesh, mat });
    }

    // 4. Infinite Halo Saws (3 tilted torus rings)
    const haloGeo = new THREE.TorusGeometry(1.75, 0.055, 8, 36);
    haloGeo.rotateX(Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00f7ff).multiplyScalar(2.0),
      toneMapped: false,
    });
    const haloSaws: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(haloGeo, haloMat);
      m.visible = false;
      scene.add(m);
      haloSaws.push(m);
    }

    // 5. Volumetric 3D Beams
    const beamCyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    const flareGeo = new THREE.SphereGeometry(0.24, 10, 10);
    const beams: DojoContext['beams'] = [];
    for (let i = 0; i < 7; i++) {
      const core = new THREE.Mesh(
        beamCyl,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(0xffffff).multiplyScalar(2.4),
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );
      const sheathMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x38f8ff).multiplyScalar(1.9),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const sheath = new THREE.Mesh(beamCyl, sheathMat);
      const flare = new THREE.Mesh(flareGeo, sheathMat);
      core.visible = false;
      sheath.visible = false;
      flare.visible = false;
      scene.add(core, sheath, flare);
      beams.push({ core, sheath, sheathMat, flare });
    }

    const scorchGeo = new THREE.PlaneGeometry(6.8, 0.95);
    scorchGeo.rotateX(-Math.PI / 2);
    const scorchStrip = new THREE.Mesh(
      scorchGeo,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x00ffe0).multiplyScalar(1.8),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    scorchStrip.visible = false;
    scene.add(scorchStrip);

    // 6. 3D Holographic Splitter Prism Wall (for p_split!)
    const prismWall = new THREE.Group();
    const prismSlabGeo = new THREE.CylinderGeometry(0.65, 0.65, 1.9, 3);
    const prismSlab = new THREE.Mesh(
      prismSlabGeo,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x38f8ff).multiplyScalar(1.35),
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const prismWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(prismSlabGeo),
      new THREE.LineBasicMaterial({
        color: new THREE.Color(0xffd166).multiplyScalar(2.0),
        toneMapped: false,
      })
    );
    prismWall.add(prismSlab, prismWire);
    prismWall.visible = false;
    scene.add(prismWall);

    // 7. 3D Emerald-Cyan Geodesic Hexagonal Energy Shield Dome (for p_nano!)
    const geodesicShield = new THREE.Group();
    const shieldIco = new THREE.IcosahedronGeometry(1.42, 1);
    const shieldShell = new THREE.Mesh(
      shieldIco,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        vertexShader: /* glsl */ `
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vN = normalize(normalMatrix * normal + vec3(1e-5));
            vV = normalize(-mv.xyz + vec3(1e-5));
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            float fresnel = pow(max(0.0001, 1.0 - clamp(dot(vN, vV), 0.0, 1.0)), 1.9);
            vec3 col = mix(vec3(0.05, 1.45, 0.95), vec3(0.2, 1.9, 1.5), fresnel);
            gl_FragColor = vec4(col, 0.16 + fresnel * 0.62);
          }
        `,
      })
    );
    const shieldEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(shieldIco),
      new THREE.LineBasicMaterial({
        color: new THREE.Color(0x28ffaa).multiplyScalar(1.8),
        transparent: true,
        opacity: 0.82,
        toneMapped: false,
      })
    );
    geodesicShield.add(shieldShell, shieldEdges);
    geodesicShield.visible = false;
    scene.add(geodesicShield);

    const shieldRippleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.25, 0.44, 18),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x66ffcc).multiplyScalar(2.4),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    shieldRippleRing.visible = false;
    scene.add(shieldRippleRing);

    // 8. 3D Parabolic Missiles + Ribbon Trails + Pulse Bolts + Red-Halo/Black-Core Enemy Orbs
    const mCone = new THREE.ConeGeometry(0.16, 0.62, 6);
    mCone.rotateX(Math.PI / 2);
    const mMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffc845).multiplyScalar(2.2),
      toneMapped: false,
    });
    const missiles: THREE.Mesh[] = [];
    const missileRibbons: DojoContext['missileRibbons'] = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(mCone, mMat);
      m.visible = false;
      scene.add(m);
      missiles.push(m);

      const buf = new Float32Array(14 * 3);
      const lGeo = new THREE.BufferGeometry();
      lGeo.setAttribute('position', new THREE.BufferAttribute(buf, 3));
      const lMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(0xff9e1b).multiplyScalar(2.1),
        toneMapped: false,
      });
      const line = new THREE.Line(lGeo, lMat);
      line.visible = false;
      scene.add(line);
      missileRibbons.push({ line, buf, mat: lMat });
    }

    const boltGeo = new THREE.ConeGeometry(0.13, 0.56, 6);
    boltGeo.rotateX(Math.PI / 2);
    const boltMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x4df4ff).multiplyScalar(2.2),
      toneMapped: false,
    });
    const pulseBolts: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const b = new THREE.Mesh(boltGeo, boltMat);
      b.visible = false;
      scene.add(b);
      pulseBolts.push(b);
    }

    // Enemy Red-Halo / Black-Core Projectiles
    const orbOuterGeo = new THREE.SphereGeometry(0.34, 12, 12);
    const orbOuterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff123c).multiplyScalar(2.2),
      side: THREE.BackSide,
      toneMapped: false,
    });
    const orbInnerGeo = new THREE.SphereGeometry(0.2, 12, 12);
    const orbInnerMat = new THREE.MeshBasicMaterial({ color: 0x030106, toneMapped: false });
    const enemyOrbs: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(orbOuterGeo, orbOuterMat), new THREE.Mesh(orbInnerGeo, orbInnerMat));
      g.visible = false;
      scene.add(g);
      enemyOrbs.push(g);
    }

    // 9. Micro-Singularity (for evo_missile_apoc) + Jagged Lightning Line
    const singularityGroup = new THREE.Group();
    const darkSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 18, 18),
      new THREE.MeshBasicMaterial({ color: 0x030108, toneMapped: false })
    );
    const singRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.06, 8, 28),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xc084fc).multiplyScalar(2.2),
        toneMapped: false,
      })
    );
    singRing.rotation.x = Math.PI * 0.36;
    singularityGroup.add(darkSphere, singRing);
    singularityGroup.visible = false;
    scene.add(singularityGroup);

    const lightningBuf = new Float32Array(28 * 3);
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lightningBuf, 3));
    const lightningLine = new THREE.Line(
      lGeo,
      new THREE.LineBasicMaterial({
        color: new THREE.Color(0x70f4ff).multiplyScalar(2.4),
        toneMapped: false,
      })
    );
    lightningLine.visible = false;
    scene.add(lightningLine);

    // 10. Shockwave Rings, 3D Sparks, Gold Credit Gems & Nano Heal Crystals
    const shockGeo = new THREE.RingGeometry(0.78, 1.0, 6);
    shockGeo.rotateX(-Math.PI / 2);
    const shockRings: DojoContext['shockRings'] = [];
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(shockGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      shockRings.push({ mesh, mat });
    }

    const sparksInstanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.11, 0.11, 0.28),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
      36
    );
    sparksInstanced.count = 0;
    sparksInstanced.frustumCulled = false;
    scene.add(sparksInstanced);

    const gemGeo = new THREE.OctahedronGeometry(0.28, 0);
    const gemMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffcf40).multiplyScalar(2.1),
      toneMapped: false,
    });
    const goldGems: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(gemGeo, gemMat);
      m.visible = false;
      scene.add(m);
      goldGems.push(m);
    }

    const healGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.75, 6);
    const healMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x22ff88).multiplyScalar(2.1),
      toneMapped: false,
    });
    const healPillars: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(healGeo, healMat);
      m.visible = false;
      scene.add(m);
      healPillars.push(m);
    }

    this.dojo = {
      renderer,
      scene,
      camera,
      floorMat,
      heroActors,
      heroGhosts,
      heroFootRing,
      heroClockRing,
      hulks,
      crawlers,
      cubes,
      drones,
      slashes,
      haloSaws,
      beams,
      scorchStrip,
      prismWall,
      geodesicShield,
      shieldRippleRing,
      missiles,
      missileRibbons,
      pulseBolts,
      enemyOrbs,
      singularityGroup,
      lightningLine,
      lightningBuf,
      shockRings,
      sparksInstanced,
      goldGems,
      healPillars,
    };
    return this.dojo;
  }

  private hideAllActors(d: DojoContext): void {
    for (const hid of ['hero_zero', 'hero_prism', 'hero_specter'] as HeroId[]) {
      d.heroActors[hid].visible = false;
      for (const g of d.heroGhosts[hid]) g.visible = false;
    }
    d.heroFootRing.visible = true;
    d.heroClockRing.visible = false;
    for (const m of d.hulks) m.visible = false;
    for (const m of d.crawlers) m.visible = false;
    for (const m of d.cubes) m.visible = false;
    for (const m of d.drones) m.visible = false;
    for (const s of d.slashes) s.mesh.visible = false;
    for (const h of d.haloSaws) h.visible = false;
    for (const b of d.beams) {
      b.core.visible = false;
      b.sheath.visible = false;
      b.flare.visible = false;
    }
    d.scorchStrip.visible = false;
    d.prismWall.visible = false;
    d.geodesicShield.visible = false;
    d.shieldRippleRing.visible = false;
    for (const m of d.missiles) m.visible = false;
    for (const r of d.missileRibbons) r.line.visible = false;
    for (const b of d.pulseBolts) b.visible = false;
    for (const o of d.enemyOrbs) o.visible = false;
    d.singularityGroup.visible = false;
    d.lightningLine.visible = false;
    for (const r of d.shockRings) r.mesh.visible = false;
    d.sparksInstanced.count = 0;
    for (const g of d.goldGems) g.visible = false;
    for (const h of d.healPillars) h.visible = false;
    d.floorMat.uniforms.uPulseStrength.value = 0;
  }

  private setEnemyFlash(enemy: THREE.Group, flashing: boolean): void {
    // Subtle warm impact rim-tint that preserves 3D surface normals & metallic shading (never flat whiteout!)
    enemy.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        const baseInt = o.userData.baseEmissiveInt ?? 0;
        if (baseInt > 0.8) return; // keep neon crimson veins intact
        if (flashing) {
          o.material.emissive.setHex(0xff6b3d);
          o.material.emissiveIntensity = 0.52;
        } else {
          o.material.emissive.setHex(o.userData.baseEmissiveHex ?? 0x000000);
          o.material.emissiveIntensity = baseInt;
        }
      }
    });
  }

  private placeHero(
    d: DojoContext,
    x: number,
    z: number,
    yaw = Math.PI * 0.5,
    pitch = 0,
    bank = 0
  ): THREE.Group {
    const h = d.heroActors[this.heroId];
    h.visible = true;
    h.position.set(x, 0, z);
    h.rotation.set(pitch, yaw, bank);
    d.heroFootRing.position.set(x, 0.03, z);
    return h;
  }

  private placeBeam(
    d: DojoContext,
    idx: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    width: number,
    colorHex: number,
    opacity = 0.85
  ): void {
    const slot = d.beams[idx];
    if (!slot) return;
    this.dirVec.set(bx - ax, by - ay, bz - az);
    const len = this.dirVec.length();
    if (len < 0.05) return;
    this.dirVec.divideScalar(len);
    this.quat.setFromUnitVectors(this.upVec, this.dirVec);

    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const mz = (az + bz) * 0.5;

    slot.core.visible = true;
    slot.core.position.set(mx, my, mz);
    slot.core.quaternion.copy(this.quat);
    slot.core.scale.set(width * 0.36, len, width * 0.36);

    slot.sheathMat.color.setHex(colorHex).multiplyScalar(2.0);
    slot.sheathMat.opacity = opacity;
    slot.sheath.visible = true;
    slot.sheath.position.set(mx, my, mz);
    slot.sheath.quaternion.copy(this.quat);
    slot.sheath.scale.set(width, len, width);

    slot.flare.visible = true;
    slot.flare.position.set(bx, by, bz);
    slot.flare.scale.setScalar(0.8 + width * 1.8);
  }

  private placeSparks(
    d: DojoContext,
    cx: number,
    cy: number,
    cz: number,
    count: number,
    burstProgress: number,
    spread: number,
    colorHex: number,
    startIdx = 0
  ): number {
    this.colScratch.setHex(colorHex).multiplyScalar(2.4);
    let idx = startIdx;
    for (let i = 0; i < count && idx < 36; i++) {
      const ang = (i / count) * Math.PI * 2 + i * 0.7;
      const r = burstProgress * spread * (0.6 + (i % 3) * 0.25);
      const y = Math.max(0.08, cy + Math.sin(burstProgress * Math.PI) * (0.8 + (i % 3) * 0.35));
      this.dummy.position.set(cx + Math.cos(ang) * r, y, cz + Math.sin(ang) * r);
      this.dummy.rotation.set(ang, ang * 1.5, burstProgress * 5);
      this.dummy.scale.setScalar(Math.max(0.15, (1 - burstProgress * 0.8) * 1.25));
      this.dummy.updateMatrix();
      d.sparksInstanced.setMatrixAt(idx, this.dummy.matrix);
      d.sparksInstanced.setColorAt(idx, this.colScratch);
      idx++;
    }
    d.sparksInstanced.count = idx;
    d.sparksInstanced.instanceMatrix.needsUpdate = true;
    if (d.sparksInstanced.instanceColor) d.sparksInstanced.instanceColor.needsUpdate = true;
    return idx;
  }

  private placeParabolicMissile(
    d: DojoContext,
    slotIdx: number,
    sx: number,
    sz: number,
    tx: number,
    tz: number,
    peakY: number,
    mt: number,
    colorHex: number
  ): void {
    const m = d.missiles[slotIdx];
    const rib = d.missileRibbons[slotIdx];
    if (!m || !rib) return;

    const u = Math.min(1, Math.max(0.02, mt));
    const calcPos = (k: number) => {
      const x = sx + (tx - sx) * k;
      const z = sz + (tz - sz) * k;
      const y = (1 - k) * 1.15 + 4 * k * (1 - k) * peakY;
      return { x, y: Math.max(0.08, y), z };
    };

    const head = calcPos(u);
    const prev = calcPos(Math.max(0, u - 0.05));
    m.visible = true;
    m.position.set(head.x, head.y, head.z);
    m.lookAt(head.x + (head.x - prev.x), head.y + (head.y - prev.y), head.z + (head.z - prev.z));

    for (let s = 0; s < 14; s++) {
      const ku = Math.max(0, u - ((13 - s) / 13) * 0.42);
      const pt = calcPos(ku);
      rib.buf[s * 3] = pt.x;
      rib.buf[s * 3 + 1] = pt.y;
      rib.buf[s * 3 + 2] = pt.z;
    }
    rib.mat.color.setHex(colorHex).multiplyScalar(2.1);
    rib.line.geometry.attributes.position.needsUpdate = true;
    rib.line.visible = true;
  }

  private renderAllSlots(phase: number): void {
    const d = this.dojo;
    if (!d) return;

    for (const slot of this.slots) {
      this.hideAllActors(d);
      d.floorMat.uniforms.uTime.value = phase * 2.0;

      const overlay = this.stageChoreography(d, slot.targetId, slot.nextLevel, phase);
      d.renderer.render(d.scene, d.camera);

      const { ctx, canvas } = slot;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(d.renderer.domElement, 0, 0, canvas.width, canvas.height);
      this.drawTacticalOverlay(ctx, canvas.width, canvas.height, overlay, phase);
    }
  }

  private stageChoreography(
    d: DojoContext,
    id: string,
    lv: number,
    t: number
  ): { tag: string; color: string; popText?: string; popX?: number; popY?: number; speedBars?: boolean } {
    const accent = (d.floorMat.uniforms.uAccent.value as THREE.Color);

    // =========================================================================
    // A. 5 DISTINCT 3D PASSIVES (Zero generic hexagons!)
    // =========================================================================
    if (id === 'p_cap') {
      // 高能电容: Gold-Crimson Overcharge Cleave + Heavy Beam continuously slamming & knocking back 3D Heavy Hulk!
      accent.setHex(0xff7b29);
      const cycle = (t * 3) % 1;
      const impactWave = Math.sin(cycle * Math.PI);
      this.placeHero(d, -2.05, 0.1, Math.PI * 0.5, 0.16 * impactWave, 0);

      // Overcharge gold-crimson aura ring around mecha
      d.shockRings[0].mesh.visible = true;
      d.shockRings[0].mesh.position.set(-2.05, 0.15, 0.1);
      d.shockRings[0].mesh.scale.setScalar(1.05 + Math.sin(t * Math.PI * 6) * 0.18);
      d.shockRings[0].mat.color.setHex(0xffa826);

      // Oversized Heavy Gold-Crimson Cleave Wave + Heavy Overcharged Beam (visible 90% of cycle!)
      const sl = d.slashes[0];
      sl.mesh.visible = true;
      sl.mesh.position.set(-1.15 + cycle * 1.15, 0.95, 0.1);
      sl.mesh.rotation.set(0.18, -Math.PI * 0.02, -0.12);
      sl.mesh.scale.setScalar(1.48);
      (sl.mat.uniforms.uColor.value as THREE.Color).setHex(0xff6a1a);
      sl.mat.uniforms.uOpacity.value = 0.45 + 0.55 * impactWave;

      const knockX = 1.15 + impactWave * 1.25;
      this.placeBeam(d, 0, -1.55, 1.05, 0.1, knockX, 1.0, 0.1, 0.44, 0xff9918, 0.55 + 0.4 * impactWave);

      const hulk = d.hulks[0];
      hulk.visible = true;
      hulk.position.set(knockX, impactWave * 0.22, 0.1);
      hulk.rotation.set(-impactWave * 0.22, -Math.PI * 0.5, impactWave * 0.2);
      this.setEnemyFlash(hulk, cycle > 0.15 && cycle < 0.55);

      // Shattered red-gold voxel shards & ground impact ring
      d.shockRings[1].mesh.visible = true;
      d.shockRings[1].mesh.position.set(knockX, 0.14, 0.1);
      d.shockRings[1].mesh.scale.setScalar(0.65 + cycle * 1.55);
      d.shockRings[1].mat.color.setHex(0xff5522);

      this.placeSparks(d, knockX, 0.95, 0.1, 18, cycle, 1.65, 0xff9922);
      d.floorMat.uniforms.uPulseCenter.value.set(knockX, 0.1);
      d.floorMat.uniforms.uPulseRadius.value = cycle * 2.6;
      d.floorMat.uniforms.uPulseStrength.value = 0.45 + 0.55 * (1 - cycle);

      return {
        tag: `DMG +${lv * 16}% · OVERCHARGE`,
        color: '#ffb838',
        popText: `CRIT! +${lv * 16}%`,
        popX: 0.72,
        popY: 0.24,
      };
    }

    if (id === 'p_clock') {
      // 超频芯片: Spinning Cyan Clockwork Ring + 2.5x Hyper-Rapid Triple Slashes & Bolt Stream!
      accent.setHex(0x00f7ff);
      this.placeHero(d, -2.0, 0.1, Math.PI * 0.5, 0.12, 0);

      d.heroClockRing.visible = true;
      d.heroClockRing.position.set(-2.0, 0.08, 0.1);
      d.heroClockRing.rotation.z = t * Math.PI * 8;

      // 2.5x Rapid-fire triple slashes + continuous stream of 6 pulse bolts
      const rapid = (t * 5) % 1;
      for (let k = 0; k < 3; k++) {
        const st = (rapid + k * 0.33) % 1;
        const sl = d.slashes[k];
        sl.mesh.visible = true;
        sl.mesh.position.set(-1.45 + st * 1.4, 0.75 + (k - 1) * 0.22, 0.1);
        sl.mesh.rotation.set((k - 1) * 0.25, 0, 0);
        sl.mesh.scale.setScalar(0.92);
        (sl.mat.uniforms.uColor.value as THREE.Color).setHex(0x00f7ff);
        sl.mat.uniforms.uOpacity.value = 1 - st * 0.75;
      }

      for (let b = 0; b < 6; b++) {
        const bt = (t * 4.5 + b / 6) % 1;
        const bolt = d.pulseBolts[b];
        bolt.visible = true;
        bolt.position.set(-1.35 + bt * 3.55, 0.92 + ((b % 3) - 1) * 0.22, 0.1 + ((b % 2) - 0.5) * 0.85);
        bolt.rotation.set(0, Math.PI * 0.5, 0);
      }

      const foe1 = d.crawlers[0];
      const foe2 = d.hulks[0];
      foe1.visible = true;
      foe1.position.set(1.75 + Math.sin(t * 50) * 0.08, 0, 0.85);
      foe1.rotation.y = -Math.PI * 0.5;
      this.setEnemyFlash(foe1, Math.floor(t * 12) % 3 === 0);

      foe2.visible = true;
      foe2.position.set(2.35, 0, -0.65);
      foe2.rotation.y = -Math.PI * 0.5;
      this.setEnemyFlash(foe2, Math.floor(t * 12) % 3 === 1);

      this.placeSparks(d, 1.95, 0.85, 0.1, 10, rapid, 1.15, 0x00f7ff);

      return {
        tag: `CD -${lv * 8}% ⚡ 2.5× RATE`,
        color: '#00f7ff',
        speedBars: true,
      };
    }

    if (id === 'p_split') {
      // 多核分流: 1 Beam hits 3D Cyan-Gold Holographic Prism Wall -> Splits into 3 Wide-Fanned Beams + 3 Parabolic Missiles hitting 3 Separated 3D Enemies!
      accent.setHex(0x52f8ff);
      this.placeHero(d, -2.75, 0.05, Math.PI * 0.5);

      // Floating 3D Holographic Prism Splitter Wall at x = -0.8
      d.prismWall.visible = true;
      d.prismWall.position.set(-0.8, 1.0, 0.05);
      d.prismWall.rotation.set(0, t * Math.PI * 2, 0);

      // Extra orbiting 3D Drone Bits above striker
      for (let b = 0; b < 3; b++) {
        const ang = t * Math.PI * 4 + (b / 3) * Math.PI * 2;
        const dr = d.drones[b];
        dr.visible = true;
        dr.position.set(-2.75 + Math.cos(ang) * 0.95, 1.38, 0.05 + Math.sin(ang) * 0.95);
        dr.rotation.y = Math.PI * 0.5;
      }

      // Single input golden-white beam from Hero -> Prism Wall
      const pulse = 0.72 + 0.28 * Math.sin(t * Math.PI * 6);
      this.placeBeam(d, 0, -2.2, 1.0, 0.05, -0.8, 1.0, 0.05, 0.34, 0xffd166, pulse);

      // 3 Well-Separated Fanned 3D Enemies on right + 3 Diverging Split Beams + 3 Arcing Split Missiles!
      const targets: Array<[THREE.Group, number, number, number]> = [
        [d.crawlers[0], 1.85, -1.55, 0x00f7ff],
        [d.hulks[0], 2.65, 0.0, 0xffd166],
        [d.crawlers[1], 1.95, 1.55, 0xc084fc],
      ];
      const mt = (t * 2) % 1;

      targets.forEach(([foe, tx, tz, hex], idx) => {
        foe.visible = true;
        foe.position.set(tx, 0, tz);
        foe.rotation.y = -Math.PI * 0.5;
        this.setEnemyFlash(foe, mt > 0.78);

        this.placeBeam(d, idx + 1, -0.8, 1.0, 0.05, tx, 0.9, tz, 0.24, hex, pulse);
        this.placeParabolicMissile(d, idx, -0.8, 0.05, tx, tz, 1.95, mt, 0xffb830);

        const sr = d.shockRings[idx];
        sr.mesh.visible = true;
        sr.mesh.position.set(tx, 0.12, tz);
        sr.mesh.scale.setScalar(0.45 + ((t * 2 + idx * 0.2) % 1) * 0.75);
        sr.mat.color.setHex(hex);
      });

      return {
        tag: `1 → ×${1 + Math.max(2, lv)} MULTI-SPLIT`,
        color: '#ffd166',
        popText: `+${lv} PROJ`,
        popX: 0.42,
        popY: 0.23,
      };
    }

    if (id === 'p_phase') {
      // 相位推进器: High-speed slalom dash w/ signed pitch/bank + 3 3D Holographic Ghost Clones dodging Red-Black Enemy Bullets!
      accent.setHex(0x38bdf8);
      const ang = t * Math.PI * 2;
      const hx = -0.3 + Math.sin(ang) * 2.15;
      const hz = Math.cos(ang * 2) * 0.95;
      const vx = Math.cos(ang) * 2.15;
      const vz = -Math.sin(ang * 2) * 1.9;
      const yaw = Math.atan2(vx, vz);

      this.placeHero(d, hx, hz, yaw, 0.26, -vx * 0.09);

      // 3 Trailing 3D Sculta Holographic Ghost Clones!
      const ghosts = d.heroGhosts[this.heroId];
      for (let g = 0; g < 3; g++) {
        const prevAng = ang - (g + 1) * 0.36;
        const gx = -0.3 + Math.sin(prevAng) * 2.15;
        const gz = Math.cos(prevAng * 2) * 0.95;
        const gYaw = Math.atan2(Math.cos(prevAng) * 2.15, -Math.sin(prevAng * 2) * 1.9);
        const clone = ghosts[g];
        clone.visible = true;
        clone.position.set(gx, 0, gz);
        clone.rotation.set(0.24, gYaw, 0);
      }

      // Incoming Red-Halo / Black-Core 3D Enemy Bullets whizzing past harmlessly!
      for (let b = 0; b < 3; b++) {
        const bt = (t * 2.2 + b * 0.33) % 1;
        const orb = d.enemyOrbs[b];
        orb.visible = true;
        orb.position.set(3.4 - bt * 7.0, 0.85, (b - 1) * 0.95);
      }

      // Sniper enemy on far right firing
      const foe = d.crawlers[0];
      foe.visible = true;
      foe.position.set(3.2, 0, 0.1);
      foe.rotation.y = -Math.PI * 0.5;

      return {
        tag: `SPD +${lv * 10}% · DASH CD -${lv * 8}%`,
        color: '#38f8ff',
      };
    }

    if (id === 'p_nano') {
      // 纳米护盾: 3D Emerald-Cyan Geodesic Hexagonal Energy Dome deflecting/shattering Red-Black Enemy Bullets!
      accent.setHex(0x10f5a0);
      const hx = -1.15;
      this.placeHero(d, hx, 0.05, Math.PI * 0.35);

      d.geodesicShield.visible = true;
      d.geodesicShield.position.set(hx, 0.98, 0.05);
      d.geodesicShield.rotation.set(t * 1.2, t * Math.PI * 2, 0.2);

      // Rising green 3D nano-repair crystals around striker
      for (let h = 0; h < 4; h++) {
        const ht = (t * 2 + h * 0.25) % 1;
        const ang = (h / 4) * Math.PI * 2 + t * 2;
        const pil = d.healPillars[h];
        pil.visible = true;
        pil.position.set(hx + Math.cos(ang) * 0.85, 0.25 + ht * 1.5, 0.05 + Math.sin(ang) * 0.85);
        pil.scale.setScalar(0.65 * (1 - ht * 0.5));
      }

      // 3 Incoming Red-Halo/Black-Core bullets slamming into shield at x = +0.25 and deflecting!
      let sparkCursor = 0;
      for (let b = 0; b < 3; b++) {
        const bt = (t * 2.0 + b * 0.33) % 1;
        const orb = d.enemyOrbs[b];
        const zOff = (b - 1) * 0.65;
        if (bt < 0.55) {
          const u = bt / 0.55;
          orb.visible = true;
          orb.position.set(3.5 - u * 3.22, 1.0 + (b - 1) * 0.15, zOff * (1 - u * 0.5));
        } else {
          // Deflected & shattered off the geodesic dome!
          const u = (bt - 0.55) / 0.45;
          orb.visible = u < 0.45;
          orb.position.set(0.28 + u * 1.4, 1.0 + u * 1.5, zOff + (b === 0 ? -1.1 : 1.1) * u);
          sparkCursor = this.placeSparks(d, 0.25, 1.0, zOff * 0.4, 6, u, 1.1, 0x28ffaa, sparkCursor);

          d.shieldRippleRing.visible = true;
          d.shieldRippleRing.position.set(0.26, 1.0, zOff * 0.35);
          d.shieldRippleRing.rotation.y = Math.PI * 0.5;
          d.shieldRippleRing.scale.setScalar(0.6 + u * 1.8);
        }
      }

      const attacker = d.cubes[0];
      attacker.visible = true;
      attacker.position.set(3.15, 0.35, 0);
      attacker.rotation.set(t * 4, t * 5, 0);

      return {
        tag: `AEGIS -${lv * 6}% DMG · +${lv * 20}% HP`,
        color: '#28ffaa',
      };
    }

    // =========================================================================
    // B. 4 BASE WEAPONS, 8 EVOLUTIONS & 3 FALLBACK CARDS (ALL TRUE 3D!)
    // =========================================================================
    if (id === 'w_glaive') {
      accent.setHex(0x00f0ff);
      const cycle = (t * 2) % 1;
      this.placeHero(d, -2.05, 0.1, Math.PI * 0.5, 0.1, 0);
      const slashCount = lv >= 5 ? 3 : lv >= 3 ? 2 : 1;
      for (let k = 0; k < slashCount; k++) {
        const st = (cycle + k * 0.18) % 1;
        const sl = d.slashes[k];
        sl.mesh.visible = st < 0.78;
        sl.mesh.position.set(-1.3 + st * 1.1, 0.85 + (k - 1) * 0.18, 0.1);
        sl.mesh.rotation.set((k - 1) * 0.22, 0, 0);
        sl.mesh.scale.setScalar(1.05 + lv * 0.06);
        (sl.mat.uniforms.uColor.value as THREE.Color).setHex(0x00f0ff);
        sl.mat.uniforms.uOpacity.value = 1 - st * 0.9;
      }

      const crawlerOffsets: Array<[number, number]> = [
        [0.95, -1.35],
        [1.95, 0.05],
        [1.2, 1.4],
      ];
      for (let i = 0; i < 3; i++) {
        const c = d.crawlers[i];
        c.visible = true;
        const push = cycle > 0.15 && cycle < 0.65 ? Math.sin(cycle * Math.PI) * 0.5 : 0;
        c.position.set(crawlerOffsets[i][0] + push, 0, crawlerOffsets[i][1]);
        c.rotation.y = -Math.PI * 0.5;
        this.setEnemyFlash(c, push > 0.32);
      }
      this.placeSparks(d, 1.3, 0.65, 0, 8, cycle, 1.1, 0x00f0ff);
      return { tag: `PLASMA GLAIVE · Lv.${lv}`, color: '#00f0ff' };
    }

    if (id === 'evo_glaive_halo') {
      accent.setHex(0x00f7ff);
      this.placeHero(d, -0.35, 0.05, t * Math.PI * 2);
      for (let i = 0; i < 3; i++) {
        const h = d.haloSaws[i];
        h.visible = true;
        h.position.set(-0.35, 0.92, 0.05);
        const tilt = (i - 1) * 0.38;
        h.rotation.set(Math.PI * 0.5 + tilt, t * Math.PI * 6 * (i % 2 === 0 ? 1 : -1), tilt);
        h.scale.setScalar(0.92 + i * 0.14);
      }
      const positions = [
        [-2.2, -0.6],
        [1.55, -0.75],
        [1.65, 0.85],
        [-2.05, 0.85],
      ];
      positions.forEach(([ex, ez], idx) => {
        const foe = idx % 2 === 0 ? d.crawlers[idx] : d.cubes[idx];
        foe.visible = true;
        foe.position.set(ex, idx % 2 === 1 ? 0.3 : 0, ez);
        foe.lookAt(-0.35, 0, 0.05);
        this.setEnemyFlash(foe, Math.floor(t * 14 + idx) % 2 === 0);
      });
      this.placeSparks(d, 1.4, 0.9, 0.2, 14, (t * 3) % 1, 1.5, 0x00f7ff);
      return { tag: 'EVO · 3× ORBITING LASER SAWS', color: '#ffd166' };
    }

    if (id === 'evo_glaive_void') {
      accent.setHex(0xc084fc);
      const cycle = (t * 2) % 1;
      const hx = -2.2 + cycle * 2.8;
      this.placeHero(d, hx, 0.1, Math.PI * 0.5, 0.22, 0);

      const ghost = d.heroGhosts[this.heroId][0];
      ghost.visible = cycle < 0.72;
      ghost.position.set(-2.1, 0, 0.1);
      ghost.rotation.y = Math.PI * 0.5;

      // Cross X dimensional dual slashes
      for (let k = 0; k < 2; k++) {
        const sl = d.slashes[k];
        sl.mesh.visible = true;
        sl.mesh.position.set(0.4, 0.95, 0.1);
        sl.mesh.rotation.set(k === 0 ? 0.45 : -0.45, 0, k === 0 ? 0.35 : -0.35);
        sl.mesh.scale.setScalar(1.38);
        (sl.mat.uniforms.uColor.value as THREE.Color).setHex(k === 0 ? 0x70f8ff : 0xd946ef);
        sl.mat.uniforms.uOpacity.value = 1 - cycle * 0.7;
      }

      if (cycle > 0.55) {
        const u = (cycle - 0.55) / 0.45;
        d.shockRings[0].mesh.visible = true;
        d.shockRings[0].mesh.position.set(-2.1, 0.15, 0.1);
        d.shockRings[0].mesh.scale.setScalar(0.5 + u * 2.2);
        d.shockRings[0].mat.color.setHex(0xd946ef);
      }

      d.hulks[0].visible = true;
      d.hulks[0].position.set(2.15, 0, 0.1);
      d.hulks[0].rotation.y = -Math.PI * 0.5;
      this.setEnemyFlash(d.hulks[0], cycle > 0.25 && cycle < 0.75);
      return { tag: 'EVO · VOID CROSS & RIFT BLAST', color: '#ffd166' };
    }

    if (id === 'w_rail' || id === 'evo_rail_web') {
      const isWeb = id === 'evo_rail_web';
      accent.setHex(isWeb ? 0xa855f7 : 0x38f8ff);
      this.placeHero(d, -2.75, 0.1, Math.PI * 0.5);

      const pulse = 1 - ((t * 2.2) % 1) * 0.75;
      const pts: Array<[number, number]> = isWeb
        ? [
            [-0.45, -1.35],
            [0.45, 1.35],
            [2.05, -1.35],
            [2.85, 0.95],
            [1.35, -0.05],
          ]
        : [
            [0.35, -0.95],
            [2.35, 0.95],
          ];

      const bCol = isWeb ? 0xb366ff : 0x38f8ff;
      this.placeBeam(d, 0, -2.25, 1.0, 0.1, pts[0][0], 0.95, pts[0][1], 0.28, bCol, pulse);
      for (let i = 0; i < pts.length; i++) {
        const foe =
          i === 4 ? d.hulks[0] : i % 2 === 0 ? d.cubes[i >> 1] : d.crawlers[i >> 1];
        foe.visible = true;
        foe.position.set(pts[i][0], i % 2 === 0 && i < 4 ? 0.3 : 0, pts[i][1]);
        foe.rotation.y = -Math.PI * 0.5 + t * 2;
        this.setEnemyFlash(foe, pulse > 0.72);

        if (i < pts.length - 1) {
          this.placeBeam(
            d,
            i + 1,
            pts[i][0],
            0.95,
            pts[i][1],
            pts[i + 1][0],
            0.95,
            pts[i + 1][1],
            0.24,
            bCol,
            pulse
          );
        }
      }
      if (isWeb) {
        const last = pts[pts.length - 1];
        this.placeBeam(d, 6, last[0], 0.95, last[1], pts[0][0], 0.95, pts[0][1], 0.2, 0x38f8ff, pulse);
      }
      this.placeSparks(d, pts[0][0], 0.95, pts[0][1], 8, (t * 2.2) % 1, 1.1, bCol);
      return {
        tag: isWeb ? 'EVO · 6-TARGET CONSTELLATION WEB' : `PRISM RAIL · Lv.${lv}`,
        color: isWeb ? '#ffd166' : '#38f8ff',
      };
    }

    if (id === 'evo_rail_lance') {
      accent.setHex(0x00ffe0);
      this.placeHero(d, -2.85, 0.08, Math.PI * 0.5);
      const pulse = 0.7 + 0.3 * Math.sin(t * Math.PI * 8);
      this.placeBeam(d, 0, -2.3, 1.02, 0.08, 3.8, 1.02, 0.08, 0.58, 0x00ffe0, pulse);

      d.scorchStrip.visible = true;
      d.scorchStrip.position.set(0.65, 0.04, 0.08);

      for (let i = 0; i < 3; i++) {
        const h = d.hulks[i];
        h.visible = true;
        h.position.set(-0.2 + i * 1.45, 0, 0.08 + (i - 1) * 0.18);
        h.rotation.y = -Math.PI * 0.5;
        this.setEnemyFlash(h, Math.floor(t * 12 + i) % 2 === 0);
      }
      this.placeSparks(d, 1.25, 1.0, 0.08, 14, (t * 3) % 1, 1.6, 0x00ffe0);
      return { tag: 'EVO · FUSION HELIX & ION SCORCH', color: '#ffd166' };
    }

    if (id === 'w_bits' || id === 'evo_bits_valkyrie' || id === 'evo_bits_tesla') {
      const isValk = id === 'evo_bits_valkyrie';
      const isTesla = id === 'evo_bits_tesla';
      accent.setHex(0x4df4ff);

      const hx = isValk ? -2.65 : -0.95;
      this.placeHero(d, hx, 0.05, Math.PI * 0.5);

      const count = isValk ? 6 : isTesla ? 5 : Math.min(4, 1 + lv);
      const centerX = isValk ? 1.55 : hx;
      const orbitR = isValk ? 1.55 : isTesla ? 1.85 : 1.35;

      const hulk = d.hulks[0];
      hulk.visible = true;
      hulk.position.set(isValk ? 1.55 : 2.35, 0, 0.05);
      hulk.rotation.y = -Math.PI * 0.5;
      this.setEnemyFlash(hulk, Math.floor(t * 10) % 2 === 0);

      for (let i = 0; i < count; i++) {
        const ang = t * Math.PI * (isTesla ? 4 : 2) + (i / count) * Math.PI * 2;
        const bx = centerX + Math.cos(ang) * orbitR;
        const bz = 0.05 + Math.sin(ang) * orbitR * 0.85;
        const by = 1.25 + Math.sin(ang * 2) * 0.18;

        const dr = d.drones[i];
        dr.visible = true;
        dr.position.set(bx, by, bz);
        dr.lookAt(hulk.position.x, 1.0, hulk.position.z);

        if (isValk) {
          this.placeBeam(d, i, bx, by, bz, 1.55, 1.05, 0.05, 0.16, 0x38f8ff, 0.82);
        } else if (!isTesla) {
          const bt = (t * 3 + i * 0.25) % 1;
          const bolt = d.pulseBolts[i];
          bolt.visible = true;
          bolt.position.set(
            bx + (hulk.position.x - bx) * bt,
            by + (1.0 - by) * bt,
            bz + (hulk.position.z - bz) * bt
          );
          bolt.lookAt(hulk.position.x, 1.0, hulk.position.z);
        }
      }

      if (isTesla) {
        // Jagged 3D lightning ring linking all 5 orbiting drones + EMP crushing enemy bullets!
        let v = 0;
        for (let i = 0; i <= count; i++) {
          const drA = d.drones[i % count].position;
          const drB = d.drones[(i + 1) % count].position;
          for (let s = 0; s < 4 && v < 28; s++) {
            const u = s / 4;
            const jit = s === 0 ? 0 : Math.sin((t * 45 + i * 7 + s * 13)) * 0.18;
            d.lightningBuf[v * 3] = drA.x + (drB.x - drA.x) * u + jit;
            d.lightningBuf[v * 3 + 1] = drA.y + (drB.y - drA.y) * u + jit * 0.6;
            d.lightningBuf[v * 3 + 2] = drA.z + (drB.z - drA.z) * u - jit;
            v++;
          }
        }
        d.lightningLine.geometry.setDrawRange(0, v);
        d.lightningLine.geometry.attributes.position.needsUpdate = true;
        d.lightningLine.visible = true;

        const empT = (t * 2) % 1;
        d.shockRings[0].mesh.visible = true;
        d.shockRings[0].mesh.position.set(hx, 0.2, 0.05);
        d.shockRings[0].mesh.scale.setScalar(0.8 + empT * 1.9);
        d.shockRings[0].mat.color.setHex(0x62e8ff);

        d.enemyOrbs[0].visible = empT < 0.55;
        d.enemyOrbs[0].position.set(2.4 - empT * 2.2, 0.9, -0.4);
      }

      return {
        tag: isValk
          ? 'EVO · 6-DRONE KILL-CAGE'
          : isTesla
            ? 'EVO · TESLA CHAIN & EMP'
            : `DRONE BITS · ×${count}`,
        color: isValk || isTesla ? '#ffd166' : '#4df4ff',
      };
    }

    if (id === 'w_missile' || id === 'evo_missile_apoc' || id === 'evo_missile_cluster') {
      const isApoc = id === 'evo_missile_apoc';
      const isCluster = id === 'evo_missile_cluster';
      accent.setHex(0xffa826);
      this.placeHero(d, -2.65, 0.15, Math.PI * 0.5);

      if (isApoc) {
        // 8 Spiral zenith missiles + 3D Obsidian Micro-Singularity pulling 3 enemies together!
        d.singularityGroup.visible = true;
        d.singularityGroup.position.set(1.55, 0.9, 0.05);
        d.singularityGroup.rotation.y = t * Math.PI * 4;

        for (let m = 0; m < 6; m++) {
          const mt = (t * 1.8 + m / 6) % 1;
          const ang = m * 1.05;
          this.placeParabolicMissile(
            d,
            m,
            -2.45,
            0.15,
            1.55 + Math.cos(ang) * 0.55,
            0.05 + Math.sin(ang) * 0.55,
            2.7,
            mt,
            0xffa826
          );
        }

        const pull = (t * 2) % 1;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + t * 3;
          const dist = 1.65 * (1 - pull * 0.65);
          const foe = d.crawlers[i];
          foe.visible = true;
          foe.position.set(1.55 + Math.cos(a) * dist, 0, 0.05 + Math.sin(a) * dist);
          foe.lookAt(1.55, 0, 0.05);
          this.setEnemyFlash(foe, pull > 0.6);
        }
        return { tag: 'EVO · ZENITH SALVO & SINGULARITY', color: '#ffd166' };
      }

      if (isCluster) {
        // Mother missile rises to peakY=2.6m and splits into 5 golden EMP sub-munitions!
        const cycle = (t * 1.5) % 1;
        if (cycle < 0.46) {
          this.placeParabolicMissile(d, 0, -2.5, 0.15, 1.5, 0.05, 2.8, (cycle / 0.46) * 0.52, 0xffcf40);
        } else {
          const subT = (cycle - 0.46) / 0.54;
          const apexX = -0.5;
          for (let s = 0; s < 5; s++) {
            const tx = 0.7 + s * 0.58;
            const tz = ((s % 3) - 1) * 0.78;
            this.placeParabolicMissile(d, s, apexX, 0.05, tx, tz, 2.4, 0.5 + subT * 0.5, 0xffcf40);
            if (subT > 0.72 && s < 4) {
              d.shockRings[s].mesh.visible = true;
              d.shockRings[s].mesh.position.set(tx, 0.12, tz);
              d.shockRings[s].mesh.scale.setScalar((subT - 0.7) * 3.5);
              d.shockRings[s].mat.color.setHex(0xffcf40);
            }
          }
          this.placeSparks(d, 1.7, 0.5, 0.05, 14, subT, 1.9, 0xffcf40);
        }
        for (let i = 0; i < 3; i++) {
          d.crawlers[i].visible = true;
          d.crawlers[i].position.set(1.0 + i * 0.9, 0, (i - 1) * 0.65);
          d.crawlers[i].rotation.y = -Math.PI * 0.5;
          this.setEnemyFlash(d.crawlers[i], cycle > 0.8);
        }
        return { tag: 'EVO · ZENITH 5× CLUSTER MATRIX', color: '#ffd166' };
      }

      // Base w_missile
      const mCount = Math.min(5, 1 + lv);
      for (let m = 0; m < mCount; m++) {
        const mt = (t * 1.8 + m / mCount) % 1;
        const tx = 1.35 + (m % 2) * 1.15;
        const tz = ((m % 3) - 1) * 0.78;
        this.placeParabolicMissile(d, m, -2.35, 0.15, tx, tz, 2.08, mt, 0xffa826);
        if (mt > 0.78 && m < 4) {
          d.shockRings[m].mesh.visible = true;
          d.shockRings[m].mesh.position.set(tx, 0.12, tz);
          d.shockRings[m].mesh.scale.setScalar((mt - 0.75) * 4.0);
          d.shockRings[m].mat.color.setHex(0xffa826);
        }
      }
      for (let i = 0; i < 2; i++) {
        d.hulks[i].visible = true;
        d.hulks[i].position.set(1.4 + i * 1.35, 0, (i - 0.5) * 1.1);
        d.hulks[i].rotation.y = -Math.PI * 0.5;
        this.setEnemyFlash(d.hulks[i], (t * 2) % 1 > 0.75);
      }
      return { tag: `ZENITH SWARM · Lv.${lv}`, color: '#ffb838' };
    }

    // 3 Fallback Protocol Cards (3D Nano-Heal, 3D Credit Gems, 3D Power Shockwave)
    if (id === 'fallback_heal') {
      accent.setHex(0x22ff88);
      this.placeHero(d, 0, 0.1, t * Math.PI * 2);
      for (let i = 0; i < 6; i++) {
        const ht = (t * 1.8 + i / 6) % 1;
        const ang = (i / 6) * Math.PI * 2 + t * 2;
        const pil = d.healPillars[i];
        pil.visible = true;
        pil.position.set(Math.cos(ang) * 1.25, 0.3 + ht * 1.8, Math.sin(ang) * 1.25);
      }
      d.shockRings[0].mesh.visible = true;
      d.shockRings[0].mesh.position.set(0, 0.2 + ((t * 2) % 1) * 1.4, 0);
      d.shockRings[0].mesh.scale.setScalar(1.35);
      d.shockRings[0].mat.color.setHex(0x22ff88);
      return { tag: 'NANO REPAIR · +30% MAX HP', color: '#22ff88' };
    }

    if (id === 'fallback_credit') {
      accent.setHex(0xffcf40);
      this.placeHero(d, -0.8, 0.1, Math.PI * 0.35);
      for (let i = 0; i < 6; i++) {
        const gt = (t * 1.6 + i / 6) % 1;
        const ang = (i / 6) * Math.PI * 2 + gt * 4;
        const r = (1 - gt) * 2.6 + 0.25;
        const gem = d.goldGems[i];
        gem.visible = true;
        gem.position.set(-0.8 + Math.cos(ang) * r + (1 - gt) * 1.4, 0.7 + Math.sin(gt * Math.PI) * 0.6, Math.sin(ang) * r * 0.7);
        gem.rotation.set(t * 5, t * 7 + i, 0);
      }
      return { tag: 'DARKNET BOUNTY · +35 CR', color: '#ffcf40' };
    }

    // fallback_power
    accent.setHex(0x00f0ff);
    const wave = (t * 2) % 1;
    this.placeHero(d, -0.4, 0.1, Math.PI * 0.25);
    for (let k = 0; k < 2; k++) {
      d.shockRings[k].mesh.visible = true;
      d.shockRings[k].mesh.position.set(-0.4, 0.18 + k * 0.2, 0.1);
      d.shockRings[k].mesh.scale.setScalar(0.6 + ((wave + k * 0.35) % 1) * 2.4);
      d.shockRings[k].mat.color.setHex(k === 0 ? 0xffc845 : 0x00f0ff);
    }
    for (let i = 0; i < 2; i++) {
      const c = d.crawlers[i];
      c.visible = true;
      c.position.set(1.6 + wave * 0.8, 0, (i - 0.5) * 1.2);
      c.rotation.y = -Math.PI * 0.5;
      this.setEnemyFlash(c, wave < 0.5);
    }
    return { tag: 'BUS OVERPRESSURE · +5% ALL DMG', color: '#00f0ff' };
  }

  private drawTacticalOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    overlay: {
      tag: string;
      color: string;
      popText?: string;
      popX?: number;
      popY?: number;
      speedBars?: boolean;
    },
    t: number
  ): void {
    ctx.save();

    // Subtle top-left tactical HUD badge
    ctx.font = '800 12px "SF Pro Display", "Inter", system-ui, sans-serif';
    const textW = ctx.measureText(overlay.tag).width;
    ctx.fillStyle = 'rgba(4, 9, 20, 0.76)';
    ctx.fillRect(8, 8, textW + 16, 22);
    ctx.strokeStyle = overlay.color;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(8, 8, textW + 16, 22);

    ctx.fillStyle = overlay.color;
    ctx.fillText(overlay.tag, 16, 23);

    // Floating combat pop-up text (e.g. CRIT! +16% or +1 PROJ)
    if (overlay.popText && overlay.popX !== undefined && overlay.popY !== undefined) {
      const bounce = Math.sin(t * Math.PI * 4) * 4;
      const px = w * overlay.popX;
      const py = h * overlay.popY + bounce;
      ctx.font = '900 15px "SF Pro Display", "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.fillText(overlay.popText, px + 1.5, py + 1.5);
      ctx.fillStyle = overlay.color;
      ctx.fillText(overlay.popText, px, py);
    }

    // Animated Overclock Frequency Equalizer Bars for p_clock
    if (overlay.speedBars) {
      const bx = w - 64;
      const by = 26;
      for (let i = 0; i < 6; i++) {
        const bh = 6 + Math.abs(Math.sin(t * Math.PI * 10 + i * 0.9)) * 15;
        ctx.fillStyle = i % 2 === 0 ? '#00f7ff' : '#80ffff';
        ctx.fillRect(bx + i * 8, by - bh, 5, bh);
      }
    }

    ctx.restore();
  }
}
