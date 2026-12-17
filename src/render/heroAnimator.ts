import * as THREE from 'three';
import { HEROES } from '../data/heroes';
import { HeroId } from '../data/types';
import { GameSim } from '../sim/gameSim';
import { ModelKey, ModelRegistry } from './modelLoader';

const HERO_TO_MODEL: Record<HeroId, ModelKey> = {
  hero_zero: 'striker_zero',
  hero_prism: 'striker_prism',
  hero_specter: 'striker_specter',
};

interface NamedNodes {
  chassis?: THREE.Object3D;
  visor_head?: THREE.Object3D;
  blade_wing_l?: THREE.Object3D;
  blade_wing_r?: THREE.Object3D;
  thruster_pack?: THREE.Object3D;
  core_spire?: THREE.Object3D;
  halo_ring?: THREE.Object3D;
  prism_fin_l?: THREE.Object3D;
  prism_fin_r?: THREE.Object3D;
  sensor_head?: THREE.Object3D;
  missile_pod_l?: THREE.Object3D;
  missile_pod_r?: THREE.Object3D;
  tail_stabilizer?: THREE.Object3D;
}

interface BaseTransform {
  pos: THREE.Vector3;
  rot: THREE.Euler;
  scale: THREE.Vector3;
}

interface GhostSlot {
  active: boolean;
  elapsed: number;
  duration: number;
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
}

const MAX_GHOSTS = 10;

function shortestAngleDelta(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class HeroAnimator {
  readonly root = new THREE.Group();
  private readonly ghostRoot = new THREE.Group();
  private readonly locatorRing: THREE.Mesh;
  private readonly locatorMat: THREE.ShaderMaterial;
  private readonly spotlightBeam: THREE.Mesh;
  private readonly spotlightMat: THREE.ShaderMaterial;

  private activeHeroId: HeroId | null = null;
  private modelWrapper: THREE.Group | null = null;
  private nodes: NamedNodes = {};
  private readonly baseTransforms = new Map<THREE.Object3D, BaseTransform>();
  private readonly ghosts: GhostSlot[] = [];

  private visualYaw = 0;
  private currentPitch = 0;
  private currentBank = 0;
  private runCycle = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly models: ModelRegistry
  ) {
    this.root.name = 'hero_root';
    this.ghostRoot.name = 'hero_ghost_pool';
    this.scene.add(this.root);
    this.scene.add(this.ghostRoot);

    // 1. High-Contrast Directional Cyan-Gold Foot Reticle Ring (sharp heading spearhead + 500-mob readability!)
    const ringGeo = new THREE.PlaneGeometry(3.25, 3.25);
    ringGeo.rotateX(-Math.PI / 2);
    this.locatorMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uPrimaryColor: { value: new THREE.Color(0x00f0ff) },
        uGoldColor: { value: new THREE.Color(0xffc845) },
        uUltRatio: { value: 0 },
        uDashReady: { value: 1 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform vec3 uPrimaryColor;
        uniform vec3 uGoldColor;
        uniform float uUltRatio;
        uniform float uDashReady;
        uniform float uTime;

        void main() {
          float r = length(vUv);
          if (r > 0.98) discard;
          float ang = atan(vUv.x, vUv.y); // -PI..PI, 0 at +Z forward
          float normAng = (ang + 3.14159265) / 6.2831853;

          // Soft cyan-gold center ground pool + crisp inner hitbox ring
          float centerGlow = (1.0 - smoothstep(0.0, 0.50, r)) * 0.14;
          float innerRing = 1.0 - smoothstep(0.0, 0.042, abs(r - 0.50));

          // Prominent directional forward spearhead arrow (+Z forward)
          float spearAng = smoothstep(0.90, 0.996, cos(ang));
          float spearRad = smoothstep(0.50, 0.62, r) * (1.0 - smoothstep(0.84, 0.96, r));
          float fwdSpear = spearAng * spearRad;

          // Outer 4 gold tactical brackets + segmented Ult charge arc
          float outerMask = 1.0 - smoothstep(0.0, 0.04, abs(r - 0.74));
          float cardinalGold = outerMask * smoothstep(0.76, 0.95, abs(cos(ang * 2.0)));
          float segs = step(0.18, fract(normAng * 12.0 + uTime * 0.15));
          float ultArc = step(normAng, uUltRatio) * outerMask * segs;

          vec3 col =
            uPrimaryColor * (centerGlow + innerRing * (1.2 + 0.35 * uDashReady)) +
            uGoldColor * (fwdSpear * 2.1 + cardinalGold * 1.45 + ultArc * 1.7);
          float alpha = clamp(centerGlow + innerRing * 0.88 + fwdSpear + cardinalGold * 0.85 + ultArc * 0.9, 0.0, 0.94);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.locatorRing = new THREE.Mesh(ringGeo, this.locatorMat);
    this.locatorRing.position.y = 0.04;
    this.locatorRing.renderOrder = 22;
    this.root.add(this.locatorRing);

    // 2. Soft Vertical Cyan-Gold Spotlight Beacon (keeps Striker position 100% readable in 520-mob swarm)
    const spotGeo = new THREE.CylinderGeometry(0.68, 1.18, 3.6, 24, 1, true);
    spotGeo.translate(0, 1.8, 0);
    this.spotlightMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uCyan: { value: new THREE.Color(0x00e8ff) },
        uGold: { value: new THREE.Color(0xffc845) },
      },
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
        uniform vec3 uCyan;
        uniform vec3 uGold;

        void main() {
          // Soft cosine edge falloff so cylinder edges never appear hard
          float edgeSoft = pow(max(0.0001, abs(vViewNorm.z)), 1.75);
          float vFade = pow(max(0.0001, 1.0 - vUv.y), 2.1) * smoothstep(0.0, 0.08, vUv.y);
          vec3 col = mix(uGold, uCyan, smoothstep(0.0, 0.45, vUv.y)) * 1.15;
          float alpha = edgeSoft * vFade * 0.22;
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.spotlightBeam = new THREE.Mesh(spotGeo, this.spotlightMat);
    this.spotlightBeam.renderOrder = 16;
    this.root.add(this.spotlightBeam);
  }

  ensureHeroModel(heroId: HeroId): void {
    if (this.activeHeroId === heroId && this.modelWrapper) return;

    if (this.modelWrapper) {
      this.root.remove(this.modelWrapper);
      this.modelWrapper = null;
    }
    this.clearGhosts();
    this.nodes = {};
    this.baseTransforms.clear();
    this.activeHeroId = heroId;

    const modelKey = HERO_TO_MODEL[heroId];
    this.modelWrapper = this.models.instantiateSceneClone(modelKey);
    this.root.add(this.modelWrapper);

    this.modelWrapper.traverse((obj) => {
      if (obj.name in this.getKnownNodeSet()) {
        (this.nodes as Record<string, THREE.Object3D>)[obj.name] = obj;
        this.baseTransforms.set(obj, {
          pos: obj.position.clone(),
          rot: obj.rotation.clone(),
          scale: obj.scale.clone(),
        });
      }
    });

    const heroDef = HEROES[heroId];
    (this.locatorMat.uniforms.uPrimaryColor.value as THREE.Color).setHex(heroDef.primaryColor);
    (this.locatorMat.uniforms.uGoldColor.value as THREE.Color).setHex(heroDef.accentColor);
    (this.spotlightMat.uniforms.uCyan.value as THREE.Color).setHex(heroDef.primaryColor);
    (this.spotlightMat.uniforms.uGold.value as THREE.Color).setHex(heroDef.accentColor);

    this.rebuildGhostPool(modelKey, heroDef.primaryColor);
  }

  private getKnownNodeSet(): Record<keyof NamedNodes, true> {
    return {
      chassis: true,
      visor_head: true,
      blade_wing_l: true,
      blade_wing_r: true,
      thruster_pack: true,
      core_spire: true,
      halo_ring: true,
      prism_fin_l: true,
      prism_fin_r: true,
      sensor_head: true,
      missile_pod_l: true,
      missile_pod_r: true,
      tail_stabilizer: true,
    };
  }

  private rebuildGhostPool(modelKey: ModelKey, colorHex: number): void {
    for (const g of this.ghosts) {
      this.ghostRoot.remove(g.group);
      g.material.dispose();
    }
    this.ghosts.length = 0;

    for (let i = 0; i < MAX_GHOSTS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex).multiplyScalar(1.65),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const clone = this.models.instantiateSceneClone(modelKey);
      clone.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.material = mat;
        }
      });
      clone.visible = false;
      this.ghostRoot.add(clone);
      this.ghosts.push({
        active: false,
        elapsed: 0,
        duration: 0.34,
        group: clone,
        material: mat,
      });
    }
  }

  spawnAfterimage(x: number, z: number, yaw: number, colorHex: number): void {
    let target: GhostSlot | null = null;
    for (let i = 0; i < this.ghosts.length; i++) {
      if (!this.ghosts[i].active) {
        target = this.ghosts[i];
        break;
      }
    }
    if (!target && this.ghosts.length > 0) {
      target = this.ghosts[0];
    }
    if (!target) return;

    target.active = true;
    target.elapsed = 0;
    target.duration = 0.34;
    target.material.color.setHex(colorHex).multiplyScalar(1.7);
    target.material.opacity = 0.45;
    target.group.position.set(x, 0, z);
    target.group.rotation.set(this.currentPitch, yaw, this.currentBank);
    target.group.visible = true;
  }

  clearGhosts(): void {
    for (const g of this.ghosts) {
      g.active = false;
      g.group.visible = false;
      g.material.opacity = 0;
    }
  }

  reset(sim: GameSim): void {
    this.clearGhosts();
    this.ensureHeroModel(sim.heroId);
    this.visualYaw = sim.player.yaw;
    this.currentPitch = 0;
    this.currentBank = 0;
    this.runCycle = 0;
    this.root.position.set(sim.player.x, 0, sim.player.z);
  }

  updateShowcase(heroId: HeroId, sim: GameSim, dt: number, elapsed: number): void {
    this.ensureHeroModel(heroId);
    this.root.position.set(0, 0, 0);
    this.visualYaw = elapsed * 0.55 - 0.35;
    this.currentPitch = 0.03;
    this.currentBank = 0;

    if (this.modelWrapper) {
      this.modelWrapper.position.y = Math.sin(elapsed * 2.6) * 0.05;
      this.modelWrapper.rotation.set(this.currentPitch, this.visualYaw, 0);
    }

    this.locatorRing.rotation.set(0, this.visualYaw, 0);
    this.locatorMat.uniforms.uUltRatio.value = 1.0;
    this.locatorMat.uniforms.uDashReady.value = 1.0;
    this.locatorMat.uniforms.uTime.value = elapsed;

    this.animateNamedNodes(sim, dt, elapsed, 2.5, false, 0.05);
    this.updateGhosts(dt);
  }

  update(sim: GameSim, dt: number, elapsed: number): void {
    this.ensureHeroModel(sim.heroId);
    const p = sim.player;

    this.root.position.set(p.x, 0, p.z);

    const yawDelta = shortestAngleDelta(this.visualYaw, p.yaw);
    const turnRate = yawDelta / Math.max(dt, 1 / 120);
    this.visualYaw += yawDelta * Math.min(1, dt * 18.0);

    const sinY = Math.sin(this.visualYaw);
    const cosY = Math.cos(this.visualYaw);
    const forwardVel = p.vx * sinY + p.vz * cosY;
    const rightVel = p.vx * cosY - p.vz * sinY;
    const speed = Math.hypot(p.vx, p.vz);
    const isDashing = p.dashTimer > 0;

    if (speed > 0.25) {
      this.runCycle += dt * (4.5 + speed * 1.15);
    }

    const targetPitch = THREE.MathUtils.clamp(
      forwardVel * (isDashing ? 0.018 : 0.024),
      -0.32,
      0.34
    );
    const targetBank = THREE.MathUtils.clamp(
      -rightVel * 0.032 - turnRate * 0.018,
      -0.3,
      0.3
    );

    const leanBlend = Math.min(1, dt * 15.0);
    this.currentPitch += (targetPitch - this.currentPitch) * leanBlend;
    this.currentBank += (targetBank - this.currentBank) * leanBlend;

    if (this.modelWrapper) {
      const hoverBob =
        sim.heroId === 'hero_prism'
          ? Math.sin(elapsed * 3.4) * 0.07
          : speed > 0.3
            ? Math.abs(Math.sin(this.runCycle)) * 0.05
            : Math.sin(elapsed * 2.4) * 0.025;

      this.modelWrapper.position.y = hoverBob;
      this.modelWrapper.rotation.set(this.currentPitch, this.visualYaw, this.currentBank);
    }

    this.locatorRing.rotation.set(0, this.visualYaw, 0);
    this.locatorMat.uniforms.uUltRatio.value = THREE.MathUtils.clamp(p.ultCharge / 100, 0, 1);
    this.locatorMat.uniforms.uDashReady.value = p.dashCooldownTimer <= 0.02 ? 1.0 : 0.25;
    this.locatorMat.uniforms.uTime.value = elapsed;

    this.animateNamedNodes(sim, dt, elapsed, speed, isDashing, yawDelta);
    this.updateGhosts(dt);
  }

  private animateNamedNodes(
    sim: GameSim,
    _dt: number,
    elapsed: number,
    speed: number,
    isDashing: boolean,
    yawDelta: number
  ): void {
    const n = this.nodes;

    if (n.blade_wing_l && n.blade_wing_r) {
      const bL = this.baseTransforms.get(n.blade_wing_l)!;
      const bR = this.baseTransforms.get(n.blade_wing_r)!;
      const flare = isDashing ? 0.58 : 0.08 + Math.sin(elapsed * 4.0) * 0.05 + speed * 0.015;
      n.blade_wing_l.rotation.set(bL.rot.x - flare * 0.35, bL.rot.y - flare, bL.rot.z - flare * 0.4);
      n.blade_wing_r.rotation.set(bR.rot.x - flare * 0.35, bR.rot.y + flare, bR.rot.z + flare * 0.4);
    }
    if (n.visor_head) {
      const bH = this.baseTransforms.get(n.visor_head)!;
      n.visor_head.rotation.y = bH.rot.y + THREE.MathUtils.clamp(yawDelta * 0.35, -0.28, 0.28);
    }
    if (n.thruster_pack) {
      const bT = this.baseTransforms.get(n.thruster_pack)!;
      const thrustScale = isDashing ? 1.28 : 1.0 + Math.min(0.16, speed * 0.015);
      n.thruster_pack.scale.set(bT.scale.x, bT.scale.y, bT.scale.z * thrustScale);
    }

    if (n.halo_ring) {
      const bHalo = this.baseTransforms.get(n.halo_ring)!;
      const spinRate = isDashing ? 6.5 : 2.4;
      n.halo_ring.rotation.set(
        bHalo.rot.x + Math.sin(elapsed * 2.1) * 0.14,
        elapsed * spinRate,
        bHalo.rot.z + Math.cos(elapsed * 1.7) * 0.14
      );
    }
    if (n.core_spire) {
      const bSpire = this.baseTransforms.get(n.core_spire)!;
      n.core_spire.rotation.y = -elapsed * 1.9;
      n.core_spire.position.y = bSpire.pos.y + Math.sin(elapsed * 4.2) * 0.05;
    }
    if (n.prism_fin_l && n.prism_fin_r) {
      const bFL = this.baseTransforms.get(n.prism_fin_l)!;
      const bFR = this.baseTransforms.get(n.prism_fin_r)!;
      const spread = isDashing ? 0.24 : Math.sin(elapsed * 3.0) * 0.06;
      n.prism_fin_l.position.x = bFL.pos.x - spread;
      n.prism_fin_r.position.x = bFR.pos.x + spread;
      n.prism_fin_l.position.y = bFL.pos.y + Math.cos(elapsed * 3.2) * 0.05;
      n.prism_fin_r.position.y = bFR.pos.y + Math.cos(elapsed * 3.2 + 0.6) * 0.05;
    }

    if (n.missile_pod_l && n.missile_pod_r) {
      const bPL = this.baseTransforms.get(n.missile_pod_l)!;
      const bPR = this.baseTransforms.get(n.missile_pod_r)!;
      const recoil = sim.player.podRecoilTimer > 0 ? Math.sin(elapsed * 55) * 0.06 : 0;
      const kickBack = sim.player.podRecoilTimer > 0 ? -0.09 : 0;
      n.missile_pod_l.position.set(bPL.pos.x, bPL.pos.y + recoil, bPL.pos.z + kickBack);
      n.missile_pod_r.position.set(bPR.pos.x, bPR.pos.y - recoil, bPR.pos.z + kickBack);
      n.missile_pod_l.rotation.x = bPL.rot.x - (sim.player.podRecoilTimer > 0 ? 0.16 : 0);
      n.missile_pod_r.rotation.x = bPR.rot.x - (sim.player.podRecoilTimer > 0 ? 0.16 : 0);
    }
    if (n.sensor_head) {
      const bS = this.baseTransforms.get(n.sensor_head)!;
      n.sensor_head.rotation.y =
        bS.rot.y + Math.sin(elapsed * 2.5) * 0.08 + THREE.MathUtils.clamp(yawDelta * 0.3, -0.25, 0.25);
    }
    if (n.tail_stabilizer) {
      const bTail = this.baseTransforms.get(n.tail_stabilizer)!;
      n.tail_stabilizer.rotation.z = bTail.rot.z - this.currentBank * 0.6;
    }
  }

  private updateGhosts(dt: number): void {
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.active) continue;
      g.elapsed += dt;
      const t = g.elapsed / g.duration;
      if (t >= 1) {
        g.active = false;
        g.group.visible = false;
        g.material.opacity = 0;
      } else {
        g.material.opacity = 0.45 * (1 - t);
      }
    }
  }

  dispose(): void {
    this.clearGhosts();
    for (const g of this.ghosts) {
      g.material.dispose();
    }
    this.locatorRing.geometry.dispose();
    this.locatorMat.dispose();
    this.spotlightBeam.geometry.dispose();
    this.spotlightMat.dispose();
  }
}
