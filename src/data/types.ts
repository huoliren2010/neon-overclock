export type HeroId = 'hero_zero' | 'hero_prism' | 'hero_specter';

export type BaseWeaponId = 'w_glaive' | 'w_rail' | 'w_bits' | 'w_missile';

export type EvolvedWeaponId =
  | 'evo_glaive_halo'
  | 'evo_glaive_void'
  | 'evo_rail_web'
  | 'evo_rail_lance'
  | 'evo_bits_valkyrie'
  | 'evo_bits_tesla'
  | 'evo_missile_apoc'
  | 'evo_missile_cluster';

export type WeaponId = BaseWeaponId | EvolvedWeaponId;

export type PassiveId = 'p_clock' | 'p_cap' | 'p_split' | 'p_phase' | 'p_nano';

export type SynergyId =
  | 'syn_afterimage'
  | 'syn_vortex'
  | 'syn_reflow'
  | 'syn_zero_iaido'
  | 'syn_prism_diffraction'
  | 'syn_specter_hive';

export type EnemyArchetypeId =
  | 'e_crawler'
  | 'e_hulk'
  | 'e_sniper'
  | 'e_cube'
  | 'e_interceptor'
  | 'e_weaver'
  | 'e_mortar'
  | 'e_pulsar'
  | 'e_phantom'
  | 'e_vanguard'
  | 'boss_omega';

export type DifficultyId = 'normal' | 'overdrive';

export type PickupKind =
  | 'xp'
  | 'heal'
  | 'magnet'
  | 'emp'
  | 'credit'
  | 'overclock_core'
  | 'holo_cache';

export interface HeroDef {
  id: HeroId;
  name: string;
  codeName: string;
  modelPath: string;
  starterWeapon: BaseWeaponId;
  baseHp: number;
  moveSpeed: number;
  dashCooldown: number;
  dashDuration: number;
  dashSpeed: number;
  pickupRadius: number;
  critChance: number;
  critMultiplier: number;
  primaryColor: number;
  accentColor: number;
  traitName: string;
  traitDesc: string;
  ultName: string;
  ultDesc: string;
  exclusiveSynergyId: SynergyId;
}

export interface WeaponLevelStats {
  damage: number;
  cooldown: number;
  count: number;
  range: number;
  areaRadius: number;
  pierce: number;
  bounces: number;
  projectileSpeed: number;
  duration: number;
}

export interface BaseWeaponDef {
  id: BaseWeaponId;
  name: string;
  codeName: string;
  desc: string;
  maxLevel: number;
  color: number;
  evolutions: [EvolvedWeaponId, EvolvedWeaponId];
  levels: WeaponLevelStats[];
}

export interface EvolvedWeaponDef {
  id: EvolvedWeaponId;
  baseWeaponId: BaseWeaponId;
  siblingId: EvolvedWeaponId;
  siblingName: string;
  name: string;
  codeName: string;
  desc: string;
  lockNotice: string;
  color: number;
  stats: WeaponLevelStats;
}

export interface PassiveDef {
  id: PassiveId;
  name: string;
  codeName: string;
  maxLevel: number;
  perLevelValue: number;
  secondaryPerLevelValue?: number;
  desc: string;
}

export interface SynergyDef {
  id: SynergyId;
  name: string;
  desc: string;
  exclusiveHeroId?: HeroId;
  requiredWeapon?: BaseWeaponId;
  requiredWeaponMinLv?: number;
  requiredPassives?: Array<{ id: PassiveId; minLv: number }>;
}

export interface UpgradeCard {
  uid: string;
  kind: 'weapon_new' | 'weapon_up' | 'weapon_evo' | 'passive' | 'fallback_heal' | 'fallback_credit' | 'fallback_power';
  targetId: string;
  title: string;
  subtitle: string;
  desc: string;
  nextLevel?: number;
  baseWeaponId?: BaseWeaponId;
  lockedSiblingId?: EvolvedWeaponId;
  lockedSiblingName?: string;
  lockWarning?: string;
}

export interface PendingChestReward {
  chestId: number;
  isBossChest: boolean;
  upgradeType: 'weapon_evo' | 'weapon_up' | 'passive_up' | 'overclock_bonus';
  targetId: string;
  title: string;
  desc: string;
  bonusCredits: number;
  healAmount: number;
  grantsCore: boolean;
}

export interface HitRecord {
  time: number;
  sourceId: string;
  sourceName: string;
  amount: number;
  x: number;
  z: number;
  attackKind: 'melee' | 'projectile' | 'shockwave' | 'laser' | 'encirclement' | 'hazard';
}

export interface DamageBreakdownEntry {
  sourceId: string;
  name: string;
  damage: number;
  sharePercent: number;
}

export interface DeathRecap {
  killerId: string;
  killerName: string;
  killerPos: { x: number; z: number };
  killingBlowAmount: number;
  attackKind: HitRecord['attackKind'];
  survivalTime: number;
  recentHits: HitRecord[];
  evasionTip: string;
  damageBreakdown: DamageBreakdownEntry[];
  nextShopItem: {
    id: string;
    name: string;
    cost: number;
    creditsNeeded: number;
  } | null;
}
