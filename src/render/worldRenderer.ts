import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EnemyEntity } from '../sim/entities';
import { GameSim } from '../sim/gameSim';
import { ModelKey, ModelRegistry, SubMeshPart } from './modelLoader';

const MAX_ENEMY_INSTANCES = 900;
const MAX_BULLET_INSTANCES = 512;
const MAX_PICKUP_INSTANCES = 900;
const MAX_CRATE_INSTANCES = 48;
const MAX_CACHE_INSTANCES = 12;
const MAX_TELEGRAPH_LINES = 36;
const MAX_WEAVER_FENCES = 24;
const MAX_SHOCKWAVE_RINGS = 24;
const MAX_MORTAR_STRIKES = 24;
const MAX_MAGMA_POOLS = 24;
const MAX_GROUND_SIGILS = 20;

// Denser 19.5m staggered architectural grid so 3–5 6m parallax server pylons frame every view!
const PYLON_SPACING = 19.5;
const PYLON_GRID_RADIUS = 3; // 7x7 = 49 parallax 6m server towers around player
const DATA_MOTE_COUNT = 160;

type InstancedArchetype =
  | 'e_crawler'
  | 'e_hulk'
  | 'e_sniper'
  | 'e_cube'
  | 'e_interceptor'
  | 'e_weaver'
  | 'e_mortar'
  | 'e_pulsar'
  | 'e_phantom';

const ARCHETYPE_TO_MODEL: Record<InstancedArchetype, ModelKey> = {
  e_crawler: 'enemy_crawler',
  e_hulk: 'enemy_hulk',
  e_sniper: 'enemy_sniper',
  e_cube: 'enemy_cube',
  e_interceptor: 'enemy_interceptor',
  e_weaver: 'enemy_weaver',
  e_mortar: 'enemy_mortar',
  e_pulsar: 'enemy_pulsar',
  e_phantom: 'enemy_phantom',
};

interface PartBatch {
  part: SubMeshPart;
  mesh: THREE.InstancedMesh;
}

interface BossOmegaRig {
  wrapper: THREE.Group;
  centralCore?: THREE.Object3D;
  innerAegisRing?: THREE.Object3D;
  outerCannonRing?: THREE.Object3D;
  crownSpire?: THREE.Object3D;
  crownBaseY: number;
}

function buildSawShurikenGeometry(): THREE.BufferGeometry {
  const b1 = new THREE.OctahedronGeometry(0.56, 0).toNonIndexed();
  b1.scale(1.0, 0.12, 0.23);
  b1.rotateY(0.14);
  const b2 = b1.clone();
  b2.rotateY(Math.PI * 0.5);
  const ring = new THREE.TorusGeometry(0.35, 0.032, 4, 10).toNonIndexed();
  ring.rotateX(Math.PI * 0.5);
  return mergeGeometries([b1, b2, ring], false)!;
}

function buildVoidCoronaGeometry(): THREE.BufferGeometry {
  const r1 = new THREE.TorusGeometry(0.44, 0.052, 5, 14).toNonIndexed();
  r1.rotateX(Math.PI * 0.36);
  const r2 = new THREE.TorusGeometry(0.39, 0.042, 5, 12).toNonIndexed();
  r2.rotateY(Math.PI * 0.42);
  r2.rotateZ(Math.PI * 0.28);
  return mergeGeometries([r1, r2], false)!;
}

export class WorldRenderer {
  readonly root = new THREE.Group();

  private readonly enemyBatches = new Map<InstancedArchetype, PartBatch[]>();
  private readonly crateBatches: PartBatch[] = [];
  private readonly pylonBatches: PartBatch[] = [];
  private readonly pylonTopHalos: THREE.InstancedMesh;
  private readonly dataMotePoints: THREE.Points;
  private readonly dataMotePositions: Float32Array;
  private readonly dataMoteSeeds: Float32Array;

  private bossRig: BossOmegaRig;
  private readonly cacheClones: THREE.Group[] = [];
  private readonly cacheDiamonds: Array<THREE.Object3D | null> = [];

  // 4 Unmistakable Instanced Hostile Projectile Shapes
  private readonly lanceOuterMesh: THREE.InstancedMesh;
  private readonly lanceInnerMesh: THREE.InstancedMesh;
  private readonly sawBladeMesh: THREE.InstancedMesh;
  private readonly sawHubMesh: THREE.InstancedMesh;
  private readonly orbCoronaMesh: THREE.InstancedMesh;
  private readonly orbCoreMesh: THREE.InstancedMesh;
  private readonly mortarShellDarkMesh: THREE.InstancedMesh;
  private readonly mortarShellGlowMesh: THREE.InstancedMesh;

  private readonly xpDiamondMesh: THREE.InstancedMesh;
  private readonly specialPickupMesh: THREE.InstancedMesh;

  // All Ground Telegraphs & New Enemy Ground Skills Batched via InstancedMesh (1 draw call per active hazard family!)
  private readonly sniperLineMesh: THREE.InstancedMesh;
  private readonly sniperLineMat: THREE.ShaderMaterial;
  private readonly sniperReticleMesh: THREE.InstancedMesh;
  private readonly sniperReticleMat: THREE.ShaderMaterial;

  private readonly runwayMesh: THREE.InstancedMesh;
  private readonly runwayMat: THREE.ShaderMaterial;

  private readonly weaverLaserMesh: THREE.InstancedMesh;
  private readonly weaverLaserMat: THREE.ShaderMaterial;
  private readonly weaverPylonCollarMesh: THREE.InstancedMesh;
  private readonly weaverPylonCrownMesh: THREE.InstancedMesh;

  private readonly shockwaveMesh: THREE.InstancedMesh;

  private readonly mortarRingMesh: THREE.InstancedMesh;
  private readonly mortarRingMat: THREE.ShaderMaterial;

  private readonly magmaPoolMesh: THREE.InstancedMesh;
  private readonly magmaPoolMat: THREE.ShaderMaterial;

  private readonly pulsarChargeMesh: THREE.InstancedMesh;
  private readonly pulsarChargeMat: THREE.ShaderMaterial;

  private readonly phantomSigilMesh: THREE.InstancedMesh;
  private readonly phantomSigilMat: THREE.ShaderMaterial;

  private readonly encirclementGroup = new THREE.Group();
  private readonly encirclementRedMesh: THREE.Mesh;
  private readonly encirclementGateMesh: THREE.Mesh;
  private readonly encirclementMat: THREE.ShaderMaterial;

  private readonly dummyObj = new THREE.Object3D();
  private readonly partRotMat = new THREE.Matrix4();
  private readonly partEuler = new THREE.Euler();
  private readonly finalMat = new THREE.Matrix4();
  private readonly scratchColor = new THREE.Color();
  private readonly whiteFlashColor = new THREE.Color(2.9, 2.8, 3.0);
  private readonly normalTintColor = new THREE.Color(1, 1, 1);
  private readonly vanguardTintColor = new THREE.Color(1.45, 0.55, 1.3);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly models: ModelRegistry
  ) {
    this.root.name = 'world_renderer_root';
    this.scene.add(this.root);

    // 1. Merged-Material InstancedMesh batches for all 9 cyber enemy models
    const archetypes = Object.keys(ARCHETYPE_TO_MODEL) as InstancedArchetype[];
    for (const arch of archetypes) {
      const asset = this.models.get(ARCHETYPE_TO_MODEL[arch]);
      const list: PartBatch[] = [];
      for (const part of asset.parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, MAX_ENEMY_INSTANCES);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.setColorAt(0, this.normalTintColor);
        im.count = 0;
        im.visible = false;
        im.frustumCulled = false;
        this.root.add(im);
        list.push({ part, mesh: im });
      }
      this.enemyBatches.set(arch, list);
    }

    // 2. Destructible Crates (prop_crate.glb)
    const crateAsset = this.models.get('prop_crate');
    for (const part of crateAsset.parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, MAX_CRATE_INSTANCES);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, this.normalTintColor);
      im.count = 0;
      im.visible = false;
      im.frustumCulled = false;
      this.root.add(im);
      this.crateBatches.push({ part, mesh: im });
    }

    // 3. 6m Parallax Server Pylons (prop_pylon.glb) + breathing cyan/violet top halos
    const maxPylons = (PYLON_GRID_RADIUS * 2 + 1) ** 2;
    const pylonAsset = this.models.get('prop_pylon');
    for (const part of pylonAsset.parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, maxPylons);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      im.frustumCulled = false;
      this.root.add(im);
      this.pylonBatches.push({ part, mesh: im });
    }
    const haloGeo = new THREE.RingGeometry(0.55, 0.88, 6);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00f0ff).multiplyScalar(1.75),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.pylonTopHalos = new THREE.InstancedMesh(haloGeo, haloMat, maxPylons);
    this.pylonTopHalos.setColorAt(0, this.normalTintColor);
    this.pylonTopHalos.frustumCulled = false;
    this.root.add(this.pylonTopHalos);

    // 3b. Rising 3D Holographic Data Motes for atmospheric depth parallax
    this.dataMotePositions = new Float32Array(DATA_MOTE_COUNT * 3);
    this.dataMoteSeeds = new Float32Array(DATA_MOTE_COUNT * 3);
    const moteColors = new Float32Array(DATA_MOTE_COUNT * 3);
    for (let i = 0; i < DATA_MOTE_COUNT; i++) {
      const sx = ((Math.sin(i * 19.31) * 43758.5453) % 1 + 1) % 1;
      const sy = ((Math.sin(i * 47.17) * 23421.631) % 1 + 1) % 1;
      const sz = ((Math.sin(i * 83.73) * 15731.743) % 1 + 1) % 1;
      this.dataMoteSeeds[i * 3] = sx;
      this.dataMoteSeeds[i * 3 + 1] = sy;
      this.dataMoteSeeds[i * 3 + 2] = sz;
      const isViolet = i % 3 === 0;
      moteColors[i * 3] = isViolet ? 0.85 : 0.05;
      moteColors[i * 3 + 1] = isViolet ? 0.45 : 1.35;
      moteColors[i * 3 + 2] = 1.65;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.dataMotePositions, 3).setUsage(THREE.DynamicDrawUsage)
    );
    moteGeo.setAttribute('color', new THREE.BufferAttribute(moteColors, 3));
    const moteMat = new THREE.PointsMaterial({
      size: 0.16,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.dataMotePoints = new THREE.Points(moteGeo, moteMat);
    this.dataMotePoints.frustumCulled = false;
    this.root.add(this.dataMotePoints);

    // 4. Independent 3D Boss Omega Rig (boss_omega.glb)
    const bossWrapper = this.models.instantiateSceneClone('boss_omega');
    bossWrapper.visible = false;
    this.root.add(bossWrapper);
    this.bossRig = { wrapper: bossWrapper, crownBaseY: 0 };
    bossWrapper.traverse((obj) => {
      if (obj.name === 'central_core') this.bossRig.centralCore = obj;
      if (obj.name === 'inner_aegis_ring') this.bossRig.innerAegisRing = obj;
      if (obj.name === 'outer_cannon_ring') this.bossRig.outerCannonRing = obj;
      if (obj.name === 'crown_spire') {
        this.bossRig.crownSpire = obj;
        this.bossRig.crownBaseY = obj.position.y;
      }
    });

    // 5. Holo Cache Chest Clones (prop_holo_cache.glb with spinning holo_diamond)
    for (let i = 0; i < MAX_CACHE_INSTANCES; i++) {
      const c = this.models.instantiateSceneClone('prop_holo_cache');
      c.visible = false;
      let diamond: THREE.Object3D | null = null;
      c.traverse((o) => {
        if (o.name === 'holo_diamond') diamond = o;
      });
      this.root.add(c);
      this.cacheClones.push(c);
      this.cacheDiamonds.push(diamond);
    }

    // 6. Four Unmistakable Hostile Projectile Shapes:
    const darkCoreMat = new THREE.MeshBasicMaterial({
      color: 0x030106,
      toneMapped: false,
    });

    // 6A. Sniper 'lance': 1.38m blazing #ff1744 crimson outer diamond dart + 1.35m pitch-black inner needle
    const lanceOuterGeo = new THREE.OctahedronGeometry(1, 0);
    lanceOuterGeo.scale(0.19, 0.14, 0.69);
    const lanceOuterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff1744).multiplyScalar(2.15),
      toneMapped: false,
    });
    this.lanceOuterMesh = new THREE.InstancedMesh(lanceOuterGeo, lanceOuterMat, MAX_BULLET_INSTANCES);
    this.lanceOuterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lanceOuterMesh.frustumCulled = false;
    this.lanceOuterMesh.count = 0;
    this.lanceOuterMesh.visible = false;

    const lanceInnerGeo = new THREE.OctahedronGeometry(1, 0);
    lanceInnerGeo.scale(0.085, 0.19, 0.675);
    this.lanceInnerMesh = new THREE.InstancedMesh(lanceInnerGeo, darkCoreMat, MAX_BULLET_INSTANCES);
    this.lanceInnerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lanceInnerMesh.frustumCulled = false;
    this.lanceInnerMesh.count = 0;
    this.lanceInnerMesh.visible = false;

    // 6B. Pulsar & Vanguard 'saw_disc': 4-blade spiked glowing #ff1e56 crimson shuriken + pitch-black hub
    const sawBladeGeo = buildSawShurikenGeometry();
    const sawBladeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff1e56).multiplyScalar(2.15),
      toneMapped: false,
    });
    this.sawBladeMesh = new THREE.InstancedMesh(sawBladeGeo, sawBladeMat, MAX_BULLET_INSTANCES);
    this.sawBladeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sawBladeMesh.frustumCulled = false;
    this.sawBladeMesh.count = 0;
    this.sawBladeMesh.visible = false;

    const sawHubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.18, 8);
    this.sawHubMesh = new THREE.InstancedMesh(sawHubGeo, darkCoreMat, MAX_BULLET_INSTANCES);
    this.sawHubMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sawHubMesh.frustumCulled = false;
    this.sawHubMesh.count = 0;
    this.sawHubMesh.visible = false;

    // 6C. Boss Omega 'void_orb': pitch-black core sphere + tilted glowing crimson corona ring
    const orbCoronaGeo = buildVoidCoronaGeometry();
    const orbCoronaMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff0a36).multiplyScalar(2.2),
      toneMapped: false,
    });
    this.orbCoronaMesh = new THREE.InstancedMesh(orbCoronaGeo, orbCoronaMat, MAX_BULLET_INSTANCES);
    this.orbCoronaMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.orbCoronaMesh.frustumCulled = false;
    this.orbCoronaMesh.count = 0;
    this.orbCoronaMesh.visible = false;

    const orbCoreGeo = new THREE.SphereGeometry(0.28, 10, 10);
    this.orbCoreMesh = new THREE.InstancedMesh(orbCoreGeo, darkCoreMat, MAX_BULLET_INSTANCES);
    this.orbCoreMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.orbCoreMesh.frustumCulled = false;
    this.orbCoreMesh.count = 0;
    this.orbCoreMesh.visible = false;

    // 6D. Mortar 'mortar_strike' 3D Arcing Obsidian-Crimson Shell
    const mortarDarkGeo = new THREE.OctahedronGeometry(0.32, 0);
    mortarDarkGeo.scale(0.88, 0.88, 1.45);
    this.mortarShellDarkMesh = new THREE.InstancedMesh(mortarDarkGeo, darkCoreMat, MAX_MORTAR_STRIKES);
    this.mortarShellDarkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mortarShellDarkMesh.frustumCulled = false;
    this.mortarShellDarkMesh.count = 0;
    this.mortarShellDarkMesh.visible = false;

    const mortarGlowGeo = new THREE.OctahedronGeometry(0.25, 0);
    mortarGlowGeo.scale(1.18, 1.18, 0.88);
    const mortarGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff2244).multiplyScalar(2.3),
      toneMapped: false,
    });
    this.mortarShellGlowMesh = new THREE.InstancedMesh(
      mortarGlowGeo,
      mortarGlowMat,
      MAX_MORTAR_STRIKES
    );
    this.mortarShellGlowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mortarShellGlowMesh.frustumCulled = false;
    this.mortarShellGlowMesh.count = 0;
    this.mortarShellGlowMesh.visible = false;

    this.root.add(
      this.lanceOuterMesh,
      this.lanceInnerMesh,
      this.sawBladeMesh,
      this.sawHubMesh,
      this.orbCoronaMesh,
      this.orbCoreMesh,
      this.mortarShellDarkMesh,
      this.mortarShellGlowMesh
    );

    // 7. 3D Glowing Crystal XP Diamonds & Special Pickups
    const xpGeo = new THREE.OctahedronGeometry(0.26, 0);
    xpGeo.scale(0.85, 1.45, 0.85);
    const xpMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00f7ff).multiplyScalar(1.85),
      toneMapped: false,
    });
    this.xpDiamondMesh = new THREE.InstancedMesh(xpGeo, xpMat, MAX_PICKUP_INSTANCES);
    this.xpDiamondMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.xpDiamondMesh.setColorAt(0, this.normalTintColor);
    this.xpDiamondMesh.frustumCulled = false;
    this.xpDiamondMesh.count = 0;
    this.xpDiamondMesh.visible = false;

    const specGeo = new THREE.DodecahedronGeometry(0.38, 0);
    const specMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.specialPickupMesh = new THREE.InstancedMesh(specGeo, specMat, 128);
    this.specialPickupMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.specialPickupMesh.setColorAt(0, this.normalTintColor);
    this.specialPickupMesh.frustumCulled = false;
    this.specialPickupMesh.count = 0;
    this.specialPickupMesh.visible = false;
    this.root.add(this.xpDiamondMesh, this.specialPickupMesh);

    // 8. Instanced Diegetic Ground Telegraphs & New Enemy Ground Skill Shaders
    const unitPlane = new THREE.PlaneGeometry(1, 1);
    unitPlane.rotateX(-Math.PI / 2);

    const discPlane = new THREE.PlaneGeometry(2, 2);
    discPlane.rotateX(-Math.PI / 2);

    const instancedDiscVertexShader = /* glsl */ `
      varying vec2 vLocal;
      varying float vParam;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        #ifdef USE_INSTANCING_COLOR
          vParam = instanceColor.r;
        #else
          vParam = 0.5;
        #endif
        #ifdef USE_INSTANCING
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #endif
      }
    `;

    // 8A. Sniper Animated Dashed Laser Sight (InstancedMesh, strictly sniper -> reticle, ZERO overshoot!)
    this.sniperLineMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vDist;
        void main() {
          vUv = uv;
          #ifdef USE_INSTANCING
            float segLen = length(vec3(instanceMatrix[2].xyz));
            vDist = uv.y * segLen;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            float segLen = length(vec3(modelMatrix[2].xyz));
            vDist = uv.y * segLen;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #endif
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        varying float vDist;
        uniform float uTime;

        void main() {
          float xNorm = abs(vUv.x * 2.0 - 1.0);
          float glow = pow(max(0.0001, 1.0 - xNorm), 2.1);
          float core = pow(max(0.0001, 1.0 - xNorm), 6.0);
          float dash = smoothstep(-0.12, 0.28, sin(vDist * 10.5 - uTime * 24.0));
          float endFade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
          float mask = (0.20 + 0.80 * dash) * endFade;
          float alpha = clamp((glow * 0.72 + core * 0.95) * mask, 0.0, 0.92);
          if (alpha < 0.015) discard;
          vec3 col = (vec3(2.15, 0.12, 0.34) * glow + vec3(2.5, 0.95, 1.15) * core) * mask;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.sniperLineMesh = new THREE.InstancedMesh(unitPlane, this.sniperLineMat, MAX_TELEGRAPH_LINES);
    this.sniperLineMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sniperLineMesh.frustumCulled = false;
    this.sniperLineMesh.count = 0;
    this.sniperLineMesh.visible = false;
    this.root.add(this.sniperLineMesh);

    // 8B. Sniper 3D Pulsing Crimson Crosshair Lock-On Reticle (InstancedMesh)
    const reticleGeo = new THREE.PlaneGeometry(1.75, 1.75);
    reticleGeo.rotateX(-Math.PI / 2);
    this.sniperReticleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: instancedDiscVertexShader,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        varying float vParam;
        uniform float uTime;

        void main() {
          float r = length(vLocal);
          if (r > 0.98) discard;
          float ang = atan(vLocal.y, vLocal.x);

          float outerRing = (1.0 - smoothstep(0.0, 0.045, abs(r - 0.84)))
            * step(0.18, fract((ang + 3.14159265) / 6.2831853 * 4.0));
          float innerRing = 1.0 - smoothstep(0.0, 0.04, abs(r - 0.36));
          float crossTicks = (1.0 - smoothstep(0.025, 0.055, min(abs(vLocal.x), abs(vLocal.y))))
            * smoothstep(0.42, 0.48, r) * (1.0 - smoothstep(0.90, 0.96, r));
          float centerDot = 1.0 - smoothstep(0.0, 0.09, r);

          float pulse = 0.84 + 0.24 * sin(uTime * 16.0);
          float pattern = (outerRing * 1.15 + innerRing * 0.95 + crossTicks * 1.35 + centerDot * 1.2) * pulse;
          if (pattern < 0.02) discard;

          vec3 col = vec3(2.25, 0.14, 0.38) * pattern + vec3(2.4, 1.1, 1.2) * (crossTicks + centerDot) * 0.5;
          gl_FragColor = vec4(col, clamp(pattern * 0.88, 0.0, 0.95));
        }
      `,
    });
    this.sniperReticleMesh = new THREE.InstancedMesh(reticleGeo, this.sniperReticleMat, MAX_TELEGRAPH_LINES);
    this.sniperReticleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sniperReticleMesh.setColorAt(0, this.normalTintColor);
    this.sniperReticleMesh.frustumCulled = false;
    this.sniperReticleMesh.count = 0;
    this.sniperReticleMesh.visible = false;
    this.root.add(this.sniperReticleMesh);

    // 8C. Interceptor >>> Dive Runway (ZERO +0.16 solid background block, smooth endFade!)
    this.runwayMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          #ifdef USE_INSTANCING
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #endif
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          float xCentered = abs(vUv.x - 0.5) * 2.0;
          float endFade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
          float railDash = smoothstep(0.28, 0.48, fract(vUv.y * 9.0 - uTime * 3.5));
          float border = smoothstep(0.86, 0.94, xCentered) * (1.0 - smoothstep(0.96, 1.0, xCentered)) * railDash;
          float chevronMask = 1.0 - smoothstep(0.68, 0.84, xCentered);
          float chevronCoord = fract(vUv.y * 6.5 - uTime * 4.5 + xCentered * 0.46);
          float chevron = smoothstep(0.58, 0.72, chevronCoord) * (1.0 - smoothstep(0.78, 0.90, chevronCoord)) * chevronMask;
          float intensity = (border * 1.35 + chevron * 1.65) * endFade;
          if (intensity < 0.015) discard;
          vec3 col = vec3(2.2, 0.12, 0.34) * intensity;
          gl_FragColor = vec4(col, clamp(intensity * 0.82, 0.0, 0.94));
        }
      `,
    });
    this.runwayMesh = new THREE.InstancedMesh(unitPlane, this.runwayMat, 24);
    this.runwayMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.runwayMesh.frustumCulled = false;
    this.runwayMesh.count = 0;
    this.runwayMesh.visible = false;
    this.root.add(this.runwayMesh);

    // 8D. Weaver Dual-Core Plasma Fence Shader (InstancedMesh) + Two Visible 3D Spinning Crimson Pylon Emitter Anchors!
    const pylonCollarGeo = new THREE.CylinderGeometry(0.26, 0.35, 0.26, 6);
    const pylonCollarMat = new THREE.MeshStandardMaterial({
      color: 0x141a26,
      metalness: 0.88,
      roughness: 0.26,
    });
    this.weaverPylonCollarMesh = new THREE.InstancedMesh(
      pylonCollarGeo,
      pylonCollarMat,
      MAX_WEAVER_FENCES * 2
    );
    this.weaverPylonCollarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.weaverPylonCollarMesh.frustumCulled = false;
    this.weaverPylonCollarMesh.count = 0;
    this.weaverPylonCollarMesh.visible = false;

    const pylonCrownGeo = new THREE.OctahedronGeometry(0.23, 0);
    const pylonCrownMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff1744).multiplyScalar(2.2),
      toneMapped: false,
    });
    this.weaverPylonCrownMesh = new THREE.InstancedMesh(
      pylonCrownGeo,
      pylonCrownMat,
      MAX_WEAVER_FENCES * 2
    );
    this.weaverPylonCrownMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.weaverPylonCrownMesh.frustumCulled = false;
    this.weaverPylonCrownMesh.count = 0;
    this.weaverPylonCrownMesh.visible = false;
    this.root.add(this.weaverPylonCollarMesh, this.weaverPylonCrownMesh);

    this.weaverLaserMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vDist;
        varying float vWarn;
        void main() {
          vUv = uv;
          #ifdef USE_INSTANCING_COLOR
            vWarn = instanceColor.r;
          #else
            vWarn = 0.0;
          #endif
          #ifdef USE_INSTANCING
            float segLen = length(vec3(instanceMatrix[2].xyz));
            vDist = uv.y * segLen;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            float segLen = length(vec3(modelMatrix[2].xyz));
            vDist = uv.y * segLen;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #endif
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        varying float vDist;
        varying float vWarn;
        uniform float uTime;

        void main() {
          float xNorm = abs(vUv.x * 2.0 - 1.0);
          float endTaper = smoothstep(0.0, 0.11, vUv.y) * (1.0 - smoothstep(0.89, 1.0, vUv.y));

          float warnDash = smoothstep(-0.1, 0.25, sin(vDist * 8.5 - uTime * 18.0));
          float warnBeam = pow(max(0.0001, 1.0 - xNorm), 3.4) * (0.2 + 0.8 * warnDash);

          float wave = 0.08 * sin(vDist * 11.0 - uTime * 24.0);
          float twinCore = pow(max(0.0001, 1.0 - abs(xNorm - (0.25 + wave)) * 3.2), 4.0);
          float centerArc = pow(max(0.0001, 1.0 - xNorm), 5.5) * (0.65 + 0.35 * sin(vDist * 19.0 + uTime * 30.0));
          float sheath = pow(max(0.0001, 1.0 - xNorm), 2.3);

          float activeIntensity = sheath * 0.75 + twinCore * 1.15 + centerArc * 0.9;
          float intensity = mix(activeIntensity, warnBeam * 1.1, vWarn) * endTaper;
          if (intensity < 0.015) discard;

          vec3 crimson = vec3(2.15, 0.10, 0.34) * intensity;
          vec3 hotCore = vec3(2.4, 0.95, 1.15) * mix(twinCore + centerArc * 0.6, warnBeam * 0.35, vWarn) * endTaper;
          gl_FragColor = vec4(crimson + hotCore * 0.55, clamp(intensity * 0.88, 0.0, 0.95));
        }
      `,
    });
    this.weaverLaserMesh = new THREE.InstancedMesh(unitPlane, this.weaverLaserMat, MAX_WEAVER_FENCES);
    this.weaverLaserMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.weaverLaserMesh.setColorAt(0, this.normalTintColor);
    this.weaverLaserMesh.frustumCulled = false;
    this.weaverLaserMesh.count = 0;
    this.weaverLaserMesh.visible = false;
    this.root.add(this.weaverLaserMesh);

    // 8E. Expanding EMP / Boss Shockwave Rings (InstancedMesh)
    const shockGeo = new THREE.TorusGeometry(1, 0.045, 6, 36);
    shockGeo.rotateX(Math.PI / 2);
    const shockMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff123c).multiplyScalar(2.2),
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });
    this.shockwaveMesh = new THREE.InstancedMesh(shockGeo, shockMat, MAX_SHOCKWAVE_RINGS);
    this.shockwaveMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shockwaveMesh.frustumCulled = false;
    this.shockwaveMesh.count = 0;
    this.shockwaveMesh.visible = false;
    this.root.add(this.shockwaveMesh);

    // 8F. Mortar Strike Pulsing Hexagonal Crimson Countdown Ring (InstancedMesh)
    this.mortarRingMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: instancedDiscVertexShader,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        varying float vParam;
        uniform float uTime;

        float hexDist(vec2 p) {
          vec2 q = abs(p);
          return max(q.x * 0.8660254 + q.y * 0.5, q.y);
        }

        void main() {
          float h = hexDist(vLocal);
          // Keep hex circumradius (0.80 / 0.866 = 0.924 < 1.0) strictly inside quad bounds (zero corner clipping!)
          if (h > 0.86) discard;

          float outerHex = 1.0 - smoothstep(0.0, 0.036, abs(h - 0.80));
          float targetR = mix(0.78, 0.10, clamp(vParam, 0.0, 1.0));
          float shrinkHex = 1.0 - smoothstep(0.0, 0.04, abs(h - targetR));
          float cross = (1.0 - smoothstep(0.018, 0.042, min(abs(vLocal.x), abs(vLocal.y))))
            * smoothstep(0.22, 0.28, h) * (1.0 - smoothstep(0.68, 0.74, h));
          float pulse = 0.82 + 0.25 * sin(uTime * 18.0);

          float val = (outerHex * 1.15 + shrinkHex * 1.4 + cross * 0.75) * pulse;
          if (val < 0.02) discard;
          vec3 col = vec3(2.2, 0.14, 0.32) * val + vec3(2.4, 0.85, 0.45) * shrinkHex * 0.55;
          gl_FragColor = vec4(col, clamp(val * 0.85, 0.0, 0.94));
        }
      `,
    });
    this.mortarRingMesh = new THREE.InstancedMesh(discPlane, this.mortarRingMat, MAX_MORTAR_STRIKES);
    this.mortarRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mortarRingMesh.setColorAt(0, this.normalTintColor);
    this.mortarRingMesh.frustumCulled = false;
    this.mortarRingMesh.count = 0;
    this.mortarRingMesh.visible = false;
    this.root.add(this.mortarRingMesh);

    // 8G. Bubbling Crimson-Magma Cyber-Corruption Pool Shader (InstancedMesh)
    this.magmaPoolMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: instancedDiscVertexShader,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        varying float vParam;
        uniform float uTime;

        void main() {
          float ang = atan(vLocal.y, vLocal.x);
          float wobble = 0.045 * sin(ang * 6.0 + uTime * 2.6) + 0.025 * cos(ang * 10.0 - uTime * 3.4);
          float r = length(vLocal) + wobble;
          if (r > 0.96) discard;

          vec2 p = vLocal * 4.4;
          float n1 = sin(p.x * 2.1 + uTime * 2.2) * cos(p.y * 2.1 - uTime * 1.9);
          float n2 = sin((p.x + p.y) * 2.6 - uTime * 3.1) * cos((p.x - p.y) * 2.4 + uTime * 2.5);
          float crack = 1.0 - smoothstep(0.04, 0.24, abs(n1 + n2 * 0.65));
          float bubble = smoothstep(0.72, 0.96, sin(p.x * 3.4 - uTime * 4.0) * sin(p.y * 3.4 + uTime * 3.5));

          float rim = 1.0 - smoothstep(0.0, 0.045, abs(r - 0.90));
          float edgeSoft = 1.0 - smoothstep(0.88, 0.96, r);
          float uFade = clamp(vParam, 0.0, 1.0);

          vec3 obsidianCrust = vec3(0.045, 0.012, 0.024);
          vec3 magmaFissure = mix(vec3(1.85, 0.08, 0.26), vec3(2.35, 0.55, 0.18), bubble * 0.7 + crack * 0.35);
          vec3 col = mix(obsidianCrust, magmaFissure, clamp(crack * 0.92 + bubble * 0.65, 0.0, 1.0));
          col += vec3(2.15, 0.12, 0.34) * rim * 1.15;

          float alpha = clamp((0.68 + crack * 0.26 + rim * 0.3) * edgeSoft * uFade, 0.0, 0.92);
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col * uFade, alpha);
        }
      `,
    });
    this.magmaPoolMesh = new THREE.InstancedMesh(discPlane, this.magmaPoolMat, MAX_MAGMA_POOLS);
    this.magmaPoolMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.magmaPoolMesh.setColorAt(0, this.normalTintColor);
    this.magmaPoolMesh.frustumCulled = false;
    this.magmaPoolMesh.count = 0;
    this.magmaPoolMesh.visible = false;
    this.root.add(this.magmaPoolMesh);

    // 8H. Pulsar EMP Charge Ring Shader (InstancedMesh)
    this.pulsarChargeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: instancedDiscVertexShader,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        varying float vParam;
        uniform float uTime;

        void main() {
          float r = length(vLocal);
          if (r > 0.98 || r < 0.24) discard;
          float ang = atan(vLocal.y, vLocal.x);
          float uProgress = clamp(vParam, 0.0, 1.0);

          float outerRing = (1.0 - smoothstep(0.0, 0.032, abs(r - 0.90)))
            * step(0.15, fract((ang + 3.14159265) / 6.2831853 * 12.0 + uTime * 0.4));
          float chargeR = mix(0.28, 0.90, uProgress);
          float waveRing = 1.0 - smoothstep(0.0, 0.045, abs(r - chargeR));
          float spokes = smoothstep(0.94, 0.995, abs(cos(ang * 6.0 + uTime * 3.5)))
            * smoothstep(0.30, 0.88, r) * (0.4 + 0.6 * uProgress);

          float intensity = outerRing * 1.1 + waveRing * (1.2 + 0.7 * uProgress) + spokes * 0.85;
          if (intensity < 0.02) discard;
          vec3 col = vec3(2.2, 0.10, 0.42) * intensity + vec3(2.4, 0.85, 1.1) * waveRing * 0.45;
          gl_FragColor = vec4(col, clamp(intensity * 0.86, 0.0, 0.95));
        }
      `,
    });
    this.pulsarChargeMesh = new THREE.InstancedMesh(discPlane, this.pulsarChargeMat, MAX_GROUND_SIGILS);
    this.pulsarChargeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pulsarChargeMesh.setColorAt(0, this.normalTintColor);
    this.pulsarChargeMesh.frustumCulled = false;
    this.pulsarChargeMesh.count = 0;
    this.pulsarChargeMesh.visible = false;
    this.root.add(this.pulsarChargeMesh);

    // 8I. Phantom Assassin Dual-Scythe Cross Blink-Slash Sigil Shader (InstancedMesh)
    this.phantomSigilMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: instancedDiscVertexShader,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vLocal;
        varying float vParam;
        uniform float uTime;

        void main() {
          float r = length(vLocal);
          if (r > 0.98) discard;
          float uProgress = clamp(vParam, 0.0, 1.0);

          float outerCircle = 1.0 - smoothstep(0.0, 0.032, abs(r - 0.91));
          float timingR = mix(0.91, 0.14, uProgress);
          float timingCircle = 1.0 - smoothstep(0.0, 0.035, abs(r - timingR));

          vec2 d1 = vec2(vLocal.x + vLocal.y, vLocal.x - vLocal.y) * 0.7071;
          float curveA = abs(d1.y - 0.14 * (1.0 - d1.x * d1.x));
          float curveB = abs(d1.x + 0.14 * (1.0 - d1.y * d1.y));
          float taperA = 1.0 - smoothstep(0.45, 0.88, abs(d1.x));
          float taperB = 1.0 - smoothstep(0.45, 0.88, abs(d1.y));
          float scytheX = (1.0 - smoothstep(0.0, 0.055, curveA)) * taperA
                        + (1.0 - smoothstep(0.0, 0.055, curveB)) * taperB;

          float flash = 0.8 + 0.55 * uProgress + 0.18 * sin(uTime * 22.0);
          float intensity = (outerCircle * 1.1 + timingCircle * 1.25 + scytheX * 1.35) * flash;
          if (intensity < 0.02) discard;

          vec3 col = vec3(2.25, 0.09, 0.34) * intensity + vec3(2.5, 1.0, 1.15) * scytheX * 0.45 * uProgress;
          gl_FragColor = vec4(col, clamp(intensity * 0.86, 0.0, 0.95));
        }
      `,
    });
    this.phantomSigilMesh = new THREE.InstancedMesh(discPlane, this.phantomSigilMat, MAX_GROUND_SIGILS);
    this.phantomSigilMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.phantomSigilMesh.setColorAt(0, this.normalTintColor);
    this.phantomSigilMesh.frustumCulled = false;
    this.phantomSigilMesh.count = 0;
    this.phantomSigilMesh.visible = false;
    this.root.add(this.phantomSigilMesh);

    // 9. 9:00–10:00 Matrix Encirclement Firewall Ring with unique Cyan-Gold Breakout Gate!
    const encPlane = new THREE.PlaneGeometry(2, 2);
    encPlane.rotateX(-Math.PI / 2);
    this.encirclementMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uGapAngle: { value: 0 },
        uGapHalfArc: { value: 0.44 },
        uTime: { value: 0 },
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
        uniform float uGapAngle;
        uniform float uGapHalfArc;
        uniform float uTime;

        void main() {
          float r = length(vLocal);
          float band = 1.0 - smoothstep(0.0, 0.06, abs(r - 0.92));
          if (band < 0.01) discard;

          float ang = atan(vLocal.y, vLocal.x);
          float diff = ang - uGapAngle;
          if (diff > 3.14159265) diff -= 6.2831853;
          if (diff < -3.14159265) diff += 6.2831853;

          float inGap = 1.0 - smoothstep(uGapHalfArc - 0.04, uGapHalfArc + 0.04, abs(diff));
          float pulse = 0.8 + 0.25 * sin(uTime * 10.0);

          vec3 redWall = vec3(2.3, 0.1, 0.26) * pulse;
          vec3 cyanGoldGate = mix(vec3(0.0, 2.2, 2.5), vec3(2.5, 1.9, 0.35), 0.45 + 0.45 * sin(diff * 14.0 + uTime * 8.0));

          vec3 col = mix(redWall, cyanGoldGate, inGap);
          gl_FragColor = vec4(col, band * 0.95);
        }
      `,
    });
    this.encirclementRedMesh = new THREE.Mesh(encPlane, this.encirclementMat);
    this.encirclementGateMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 2.6, 6),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xffc845).multiplyScalar(2.1),
        toneMapped: false,
      })
    );
    this.encirclementGroup.add(this.encirclementRedMesh, this.encirclementGateMesh);
    this.encirclementGroup.visible = false;
    this.root.add(this.encirclementGroup);
  }

  prewarmShaders(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const allInstanced: THREE.Object3D[] = [];
    this.root.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && !obj.visible) {
        obj.visible = true;
        obj.count = 1;
        allInstanced.push(obj);
      }
    });
    this.encirclementGroup.visible = true;
    renderer.compile(this.scene, camera);
    for (const obj of allInstanced) {
      const im = obj as THREE.InstancedMesh;
      im.count = 0;
      im.visible = false;
    }
    this.encirclementGroup.visible = false;
  }

  reset(): void {
    for (const batches of this.enemyBatches.values()) {
      for (const b of batches) {
        b.mesh.count = 0;
        b.mesh.visible = false;
      }
    }
    for (const b of this.crateBatches) {
      b.mesh.count = 0;
      b.mesh.visible = false;
    }

    const instancedPools = [
      this.lanceOuterMesh,
      this.lanceInnerMesh,
      this.sawBladeMesh,
      this.sawHubMesh,
      this.orbCoronaMesh,
      this.orbCoreMesh,
      this.mortarShellDarkMesh,
      this.mortarShellGlowMesh,
      this.weaverPylonCollarMesh,
      this.weaverPylonCrownMesh,
      this.xpDiamondMesh,
      this.specialPickupMesh,
      this.sniperLineMesh,
      this.sniperReticleMesh,
      this.runwayMesh,
      this.weaverLaserMesh,
      this.shockwaveMesh,
      this.mortarRingMesh,
      this.magmaPoolMesh,
      this.pulsarChargeMesh,
      this.phantomSigilMesh,
    ];
    for (const im of instancedPools) {
      im.count = 0;
      im.visible = false;
    }

    this.bossRig.wrapper.visible = false;
    this.encirclementGroup.visible = false;
    for (const c of this.cacheClones) c.visible = false;
  }

  update(sim: GameSim, elapsed: number): void {
    this.sniperLineMat.uniforms.uTime.value = elapsed;
    this.sniperReticleMat.uniforms.uTime.value = elapsed;
    this.runwayMat.uniforms.uTime.value = elapsed;
    this.weaverLaserMat.uniforms.uTime.value = elapsed;
    this.mortarRingMat.uniforms.uTime.value = elapsed;
    this.magmaPoolMat.uniforms.uTime.value = elapsed;
    this.pulsarChargeMat.uniforms.uTime.value = elapsed;
    this.phantomSigilMat.uniforms.uTime.value = elapsed;

    this.updateParallaxPylons(sim.player.x, sim.player.z, elapsed);
    this.updateRisingDataMotes(sim.player.x, sim.player.z, elapsed);
    this.updateEnemiesAndBoss(sim, elapsed);
    this.updateCratesAndPickups(sim, elapsed);
    this.updateEnemyBullets(sim, elapsed);
    this.updateTelegraphsAndEncirclement(sim, elapsed);
  }

  private setInstancedCount(mesh: THREE.InstancedMesh, count: number, updateColor = false): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count > 0) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
      if (updateColor && mesh.instanceColor) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, count * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateRisingDataMotes(heroX: number, heroZ: number, elapsed: number): void {
    const span = 38.0;
    const halfSpan = span * 0.5;
    for (let i = 0; i < DATA_MOTE_COUNT; i++) {
      const sx = this.dataMoteSeeds[i * 3];
      const sy = this.dataMoteSeeds[i * 3 + 1];
      const sz = this.dataMoteSeeds[i * 3 + 2];

      const rawX = sx * span - heroX;
      const rawZ = sz * span - heroZ;
      const wrappedX = ((((rawX % span) + span) % span) - halfSpan) + heroX;
      const wrappedZ = ((((rawZ % span) + span) % span) - halfSpan) + heroZ;
      const y = 0.25 + (((sy * 7.2 + elapsed * (0.55 + sx * 0.45)) % 7.2));

      this.dataMotePositions[i * 3] = wrappedX + Math.sin(elapsed * 1.4 + i) * 0.25;
      this.dataMotePositions[i * 3 + 1] = y;
      this.dataMotePositions[i * 3 + 2] = wrappedZ + Math.cos(elapsed * 1.1 + i) * 0.25;
    }
    this.dataMotePoints.geometry.attributes.position.needsUpdate = true;
  }

  private updateParallaxPylons(heroX: number, heroZ: number, elapsed: number): void {
    const baseGx = Math.round(heroX / PYLON_SPACING);
    const baseGz = Math.round(heroZ / PYLON_SPACING);
    let idx = 0;

    for (let dz = -PYLON_GRID_RADIUS; dz <= PYLON_GRID_RADIUS; dz++) {
      for (let dx = -PYLON_GRID_RADIUS; dx <= PYLON_GRID_RADIUS; dx++) {
        const gx = baseGx + dx;
        const gz = baseGz + dz;

        const rowShift = (gz & 1) !== 0 ? PYLON_SPACING * 0.42 : -PYLON_SPACING * 0.22;
        const hash = Math.sin(gx * 127.1 + gz * 311.7) * 43758.5453;
        const frac = hash - Math.floor(hash);
        let px = gx * PYLON_SPACING + rowShift + (frac - 0.5) * 4.2;
        let pz = gz * PYLON_SPACING + (((frac * 17.3) % 1) - 0.5) * 4.2 - 3.5;

        if (gx === 0 && gz === 0) {
          px = -11.2;
          pz = -6.8;
        } else if (Math.hypot(px, pz) < 7.8) {
          continue;
        }

        const relX = px - heroX;
        const relZ = pz - heroZ;
        const blocksSight = Math.abs(relX) < 3.0 && relZ > 0.6 && relZ < 14.2;
        const scaleY = blocksSight ? 0.22 : 1.0;

        this.dummyObj.position.set(px, 0, pz);
        this.dummyObj.rotation.set(0, ((gx + gz) & 3) * (Math.PI * 0.5), 0);
        this.dummyObj.scale.set(1, scaleY, 1);
        this.dummyObj.updateMatrix();

        for (let p = 0; p < this.pylonBatches.length; p++) {
          const batch = this.pylonBatches[p];
          if (batch.part.isIdentityLocal) {
            batch.mesh.setMatrixAt(idx, this.dummyObj.matrix);
          } else {
            this.finalMat.multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix);
            batch.mesh.setMatrixAt(idx, this.finalMat);
          }
        }

        this.dummyObj.position.set(px, 6.06 * scaleY, pz);
        const pulseScale = 0.92 + Math.sin(elapsed * 2.6 + gx + gz) * 0.16;
        this.dummyObj.rotation.set(0, elapsed * 0.8, 0);
        this.dummyObj.scale.setScalar(pulseScale);
        this.dummyObj.updateMatrix();
        this.pylonTopHalos.setMatrixAt(idx, this.dummyObj.matrix);

        const isViolet = ((gx ^ gz) & 1) === 1;
        this.scratchColor.setHex(isViolet ? 0xb366ff : 0x00f0ff).multiplyScalar(1.65);
        this.pylonTopHalos.setColorAt(idx, this.scratchColor);

        idx++;
      }
    }

    for (const batch of this.pylonBatches) {
      this.setInstancedCount(batch.mesh, idx, false);
    }
    this.setInstancedCount(this.pylonTopHalos, idx, true);
  }

  private updateEnemiesAndBoss(sim: GameSim, elapsed: number): void {
    const counts: Record<InstancedArchetype, number> = {
      e_crawler: 0,
      e_hulk: 0,
      e_sniper: 0,
      e_cube: 0,
      e_interceptor: 0,
      e_weaver: 0,
      e_mortar: 0,
      e_pulsar: 0,
      e_phantom: 0,
    };

    let activeBoss: EnemyEntity | null = null;
    let sniperLineIdx = 0;
    let runwayIdx = 0;

    for (let i = 0; i < sim.enemies.activeIndices.length; i++) {
      const e = sim.enemies.items[sim.enemies.activeIndices[i]];
      if (!e.active) continue;

      if (e.archetype === 'boss_omega') {
        activeBoss = e;
        continue;
      }

      const batchKey: InstancedArchetype =
        e.archetype === 'e_vanguard' ? 'e_hulk' : (e.archetype as InstancedArchetype);
      const slotIdx = counts[batchKey];
      if (slotIdx >= MAX_ENEMY_INSTANCES) continue;
      counts[batchKey] = slotIdx + 1;

      const hoverY =
        e.archetype === 'e_interceptor'
          ? 0.65 + Math.sin(elapsed * 5 + e.spinPhase) * 0.1
          : e.archetype === 'e_cube'
            ? 0.45 + Math.sin(elapsed * 3.5 + e.spinPhase) * 0.12
            : e.archetype === 'e_pulsar'
              ? 0.22 + Math.sin(elapsed * 3.8 + e.spinPhase) * 0.09
              : e.archetype === 'e_phantom'
                ? e.telegraphTimer > 0
                  ? 0.12
                  : Math.abs(Math.sin(elapsed * 7 + e.spinPhase)) * 0.05
                : 0;

      const visualScale = e.archetype === 'e_vanguard' ? 1.55 : e.scale;
      const diveBank =
        e.archetype === 'e_interceptor' && e.chargeActiveTimer > 0
          ? Math.sin(elapsed * 20) * 0.15
          : 0;

      this.dummyObj.position.set(e.x, hoverY, e.z);
      this.dummyObj.rotation.set(0, e.yaw, diveBank);
      this.dummyObj.scale.setScalar(visualScale);
      this.dummyObj.updateMatrix();

      const batches = this.enemyBatches.get(batchKey)!;
      const tint =
        e.hitFlashTimer > 0
          ? this.whiteFlashColor
          : e.archetype === 'e_vanguard'
            ? this.vanguardTintColor
            : this.normalTintColor;

      for (let p = 0; p < batches.length; p++) {
        const batch = batches[p];
        const nodeName = batch.part.nodeName;

        if (batchKey === 'e_cube') {
          const dir = nodeName === 'inner_core' ? -1.4 : 1.0;
          this.partEuler.set(e.spinPhase * dir, e.spinPhase * 0.8 * dir, e.spinPhase * 0.5);
          this.partRotMat.makeRotationFromEuler(this.partEuler);
          if (batch.part.isIdentityLocal) {
            this.finalMat.multiplyMatrices(this.dummyObj.matrix, this.partRotMat);
          } else {
            this.finalMat
              .multiplyMatrices(this.dummyObj.matrix, this.partRotMat)
              .multiply(batch.part.localMatrix);
          }
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        } else if (batch.part.isIdentityLocal) {
          batch.mesh.setMatrixAt(slotIdx, this.dummyObj.matrix);
        } else if (batchKey === 'e_weaver' && nodeName === 'weaver_core') {
          this.partRotMat.makeRotationY(e.spinPhase * 2.2);
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix)
            .multiply(this.partRotMat);
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        } else if (batchKey === 'e_pulsar' && nodeName === 'pulsar_coil') {
          this.partEuler.set(
            Math.sin(elapsed * 4.2 + e.spinPhase) * 0.28,
            e.spinPhase * 2.4,
            0
          );
          this.partRotMat.makeRotationFromEuler(this.partEuler);
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix)
            .multiply(this.partRotMat);
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        } else if (batchKey === 'e_pulsar' && nodeName === 'central_core') {
          this.partRotMat.makeRotationY(-e.spinPhase * 1.8);
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix)
            .multiply(this.partRotMat);
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        } else if (batchKey === 'e_mortar' && nodeName === 'mortar_cannon') {
          const recoil = e.chargeActiveTimer > 0 ? -0.24 * (e.chargeActiveTimer / 0.28) : 0;
          const vib = Math.sin(elapsed * 14.0 + e.spinPhase) * 0.045 + recoil;
          this.partRotMat.makeRotationX(vib);
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix)
            .multiply(this.partRotMat);
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        } else if (batchKey === 'e_mortar' && nodeName === 'magma_core') {
          const pulse = 1.0 + Math.sin(elapsed * 7.5 + e.spinPhase) * 0.075;
          this.partRotMat.makeScale(pulse, pulse, pulse);
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix)
            .multiply(this.partRotMat);
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        } else if (
          batchKey === 'e_phantom' &&
          (nodeName === 'scythe_l' || nodeName === 'scythe_r')
        ) {
          const side = nodeName === 'scythe_r' ? 1 : -1;
          let openYaw = side * (0.1 + Math.sin(elapsed * 8.0 + e.spinPhase) * 0.14);
          let pitch = 0;
          if (e.telegraphTimer > 0) {
            openYaw = side * 0.48;
            pitch = -0.18;
          } else if (e.chargeActiveTimer > 0) {
            const slashT = e.chargeActiveTimer / 0.32;
            openYaw = -side * 0.62 * slashT;
            pitch = 0.34 * slashT;
          }
          this.partEuler.set(pitch, openYaw, 0);
          this.partRotMat.makeRotationFromEuler(this.partEuler);
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix)
            .multiply(this.partRotMat);
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        } else {
          this.finalMat.multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix);
          batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        }

        batch.mesh.setColorAt(slotIdx, tint);
      }

      // Sniper Dashed Laser Sight + 3D Lock-On Crosshair Reticle (strictly sniper -> target, ZERO overshoot!)
      if (
        e.archetype === 'e_sniper' &&
        e.telegraphTimer > 0 &&
        sniperLineIdx < MAX_TELEGRAPH_LINES
      ) {
        this.writeGroundSegmentInstance(
          this.sniperLineMesh,
          sniperLineIdx,
          e.x,
          e.z,
          e.telegraphX,
          e.telegraphZ,
          0.24,
          0.08
        );

        const progress = 1.0 - THREE.MathUtils.clamp(e.telegraphTimer / 1.05, 0, 1);
        const shrink = 1.18 - 0.34 * progress;
        this.dummyObj.position.set(e.telegraphX, 0.085, e.telegraphZ);
        this.dummyObj.rotation.set(0, elapsed * 2.2 + progress * 1.8, 0);
        this.dummyObj.scale.setScalar(shrink);
        this.dummyObj.updateMatrix();
        this.sniperReticleMesh.setMatrixAt(sniperLineIdx, this.dummyObj.matrix);
        this.scratchColor.setRGB(progress, 1, 1);
        this.sniperReticleMesh.setColorAt(sniperLineIdx, this.scratchColor);

        sniperLineIdx++;
      }

      if (
        e.archetype === 'e_interceptor' &&
        e.telegraphTimer > 0 &&
        runwayIdx < 24
      ) {
        this.writeGroundSegmentInstance(
          this.runwayMesh,
          runwayIdx,
          e.x,
          e.z,
          e.telegraphX,
          e.telegraphZ,
          1.55,
          0.05
        );
        runwayIdx++;
      }
    }

    this.setInstancedCount(this.sniperLineMesh, sniperLineIdx, false);
    this.setInstancedCount(this.sniperReticleMesh, sniperLineIdx, true);
    this.setInstancedCount(this.runwayMesh, runwayIdx, false);

    for (const [arch, batches] of this.enemyBatches.entries()) {
      const c = counts[arch];
      for (const b of batches) {
        this.setInstancedCount(b.mesh, c, true);
      }
    }

    if (activeBoss) {
      this.bossRig.wrapper.visible = true;
      const isP2 = activeBoss.bossPhase === 2;
      this.bossRig.wrapper.position.set(
        activeBoss.x,
        Math.sin(elapsed * 2.2) * 0.18,
        activeBoss.z
      );

      if (this.bossRig.centralCore) {
        this.bossRig.centralCore.rotation.y = elapsed * (isP2 ? 2.2 : 1.1);
        const pulse = activeBoss.hitFlashTimer > 0 ? 1.08 : 1.0;
        this.bossRig.centralCore.scale.setScalar(pulse);
      }
      if (this.bossRig.innerAegisRing) {
        this.bossRig.innerAegisRing.rotation.y = elapsed * (isP2 ? 2.6 : 1.35);
      }
      if (this.bossRig.outerCannonRing) {
        this.bossRig.outerCannonRing.rotation.y = -elapsed * (isP2 ? 2.85 : 1.05);
        const targetExpand = isP2 ? 1.16 : 1.0;
        this.bossRig.outerCannonRing.scale.set(targetExpand, 1.0, targetExpand);
      }
      if (this.bossRig.crownSpire) {
        this.bossRig.crownSpire.rotation.y = elapsed * 3.1;
        this.bossRig.crownSpire.position.y =
          this.bossRig.crownBaseY + Math.sin(elapsed * 3.6) * 0.16;
      }
    } else {
      this.bossRig.wrapper.visible = false;
    }
  }

  private updateCratesAndPickups(sim: GameSim, elapsed: number): void {
    let crateCount = 0;
    for (let i = 0; i < sim.crates.activeIndices.length && crateCount < MAX_CRATE_INSTANCES; i++) {
      const c = sim.crates.items[sim.crates.activeIndices[i]];
      this.dummyObj.position.set(c.x, 0, c.z);
      this.dummyObj.rotation.set(0, (c.uid % 4) * 0.78, 0);
      this.dummyObj.scale.setScalar(c.hitFlashTimer > 0 ? 1.08 : 1.0);
      this.dummyObj.updateMatrix();

      const tint = c.hitFlashTimer > 0 ? this.whiteFlashColor : this.normalTintColor;
      for (const batch of this.crateBatches) {
        if (batch.part.isIdentityLocal) {
          batch.mesh.setMatrixAt(crateCount, this.dummyObj.matrix);
        } else {
          this.finalMat.multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix);
          batch.mesh.setMatrixAt(crateCount, this.finalMat);
        }
        batch.mesh.setColorAt(crateCount, tint);
      }
      crateCount++;
    }
    for (const batch of this.crateBatches) {
      this.setInstancedCount(batch.mesh, crateCount, true);
    }

    let xpCount = 0;
    let specCount = 0;
    let cacheIdx = 0;

    for (let i = 0; i < sim.pickups.activeIndices.length; i++) {
      const pk = sim.pickups.items[sim.pickups.activeIndices[i]];
      const bobY = 0.48 + Math.sin(pk.bobPhase) * 0.14;

      if (pk.kind === 'xp') {
        if (xpCount >= MAX_PICKUP_INSTANCES) continue;
        this.dummyObj.position.set(pk.x, bobY, pk.z);
        this.dummyObj.rotation.set(0, elapsed * 3.0 + pk.bobPhase, 0);
        const s = pk.value >= 25 ? 1.32 : 1.0;
        this.dummyObj.scale.setScalar(s);
        this.dummyObj.updateMatrix();
        this.xpDiamondMesh.setMatrixAt(xpCount, this.dummyObj.matrix);
        this.scratchColor
          .setHex(pk.value >= 25 ? 0xffd166 : 0x00f7ff)
          .multiplyScalar(1.85);
        this.xpDiamondMesh.setColorAt(xpCount, this.scratchColor);
        xpCount++;
      } else if (pk.kind === 'holo_cache') {
        if (cacheIdx < this.cacheClones.length) {
          const clone = this.cacheClones[cacheIdx];
          clone.visible = true;
          clone.position.set(pk.x, 0, pk.z);
          clone.scale.setScalar(pk.isBossChest ? 1.35 : 1.05);
          const dia = this.cacheDiamonds[cacheIdx];
          if (dia) {
            dia.rotation.y = elapsed * 2.8;
          }
          cacheIdx++;
        }
      } else if (specCount < 128) {
        this.dummyObj.position.set(pk.x, bobY + 0.15, pk.z);
        this.dummyObj.rotation.set(elapsed * 2, elapsed * 3, 0);
        this.dummyObj.scale.setScalar(pk.kind === 'overclock_core' ? 1.45 : 1.05);
        this.dummyObj.updateMatrix();
        this.specialPickupMesh.setMatrixAt(specCount, this.dummyObj.matrix);

        const hex =
          pk.kind === 'heal'
            ? 0x22ff88
            : pk.kind === 'overclock_core'
              ? 0xd946ef
              : pk.kind === 'credit'
                ? 0xffc845
                : 0x38f8ff;
        this.scratchColor.setHex(hex).multiplyScalar(2.1);
        this.specialPickupMesh.setColorAt(specCount, this.scratchColor);
        specCount++;
      }
    }

    for (let i = cacheIdx; i < this.cacheClones.length; i++) {
      this.cacheClones[i].visible = false;
    }

    this.setInstancedCount(this.xpDiamondMesh, xpCount, true);
    this.setInstancedCount(this.specialPickupMesh, specCount, true);
  }

  private updateEnemyBullets(sim: GameSim, elapsed: number): void {
    let lanceCount = 0;
    let sawCount = 0;
    let orbCount = 0;

    for (let i = 0; i < sim.enemyBullets.activeIndices.length; i++) {
      const b = sim.enemyBullets.items[sim.enemyBullets.activeIndices[i]];

      if (b.visualKind === 'lance') {
        if (lanceCount >= MAX_BULLET_INSTANCES) continue;
        const yaw = Math.atan2(b.vx, b.vz);
        this.dummyObj.position.set(b.x, 0.78, b.z);
        this.dummyObj.rotation.set(0, yaw, 0);
        this.dummyObj.scale.setScalar(1.0);
        this.dummyObj.updateMatrix();
        this.lanceOuterMesh.setMatrixAt(lanceCount, this.dummyObj.matrix);
        this.lanceInnerMesh.setMatrixAt(lanceCount, this.dummyObj.matrix);
        lanceCount++;
      } else if (b.visualKind === 'saw_disc') {
        if (sawCount >= MAX_BULLET_INSTANCES) continue;
        const s = Math.max(0.85, b.radius / 0.36);
        this.dummyObj.position.set(b.x, 0.72, b.z);
        this.dummyObj.rotation.set(0, elapsed * 15.0 + b.uid * 1.3, 0);
        this.dummyObj.scale.setScalar(s);
        this.dummyObj.updateMatrix();
        this.sawBladeMesh.setMatrixAt(sawCount, this.dummyObj.matrix);
        this.sawHubMesh.setMatrixAt(sawCount, this.dummyObj.matrix);
        sawCount++;
      } else {
        if (orbCount >= MAX_BULLET_INSTANCES) continue;
        const s = Math.max(0.8, b.radius / 0.36);
        this.dummyObj.position.set(b.x, 0.76, b.z);
        this.dummyObj.rotation.set(elapsed * 5.2 + b.uid, elapsed * 4.1, 0.45);
        this.dummyObj.scale.setScalar(s);
        this.dummyObj.updateMatrix();
        this.orbCoronaMesh.setMatrixAt(orbCount, this.dummyObj.matrix);
        this.orbCoreMesh.setMatrixAt(orbCount, this.dummyObj.matrix);
        orbCount++;
      }
    }

    this.setInstancedCount(this.lanceOuterMesh, lanceCount, false);
    this.setInstancedCount(this.lanceInnerMesh, lanceCount, false);
    this.setInstancedCount(this.sawBladeMesh, sawCount, false);
    this.setInstancedCount(this.sawHubMesh, sawCount, false);
    this.setInstancedCount(this.orbCoronaMesh, orbCount, false);
    this.setInstancedCount(this.orbCoreMesh, orbCount, false);
  }

  private updateTelegraphsAndEncirclement(sim: GameSim, elapsed: number): void {
    let weaverIdx = 0;
    let pylonIdx = 0;
    let shockIdx = 0;
    let mortarIdx = 0;
    let magmaIdx = 0;
    let pulsarIdx = 0;
    let phantomIdx = 0;

    for (let i = 0; i < sim.hazards.activeIndices.length; i++) {
      const hz = sim.hazards.items[sim.hazards.activeIndices[i]];

      if (hz.kind === 'weaver_laser' && weaverIdx < MAX_WEAVER_FENCES) {
        const isWarn = hz.telegraphTimer > 0;
        const w = isWarn ? 0.38 : 0.76;
        this.writeGroundSegmentInstance(
          this.weaverLaserMesh,
          weaverIdx,
          hz.x,
          hz.z,
          hz.x2,
          hz.z2,
          w,
          0.12
        );
        this.scratchColor.setRGB(isWarn ? 1.0 : 0.0, 1, 1);
        this.weaverLaserMesh.setColorAt(weaverIdx, this.scratchColor);
        weaverIdx++;

        // Two visible 3D spinning glowing Crimson Pylon/Mine emitter anchors at (hz.x, 0.42, hz.z) & (hz.x2, 0.42, hz.z2)!
        if (pylonIdx + 1 < MAX_WEAVER_FENCES * 2) {
          for (let ep = 0; ep < 2; ep++) {
            const ex = ep === 0 ? hz.x : hz.x2;
            const ez = ep === 0 ? hz.z : hz.z2;
            this.dummyObj.position.set(ex, 0.13, ez);
            this.dummyObj.rotation.set(0, 0, 0);
            this.dummyObj.scale.setScalar(1.0);
            this.dummyObj.updateMatrix();
            this.weaverPylonCollarMesh.setMatrixAt(pylonIdx, this.dummyObj.matrix);

            const crownPulse = isWarn ? 0.85 + 0.2 * Math.sin(elapsed * 16) : 1.12;
            this.dummyObj.position.set(ex, 0.42 + Math.sin(elapsed * 5 + ep) * 0.04, ez);
            this.dummyObj.rotation.set(0, elapsed * 4.8 + ep * 1.5, 0.2);
            this.dummyObj.scale.setScalar(crownPulse);
            this.dummyObj.updateMatrix();
            this.weaverPylonCrownMesh.setMatrixAt(pylonIdx, this.dummyObj.matrix);
            pylonIdx++;
          }
        }
      } else if (hz.kind === 'boss_shockwave' && shockIdx < MAX_SHOCKWAVE_RINGS) {
        this.dummyObj.position.set(hz.x, 0.28, hz.z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.set(hz.radius, 1, hz.radius);
        this.dummyObj.updateMatrix();
        this.shockwaveMesh.setMatrixAt(shockIdx, this.dummyObj.matrix);
        shockIdx++;
      } else if (hz.kind === 'mortar_strike' && mortarIdx < MAX_MORTAR_STRIKES) {
        const t = THREE.MathUtils.clamp(hz.elapsed / Math.max(0.01, hz.duration), 0, 1);

        // 1. 3D Arcing Obsidian-Crimson Mortar Shell: y = 1.1*(1-t) + 4.3*4*t*(1-t)
        const bx = hz.x + (hz.x2 - hz.x) * t;
        const bz = hz.z + (hz.z2 - hz.z) * t;
        const by = 1.1 * (1 - t) + 4.3 * 4.0 * t * (1 - t);
        const tx = hz.x2 - hz.x;
        const tz = hz.z2 - hz.z;
        const ty = -1.1 + 17.2 * (1 - 2 * t);

        this.dummyObj.position.set(bx, by, bz);
        this.dummyObj.lookAt(bx + tx, by + ty, bz + tz);
        this.dummyObj.scale.setScalar(1.05);
        this.dummyObj.updateMatrix();
        this.mortarShellDarkMesh.setMatrixAt(mortarIdx, this.dummyObj.matrix);
        this.mortarShellGlowMesh.setMatrixAt(mortarIdx, this.dummyObj.matrix);

        // 2. Pulsing GLSL Hexagonal Crimson Countdown Ring on (hz.x2, 0.06, hz.z2)
        this.dummyObj.position.set(hz.x2, 0.06, hz.z2);
        this.dummyObj.rotation.set(0, t * 0.8, 0);
        this.dummyObj.scale.set(hz.radius, 1, hz.radius);
        this.dummyObj.updateMatrix();
        this.mortarRingMesh.setMatrixAt(mortarIdx, this.dummyObj.matrix);
        this.scratchColor.setRGB(t, 1, 1);
        this.mortarRingMesh.setColorAt(mortarIdx, this.scratchColor);

        mortarIdx++;
      } else if (hz.kind === 'magma_pool' && magmaIdx < MAX_MAGMA_POOLS) {
        const remain = Math.max(0, hz.duration - hz.elapsed);
        const fade =
          THREE.MathUtils.clamp(remain / 0.55, 0, 1) *
          THREE.MathUtils.clamp(hz.elapsed / 0.16, 0.25, 1);
        this.dummyObj.position.set(hz.x, 0.05, hz.z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.set(hz.radius, 1, hz.radius);
        this.dummyObj.updateMatrix();
        this.magmaPoolMesh.setMatrixAt(magmaIdx, this.dummyObj.matrix);
        this.scratchColor.setRGB(fade, 1, 1);
        this.magmaPoolMesh.setColorAt(magmaIdx, this.scratchColor);
        magmaIdx++;
      } else if (hz.kind === 'pulsar_charge' && pulsarIdx < MAX_GROUND_SIGILS) {
        const t = THREE.MathUtils.clamp(hz.elapsed / Math.max(0.01, hz.duration), 0, 1);
        this.dummyObj.position.set(hz.x, 0.065, hz.z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.set(hz.radius, 1, hz.radius);
        this.dummyObj.updateMatrix();
        this.pulsarChargeMesh.setMatrixAt(pulsarIdx, this.dummyObj.matrix);
        this.scratchColor.setRGB(t, 1, 1);
        this.pulsarChargeMesh.setColorAt(pulsarIdx, this.scratchColor);
        pulsarIdx++;
      } else if (hz.kind === 'phantom_sigil' && phantomIdx < MAX_GROUND_SIGILS) {
        const t = THREE.MathUtils.clamp(hz.elapsed / Math.max(0.01, hz.duration), 0, 1);
        this.dummyObj.position.set(hz.x, 0.07, hz.z);
        this.dummyObj.rotation.set(0, t * 0.45, 0);
        this.dummyObj.scale.set(hz.radius, 1, hz.radius);
        this.dummyObj.updateMatrix();
        this.phantomSigilMesh.setMatrixAt(phantomIdx, this.dummyObj.matrix);
        this.scratchColor.setRGB(t, 1, 1);
        this.phantomSigilMesh.setColorAt(phantomIdx, this.scratchColor);
        phantomIdx++;
      }
    }

    this.setInstancedCount(this.weaverLaserMesh, weaverIdx, true);
    this.setInstancedCount(this.weaverPylonCollarMesh, pylonIdx, false);
    this.setInstancedCount(this.weaverPylonCrownMesh, pylonIdx, false);
    this.setInstancedCount(this.shockwaveMesh, shockIdx, false);
    this.setInstancedCount(this.mortarShellDarkMesh, mortarIdx, false);
    this.setInstancedCount(this.mortarShellGlowMesh, mortarIdx, false);
    this.setInstancedCount(this.mortarRingMesh, mortarIdx, true);
    this.setInstancedCount(this.magmaPoolMesh, magmaIdx, true);
    this.setInstancedCount(this.pulsarChargeMesh, pulsarIdx, true);
    this.setInstancedCount(this.phantomSigilMesh, phantomIdx, true);

    if (sim.encirclement.active) {
      const enc = sim.encirclement;
      this.encirclementGroup.visible = true;
      this.encirclementGroup.position.set(enc.centerX, 0.09, enc.centerZ);
      const rScale = enc.radius / 0.92;
      this.encirclementRedMesh.scale.set(rScale, 1, rScale);
      this.encirclementMat.uniforms.uGapAngle.value = enc.gapAngle;
      this.encirclementMat.uniforms.uGapHalfArc.value = enc.gapHalfArc;
      this.encirclementMat.uniforms.uTime.value = elapsed;

      this.encirclementGateMesh.position.set(
        Math.cos(enc.gapAngle) * enc.radius,
        1.3,
        Math.sin(enc.gapAngle) * enc.radius
      );
    } else {
      this.encirclementGroup.visible = false;
    }
  }

  private writeGroundSegmentInstance(
    instMesh: THREE.InstancedMesh,
    index: number,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    width: number,
    y: number
  ): void {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.max(0.05, Math.hypot(dx, dz));
    this.dummyObj.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
    this.dummyObj.rotation.set(0, Math.atan2(dx, dz), 0);
    this.dummyObj.scale.set(width, 1, len);
    this.dummyObj.updateMatrix();
    instMesh.setMatrixAt(index, this.dummyObj.matrix);
  }

  dispose(): void {
    this.lanceOuterMesh.geometry.dispose();
    (this.lanceOuterMesh.material as THREE.Material).dispose();
    this.lanceInnerMesh.geometry.dispose();
    (this.lanceInnerMesh.material as THREE.Material).dispose();
    this.sawBladeMesh.geometry.dispose();
    (this.sawBladeMesh.material as THREE.Material).dispose();
    this.sawHubMesh.geometry.dispose();
    this.orbCoronaMesh.geometry.dispose();
    (this.orbCoronaMesh.material as THREE.Material).dispose();
    this.orbCoreMesh.geometry.dispose();
    this.mortarShellDarkMesh.geometry.dispose();
    this.mortarShellGlowMesh.geometry.dispose();
    (this.mortarShellGlowMesh.material as THREE.Material).dispose();
    this.weaverPylonCollarMesh.geometry.dispose();
    (this.weaverPylonCollarMesh.material as THREE.Material).dispose();
    this.weaverPylonCrownMesh.geometry.dispose();
    (this.weaverPylonCrownMesh.material as THREE.Material).dispose();
    this.xpDiamondMesh.geometry.dispose();
    (this.xpDiamondMesh.material as THREE.Material).dispose();
    this.specialPickupMesh.geometry.dispose();
    (this.specialPickupMesh.material as THREE.Material).dispose();
    this.dataMotePoints.geometry.dispose();
    (this.dataMotePoints.material as THREE.Material).dispose();
    this.sniperLineMat.dispose();
    this.sniperReticleMat.dispose();
    this.runwayMat.dispose();
    this.weaverLaserMat.dispose();
    this.mortarRingMat.dispose();
    this.magmaPoolMat.dispose();
    this.pulsarChargeMat.dispose();
    this.phantomSigilMat.dispose();
    this.encirclementMat.dispose();
  }
}
