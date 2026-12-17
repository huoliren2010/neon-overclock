import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type ModelKey =
  | 'striker_zero'
  | 'striker_prism'
  | 'striker_specter'
  | 'drone_bit'
  | 'enemy_crawler'
  | 'enemy_hulk'
  | 'enemy_sniper'
  | 'enemy_cube'
  | 'enemy_interceptor'
  | 'enemy_weaver'
  | 'enemy_mortar'
  | 'enemy_pulsar'
  | 'enemy_phantom'
  | 'boss_omega'
  | 'prop_crate'
  | 'prop_holo_cache'
  | 'prop_pylon';

export interface SubMeshPart {
  nodeName: string;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  localMatrix: THREE.Matrix4;
  isIdentityLocal?: boolean;
}

const ANIMATED_INSTANCED_NODES = new Set<string>([
  'inner_core',
  'weaver_core',
  'pulsar_coil',
  'central_core',
  'mortar_cannon',
  'magma_core',
  'scythe_l',
  'scythe_r',
]);

export interface LoadedModelAsset {
  key: ModelKey;
  template: THREE.Group;
  parts: SubMeshPart[];
  normalizedScale: number;
  groundOffsetY: number;
  size: THREE.Vector3;
}

interface ModelSpec {
  path: string;
  targetHeight?: number;
  targetSpan?: number;
  isEnemy: boolean;
  isHero?: boolean;
  hostileColorHex?: number;
  secondaryHostileHex?: number;
}

const MODEL_SPECS: Record<ModelKey, ModelSpec> = {
  striker_zero: { path: 'models/striker_zero.glb', targetHeight: 2.38, isEnemy: false, isHero: true },
  striker_prism: { path: 'models/striker_prism.glb', targetHeight: 2.42, isEnemy: false, isHero: true },
  striker_specter: { path: 'models/striker_specter.glb', targetHeight: 2.34, isEnemy: false, isHero: true },
  drone_bit: { path: 'models/drone_bit.glb', targetSpan: 0.78, isEnemy: false },
  enemy_crawler: {
    path: 'models/enemy_crawler.glb',
    targetSpan: 1.56,
    isEnemy: true,
    hostileColorHex: 0xff1744,
  },
  enemy_hulk: {
    path: 'models/enemy_hulk.glb',
    targetHeight: 2.22,
    isEnemy: true,
    hostileColorHex: 0xff1744,
  },
  enemy_sniper: {
    path: 'models/enemy_sniper.glb',
    targetSpan: 2.12,
    isEnemy: true,
    hostileColorHex: 0xff2a6d,
  },
  enemy_cube: {
    path: 'models/enemy_cube.glb',
    targetHeight: 1.42,
    isEnemy: true,
    hostileColorHex: 0xff1744,
    secondaryHostileHex: 0xff2a6d,
  },
  enemy_interceptor: {
    path: 'models/enemy_interceptor.glb',
    targetSpan: 1.9,
    isEnemy: true,
    hostileColorHex: 0xff1744,
  },
  enemy_weaver: {
    path: 'models/enemy_weaver.glb',
    targetHeight: 2.45,
    isEnemy: true,
    hostileColorHex: 0xff1744,
    secondaryHostileHex: 0xff2a6d,
  },
  enemy_mortar: {
    path: 'models/enemy_mortar.glb',
    targetSpan: 1.98,
    isEnemy: true,
    hostileColorHex: 0xff1744,
  },
  enemy_pulsar: {
    path: 'models/enemy_pulsar.glb',
    targetHeight: 1.85,
    isEnemy: true,
    hostileColorHex: 0xff1e56,
    secondaryHostileHex: 0xff2a6d,
  },
  enemy_phantom: {
    path: 'models/enemy_phantom.glb',
    targetHeight: 2.08,
    isEnemy: true,
    hostileColorHex: 0xff1744,
  },
  boss_omega: {
    path: 'models/boss_omega.glb',
    targetSpan: 5.45,
    isEnemy: true,
    hostileColorHex: 0xff1744,
  },
  prop_crate: { path: 'models/prop_crate.glb', targetHeight: 1.24, isEnemy: false },
  prop_holo_cache: { path: 'models/prop_holo_cache.glb', targetHeight: 1.52, isEnemy: false },
  prop_pylon: { path: 'models/prop_pylon.glb', targetHeight: 6.0, isEnemy: false },
};

const HOSTILE_MAT_KEYWORDS = [
  'neon',
  'crimson',
  'magma',
  'afterburn',
  'magenta',
  'emerald',
  'cyan',
  'core',
  'laser',
];

function calibrateMaterial(
  srcMat: THREE.Material,
  spec: ModelSpec,
  key: ModelKey
): THREE.MeshStandardMaterial {
  const std =
    srcMat instanceof THREE.MeshStandardMaterial
      ? srcMat.clone()
      : new THREE.MeshStandardMaterial({ color: 0x1a2030, metalness: 0.85, roughness: 0.26 });

  const matName = (std.name || '').toLowerCase();
  const emLum = std.emissive.r + std.emissive.g + std.emissive.b;
  const isEmissiveMat =
    emLum > 0.08 || (spec.isEnemy && HOSTILE_MAT_KEYWORDS.some((kw) => matName.includes(kw)));

  if (spec.isEnemy) {
    if (isEmissiveMat) {
      const useSecondary =
        spec.secondaryHostileHex !== undefined &&
        (matName.includes('tesseract_neon') || matName.includes('magenta'));
      const hex = useSecondary ? 0xff0058 : 0xff0a36;
      std.color.setHex(0x160308);
      std.emissive.setHex(hex);
      std.emissiveIntensity = 1.85;
      std.roughness = 0.24;
      std.metalness = 0.22;
    } else {
      // Sleek dark charcoal-titanium metallic framing (hulk_armor, hulk_iron, enemy_steel)
      if (matName.includes('hulk_armor') || matName.includes('steel') || matName.includes('titanium')) {
        std.color.setHex(0x1a202d);
        std.metalness = 0.88;
        std.roughness = 0.24;
      } else if (matName.includes('hulk_iron') || matName.includes('obsidian') || matName.includes('dark')) {
        std.color.setHex(0x0d1018);
        std.metalness = 0.86;
        std.roughness = 0.3;
      } else if (matName.includes('gold')) {
        std.color.setHex(0x965516);
        std.metalness = 0.9;
        std.roughness = 0.22;
      } else {
        const maxCh = Math.max(std.color.r, std.color.g, std.color.b);
        if (maxCh > 0.4) {
          std.color.multiplyScalar(0.4 / maxCh);
        }
      }
      std.emissiveIntensity = 0;
    }
  } else if (spec.isHero) {
    if (emLum > 0.08) {
      // Crisp saturated glowing trims & visors without diffuse white wash-out or HDR bloom blowout
      std.color.multiplyScalar(0.16);
      std.emissiveIntensity = 1.25;
      std.roughness = 0.28;
      std.metalness = 0.2;
      std.envMapIntensity = 0.35;
    } else {
      // Keep bright pearl-titanium / silver-platinum / gunmetal two-tone albedo intact without flat-facet mirror spikes!
      std.metalness = 0.56;
      std.roughness = 0.38;
      std.envMapIntensity = 1.35;
      std.emissive.setHex(0x0c1d30);
      std.emissiveIntensity = 0.18;
    }
  } else {
    if (emLum > 0.08) {
      std.emissiveIntensity = key === 'drone_bit' ? 1.3 : 2.1;
      std.color.multiplyScalar(0.28);
    } else {
      const maxCh = Math.max(std.color.r, std.color.g, std.color.b);
      if (maxCh > 0.56) {
        std.color.multiplyScalar(0.56 / maxCh);
      }
      std.envMapIntensity = 1.35;
    }
  }

  return std;
}

function buildProceduralFallback(key: ModelKey, spec: ModelSpec): THREE.Group {
  const g = new THREE.Group();
  g.name = key;
  const armorMat = new THREE.MeshStandardMaterial({
    color: spec.isEnemy ? 0x16121e : 0x182232,
    metalness: 0.85,
    roughness: 0.28,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x090d14,
    emissive: spec.isEnemy ? (spec.hostileColorHex ?? 0xff1744) : 0x00f0ff,
    emissiveIntensity: 2.2,
  });
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), armorMat);
  body.name = 'chassis';
  body.position.y = 0.65;
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), glowMat);
  core.name = 'central_core';
  core.position.y = 0.72;
  g.add(body, core);
  return g;
}

export class ModelRegistry {
  private readonly loader = new GLTFLoader();
  private readonly assets = new Map<ModelKey, LoadedModelAsset>();

  async loadAll(baseUrl = './'): Promise<void> {
    const keys = Object.keys(MODEL_SPECS) as ModelKey[];
    await Promise.all(keys.map((k) => this.loadSingle(k, baseUrl)));
  }

  private async loadSingle(key: ModelKey, baseUrl: string): Promise<void> {
    const spec = MODEL_SPECS[key];
    const url = `${baseUrl.replace(/\/?$/, '/')}${spec.path}`;
    let root: THREE.Group;

    try {
      const gltf = await this.loader.loadAsync(url);
      root = gltf.scene;
    } catch {
      root = buildProceduralFallback(key, spec);
    }

    root.updateMatrixWorld(true);

    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (!obj.geometry.attributes.normal) {
          obj.geometry.computeVertexNormals();
        }
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => calibrateMaterial(m, spec, key));
        } else {
          obj.material = calibrateMaterial(obj.material, spec, key);
        }
      }
    });

    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    box.getSize(size);

    let normalizedScale = 1.0;
    if (spec.targetHeight && size.y > 1e-4) {
      normalizedScale = spec.targetHeight / size.y;
    } else if (spec.targetSpan) {
      const horizSpan = Math.max(size.x, size.z, 1e-4);
      normalizedScale = spec.targetSpan / horizSpan;
    }

    const groundOffsetY = -box.min.y * normalizedScale;

    const parts: SubMeshPart[] = [];
    const staticBuckets = new Map<
      string,
      { material: THREE.MeshStandardMaterial; geos: THREE.BufferGeometry[] }
    >();
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const scaleMat = new THREE.Matrix4().makeScale(
      normalizedScale,
      normalizedScale,
      normalizedScale
    );
    const offsetMat = new THREE.Matrix4().makeTranslation(0, groundOffsetY, 0);

    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
        let namedAncestor = obj.name || key;
        let cur: THREE.Object3D | null = obj;
        while (cur && cur !== root) {
          if (cur.name && !cur.name.startsWith('Mesh')) {
            namedAncestor = cur.name;
          }
          cur = cur.parent;
        }

        const rel = new THREE.Matrix4()
          .multiplyMatrices(rootInv, obj.matrixWorld)
          .premultiply(scaleMat)
          .premultiply(offsetMat);

        const mat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as THREE.MeshStandardMaterial;

        if (ANIMATED_INSTANCED_NODES.has(namedAncestor)) {
          parts.push({
            nodeName: namedAncestor,
            geometry: obj.geometry,
            material: mat.clone(),
            localMatrix: rel,
            isIdentityLocal: false,
          });
        } else {
          // Bake static localMatrix and group by calibrated material signature to minimize InstancedMesh draw calls!
          const sig = `${mat.color.getHexString()}_${mat.emissive.getHexString()}_${mat.emissiveIntensity.toFixed(2)}_${mat.metalness.toFixed(2)}_${mat.roughness.toFixed(2)}`;
          const nonIdx = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
          // Keep strictly position + normal so mergeGeometries always succeeds across primitives
          for (const attrName of Object.keys(nonIdx.attributes)) {
            if (attrName !== 'position' && attrName !== 'normal') {
              nonIdx.deleteAttribute(attrName);
            }
          }
          if (!nonIdx.attributes.normal) {
            nonIdx.computeVertexNormals();
          }
          nonIdx.applyMatrix4(rel);

          let bucket = staticBuckets.get(sig);
          if (!bucket) {
            bucket = { material: mat.clone(), geos: [] };
            staticBuckets.set(sig, bucket);
          }
          bucket.geos.push(nonIdx);
        }
      }
    });

    for (const bucket of staticBuckets.values()) {
      const merged =
        bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
      if (merged) {
        if (bucket.geos.length > 1) {
          for (const g of bucket.geos) g.dispose();
        }
        parts.push({
          nodeName: 'chassis',
          geometry: merged,
          material: bucket.material,
          localMatrix: new THREE.Matrix4(),
          isIdentityLocal: true,
        });
      }
    }

    this.assets.set(key, {
      key,
      template: root,
      parts,
      normalizedScale,
      groundOffsetY,
      size: size.multiplyScalar(normalizedScale),
    });
  }

  get(key: ModelKey): LoadedModelAsset {
    const found = this.assets.get(key);
    if (!found) {
      throw new Error(`ModelAsset '${key}' not loaded before access.`);
    }
    return found;
  }

  instantiateSceneClone(key: ModelKey): THREE.Group {
    const asset = this.get(key);
    const wrapper = new THREE.Group();
    wrapper.name = `${key}_wrapper`;
    const clone = asset.template.clone(true);
    clone.scale.setScalar(asset.normalizedScale);
    clone.position.y = asset.groundOffsetY;
    wrapper.add(clone);
    return wrapper;
  }

  dispose(): void {
    for (const asset of this.assets.values()) {
      for (const p of asset.parts) {
        p.geometry.dispose();
        p.material.dispose();
      }
    }
    this.assets.clear();
  }
}
