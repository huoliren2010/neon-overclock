import * as THREE from 'three';
import { EnemyEntity } from '../sim/entities';
import { GameSim } from '../sim/gameSim';
import { ModelKey, ModelRegistry, SubMeshPart } from './modelLoader';

const MAX_ENEMY_INSTANCES = 900;
const MAX_BULLET_INSTANCES = 512;
const MAX_PICKUP_INSTANCES = 900;
const MAX_CRATE_INSTANCES = 48;
const MAX_CACHE_INSTANCES = 12;
const MAX_TELEGRAPH_LINES = 48;
const MAX_SHOCKWAVE_RINGS = 16;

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
  | 'e_weaver';

const ARCHETYPE_TO_MODEL: Record<InstancedArchetype, ModelKey> = {
  e_crawler: 'enemy_crawler',
  e_hulk: 'enemy_hulk',
  e_sniper: 'enemy_sniper',
  e_cube: 'enemy_cube',
  e_interceptor: 'enemy_interceptor',
  e_weaver: 'enemy_weaver',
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

  private readonly bulletOuterMesh: THREE.InstancedMesh;
  private readonly bulletInnerMesh: THREE.InstancedMesh;

  private readonly xpDiamondMesh: THREE.InstancedMesh;
  private readonly specialPickupMesh: THREE.InstancedMesh;

  private readonly sniperLinePool: THREE.Mesh[] = [];
  private readonly runwayPool: THREE.Mesh[] = [];
  private readonly runwayMat: THREE.ShaderMaterial;
  private readonly weaverLaserPool: THREE.Mesh[] = [];
  private readonly shockwavePool: THREE.Mesh[] = [];

  private readonly encirclementGroup = new THREE.Group();
  private readonly encirclementRedMesh: THREE.Mesh;
  private readonly encirclementGateMesh: THREE.Mesh;
  private readonly encirclementMat: THREE.ShaderMaterial;

  private readonly dummyObj = new THREE.Object3D();
  private readonly partRotMat = new THREE.Matrix4();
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

    // 1. 600+ InstancedMesh batches for all 6 cyber enemy models
    const archetypes = Object.keys(ARCHETYPE_TO_MODEL) as InstancedArchetype[];
    for (const arch of archetypes) {
      const asset = this.models.get(ARCHETYPE_TO_MODEL[arch]);
      const list: PartBatch[] = [];
      for (const part of asset.parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, MAX_ENEMY_INSTANCES);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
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
      im.count = 0;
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

    // 6. Enemy Bullets: Blazing HDR Crimson BackSide outer halo + Razor-Sharp Pitch-Black inner core!
    const outerBulletGeo = new THREE.SphereGeometry(0.48, 12, 12);
    const outerBulletMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff0a36).multiplyScalar(2.2),
      side: THREE.BackSide,
      toneMapped: false,
    });
    this.bulletOuterMesh = new THREE.InstancedMesh(
      outerBulletGeo,
      outerBulletMat,
      MAX_BULLET_INSTANCES
    );
    this.bulletOuterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bulletOuterMesh.frustumCulled = false;
    this.bulletOuterMesh.count = 0;

    const innerBulletGeo = new THREE.SphereGeometry(0.28, 12, 12);
    const innerBulletMat = new THREE.MeshBasicMaterial({
      color: 0x020105,
      toneMapped: false,
    });
    this.bulletInnerMesh = new THREE.InstancedMesh(
      innerBulletGeo,
      innerBulletMat,
      MAX_BULLET_INSTANCES
    );
    this.bulletInnerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bulletInnerMesh.frustumCulled = false;
    this.bulletInnerMesh.count = 0;
    this.root.add(this.bulletOuterMesh, this.bulletInnerMesh);

    // 7. 3D Glowing Crystal XP Diamonds & Special Pickups
    const xpGeo = new THREE.OctahedronGeometry(0.26, 0);
    xpGeo.scale(0.85, 1.45, 0.85);
    const xpMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00f7ff).multiplyScalar(1.85),
      toneMapped: false,
    });
    this.xpDiamondMesh = new THREE.InstancedMesh(xpGeo, xpMat, MAX_PICKUP_INSTANCES);
    this.xpDiamondMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.xpDiamondMesh.frustumCulled = false;
    this.xpDiamondMesh.count = 0;

    const specGeo = new THREE.DodecahedronGeometry(0.38, 0);
    const specMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.specialPickupMesh = new THREE.InstancedMesh(specGeo, specMat, 128);
    this.specialPickupMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.specialPickupMesh.frustumCulled = false;
    this.specialPickupMesh.count = 0;
    this.root.add(this.xpDiamondMesh, this.specialPickupMesh);

    // 8. Ground Telegraphs: Sniper lines, Interceptor >>> runways, Weaver lasers, Boss shockwaves
    const unitPlane = new THREE.PlaneGeometry(1, 1);
    unitPlane.rotateX(-Math.PI / 2);

    const sniperMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff1744).multiplyScalar(2.2),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (let i = 0; i < MAX_TELEGRAPH_LINES; i++) {
      const m = new THREE.Mesh(unitPlane, sniperMat);
      m.visible = false;
      this.root.add(m);
      this.sniperLinePool.push(m);
    }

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
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          float xCentered = abs(vUv.x - 0.5) * 2.0;
          float border = smoothstep(0.84, 0.96, xCentered);
          float chevronCoord = fract(vUv.y * 7.0 - uTime * 4.5 + xCentered * 0.45);
          float chevron = smoothstep(0.55, 0.72, chevronCoord) * (1.0 - smoothstep(0.78, 0.92, chevronCoord));
          float intensity = border * 1.35 + chevron * 1.55 + 0.16;
          vec3 col = vec3(2.2, 0.12, 0.32) * intensity;
          gl_FragColor = vec4(col, clamp(intensity * 0.7, 0.0, 0.95));
        }
      `,
    });
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(unitPlane, this.runwayMat);
      m.visible = false;
      this.root.add(m);
      this.runwayPool.push(m);
    }

    const weaverMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff1744).multiplyScalar(2.3),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(unitPlane, weaverMat);
      m.visible = false;
      this.root.add(m);
      this.weaverLaserPool.push(m);
    }

    const shockGeo = new THREE.TorusGeometry(1, 0.045, 8, 48);
    shockGeo.rotateX(Math.PI / 2);
    const shockMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff123c).multiplyScalar(2.2),
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });
    for (let i = 0; i < MAX_SHOCKWAVE_RINGS; i++) {
      const m = new THREE.Mesh(shockGeo, shockMat);
      m.visible = false;
      this.root.add(m);
      this.shockwavePool.push(m);
    }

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

  reset(): void {
    for (const batches of this.enemyBatches.values()) {
      for (const b of batches) b.mesh.count = 0;
    }
    for (const b of this.crateBatches) b.mesh.count = 0;
    this.bulletOuterMesh.count = 0;
    this.bulletInnerMesh.count = 0;
    this.xpDiamondMesh.count = 0;
    this.specialPickupMesh.count = 0;
    this.bossRig.wrapper.visible = false;
    this.encirclementGroup.visible = false;
    for (const c of this.cacheClones) c.visible = false;
    for (const m of this.sniperLinePool) m.visible = false;
    for (const m of this.runwayPool) m.visible = false;
    for (const m of this.weaverLaserPool) m.visible = false;
    for (const m of this.shockwavePool) m.visible = false;
  }

  update(sim: GameSim, elapsed: number): void {
    this.runwayMat.uniforms.uTime.value = elapsed;
    this.updateParallaxPylons(sim.player.x, sim.player.z, elapsed);
    this.updateRisingDataMotes(sim.player.x, sim.player.z, elapsed);
    this.updateEnemiesAndBoss(sim, elapsed);
    this.updateCratesAndPickups(sim, elapsed);
    this.updateEnemyBullets(sim, elapsed);
    this.updateTelegraphsAndEncirclement(sim, elapsed);
  }

  private updateRisingDataMotes(heroX: number, heroZ: number, elapsed: number): void {
    const span = 38.0;
    const halfSpan = span * 0.5;
    for (let i = 0; i < DATA_MOTE_COUNT; i++) {
      const sx = this.dataMoteSeeds[i * 3];
      const sy = this.dataMoteSeeds[i * 3 + 1];
      const sz = this.dataMoteSeeds[i * 3 + 2];

      // Wrap X/Z smoothly around hero so motes persist infinitely as hero roams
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

        // Staggered half-row offset + deterministic jitter so 3–5 6m pylons frame every view!
        const rowShift = (gz & 1) !== 0 ? PYLON_SPACING * 0.42 : -PYLON_SPACING * 0.22;
        const hash = Math.sin(gx * 127.1 + gz * 311.7) * 43758.5453;
        const frac = hash - Math.floor(hash);
        let px = gx * PYLON_SPACING + rowShift + (frac - 0.5) * 4.2;
        let pz = gz * PYLON_SPACING + (((frac * 17.3) % 1) - 0.5) * 4.2 - 3.5;

        // Keep immediate 8.2m spawn circle clear while placing scenic flank pylons at (~±11.5m, -7.5m)
        if (gx === 0 && gz === 0) {
          px = -11.2;
          pz = -6.8;
        } else if (Math.hypot(px, pz) < 7.8) {
          continue;
        }

        // Anti-occlusion check along closer (20.5Y, +16.2Z) camera->hero sightline
        const relX = px - heroX;
        const relZ = pz - heroZ;
        const blocksSight = Math.abs(relX) < 2.8 && relZ > 0.8 && relZ < 14.8;
        const scaleY = blocksSight ? 0.22 : 1.0;

        this.dummyObj.position.set(px, 0, pz);
        this.dummyObj.rotation.set(0, ((gx + gz) & 3) * (Math.PI * 0.5), 0);
        this.dummyObj.scale.set(1, scaleY, 1);
        this.dummyObj.updateMatrix();

        for (let p = 0; p < this.pylonBatches.length; p++) {
          const batch = this.pylonBatches[p];
          this.finalMat.multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix);
          batch.mesh.setMatrixAt(idx, this.finalMat);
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
      batch.mesh.count = idx;
      batch.mesh.instanceMatrix.needsUpdate = true;
    }
    this.pylonTopHalos.count = idx;
    this.pylonTopHalos.instanceMatrix.needsUpdate = true;
    if (this.pylonTopHalos.instanceColor) this.pylonTopHalos.instanceColor.needsUpdate = true;
  }

  private updateEnemiesAndBoss(sim: GameSim, elapsed: number): void {
    const counts: Record<InstancedArchetype, number> = {
      e_crawler: 0,
      e_hulk: 0,
      e_sniper: 0,
      e_cube: 0,
      e_interceptor: 0,
      e_weaver: 0,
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
            : 0;

      const visualScale = e.archetype === 'e_vanguard' ? 1.55 : e.scale;
      const diveBank = e.chargeActiveTimer > 0 ? Math.sin(elapsed * 20) * 0.15 : 0;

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

        if (batchKey === 'e_cube') {
          const dir = batch.part.nodeName === 'inner_core' ? -1.4 : 1.0;
          this.partRotMat.makeRotationFromEuler(
            new THREE.Euler(e.spinPhase * dir, e.spinPhase * 0.8 * dir, e.spinPhase * 0.5)
          );
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, this.partRotMat)
            .multiply(batch.part.localMatrix);
        } else if (batchKey === 'e_weaver' && batch.part.nodeName === 'weaver_core') {
          this.partRotMat.makeRotationY(e.spinPhase * 2.2);
          this.finalMat
            .multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix)
            .multiply(this.partRotMat);
        } else {
          this.finalMat.multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix);
        }

        batch.mesh.setMatrixAt(slotIdx, this.finalMat);
        batch.mesh.setColorAt(slotIdx, tint);
      }

      if (e.archetype === 'e_sniper' && e.telegraphTimer > 0 && sniperLineIdx < this.sniperLinePool.length) {
        const line = this.sniperLinePool[sniperLineIdx++];
        this.positionGroundSegment(line, e.x, e.z, e.telegraphX, e.telegraphZ, 0.14, 0.08);
      }

      if (
        e.archetype === 'e_interceptor' &&
        e.telegraphTimer > 0 &&
        runwayIdx < this.runwayPool.length
      ) {
        const rw = this.runwayPool[runwayIdx++];
        this.positionGroundSegment(rw, e.x, e.z, e.telegraphX, e.telegraphZ, 1.55, 0.05);
      }
    }

    for (let i = sniperLineIdx; i < this.sniperLinePool.length; i++) {
      this.sniperLinePool[i].visible = false;
    }
    for (let i = runwayIdx; i < this.runwayPool.length; i++) {
      this.runwayPool[i].visible = false;
    }

    for (const [arch, batches] of this.enemyBatches.entries()) {
      const c = counts[arch];
      for (const b of batches) {
        b.mesh.count = c;
        b.mesh.instanceMatrix.needsUpdate = true;
        if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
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
        this.finalMat.multiplyMatrices(this.dummyObj.matrix, batch.part.localMatrix);
        batch.mesh.setMatrixAt(crateCount, this.finalMat);
        batch.mesh.setColorAt(crateCount, tint);
      }
      crateCount++;
    }
    for (const batch of this.crateBatches) {
      batch.mesh.count = crateCount;
      batch.mesh.instanceMatrix.needsUpdate = true;
      if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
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

    this.xpDiamondMesh.count = xpCount;
    this.xpDiamondMesh.instanceMatrix.needsUpdate = true;
    if (this.xpDiamondMesh.instanceColor) this.xpDiamondMesh.instanceColor.needsUpdate = true;

    this.specialPickupMesh.count = specCount;
    this.specialPickupMesh.instanceMatrix.needsUpdate = true;
    if (this.specialPickupMesh.instanceColor) this.specialPickupMesh.instanceColor.needsUpdate = true;
  }

  private updateEnemyBullets(sim: GameSim, elapsed: number): void {
    let count = 0;
    for (
      let i = 0;
      i < sim.enemyBullets.activeIndices.length && count < MAX_BULLET_INSTANCES;
      i++
    ) {
      const b = sim.enemyBullets.items[sim.enemyBullets.activeIndices[i]];
      const s = Math.max(0.75, b.radius / 0.34);
      this.dummyObj.position.set(b.x, 0.75, b.z);
      this.dummyObj.rotation.set(elapsed * 5, elapsed * 4, 0);
      this.dummyObj.scale.setScalar(s);
      this.dummyObj.updateMatrix();
      this.bulletOuterMesh.setMatrixAt(count, this.dummyObj.matrix);
      this.bulletInnerMesh.setMatrixAt(count, this.dummyObj.matrix);
      count++;
    }
    this.bulletOuterMesh.count = count;
    this.bulletInnerMesh.count = count;
    this.bulletOuterMesh.instanceMatrix.needsUpdate = true;
    this.bulletInnerMesh.instanceMatrix.needsUpdate = true;
  }

  private updateTelegraphsAndEncirclement(sim: GameSim, elapsed: number): void {
    let weaverIdx = 0;
    let shockIdx = 0;

    for (let i = 0; i < sim.hazards.activeIndices.length; i++) {
      const hz = sim.hazards.items[sim.hazards.activeIndices[i]];
      if (hz.kind === 'weaver_laser' && weaverIdx < this.weaverLaserPool.length) {
        const m = this.weaverLaserPool[weaverIdx++];
        const w = hz.telegraphTimer > 0 ? 0.16 : hz.width * 1.4;
        this.positionGroundSegment(m, hz.x, hz.z, hz.x2, hz.z2, w, 0.09);
      } else if (hz.kind === 'boss_shockwave' && shockIdx < this.shockwavePool.length) {
        const m = this.shockwavePool[shockIdx++];
        m.visible = true;
        m.position.set(hz.x, 0.32, hz.z);
        m.scale.set(hz.radius, 1, hz.radius);
      }
    }

    for (let i = weaverIdx; i < this.weaverLaserPool.length; i++) {
      this.weaverLaserPool[i].visible = false;
    }
    for (let i = shockIdx; i < this.shockwavePool.length; i++) {
      this.shockwavePool[i].visible = false;
    }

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

  private positionGroundSegment(
    mesh: THREE.Mesh,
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
    mesh.visible = true;
    mesh.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
    mesh.rotation.set(0, Math.atan2(dx, dz), 0);
    mesh.scale.set(width, 1, len);
  }

  dispose(): void {
    this.bulletOuterMesh.geometry.dispose();
    (this.bulletOuterMesh.material as THREE.Material).dispose();
    this.bulletInnerMesh.geometry.dispose();
    (this.bulletInnerMesh.material as THREE.Material).dispose();
    this.xpDiamondMesh.geometry.dispose();
    (this.xpDiamondMesh.material as THREE.Material).dispose();
    this.specialPickupMesh.geometry.dispose();
    (this.specialPickupMesh.material as THREE.Material).dispose();
    this.dataMotePoints.geometry.dispose();
    (this.dataMotePoints.material as THREE.Material).dispose();
    this.runwayMat.dispose();
    this.encirclementMat.dispose();
  }
}
