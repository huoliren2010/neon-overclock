import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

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
  | 'boss_omega'
  | 'prop_crate'
  | 'prop_holo_cache'
  | 'prop_pylon';

export interface SubMeshPart {
  nodeName: string;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  localMatrix: THREE.Matrix4;
}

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
  hostileColorHex?: number;
  secondaryHostileHex?: number;
}

const MODEL_SPECS: Record<ModelKey, ModelSpec> = {
  striker_zero: { path: 'models/striker_zero.glb', targetHeight: 2.02, isEnemy: false },
  striker_prism: { path: 'models/striker_prism.glb', targetHeight: 2.06, isEnemy: false },
  striker_specter: { path: 'models/striker_specter.glb', targetHeight: 1.98, isEnemy: false },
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
  spec: ModelSpec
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
  } else {
    if (emLum > 0.08) {
      std.emissiveIntensity = 2.3;
      std.color.multiplyScalar(0.25);
    } else {
      const maxCh = Math.max(std.color.r, std.color.g, std.color.b);
      if (maxCh > 0.52) {
        std.color.multiplyScalar(0.52 / maxCh);
      }
      std.envMapIntensity = 1.25;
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
          obj.material = obj.material.map((m) => calibrateMaterial(m, spec));
        } else {
          obj.material = calibrateMaterial(obj.material, spec);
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
        const instMat = mat.clone();
        parts.push({
          nodeName: namedAncestor,
          geometry: obj.geometry,
          material: instMat,
          localMatrix: rel,
        });
      }
    });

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
