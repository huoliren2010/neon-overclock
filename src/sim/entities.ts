import { EnemyArchetypeId, PickupKind, WeaponId } from '../data/types';
import { Poolable } from './pool';

export const MISSILE_TRAIL_CAPACITY = 14;

export interface EnemyEntity extends Poolable {
  uid: number;
  archetype: EnemyArchetypeId;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  scale: number;
  contactDamage: number;
  xpValue: number;
  knockbackResist: number;
  isElite: boolean;
  isMidBoss: boolean;
  isBoss: boolean;
  isMiniCube: boolean;
  bossPhase: 1 | 2;
  introTimer: number;
  phaseTransitionTimer: number;
  attackTimer: number;
  secondaryTimer: number;
  telegraphTimer: number;
  telegraphX: number;
  telegraphZ: number;
  chargeActiveTimer: number;
  chargeDirX: number;
  chargeDirZ: number;
  hitFlashTimer: number;
  vulnTimer: number;
  contactCooldown: number;
  spinPhase: number;
}

export type PlayerProjKind =
  | 'bit_bolt'
  | 'zenith_missile'
  | 'cluster_sub'
  | 'swarm_micro'
  | 'afterimage_blade';

export interface PlayerProjectile extends Poolable {
  kind: PlayerProjKind;
  sourceId: string;
  x: number;
  y: number;
  z: number;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  peakY: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  areaRadius: number;
  radius: number;
  pierceLeft: number;
  bouncesLeft: number;
  elapsed: number;
  duration: number;
  homingEnemyUid: number;
  spawnsSingularity: boolean;
  spawnsCluster: boolean;
  color: number;
  trailX: Float32Array;
  trailY: Float32Array;
  trailZ: Float32Array;
  trailCount: number;
  lastHitEnemyUid: number;
}

export type EnemyBulletVisualKind = 'lance' | 'saw_disc' | 'void_orb';

export interface EnemyBullet extends Poolable {
  uid: number;
  sourceArchetype: EnemyArchetypeId;
  sourceName: string;
  visualKind: EnemyBulletVisualKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  damage: number;
  elapsed: number;
  maxLife: number;
  grazedByDash: boolean;
}

export type HazardKind =
  | 'fusion_scorch'
  | 'void_afterimage'
  | 'mini_singularity'
  | 'specter_singularity'
  | 'prism_orbital'
  | 'boss_shockwave'
  | 'weaver_laser'
  | 'mortar_strike'
  | 'magma_pool'
  | 'pulsar_charge'
  | 'phantom_sigil';

export interface HazardZone extends Poolable {
  kind: HazardKind;
  isEnemyHazard: boolean;
  sourceId: string;
  sourceName: string;
  x: number;
  z: number;
  x2: number;
  z2: number;
  radius: number;
  maxRadius: number;
  width: number;
  expandSpeed: number;
  pullStrength: number;
  damage: number;
  elapsed: number;
  duration: number;
  tickTimer: number;
  telegraphTimer: number;
  angle: number;
  hitPlayer: boolean;
  grazedByDash: boolean;
}

export interface PickupEntity extends Poolable {
  kind: PickupKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  value: number;
  magnetized: boolean;
  isBossChest: boolean;
  bobPhase: number;
}

export interface CrateEntity extends Poolable {
  uid: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  radius: number;
  hitFlashTimer: number;
}

export interface DroneBitRuntime {
  index: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  orbitAngle: number;
  targetEnemyUid: number;
  mode: 'orbit' | 'valkyrie' | 'tesla';
}

export interface EncirclementState {
  active: boolean;
  waveIndex: number;
  centerX: number;
  centerZ: number;
  radius: number;
  minRadius: number;
  shrinkSpeed: number;
  gapAngle: number;
  gapHalfArc: number;
}

export interface WeaponSlot {
  id: WeaponId;
  baseId: 'w_glaive' | 'w_rail' | 'w_bits' | 'w_missile';
  level: number;
  evolved: boolean;
  cooldownTimer: number;
  orbitAngle: number;
  empTimer: number;
}

export type VfxEvent =
  | {
      kind: 'floor_pulse';
      x: number;
      z: number;
      strength: number;
      radius: number;
      colorHex: number;
    }
  | {
      kind: 'glaive_slash';
      x: number;
      z: number;
      angle: number;
      radius: number;
      arcAngle: number;
      colorHex: number;
      isCross?: boolean;
    }
  | {
      kind: 'rail_beam';
      points: Array<{ x: number; y: number; z: number }>;
      width: number;
      colorHex: number;
      isHelix?: boolean;
    }
  | {
      kind: 'lightning_chain';
      points: Array<{ x: number; y: number; z: number }>;
      colorHex: number;
    }
  | {
      kind: 'explosion';
      x: number;
      y: number;
      z: number;
      radius: number;
      colorHex: number;
    }
  | {
      kind: 'afterimage';
      x: number;
      z: number;
      yaw: number;
      colorHex: number;
    }
  | {
      kind: 'perfect_dodge';
      x: number;
      z: number;
    }
  | {
      kind: 'ult_zero_slashes';
      x: number;
      z: number;
      slashCount: number;
    }
  | {
      kind: 'emp_ring';
      x: number;
      z: number;
      radius: number;
      colorHex: number;
    }
  | {
      kind: 'hit_spark';
      x: number;
      y: number;
      z: number;
      colorHex: number;
      isCrit: boolean;
    };
