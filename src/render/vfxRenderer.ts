import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SynthAudioEngine } from '../audio/synthAudio';
import { MISSILE_TRAIL_CAPACITY, VfxEvent } from '../sim/entities';
import { GameSim } from '../sim/gameSim';
import { CyberScene } from './cyberScene';
import { CyberFloor } from './floorShader';
import { HeroAnimator } from './heroAnimator';
import { ModelRegistry } from './modelLoader';

const MAX_SLASH_POOL = 28;
const MAX_BEAM_SEGMENTS = 64;
const MAX_LIGHTNING_CHAINS = 24;
const MAX_EXPLOSION_RINGS = 56;
const MAX_SPARKS = 460;
const MAX_DRONE_MESHES = 12;
const MAX_MISSILE_VISUALS = 64;
const MAX_ULT_RIFT_ARCS = 14;
const SPECTER_DEBRIS_COUNT = 28;
const SPECTER_FORK_COUNT = 10;

interface SlashVisual {
  active: boolean;
  elapsed: number;
  duration: number;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

interface BeamVisual {
  active: boolean;
  elapsed: number;
  duration: number;
  coreMesh: THREE.Mesh;
  sheathMesh: THREE.Mesh;
  nodeSphere: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  sheathMat: THREE.ShaderMaterial;
  nodeMat: THREE.MeshBasicMaterial;
}

interface LightningVisual {
  active: boolean;
  elapsed: number;
  duration: number;
  line: THREE.Line;
  positions: Float32Array;
  material: THREE.LineBasicMaterial;
}

interface RingVisual {
  active: boolean;
  elapsed: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  maxRadius: number;
  color: THREE.Color;
}

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  elapsed: number;
  duration: number;
  scale: number;
  color: THREE.Color;
}

interface MissileTrailSlot {
  ribbon: THREE.Mesh;
  positions: Float32Array;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicMaterial;
}

// Crossed perpendicular dual-ribbon geometry: vUv.x goes 0..1 across width from ANY viewing angle!
function createCrossedRibbonBeamGeometry(): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(1, 1, 1, 1);
  const p2 = new THREE.PlaneGeometry(1, 1, 1, 1);
  p2.rotateY(Math.PI * 0.5);
  return mergeGeometries([p1, p2], false)!;
}

// Dual-layer Volumetric Soft-Edge Flow Shader (`pow(1.0 - abs(vUv.x * 2.0 - 1.0), 2.2)` + dynamic UV energy pulse)
function createVolumetricBeamShaderMaterial(initialHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color(initialHex) },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;

      void main() {
        float xNorm = abs(vUv.x * 2.0 - 1.0);
        // Soft Gaussian-like volumetric sheath profile + blazing white inner spine
        float sheath = pow(max(0.0001, 1.0 - xNorm), 2.2);
        float core = pow(max(0.0001, 1.0 - xNorm), 7.5);

        // Longitudinal energy flow waves + soft tapered end-caps (zero stiff rectangular cutoffs!)
        float flowA = 0.78 + 0.34 * sin(vUv.y * 22.0 - uTime * 28.0);
        float flowB = 0.85 + 0.25 * cos(vUv.y * 37.0 + uTime * 19.0);
        float endCap = smoothstep(0.0, 0.11, vUv.y) * (1.0 - smoothstep(0.89, 1.0, vUv.y));

        vec3 hotCore = vec3(1.95, 2.1, 2.3) * core;
        vec3 plasmaSheath = uColor * 1.65 * sheath * flowA * flowB;
        float alpha = clamp((sheath * 0.76 + core * 0.92) * endCap * uOpacity, 0.0, 0.92);
        if (alpha < 0.008) discard;
        gl_FragColor = vec4((plasmaSheath + hotCore) * endCap, alpha);
      }
    `,
  });
}

export class VfxRenderer {
  readonly root = new THREE.Group();

  // 1. Plasma Glaive Crescent Slashes + 3D Infinite Halo Saw Rings
  private readonly slashPool: SlashVisual[] = [];
  private readonly haloSawGroup = new THREE.Group();
  private readonly haloSawMeshes: THREE.Mesh[] = [];

  // 2. Volumetric Soft-Edge Prism Railgun Beams + Endpoint Node Spheres + Scorch Lanes
  private readonly beamPool: BeamVisual[] = [];
  private readonly scorchPool: THREE.Mesh[] = [];
  private readonly scorchMat: THREE.ShaderMaterial;

  // 3. Drone Bits 3D Models + Pulse Darts + Jagged 3D Lightning Chains
  private readonly droneMeshes: THREE.Group[] = [];
  private readonly pulseBoltMesh: THREE.InstancedMesh;
  private readonly lightningPool: LightningVisual[] = [];

  // 4. Zenith 4.5m Parabolic Missiles + Glowing 3D Ribbon Trails
  private readonly missileBodyMesh: THREE.InstancedMesh;
  private readonly missileTrails: MissileTrailSlot[] = [];

  // 5A. Rebuilt Zero-Pulse Ultimate: 14 Curved Dual-Color Crescent Dimensional Rift Ribbons
  private readonly zeroUltGroup = new THREE.Group();
  private readonly zeroUltArcs: THREE.Mesh[] = [];
  private readonly zeroUltMat: THREE.ShaderMaterial;
  private zeroUltTimer = 0;
  private readonly zeroUltDuration = 0.62;

  // 5B. Rebuilt Prism-Aegis Ultimate: Multi-Layer Concentric Sky Cannon + Counter-Rotating Rings + Ground Cyber Sigil + 6 Volumetric Beams w/ Node Spheres
  private readonly prismOrbitalGroup = new THREE.Group();
  private readonly prismInnerCoreMesh: THREE.Mesh;
  private readonly prismOuterVolMesh: THREE.Mesh;
  private readonly prismOuterVolMat: THREE.ShaderMaterial;
  private readonly prismHoloRings: THREE.Mesh[] = [];
  private readonly prismSigilMesh: THREE.Mesh;
  private readonly prismSigilMat: THREE.ShaderMaterial;
  private readonly prismSweepBeams: THREE.Mesh[] = [];
  private readonly prismSweepMat: THREE.ShaderMaterial;
  private readonly prismNodeSpheres: THREE.Mesh[] = [];

  // 5C. Rebuilt Specter-Swarm Ultimate: Deep Obsidian Dark Core + Skewed Glowing Accretion Rings + Floating Shards + 10 Forked 3D Lightning Chains
  private readonly specterSingularityGroup = new THREE.Group();
  private readonly specterDarkCore: THREE.Mesh;
  private readonly specterDarkCoreMat: THREE.ShaderMaterial;
  private readonly specterAccretionRings: THREE.Mesh[] = [];
  private readonly specterAccretionMat: THREE.ShaderMaterial;
  private readonly specterDebrisInstanced: THREE.InstancedMesh;
  private readonly specterForkLines: THREE.LineSegments[] = [];
  private readonly specterForkBuffers: Float32Array[] = [];

  // 6. Instanced Hex Shockwaves, Sparks & DeathRecap Lethal Ring
  private readonly ringSlots: RingVisual[] = [];
  private readonly hexRingInstanced: THREE.InstancedMesh;
  private readonly sparks: SparkParticle[] = [];
  private readonly sparkInstanced: THREE.InstancedMesh;
  private readonly lethalMarkerRing: THREE.Mesh;

  private nextSlashIdx = 0;
  private nextBeamIdx = 0;
  private nextLightningIdx = 0;
  private nextRingIdx = 0;
  private nextSparkIdx = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly dirVec = new THREE.Vector3();
  private readonly quatScratch = new THREE.Quaternion();
  private audio: SynthAudioEngine | null = null;

  constructor(
    private readonly cyberScene: CyberScene,
    private readonly floor: CyberFloor,
    private readonly heroAnim: HeroAnimator,
    private readonly models: ModelRegistry,
    audio?: SynthAudioEngine
  ) {
    this.audio = audio ?? null;
    this.root.name = 'vfx_renderer_root';
    this.cyberScene.scene.add(this.root);

    // --- 1. Custom GLSL Crescent Blade-Wave Shader Pool ---
    const slashGeo = new THREE.PlaneGeometry(2, 2);
    slashGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < MAX_SLASH_POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uColor: { value: new THREE.Color(0x00f0ff) },
          uProgress: { value: 0 },
          uArcAngle: { value: 2.4 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vLocal;
          void main() {
            vLocal = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          varying vec2 vLocal;
          uniform vec3 uColor;
          uniform float uProgress;
          uniform float uArcAngle;

          void main() {
            float r = length(vLocal);
            if (r > 1.0 || r < 0.58) discard;

            float ang = atan(vLocal.x, vLocal.y);
            float halfArc = max(0.2, uArcAngle * 0.5);
            if (abs(ang) > halfArc) discard;

            // Tapered horn tips so crescent ends come to razor points!
            float tipTaper = pow(max(0.0001, cos((ang / halfArc) * 1.570796)), 0.65);
            float normSweep = (ang + halfArc) / max(0.01, uArcAngle);
            float lead = smoothstep(uProgress - 0.58, uProgress + 0.15, normSweep);
            float radialEdge = smoothstep(0.58, 0.88, r) * (1.0 - smoothstep(0.93, 1.0, r));
            float razorRim = smoothstep(0.87, 0.95, r) * (1.0 - smoothstep(0.96, 1.0, r));

            float fade = 1.0 - uProgress * uProgress;
            vec3 hotEdge = vec3(0.22, 0.92, 1.28);
            vec3 body = (uColor * 0.62 * radialEdge + hotEdge * razorRim * 0.55) * tipTaper;
            float alpha = clamp((radialEdge * 0.52 + razorRim * 0.72) * tipTaper * (0.38 + 0.62 * lead) * fade, 0.0, 0.68);
            if (alpha < 0.01) discard;
            gl_FragColor = vec4(body, alpha);
          }
        `,
      });
      const mesh = new THREE.Mesh(slashGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.slashPool.push({ active: false, elapsed: 0, duration: 0.25, mesh, material: mat });
    }

    const sawGeo = new THREE.TorusGeometry(1, 0.022, 8, 42);
    sawGeo.rotateX(Math.PI / 2);
    const sawMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00e8ff).multiplyScalar(1.45),
      transparent: true,
      opacity: 0.82,
      toneMapped: false,
    });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(sawGeo, sawMat);
      this.haloSawGroup.add(m);
      this.haloSawMeshes.push(m);
    }
    this.haloSawGroup.visible = false;
    this.root.add(this.haloSawGroup);

    // --- 2. Dual-Layer Volumetric Flow-Shader Railgun Beams + Endpoint Flare Nodes ---
    const coreCylGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    const crossedRibbonGeo = createCrossedRibbonBeamGeometry();
    const flareNodeGeo = new THREE.SphereGeometry(1, 10, 10);

    for (let i = 0; i < MAX_BEAM_SEGMENTS; i++) {
      const coreMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xffffff).multiplyScalar(2.4),
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const sheathMat = createVolumetricBeamShaderMaterial(0x38f8ff);
      const nodeMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x9efaff).multiplyScalar(2.2),
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const coreMesh = new THREE.Mesh(coreCylGeo, coreMat);
      const sheathMesh = new THREE.Mesh(crossedRibbonGeo, sheathMat);
      const nodeSphere = new THREE.Mesh(flareNodeGeo, nodeMat);
      coreMesh.visible = false;
      sheathMesh.visible = false;
      nodeSphere.visible = false;
      this.root.add(coreMesh, sheathMesh, nodeSphere);
      this.beamPool.push({
        active: false,
        elapsed: 0,
        duration: 0.28,
        coreMesh,
        sheathMesh,
        nodeSphere,
        coreMat,
        sheathMat,
        nodeMat,
      });
    }

    const scorchPlane = new THREE.PlaneGeometry(1, 1);
    scorchPlane.rotateX(-Math.PI / 2);
    this.scorchMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          float edge = pow(max(0.0001, 1.0 - abs(vUv.x * 2.0 - 1.0)), 2.4);
          float core = pow(max(0.0001, 1.0 - abs(vUv.x * 2.0 - 1.0)), 6.2);
          float pulse = 0.75 + 0.3 * sin(vUv.y * 24.0 - uTime * 16.0);
          float cap = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
          float alpha = edge * 0.78 * cap;
          if (alpha < 0.01) discard;
          vec3 col = (vec3(0.0, 1.6, 1.45) * edge * pulse + vec3(1.9, 2.2, 2.2) * core) * cap;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(scorchPlane, this.scorchMat);
      m.visible = false;
      this.root.add(m);
      this.scorchPool.push(m);
    }

    // --- 3. 3D Drone Bits + Pulse Bolts + Jagged 3D Lightning ---
    for (let i = 0; i < MAX_DRONE_MESHES; i++) {
      const d = this.models.instantiateSceneClone('drone_bit');
      d.visible = false;
      this.root.add(d);
      this.droneMeshes.push(d);
    }

    const boltGeo = new THREE.ConeGeometry(0.14, 0.76, 6);
    boltGeo.rotateX(Math.PI / 2);
    const boltMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x4df4ff).multiplyScalar(2.2),
      toneMapped: false,
    });
    this.pulseBoltMesh = new THREE.InstancedMesh(boltGeo, boltMat, 256);
    this.pulseBoltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pulseBoltMesh.frustumCulled = false;
    this.pulseBoltMesh.count = 0;
    this.root.add(this.pulseBoltMesh);

    const maxChainVerts = 32;
    for (let i = 0; i < MAX_LIGHTNING_CHAINS; i++) {
      const positions = new Float32Array(maxChainVerts * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({
        color: new THREE.Color(0x62e8ff).multiplyScalar(2.4),
        transparent: true,
        opacity: 1,
        toneMapped: false,
      });
      const line = new THREE.Line(geo, material);
      line.visible = false;
      line.frustumCulled = false;
      this.root.add(line);
      this.lightningPool.push({
        active: false,
        elapsed: 0,
        duration: 0.2,
        line,
        positions,
        material,
      });
    }

    // --- 4. Zenith 4.5m Parabolic Missiles + Glowing 3D Ribbon Trails ---
    const missileGeo = new THREE.ConeGeometry(0.18, 0.82, 6);
    missileGeo.rotateX(Math.PI / 2);
    const missileMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffc238).multiplyScalar(2.2),
      toneMapped: false,
    });
    this.missileBodyMesh = new THREE.InstancedMesh(missileGeo, missileMat, MAX_MISSILE_VISUALS);
    this.missileBodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.missileBodyMesh.frustumCulled = false;
    this.missileBodyMesh.count = 0;
    this.root.add(this.missileBodyMesh);

    for (let i = 0; i < MAX_MISSILE_VISUALS; i++) {
      const positions = new Float32Array(MISSILE_TRAIL_CAPACITY * 2 * 3);
      const indices: number[] = [];
      for (let k = 0; k < MISSILE_TRAIL_CAPACITY - 1; k++) {
        const a = k * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
      );
      geometry.setIndex(indices);
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xff9e1b).multiplyScalar(1.9),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const ribbon = new THREE.Mesh(geometry, material);
      ribbon.visible = false;
      ribbon.frustumCulled = false;
      this.root.add(ribbon);
      this.missileTrails.push({ ribbon, positions, geometry, material });
    }

    // --- 5A. REBUILT ZERO-PULSE ULTIMATE: 14 Curved Dual-Color Crescent Dimensional Rift Ribbons ---
    // Wide curved annular blade sector (NOT straight rectangular sticks!)
    const riftArcGeo = new THREE.RingGeometry(2.3, 4.15, 40, 2, -Math.PI * 0.44, Math.PI * 0.88);
    riftArcGeo.rotateX(-Math.PI / 2);
    this.zeroUltMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uFade: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vLocal;
        void main() {
          vLocal = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        uniform float uTime;
        uniform float uFade;

        void main() {
          float r = length(vLocal);
          float rNorm = clamp((r - 2.3) / (4.15 - 2.3), 0.0, 1.0);
          float ang = atan(vLocal.y, vLocal.x); // centered around 0
          float angNorm = clamp(abs(ang) / (3.14159265 * 0.44), 0.0, 1.0);

          // Razor-tapered crescent horns + controlled HDR dual-tone cyan/magenta + crisp thin white spine
          float hornTaper = pow(max(0.0001, 1.0 - angNorm), 0.8);
          float radialSoft = pow(max(0.0001, sin(rNorm * 3.14159265)), 1.65);
          float whiteSpine = pow(max(0.0001, 1.0 - abs(rNorm - 0.72) * 4.2), 5.0);
          float flow = 0.82 + 0.25 * sin(ang * 9.0 - uTime * 22.0);

          vec3 cyanCol = vec3(0.0, 1.38, 1.78);
          vec3 violetRift = vec3(1.42, 0.16, 1.72);
          vec3 baseBand = mix(violetRift, cyanCol, smoothstep(0.2, 0.78, rNorm)) * radialSoft * flow;
          vec3 hotCore = vec3(1.55, 1.65, 1.85) * whiteSpine;

          float alpha = clamp((radialSoft * 0.72 + whiteSpine * 0.88) * hornTaper * uFade, 0.0, 0.86);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4((baseBand + hotCore) * hornTaper * uFade, alpha);
        }
      `,
    });

    for (let i = 0; i < MAX_ULT_RIFT_ARCS; i++) {
      const m = new THREE.Mesh(riftArcGeo, this.zeroUltMat);
      this.zeroUltGroup.add(m);
      this.zeroUltArcs.push(m);
    }
    this.zeroUltGroup.visible = false;
    this.root.add(this.zeroUltGroup);

    // --- 5B. REBUILT PRISM-AEGIS ULTIMATE: Multi-Layer Orbital Cannon + Counter-Rotating Rings + Ground Astrolabe Sigil + 6 Volumetric Beams ---
    this.prismInnerCoreMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.32, 24, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xffffff).multiplyScalar(2.3),
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.prismInnerCoreMesh.position.y = 12;

    this.prismOuterVolMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vViewNorm;
        void main() {
          vUv = uv;
          vViewNorm = normalize(normalMatrix * normal + vec3(1e-5));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        varying vec3 vViewNorm;
        uniform float uTime;
        void main() {
          // Smooth volumetric cylinder silhouette (pow(viewNormZ, 2.2) eliminates hard rectangle edges!)
          float rimSoft = pow(max(0.0001, abs(vViewNorm.z)), 2.2);
          float energyWave = 0.72 + 0.38 * sin(vUv.y * 28.0 + uTime * 20.0);
          float helix = 0.75 + 0.35 * cos(vUv.x * 12.566 + vUv.y * 18.0 - uTime * 15.0);
          vec3 col = mix(vec3(0.75, 0.32, 1.95), vec3(0.15, 1.75, 2.1), rimSoft) * energyWave * helix;
          float alpha = clamp(rimSoft * 0.68, 0.0, 0.85);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.prismOuterVolMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 1.18, 24, 24, 1, true),
      this.prismOuterVolMat
    );
    this.prismOuterVolMesh.position.y = 12;
    this.prismOrbitalGroup.add(this.prismInnerCoreMesh, this.prismOuterVolMesh);

    // 3 Counter-Rotating Holographic Energy Rings along the orbital column
    const holoRingRadii = [1.55, 2.35, 1.95];
    for (let i = 0; i < 3; i++) {
      const rMesh = new THREE.Mesh(
        new THREE.TorusGeometry(holoRingRadii[i], 0.045, 8, 36),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(i % 2 === 0 ? 0x38f8ff : 0xc084fc).multiplyScalar(2.0),
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );
      rMesh.position.y = 1.4 + i * 2.1;
      this.prismOrbitalGroup.add(rMesh);
      this.prismHoloRings.push(rMesh);
    }

    // Ground Rotating Cyber Astrolabe / Magic-Sigil Reticle
    const sigilGeo = new THREE.PlaneGeometry(9.6, 9.6);
    sigilGeo.rotateX(-Math.PI / 2);
    this.prismSigilMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vLocal;
        void main() {
          vLocal = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        uniform float uTime;

        void main() {
          float r = length(vLocal);
          if (r > 0.98) discard;
          float ang = atan(vLocal.y, vLocal.x);

          // Concentric cyber reticle rings + 6-point hexagram harmonics + degree ticks
          float ringOuter = 1.0 - smoothstep(0.0, 0.025, abs(r - 0.88));
          float ringMid = 1.0 - smoothstep(0.0, 0.022, abs(r - 0.62));
          float ringInner = 1.0 - smoothstep(0.0, 0.028, abs(r - 0.32));

          float ticks = step(0.55, sin(ang * 24.0 + uTime * 3.0)) * (1.0 - smoothstep(0.0, 0.05, abs(r - 0.76)));
          float hexStar = 1.0 - smoothstep(0.0, 0.026, abs(r - (0.52 + 0.12 * cos(ang * 6.0 - uTime * 2.4))));
          float spokes = smoothstep(0.985, 0.999, abs(cos(ang * 3.0))) * smoothstep(0.28, 0.88, r);

          vec3 cyan = vec3(0.15, 1.75, 2.1);
          vec3 violet = vec3(1.25, 0.55, 2.2);
          float pattern = ringOuter + ringInner + ticks * 0.75 + spokes * 0.65;
          vec3 col = cyan * pattern + violet * (ringMid + hexStar * 1.15);
          float alpha = clamp((pattern + ringMid + hexStar) * 0.82, 0.0, 0.92);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.prismSigilMesh = new THREE.Mesh(sigilGeo, this.prismSigilMat);
    this.prismSigilMesh.position.y = 0.045;
    this.prismOrbitalGroup.add(this.prismSigilMesh);

    // 6 Volumetric Flowing Sweeping Beams + Glowing Node Spheres
    const sweepRibbonGeo = createCrossedRibbonBeamGeometry();
    sweepRibbonGeo.translate(0, 0.5, 0);
    sweepRibbonGeo.rotateX(Math.PI / 2);
    this.prismSweepMat = createVolumetricBeamShaderMaterial(0x28f0ff);

    const prismNodeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xe0ffff).multiplyScalar(2.2),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const beam = new THREE.Mesh(sweepRibbonGeo, this.prismSweepMat);
      beam.position.y = 0.55;
      beam.rotation.y = ang;
      beam.scale.set(0.75, 0.75, 14.5);
      this.prismOrbitalGroup.add(beam);
      this.prismSweepBeams.push(beam);

      // Pulsing refraction node spheres along each sweeping beam (r = 4.6m & r = 9.6m)
      for (const nodeDist of [4.6, 9.6]) {
        const sp = new THREE.Mesh(flareNodeGeo, prismNodeMat);
        sp.position.set(Math.sin(ang) * nodeDist, 0.58, Math.cos(ang) * nodeDist);
        sp.scale.setScalar(nodeDist < 6 ? 0.28 : 0.22);
        this.prismOrbitalGroup.add(sp);
        this.prismNodeSpheres.push(sp);
      }
    }
    this.prismOrbitalGroup.visible = false;
    this.root.add(this.prismOrbitalGroup);

    // --- 5C. REBUILT SPECTER-SWARM ULTIMATE: Deep Obsidian Dark Core + Skewed Accretion Rings + Shards + 10 Forked Lightning Chains ---
    this.specterDarkCoreMat = new THREE.ShaderMaterial({
      transparent: false,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal + vec3(1e-5));
          vViewDir = normalize(-mvPos.xyz + vec3(1e-5));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        uniform float uTime;

        void main() {
          float ndv = clamp(dot(vNormalView, vViewDir), 0.0, 1.0);
          // Deep pitch-black obsidian abyss center + crisp violet-gold event horizon Fresnel rim!
          float rim = pow(max(0.0001, 1.0 - ndv), 4.2);
          float pulse = 0.88 + 0.18 * sin(uTime * 11.0);
          vec3 abyss = vec3(0.002, 0.001, 0.006);
          vec3 horizon = mix(vec3(1.25, 0.25, 2.1), vec3(2.2, 1.55, 0.3), pow(max(0.0001, rim), 1.6));
          gl_FragColor = vec4(abyss + horizon * rim * 1.45 * pulse, 1.0);
        }
      `,
    });
    this.specterDarkCore = new THREE.Mesh(
      new THREE.SphereGeometry(1.32, 28, 28),
      this.specterDarkCoreMat
    );
    this.specterDarkCore.renderOrder = 14;
    this.specterSingularityGroup.add(this.specterDarkCore);

    // 3 Multi-Angle Skewed Swirling Plasma Accretion Rings (clear inner gap r=1.85..3.55 so dark core stays pitch-black!)
    const accGeo = new THREE.RingGeometry(1.85, 3.55, 48, 2);
    this.specterAccretionMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vLocal;
        void main() {
          vLocal = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        uniform float uTime;

        void main() {
          float r = length(vLocal);
          float rNorm = clamp((r - 1.85) / (3.55 - 1.85), 0.0, 1.0);
          float ang = atan(vLocal.y, vLocal.x);

          float radialSoft = pow(max(0.0001, sin(rNorm * 3.14159265)), 1.75);
          float spiral = 0.58 + 0.42 * sin(ang * 5.0 - r * 4.5 + uTime * 12.0);
          float hotInner = pow(max(0.0001, 1.0 - rNorm), 2.4);

          vec3 violet = vec3(1.05, 0.25, 1.75);
          vec3 gold = vec3(1.75, 1.25, 0.25);
          vec3 col = mix(violet, gold, hotInner * 0.85) * radialSoft * (0.65 + 0.55 * spiral);
          float alpha = clamp(radialSoft * (0.38 + 0.42 * spiral), 0.0, 0.76);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(accGeo, this.specterAccretionMat);
      this.specterSingularityGroup.add(ring);
      this.specterAccretionRings.push(ring);
    }

    // 28 Orbiting Floating 3D Voxel Shards around the singularity
    const debrisGeo = new THREE.OctahedronGeometry(0.18, 0);
    const debrisMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffc845).multiplyScalar(2.0),
      toneMapped: false,
    });
    this.specterDebrisInstanced = new THREE.InstancedMesh(
      debrisGeo,
      debrisMat,
      SPECTER_DEBRIS_COUNT
    );
    this.specterDebrisInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.specterDebrisInstanced.frustumCulled = false;
    this.specterSingularityGroup.add(this.specterDebrisInstanced);

    // 10 Fierce Jagged 3D Forked Lightning Chains shooting outward from singularity (LineSegments => ZERO backtracking lines!)
    for (let i = 0; i < SPECTER_FORK_COUNT; i++) {
      // Main branch (6 segments = 12 verts) + secondary fork branch (3 segments = 6 verts) = 18 verts
      const buf = new Float32Array(18 * 3);
      const lGeo = new THREE.BufferGeometry();
      lGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(buf, 3).setUsage(THREE.DynamicDrawUsage)
      );
      const lMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(i % 2 === 0 ? 0xd884ff : 0xffcf48).multiplyScalar(2.3),
        transparent: true,
        opacity: 0.92,
        toneMapped: false,
      });
      const line = new THREE.LineSegments(lGeo, lMat);
      line.frustumCulled = false;
      this.specterSingularityGroup.add(line);
      this.specterForkLines.push(line);
      this.specterForkBuffers.push(buf);
    }

    this.specterSingularityGroup.position.y = 1.55;
    this.specterSingularityGroup.visible = false;
    this.root.add(this.specterSingularityGroup);

    // --- 6. Pooled Hex Shockwave Rings & 3D Sparks ---
    for (let i = 0; i < MAX_EXPLOSION_RINGS; i++) {
      this.ringSlots.push({
        active: false,
        elapsed: 0,
        duration: 0.35,
        x: 0,
        y: 0.1,
        z: 0,
        maxRadius: 3,
        color: new THREE.Color(0x00f0ff),
      });
    }
    const hexRingGeo = new THREE.RingGeometry(0.84, 1.0, 6);
    hexRingGeo.rotateX(-Math.PI / 2);
    const hexRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.hexRingInstanced = new THREE.InstancedMesh(hexRingGeo, hexRingMat, MAX_EXPLOSION_RINGS);
    this.hexRingInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.hexRingInstanced.frustumCulled = false;
    this.hexRingInstanced.count = 0;
    this.root.add(this.hexRingInstanced);

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        elapsed: 0,
        duration: 0.35,
        scale: 1,
        color: new THREE.Color(0x00f0ff),
      });
    }
    const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.42);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInstanced.frustumCulled = false;
    this.sparkInstanced.count = 0;
    this.root.add(this.sparkInstanced);

    const lethalGeo = new THREE.RingGeometry(1.1, 1.35, 24);
    lethalGeo.rotateX(-Math.PI / 2);
    this.lethalMarkerRing = new THREE.Mesh(
      lethalGeo,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xff3355).multiplyScalar(2.4),
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    this.lethalMarkerRing.visible = false;
    this.root.add(this.lethalMarkerRing);
  }

  prewarmShaders(): void {
    this.slashPool[0].mesh.visible = true;
    this.beamPool[0].coreMesh.visible = true;
    this.beamPool[0].sheathMesh.visible = true;
    this.beamPool[0].nodeSphere.visible = true;
    this.scorchPool[0].visible = true;
    this.haloSawGroup.visible = true;
    this.zeroUltGroup.visible = true;
    this.prismOrbitalGroup.visible = true;
    this.specterSingularityGroup.visible = true;
    this.cyberScene.renderer.compile(this.cyberScene.scene, this.cyberScene.camera);
    this.slashPool[0].mesh.visible = false;
    this.beamPool[0].coreMesh.visible = false;
    this.beamPool[0].sheathMesh.visible = false;
    this.beamPool[0].nodeSphere.visible = false;
    this.scorchPool[0].visible = false;
    this.haloSawGroup.visible = false;
    this.zeroUltGroup.visible = false;
    this.prismOrbitalGroup.visible = false;
    this.specterSingularityGroup.visible = false;
  }

  reset(): void {
    for (const s of this.slashPool) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const b of this.beamPool) {
      b.active = false;
      b.coreMesh.visible = false;
      b.sheathMesh.visible = false;
      b.nodeSphere.visible = false;
    }
    for (const l of this.lightningPool) {
      l.active = false;
      l.line.visible = false;
    }
    for (const r of this.ringSlots) r.active = false;
    for (const sp of this.sparks) sp.active = false;
    for (const d of this.droneMeshes) d.visible = false;
    for (const t of this.missileTrails) t.ribbon.visible = false;
    for (const sc of this.scorchPool) sc.visible = false;

    this.haloSawGroup.visible = false;
    this.zeroUltGroup.visible = false;
    this.zeroUltTimer = 0;
    this.prismOrbitalGroup.visible = false;
    this.specterSingularityGroup.visible = false;
    this.lethalMarkerRing.visible = false;
    this.pulseBoltMesh.count = 0;
    this.missileBodyMesh.count = 0;
    this.hexRingInstanced.count = 0;
    this.sparkInstanced.count = 0;
    this.floor.reset();
  }

  consumeSimEvents(sim: GameSim): void {
    for (let i = 0; i < sim.vfxEvents.length; i++) {
      this.handleEvent(sim.vfxEvents[i]);
    }
    sim.vfxEvents.length = 0;
  }

  private handleEvent(ev: VfxEvent): void {
    switch (ev.kind) {
      case 'floor_pulse': {
        this.floor.pushPulse(ev.x, ev.z, ev.radius, ev.strength, ev.colorHex);
        if (ev.strength >= 1.2) {
          this.cyberScene.addShake(Math.min(0.42, ev.strength * 0.18));
        }
        break;
      }

      case 'afterimage': {
        this.heroAnim.spawnAfterimage(ev.x, ev.z, ev.yaw, ev.colorHex);
        break;
      }

      case 'glaive_slash': {
        this.audio?.playGlaiveSlash();
        this.spawnSlashWave(ev.x, ev.z, ev.angle, ev.radius, ev.arcAngle, ev.colorHex, 0.12);
        if (ev.isCross) {
          this.spawnSlashWave(
            ev.x,
            ev.z,
            ev.angle + Math.PI * 0.5,
            ev.radius,
            ev.arcAngle,
            ev.colorHex,
            -0.18
          );
        }
        break;
      }

      case 'rail_beam': {
        this.audio?.playRailgun();
        for (let i = 0; i < ev.points.length - 1; i++) {
          const p0 = ev.points[i];
          const p1 = ev.points[i + 1];
          this.spawnBeamSegment(
            p0,
            p1,
            ev.width,
            ev.colorHex,
            ev.isHelix ? 0.38 : 0.26
          );
          // Endpoint impact shock ring & sparks at EVERY target / refraction bounce!
          this.spawnHexRing(p1.x, p1.y, p1.z, 1.25, ev.colorHex, 0.24);
          this.spawnSparkBurst(p1.x, p1.y, p1.z, 5, ev.colorHex, 6.8);
        }
        const muzzle = ev.points[0];
        if (muzzle) {
          this.spawnHexRing(muzzle.x, muzzle.y, muzzle.z, 1.3, ev.colorHex, 0.22);
        }
        break;
      }

      case 'lightning_chain': {
        this.spawnJaggedLightning(ev.points, ev.colorHex);
        break;
      }

      case 'explosion': {
        this.audio?.playExplosion(ev.radius >= 3.5);
        this.spawnHexRing(ev.x, ev.y, ev.z, ev.radius * 1.15, ev.colorHex, 0.36);
        this.spawnSparkBurst(ev.x, ev.y + 0.35, ev.z, 12, ev.colorHex, 8.5);
        this.cyberScene.addShake(Math.min(0.32, ev.radius * 0.055));
        break;
      }

      case 'emp_ring': {
        this.spawnHexRing(ev.x, 0.35, ev.z, ev.radius, ev.colorHex, 0.44);
        break;
      }

      case 'perfect_dodge': {
        this.audio?.playPerfectDodge();
        this.spawnHexRing(ev.x, 0.4, ev.z, 5.8, 0x00f7ff, 0.48);
        this.spawnHexRing(ev.x, 0.45, ev.z, 3.6, 0xffc845, 0.4);
        this.spawnSparkBurst(ev.x, 0.9, ev.z, 16, 0x00f7ff, 11.0);
        break;
      }

      case 'ult_zero_slashes': {
        this.audio?.playUltimate();
        this.triggerZeroDimensionalSlashes(ev.x, ev.z);
        this.cyberScene.addShake(0.5);
        break;
      }

      case 'hit_spark': {
        this.spawnSparkBurst(
          ev.x,
          ev.y,
          ev.z,
          ev.isCrit ? 6 : 3,
          ev.colorHex,
          ev.isCrit ? 9.0 : 5.5
        );
        break;
      }
    }
  }

  private spawnSlashWave(
    x: number,
    z: number,
    yaw: number,
    radius: number,
    arcAngle: number,
    colorHex: number,
    tiltZ: number
  ): void {
    const slot = this.slashPool[this.nextSlashIdx];
    this.nextSlashIdx = (this.nextSlashIdx + 1) % MAX_SLASH_POOL;

    slot.active = true;
    slot.elapsed = 0;
    slot.duration = 0.25;
    (slot.material.uniforms.uColor.value as THREE.Color).setHex(colorHex);
    slot.material.uniforms.uArcAngle.value = arcAngle;
    slot.material.uniforms.uProgress.value = 0;

    slot.mesh.position.set(x, 0.88, z);
    slot.mesh.rotation.set(0, yaw, tiltZ);
    slot.mesh.scale.setScalar(radius);
    slot.mesh.visible = true;
  }

  private spawnBeamSegment(
    a: { x: number; y: number; z: number },
    b: { x: number; y: number; z: number },
    width: number,
    colorHex: number,
    duration: number
  ): void {
    const slot = this.beamPool[this.nextBeamIdx];
    this.nextBeamIdx = (this.nextBeamIdx + 1) % MAX_BEAM_SEGMENTS;

    this.dirVec.set(b.x - a.x, b.y - a.y, b.z - a.z);
    const len = this.dirVec.length();
    if (len < 0.05) return;

    this.dirVec.divideScalar(len);
    this.quatScratch.setFromUnitVectors(this.upVec, this.dirVec);

    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const mz = (a.z + b.z) * 0.5;

    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
    (slot.sheathMat.uniforms.uColor.value as THREE.Color).setHex(colorHex);
    slot.sheathMat.uniforms.uOpacity.value = 1.0;
    slot.coreMat.opacity = 1;
    slot.nodeMat.color.setHex(colorHex).multiplyScalar(2.1);
    slot.nodeMat.opacity = 0.95;

    const sheathW = Math.max(0.42, width * 1.55);

    // Sheath shader includes both tapered hotCore spine + volumetric plasma sheath (zero blocky cylinder ends!)
    slot.coreMesh.visible = false;

    slot.sheathMesh.position.set(mx, my, mz);
    slot.sheathMesh.quaternion.copy(this.quatScratch);
    slot.sheathMesh.scale.set(sheathW, len, sheathW);
    slot.sheathMesh.visible = true;

    slot.nodeSphere.position.set(b.x, b.y, b.z);
    slot.nodeSphere.scale.setScalar(Math.max(0.16, width * 0.36));
    slot.nodeSphere.visible = true;
  }

  private spawnJaggedLightning(
    points: Array<{ x: number; y: number; z: number }>,
    colorHex: number
  ): void {
    if (points.length < 2) return;
    const slot = this.lightningPool[this.nextLightningIdx];
    this.nextLightningIdx = (this.nextLightningIdx + 1) % MAX_LIGHTNING_CHAINS;

    slot.active = true;
    slot.elapsed = 0;
    slot.duration = 0.18;
    slot.material.color.setHex(colorHex).multiplyScalar(2.4);
    slot.material.opacity = 1;

    const pos = slot.positions;
    let vCount = 0;
    const maxVerts = pos.length / 3;

    for (let i = 0; i < points.length - 1 && vCount < maxVerts - 3; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const subSegs = 4;
      for (let s = 0; s < subSegs && vCount < maxVerts - 1; s++) {
        const t = s / subSegs;
        const jx = s === 0 ? 0 : Math.sin((i * 7 + s * 13 + this.nextLightningIdx) * 3.1) * 0.34;
        const jy = s === 0 ? 0 : Math.cos((i * 5 + s * 11) * 2.7) * 0.25;
        const jz = s === 0 ? 0 : Math.sin((i * 11 + s * 7) * 4.3) * 0.34;
        pos[vCount * 3] = p0.x + (p1.x - p0.x) * t + jx;
        pos[vCount * 3 + 1] = p0.y + (p1.y - p0.y) * t + jy;
        pos[vCount * 3 + 2] = p0.z + (p1.z - p0.z) * t + jz;
        vCount++;
      }
    }
    const last = points[points.length - 1];
    pos[vCount * 3] = last.x;
    pos[vCount * 3 + 1] = last.y;
    pos[vCount * 3 + 2] = last.z;
    vCount++;

    slot.line.geometry.setDrawRange(0, vCount);
    slot.line.geometry.attributes.position.needsUpdate = true;
    slot.line.visible = true;
  }

  private spawnHexRing(
    x: number,
    y: number,
    z: number,
    maxRadius: number,
    colorHex: number,
    duration: number
  ): void {
    const slot = this.ringSlots[this.nextRingIdx];
    this.nextRingIdx = (this.nextRingIdx + 1) % MAX_EXPLOSION_RINGS;
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.maxRadius = maxRadius;
    slot.color.setHex(colorHex).multiplyScalar(1.55);
  }

  private spawnSparkBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed: number
  ): void {
    for (let i = 0; i < count; i++) {
      const sp = this.sparks[this.nextSparkIdx];
      this.nextSparkIdx = (this.nextSparkIdx + 1) % MAX_SPARKS;
      const ang = (i / count) * Math.PI * 2 + (this.nextSparkIdx % 7) * 0.31;
      const elev = 0.25 + ((i * 3) % 5) * 0.16;

      sp.active = true;
      sp.x = x;
      sp.y = y;
      sp.z = z;
      sp.vx = Math.cos(ang) * speed;
      sp.vy = elev * speed * 0.7;
      sp.vz = Math.sin(ang) * speed;
      sp.elapsed = 0;
      sp.duration = 0.28 + (i % 3) * 0.06;
      sp.scale = 0.8 + (i % 3) * 0.25;
      sp.color.setHex(colorHex).multiplyScalar(2.3);
    }
  }

  private triggerZeroDimensionalSlashes(cx: number, cz: number): void {
    this.zeroUltTimer = this.zeroUltDuration;
    this.zeroUltGroup.visible = true;
    this.zeroUltGroup.position.set(cx, 1.05, cz);

    // Arrange 14 wide curved dual-color crescent dimensional rifts around r=3.9..7.5m (clear center eye-of-storm!)
    for (let i = 0; i < this.zeroUltArcs.length; i++) {
      const m = this.zeroUltArcs[i];
      const angY = (i / this.zeroUltArcs.length) * Math.PI * 2 + 0.22;
      const orbitR = 3.9 + (i % 3) * 1.75;
      const tiltX = ((i % 5) - 2) * 0.42 + (i % 2 === 0 ? 0.25 : -0.25);
      const tiltZ = ((i % 3) - 1) * 0.48;
      const px = Math.cos(angY) * orbitR;
      const pz = Math.sin(angY) * orbitR;

      m.position.set(px, 0.5 + (i % 4) * 0.38, pz);
      m.rotation.set(tiltX, angY + Math.PI * 0.55, tiltZ);
      const s = 0.82 + (i % 3) * 0.18;
      m.scale.setScalar(s);

      if (i % 3 === 0) {
        this.floor.pushPulse(
          cx + px * 1.05,
          cz + pz * 1.05,
          6.0,
          0.85,
          i % 2 === 0 ? 0x00f0ff : 0xd946ef
        );
        this.spawnHexRing(cx + px, 0.2, cz + pz, 2.9, i % 2 === 0 ? 0x00f0ff : 0xd946ef, 0.45);
      }
    }
  }

  update(sim: GameSim, dt: number, elapsed: number): void {
    this.consumeSimEvents(sim);
    this.floor.update(dt, elapsed, sim.player.x, sim.player.z);
    this.scorchMat.uniforms.uTime.value = elapsed;

    // 1. Slash Waves & Infinite Halo Saws
    for (const s of this.slashPool) {
      if (!s.active) continue;
      s.elapsed += dt;
      const t = s.elapsed / s.duration;
      if (t >= 1) {
        s.active = false;
        s.mesh.visible = false;
      } else {
        s.material.uniforms.uProgress.value = t;
      }
    }

    const haloSlot = sim.weapons.find((w) => w.id === 'evo_glaive_halo');
    if (haloSlot) {
      const st = sim.getWeaponStats('evo_glaive_halo', 6);
      this.haloSawGroup.visible = true;
      this.haloSawGroup.position.set(sim.player.x, 1.0, sim.player.z);
      for (let i = 0; i < 3; i++) {
        const m = this.haloSawMeshes[i];
        const tilt = (i - 1) * 0.36;
        m.rotation.set(tilt, haloSlot.orbitAngle * (i % 2 === 0 ? 1 : -1.2) + i, -tilt * 0.7);
        m.scale.setScalar(st.range * (0.76 + i * 0.11));
      }
    } else {
      this.haloSawGroup.visible = false;
    }

    // 2. Volumetric Flow-Shader Railgun Beams
    for (const b of this.beamPool) {
      if (!b.active) continue;
      b.elapsed += dt;
      const t = b.elapsed / b.duration;
      if (t >= 1) {
        b.active = false;
        b.coreMesh.visible = false;
        b.sheathMesh.visible = false;
        b.nodeSphere.visible = false;
      } else {
        const fade = 1 - t;
        b.coreMat.opacity = fade;
        b.sheathMat.uniforms.uTime.value = elapsed;
        b.sheathMat.uniforms.uOpacity.value = fade;
        b.nodeMat.opacity = fade;
      }
    }

    // Active Player Hazards (fusion_scorch, prism_orbital Ultimate, specter_singularity Ultimate)
    let scorchIdx = 0;
    let activePrismOrbital = false;
    let activeSpecterSingularity = false;

    for (let i = 0; i < sim.hazards.activeIndices.length; i++) {
      const hz = sim.hazards.items[sim.hazards.activeIndices[i]];
      if (hz.kind === 'fusion_scorch' && scorchIdx < this.scorchPool.length) {
        const sc = this.scorchPool[scorchIdx++];
        const dx = hz.x2 - hz.x;
        const dz = hz.z2 - hz.z;
        const len = Math.max(0.1, Math.hypot(dx, dz));
        sc.visible = true;
        sc.position.set((hz.x + hz.x2) * 0.5, 0.045, (hz.z + hz.z2) * 0.5);
        sc.rotation.set(0, Math.atan2(dx, dz), 0);
        sc.scale.set(hz.width * 2.2, 1, len);
      } else if (hz.kind === 'prism_orbital') {
        activePrismOrbital = true;
        this.prismOrbitalGroup.visible = true;
        this.prismOrbitalGroup.position.set(hz.x, 0, hz.z);
        this.prismOrbitalGroup.rotation.y = hz.angle;
        this.prismOuterVolMat.uniforms.uTime.value = elapsed;
        this.prismSigilMat.uniforms.uTime.value = elapsed;
        this.prismSweepMat.uniforms.uTime.value = elapsed;

        // Counter-rotate the 3 holographic orbital rings & ground astrolabe sigil!
        this.prismSigilMesh.rotation.y = -hz.angle * 1.65;
        for (let r = 0; r < this.prismHoloRings.length; r++) {
          const ring = this.prismHoloRings[r];
          const dir = r % 2 === 0 ? 1 : -1;
          ring.rotation.set(Math.PI * 0.5 + Math.sin(elapsed * 3 + r) * 0.16, elapsed * 3.5 * dir, 0);
          ring.position.y = 1.3 + r * 2.2 + Math.sin(elapsed * 5 + r) * 0.28;
        }
        // Flicker pulsing refraction node spheres
        for (let ns = 0; ns < this.prismNodeSpheres.length; ns++) {
          const s = (ns % 2 === 0 ? 0.3 : 0.24) * (0.85 + 0.3 * Math.sin(elapsed * 18 + ns));
          this.prismNodeSpheres[ns].scale.setScalar(s);
        }
      } else if (hz.kind === 'specter_singularity') {
        activeSpecterSingularity = true;
        this.updateSpecterSingularityVisual(hz.x, hz.z, elapsed);
      }
    }
    for (let i = scorchIdx; i < this.scorchPool.length; i++) {
      this.scorchPool[i].visible = false;
    }
    if (!activePrismOrbital) this.prismOrbitalGroup.visible = false;
    if (!activeSpecterSingularity) this.specterSingularityGroup.visible = false;

    // Zero Ult 14 Curved Dual-Tone Dimensional Rifts update
    if (this.zeroUltTimer > 0) {
      this.zeroUltTimer = Math.max(0, this.zeroUltTimer - dt);
      const t = 1 - this.zeroUltTimer / this.zeroUltDuration;
      this.zeroUltMat.uniforms.uTime.value = elapsed;
      this.zeroUltMat.uniforms.uFade.value = 1 - t * t;
      this.zeroUltGroup.rotation.y += dt * 1.8;
      for (let i = 0; i < this.zeroUltArcs.length; i++) {
        this.zeroUltArcs[i].rotation.z += dt * (i % 2 === 0 ? 2.4 : -2.4);
      }
      if (this.zeroUltTimer === 0) {
        this.zeroUltGroup.visible = false;
      }
    }

    // 3. 3D Drone Bits + Lightning Chains
    for (let i = 0; i < this.droneMeshes.length; i++) {
      const m = this.droneMeshes[i];
      if (i < sim.droneBits.length) {
        const bit = sim.droneBits[i];
        m.visible = true;
        m.position.set(bit.x, bit.y, bit.z);
        m.rotation.set(0.18 * Math.sin(elapsed * 4 + i), bit.yaw, 0.22);
      } else {
        m.visible = false;
      }
    }

    for (const l of this.lightningPool) {
      if (!l.active) continue;
      l.elapsed += dt;
      if (l.elapsed >= l.duration) {
        l.active = false;
        l.line.visible = false;
      } else {
        l.material.opacity = 1 - l.elapsed / l.duration;
      }
    }

    // 4. Player Projectiles: Linear Pulse Bolts vs 4.5m Zenith Parabolic Missiles + Ribbon Trails
    let boltCount = 0;
    let missileCount = 0;

    for (let i = 0; i < sim.projectiles.activeIndices.length; i++) {
      const p = sim.projectiles.items[sim.projectiles.activeIndices[i]];
      if (
        p.kind === 'zenith_missile' ||
        p.kind === 'cluster_sub' ||
        p.kind === 'swarm_micro'
      ) {
        if (missileCount >= MAX_MISSILE_VISUALS) continue;

        let tx = p.targetX - p.startX;
        let ty = 0;
        let tz = p.targetZ - p.startZ;
        if (p.trailCount >= 2) {
          const last = p.trailCount - 1;
          tx = p.trailX[last] - p.trailX[last - 1];
          ty = p.trailY[last] - p.trailY[last - 1];
          tz = p.trailZ[last] - p.trailZ[last - 1];
        }
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.lookAt(p.x + tx, p.y + ty, p.z + tz);
        this.dummy.scale.setScalar(p.kind === 'zenith_missile' ? 1.18 : 0.88);
        this.dummy.updateMatrix();
        this.missileBodyMesh.setMatrixAt(missileCount, this.dummy.matrix);

        const slot = this.missileTrails[missileCount];
        if (p.trailCount >= 2) {
          const pos = slot.positions;
          const halfW = p.kind === 'zenith_missile' ? 0.28 : 0.19;
          const camPos = this.cyberScene.camera.position;
          let prevX = p.trailX[0];
          let prevY = p.trailY[0];
          let prevZ = p.trailZ[0];

          for (let k = 0; k < MISSILE_TRAIL_CAPACITY; k++) {
            const idx = Math.min(k, p.trailCount - 1);
            const nextIdx = Math.min(idx + 1, p.trailCount - 1);
            const prevIdx = Math.max(0, idx - 1);
            let cx = p.trailX[idx];
            let cy = p.trailY[idx];
            let cz = p.trailZ[idx];

            if (Math.hypot(cx - prevX, cy - prevY, cz - prevZ) > 6.0) {
              cx = prevX;
              cy = prevY;
              cz = prevZ;
            }
            prevX = cx;
            prevY = cy;
            prevZ = cz;

            const segX = p.trailX[nextIdx] - p.trailX[prevIdx];
            const segY = p.trailY[nextIdx] - p.trailY[prevIdx];
            const segZ = p.trailZ[nextIdx] - p.trailZ[prevIdx];
            const vxCam = camPos.x - cx;
            const vyCam = camPos.y - cy;
            const vzCam = camPos.z - cz;
            let sideX = segY * vzCam - segZ * vyCam;
            let sideY = segZ * vxCam - segX * vzCam;
            let sideZ = segX * vyCam - segY * vxCam;
            const sideLen = Math.hypot(sideX, sideY, sideZ);
            if (sideLen > 1e-4) {
              sideX /= sideLen;
              sideY /= sideLen;
              sideZ /= sideLen;
            } else {
              sideX = 1;
              sideY = 0;
              sideZ = 0;
            }

            const taper = (0.15 + 0.85 * (k / MISSILE_TRAIL_CAPACITY)) * halfW;
            const base = k * 6;
            pos[base] = cx - sideX * taper;
            pos[base + 1] = cy - sideY * taper;
            pos[base + 2] = cz - sideZ * taper;
            pos[base + 3] = cx + sideX * taper;
            pos[base + 4] = cy + sideY * taper;
            pos[base + 5] = cz + sideZ * taper;
          }
          slot.material.color.setHex(p.color).multiplyScalar(1.9);
          slot.material.opacity = 0.86;
          slot.geometry.attributes.position.needsUpdate = true;
          slot.ribbon.visible = true;
        } else {
          slot.ribbon.visible = false;
        }

        missileCount++;
      } else if (boltCount < 256) {
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, Math.atan2(p.vx, p.vz), 0);
        this.dummy.scale.setScalar(p.kind === 'afterimage_blade' ? 1.55 : 1.0);
        this.dummy.updateMatrix();
        this.pulseBoltMesh.setMatrixAt(boltCount, this.dummy.matrix);
        boltCount++;
      }
    }

    for (let i = missileCount; i < MAX_MISSILE_VISUALS; i++) {
      this.missileTrails[i].ribbon.visible = false;
    }

    this.missileBodyMesh.count = missileCount;
    this.missileBodyMesh.instanceMatrix.needsUpdate = true;
    this.pulseBoltMesh.count = boltCount;
    this.pulseBoltMesh.instanceMatrix.needsUpdate = true;

    // 5. Hex Shockwave Rings & 3D Sparks
    let activeRings = 0;
    for (let i = 0; i < MAX_EXPLOSION_RINGS; i++) {
      const r = this.ringSlots[i];
      if (!r.active) continue;
      r.elapsed += dt;
      const t = r.elapsed / r.duration;
      if (t >= 1) {
        r.active = false;
        continue;
      }
      const ease = 1 - (1 - t) * (1 - t);
      const curR = Math.max(0.2, r.maxRadius * ease);
      this.dummy.position.set(r.x, r.y, r.z);
      this.dummy.rotation.set(0, t * 1.2, 0);
      this.dummy.scale.set(curR, 1, curR);
      this.dummy.updateMatrix();
      this.hexRingInstanced.setMatrixAt(activeRings, this.dummy.matrix);
      this.hexRingInstanced.setColorAt(activeRings, this.scaleColorTemp(r.color, 1 - t * 0.85));
      activeRings++;
    }
    this.hexRingInstanced.count = activeRings;
    this.hexRingInstanced.instanceMatrix.needsUpdate = true;
    if (this.hexRingInstanced.instanceColor) this.hexRingInstanced.instanceColor.needsUpdate = true;

    let activeSparkCount = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.elapsed += dt;
      const t = sp.elapsed / sp.duration;
      if (t >= 1) {
        sp.active = false;
        continue;
      }
      sp.vy -= 14.0 * dt;
      sp.x += sp.vx * dt;
      sp.y = Math.max(0.05, sp.y + sp.vy * dt);
      sp.z += sp.vz * dt;

      this.dummy.position.set(sp.x, sp.y, sp.z);
      this.dummy.lookAt(sp.x + sp.vx, sp.y + sp.vy, sp.z + sp.vz);
      this.dummy.scale.setScalar(sp.scale * (1 - t));
      this.dummy.updateMatrix();
      this.sparkInstanced.setMatrixAt(activeSparkCount, this.dummy.matrix);
      this.sparkInstanced.setColorAt(activeSparkCount, sp.color);
      activeSparkCount++;
    }
    this.sparkInstanced.count = activeSparkCount;
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;

    // 6. DeathRecap Lethal Crimson-Gold Marker Ring
    if (sim.status === 'gameover' && sim.deathRecap) {
      this.lethalMarkerRing.visible = true;
      this.lethalMarkerRing.position.set(
        sim.deathRecap.killerPos.x,
        0.12,
        sim.deathRecap.killerPos.z
      );
      this.lethalMarkerRing.scale.setScalar(1 + Math.sin(elapsed * 8) * 0.12);
    } else {
      this.lethalMarkerRing.visible = false;
    }
  }

  private updateSpecterSingularityVisual(cx: number, cz: number, elapsed: number): void {
    this.specterSingularityGroup.visible = true;
    this.specterSingularityGroup.position.set(cx, 1.55, cz);
    this.specterDarkCoreMat.uniforms.uTime.value = elapsed;
    this.specterAccretionMat.uniforms.uTime.value = elapsed;

    // 3 Multi-angle skewed rotating glowing accretion discs
    this.specterAccretionRings[0].rotation.set(Math.PI * 0.38, elapsed * 2.2, 0.32);
    this.specterAccretionRings[1].rotation.set(-Math.PI * 0.28, -elapsed * 2.9, -0.54);
    this.specterAccretionRings[2].rotation.set(Math.PI * 0.52, elapsed * 1.8, 0.78);
    this.specterAccretionRings[1].scale.setScalar(0.86);
    this.specterAccretionRings[2].scale.setScalar(1.15);

    // 28 Orbiting 3D voxel debris shards spiraling around dark core
    for (let i = 0; i < SPECTER_DEBRIS_COUNT; i++) {
      const orbitR = 1.9 + (i % 5) * 0.65 + Math.sin(elapsed * 4 + i) * 0.25;
      const spd = 2.4 + (i % 4) * 0.65;
      const ang = elapsed * spd + (i / SPECTER_DEBRIS_COUNT) * Math.PI * 2;
      const yOff = Math.sin(ang * 1.5 + i) * (0.55 + (i % 3) * 0.32);

      this.dummy.position.set(Math.cos(ang) * orbitR, yOff, Math.sin(ang) * orbitR);
      this.dummy.rotation.set(elapsed * 5 + i, elapsed * 4, i);
      this.dummy.scale.setScalar(0.75 + (i % 3) * 0.28);
      this.dummy.updateMatrix();
      this.specterDebrisInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.specterDebrisInstanced.count = SPECTER_DEBRIS_COUNT;
    this.specterDebrisInstanced.instanceMatrix.needsUpdate = true;

    // 10 Fierce Jagged 3D Forked Lightning Chains shooting outward from the obsidian core (explicit LineSegments pairs!)
    const flickerSeed = Math.floor(elapsed * 22);
    for (let f = 0; f < SPECTER_FORK_COUNT; f++) {
      const buf = this.specterForkBuffers[f];
      const baseAng = (f / SPECTER_FORK_COUNT) * Math.PI * 2 + elapsed * 0.85;
      const maxLen = 5.8 + (f % 3) * 1.65;

      let prevX = Math.cos(baseAng) * 1.1;
      let prevY = 0.1;
      let prevZ = Math.sin(baseAng) * 1.1;

      let forkOriginX = prevX;
      let forkOriginY = prevY;
      let forkOriginZ = prevZ;

      // 6 explicit main trunk segments (verts 0..11)
      for (let s = 1; s <= 6; s++) {
        const t = s / 6;
        const r = 1.1 + (maxLen - 1.1) * t;
        const jitter = 0.48 * Math.sin((flickerSeed * 13 + f * 17 + s * 29) * 1.7);
        const jitterY = 0.38 * Math.cos((flickerSeed * 11 + f * 23 + s * 19) * 2.1);
        const px = Math.cos(baseAng) * r - Math.sin(baseAng) * jitter;
        const py = (1 - t) * 0.1 - t * 0.95 + jitterY;
        const pz = Math.sin(baseAng) * r + Math.cos(baseAng) * jitter;

        const pairBase = (s - 1) * 6;
        buf[pairBase] = prevX;
        buf[pairBase + 1] = prevY;
        buf[pairBase + 2] = prevZ;
        buf[pairBase + 3] = px;
        buf[pairBase + 4] = py;
        buf[pairBase + 5] = pz;

        prevX = px;
        prevY = py;
        prevZ = pz;

        if (s === 3) {
          forkOriginX = px;
          forkOriginY = py;
          forkOriginZ = pz;
        }
      }

      // 3 explicit secondary fork branch segments starting cleanly from s=3 (verts 12..17)
      const forkAng = baseAng + (f % 2 === 0 ? 0.58 : -0.58);
      let fPrevX = forkOriginX;
      let fPrevY = forkOriginY;
      let fPrevZ = forkOriginZ;

      for (let b = 1; b <= 3; b++) {
        const bt = b / 3;
        const fr = 2.6 * bt;
        const fj = 0.32 * Math.sin((flickerSeed * 19 + f * 7 + b * 31) * 2.3);
        const fx = forkOriginX + Math.cos(forkAng) * fr - Math.sin(forkAng) * fj;
        const fy = forkOriginY - bt * 0.55 + fj * 0.5;
        const fz = forkOriginZ + Math.sin(forkAng) * fr + Math.cos(forkAng) * fj;

        const pairBase = (6 + (b - 1)) * 6;
        buf[pairBase] = fPrevX;
        buf[pairBase + 1] = fPrevY;
        buf[pairBase + 2] = fPrevZ;
        buf[pairBase + 3] = fx;
        buf[pairBase + 4] = fy;
        buf[pairBase + 5] = fz;

        fPrevX = fx;
        fPrevY = fy;
        fPrevZ = fz;
      }

      const line = this.specterForkLines[f];
      line.geometry.setDrawRange(0, 18);
      line.geometry.attributes.position.needsUpdate = true;
    }
  }

  private readonly tempCol = new THREE.Color();
  private scaleColorTemp(c: THREE.Color, factor: number): THREE.Color {
    return this.tempCol.setRGB(c.r * factor, c.g * factor, c.b * factor);
  }

  dispose(): void {
    this.floor.dispose();
    this.pulseBoltMesh.geometry.dispose();
    (this.pulseBoltMesh.material as THREE.Material).dispose();
    this.missileBodyMesh.geometry.dispose();
    (this.missileBodyMesh.material as THREE.Material).dispose();
    this.hexRingInstanced.geometry.dispose();
    (this.hexRingInstanced.material as THREE.Material).dispose();
    this.sparkInstanced.geometry.dispose();
    (this.sparkInstanced.material as THREE.Material).dispose();
    this.zeroUltMat.dispose();
    this.prismOuterVolMat.dispose();
    this.prismSigilMat.dispose();
    this.prismSweepMat.dispose();
    this.specterDarkCoreMat.dispose();
    this.specterAccretionMat.dispose();
    this.scorchMat.dispose();
  }
}
