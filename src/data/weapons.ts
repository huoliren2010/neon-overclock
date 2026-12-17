import { HERO_TRAIT_CONSTANTS, HEROES } from './heroes';
import {
  BaseWeaponDef,
  BaseWeaponId,
  EvolvedWeaponDef,
  EvolvedWeaponId,
  HeroId,
  PassiveDef,
  PassiveId,
  SynergyDef,
  SynergyId,
  WeaponId,
  WeaponLevelStats,
} from './types';

export const PASSIVE_COEFFS = {
  p_clock_cdr_per_lv: 0.08,
  p_cap_dmg_per_lv: 0.16,
  p_split_count_per_lv: 1,
  p_phase_speed_per_lv: 0.1,
  p_phase_dash_cdr_per_lv: 0.08,
  p_nano_hp_per_lv: 0.2,
  p_nano_dr_per_lv: 0.06,
} as const;

const pct = (v: number): string => `${Math.round(v * 100)}%`;

export const PASSIVES: Record<PassiveId, PassiveDef> = {
  p_clock: {
    id: 'p_clock',
    name: '超频芯片',
    codeName: 'OVERCLOCK CHIP',
    maxLevel: 5,
    perLevelValue: PASSIVE_COEFFS.p_clock_cdr_per_lv,
    desc: `每级武器冷却时间缩减 ${pct(PASSIVE_COEFFS.p_clock_cdr_per_lv)}。`,
  },
  p_cap: {
    id: 'p_cap',
    name: '高能电容',
    codeName: 'HIGH-CAP BANK',
    maxLevel: 5,
    perLevelValue: PASSIVE_COEFFS.p_cap_dmg_per_lv,
    desc: `每级全武器与技能伤害提升 ${pct(PASSIVE_COEFFS.p_cap_dmg_per_lv)}。`,
  },
  p_split: {
    id: 'p_split',
    name: '多核分流',
    codeName: 'MULTI-CORE SPLIT',
    maxLevel: 5,
    perLevelValue: PASSIVE_COEFFS.p_split_count_per_lv,
    desc: `每级投射物、浮游翼与光束数量 +${PASSIVE_COEFFS.p_split_count_per_lv}。`,
  },
  p_phase: {
    id: 'p_phase',
    name: '相位推进器',
    codeName: 'PHASE THRUSTER',
    maxLevel: 5,
    perLevelValue: PASSIVE_COEFFS.p_phase_speed_per_lv,
    secondaryPerLevelValue: PASSIVE_COEFFS.p_phase_dash_cdr_per_lv,
    desc: `每级移动速度提升 ${pct(PASSIVE_COEFFS.p_phase_speed_per_lv)}，冲刺冷却缩减 ${pct(PASSIVE_COEFFS.p_phase_dash_cdr_per_lv)}。`,
  },
  p_nano: {
    id: 'p_nano',
    name: '纳米护盾',
    codeName: 'NANO AEGIS',
    maxLevel: 5,
    perLevelValue: PASSIVE_COEFFS.p_nano_hp_per_lv,
    secondaryPerLevelValue: PASSIVE_COEFFS.p_nano_dr_per_lv,
    desc: `每级最大生命值提升 ${pct(PASSIVE_COEFFS.p_nano_hp_per_lv)}，受到伤害降低 ${pct(PASSIVE_COEFFS.p_nano_dr_per_lv)}。`,
  },
};

export const PASSIVE_LIST: PassiveDef[] = Object.values(PASSIVES);

export const BASE_WEAPONS: Record<BaseWeaponId, BaseWeaponDef> = {
  w_glaive: {
    id: 'w_glaive',
    name: '离子弧刃',
    codeName: 'PLASMA GLAIVE',
    desc: '向近身目标挥砍高热扇形离子光刃，兼具范围压制与击退。',
    maxLevel: 5,
    color: 0x00f0ff,
    evolutions: ['evo_glaive_halo', 'evo_glaive_void'],
    levels: [
      { damage: 26, cooldown: 0.95, count: 1, range: 3.9, areaRadius: 3.9, pierce: 99, bounces: 0, projectileSpeed: 0, duration: 0.24 },
      { damage: 34, cooldown: 0.9, count: 1, range: 4.3, areaRadius: 4.3, pierce: 99, bounces: 0, projectileSpeed: 0, duration: 0.25 },
      { damage: 42, cooldown: 0.85, count: 2, range: 4.6, areaRadius: 4.6, pierce: 99, bounces: 0, projectileSpeed: 0, duration: 0.26 },
      { damage: 52, cooldown: 0.8, count: 2, range: 5.0, areaRadius: 5.0, pierce: 99, bounces: 0, projectileSpeed: 0, duration: 0.28 },
      { damage: 65, cooldown: 0.74, count: 3, range: 5.4, areaRadius: 5.4, pierce: 99, bounces: 0, projectileSpeed: 0, duration: 0.3 },
    ],
  },
  w_rail: {
    id: 'w_rail',
    name: '棱镜电磁炮',
    codeName: 'PRISM RAILGUN',
    desc: '发射瞬时贯穿高能磁轨激光，命中后在敌群间发生光学折射。',
    maxLevel: 5,
    color: 0x38f8ff,
    evolutions: ['evo_rail_web', 'evo_rail_lance'],
    levels: [
      { damage: 32, cooldown: 1.25, count: 1, range: 13.5, areaRadius: 0.85, pierce: 3, bounces: 1, projectileSpeed: 60, duration: 0.22 },
      { damage: 42, cooldown: 1.18, count: 1, range: 14.5, areaRadius: 0.95, pierce: 4, bounces: 2, projectileSpeed: 60, duration: 0.24 },
      { damage: 52, cooldown: 1.1, count: 1, range: 15.5, areaRadius: 1.05, pierce: 5, bounces: 2, projectileSpeed: 60, duration: 0.25 },
      { damage: 64, cooldown: 1.02, count: 2, range: 16.5, areaRadius: 1.1, pierce: 6, bounces: 3, projectileSpeed: 60, duration: 0.26 },
      { damage: 78, cooldown: 0.94, count: 2, range: 17.5, areaRadius: 1.2, pierce: 8, bounces: 3, projectileSpeed: 60, duration: 0.28 },
    ],
  },
  w_bits: {
    id: 'w_bits',
    name: '浮游脉冲翼',
    codeName: 'PULSE DRONE BITS',
    desc: '召唤实体 3D 浮游翼沿倾斜轨道环绕机身，自主锁定并速射脉冲弹。',
    maxLevel: 5,
    color: 0x4df4ff,
    evolutions: ['evo_bits_valkyrie', 'evo_bits_tesla'],
    levels: [
      { damage: 15, cooldown: 0.55, count: 2, range: 9.5, areaRadius: 2.5, pierce: 1, bounces: 0, projectileSpeed: 24, duration: 1.1 },
      { damage: 19, cooldown: 0.5, count: 2, range: 10.2, areaRadius: 2.6, pierce: 1, bounces: 0, projectileSpeed: 25, duration: 1.1 },
      { damage: 23, cooldown: 0.46, count: 3, range: 10.8, areaRadius: 2.75, pierce: 2, bounces: 0, projectileSpeed: 26, duration: 1.1 },
      { damage: 28, cooldown: 0.42, count: 3, range: 11.4, areaRadius: 2.9, pierce: 2, bounces: 0, projectileSpeed: 27, duration: 1.1 },
      { damage: 34, cooldown: 0.38, count: 4, range: 12.0, areaRadius: 3.1, pierce: 2, bounces: 0, projectileSpeed: 28, duration: 1.1 },
    ],
  },
  w_missile: {
    id: 'w_missile',
    name: '天顶微导蜂群',
    codeName: 'ZENITH MICRO-SWARM',
    desc: '从肩巢向 4.5m 高空垂直抛射微型导弹，俯冲轰炸敌群并激起六边形冲击波。',
    maxLevel: 5,
    color: 0xffb02e,
    evolutions: ['evo_missile_apoc', 'evo_missile_cluster'],
    levels: [
      { damage: 28, cooldown: 1.4, count: 2, range: 12.5, areaRadius: 2.3, pierce: 1, bounces: 0, projectileSpeed: 16, duration: 0.58 },
      { damage: 36, cooldown: 1.32, count: 3, range: 13.0, areaRadius: 2.5, pierce: 1, bounces: 0, projectileSpeed: 16.5, duration: 0.58 },
      { damage: 44, cooldown: 1.24, count: 4, range: 13.5, areaRadius: 2.7, pierce: 1, bounces: 0, projectileSpeed: 17, duration: 0.56 },
      { damage: 54, cooldown: 1.15, count: 5, range: 14.2, areaRadius: 2.9, pierce: 1, bounces: 0, projectileSpeed: 17.5, duration: 0.54 },
      { damage: 66, cooldown: 1.06, count: 6, range: 15.0, areaRadius: 3.2, pierce: 1, bounces: 0, projectileSpeed: 18, duration: 0.52 },
    ],
  },
};

export const EVOLVED_WEAPONS: Record<EvolvedWeaponId, EvolvedWeaponDef> = {
  evo_glaive_halo: {
    id: 'evo_glaive_halo',
    baseWeaponId: 'w_glaive',
    siblingId: 'evo_glaive_void',
    siblingName: '次元拔刀·瞬影',
    name: '无限光轮·断界',
    codeName: 'INFINITE HALO SAW',
    desc: '3 枚倾斜 3D 高速自转激光锯环常驻环绕机身，高频绞杀一切近身敌群。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【次元拔刀·瞬影】。',
    color: 0x00f7ff,
    stats: { damage: 46, cooldown: 0.25, count: 3, range: 4.8, areaRadius: 4.8, pierce: 999, bounces: 0, projectileSpeed: 0, duration: 0.25 },
  },
  evo_glaive_void: {
    id: 'evo_glaive_void',
    baseWeaponId: 'w_glaive',
    siblingId: 'evo_glaive_halo',
    siblingName: '无限光轮·断界',
    name: '次元拔刀·瞬影',
    codeName: 'VOID IAIDO CROSS',
    desc: '挥出超巨型十字双斩光浪；每次冲刺在残影原地留下延时二段空间爆裂。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【无限光轮·断界】。',
    color: 0x70f8ff,
    stats: { damage: 112, cooldown: 0.68, count: 2, range: 7.4, areaRadius: 7.4, pierce: 999, bounces: 0, projectileSpeed: 0, duration: 0.36 },
  },
  evo_rail_web: {
    id: 'evo_rail_web',
    baseWeaponId: 'w_rail',
    siblingId: 'evo_rail_lance',
    siblingName: '聚变贯穿枪',
    name: '光谱折射网',
    codeName: 'SPECTRUM CONSTELLATION',
    desc: '命中后在最多 6 名敌人之间瞬时连锁折射，编织高能 3D 几何激光星座网。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【聚变贯穿枪】。',
    color: 0x9d6bff,
    stats: { damage: 96, cooldown: 0.82, count: 2, range: 19.0, areaRadius: 1.4, pierce: 8, bounces: 6, projectileSpeed: 70, duration: 0.34 },
  },
  evo_rail_lance: {
    id: 'evo_rail_lance',
    baseWeaponId: 'w_rail',
    siblingId: 'evo_rail_web',
    siblingName: '光谱折射网',
    name: '聚变贯穿枪',
    codeName: 'FUSION HELIX LANCE',
    desc: '超粗双螺旋轨道主炮贯穿直线全敌，并在赛博地面烧灼出持续电离伤害光带。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【光谱折射网】。',
    color: 0x00ffe0,
    stats: { damage: 138, cooldown: 0.96, count: 1, range: 22.0, areaRadius: 1.9, pierce: 999, bounces: 0, projectileSpeed: 80, duration: 2.6 },
  },
  evo_bits_valkyrie: {
    id: 'evo_bits_valkyrie',
    baseWeaponId: 'w_bits',
    siblingId: 'evo_bits_tesla',
    siblingName: '神盾雷暴环',
    name: '女武神猎杀阵',
    codeName: 'VALKYRIE KILL-CAGE',
    desc: '6 台浮游翼脱离编队飞赴高威胁/精英目标四周，构筑交叉激光火网笼杀。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【神盾雷暴环】。',
    color: 0x38f8ff,
    stats: { damage: 48, cooldown: 0.3, count: 6, range: 15.0, areaRadius: 3.8, pierce: 3, bounces: 0, projectileSpeed: 34, duration: 1.2 },
  },
  evo_bits_tesla: {
    id: 'evo_bits_tesla',
    baseWeaponId: 'w_bits',
    siblingId: 'evo_bits_valkyrie',
    siblingName: '女武神猎杀阵',
    name: '神盾雷暴环',
    codeName: 'AEGIS TESLA RING',
    desc: '高速旋转浮游翼拉起连续锯齿 3D 闪电链，并周期性释放粉碎附近敌弹的 EMP 脉冲。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【女武神猎杀阵】。',
    color: 0x62e8ff,
    stats: { damage: 44, cooldown: 0.28, count: 5, range: 11.5, areaRadius: 4.6, pierce: 99, bounces: 2, projectileSpeed: 30, duration: 0.9 },
  },
  evo_missile_apoc: {
    id: 'evo_missile_apoc',
    baseWeaponId: 'w_missile',
    siblingId: 'evo_missile_cluster',
    siblingName: '量子集束矩阵',
    name: '末日天基弹幕',
    codeName: 'APOCALYPSE ZENITH SALVO',
    desc: '10 连螺旋天基导弹高空齐射，落点轰出短暂强力吸怪的微型奇点力场。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【量子集束矩阵】。',
    color: 0xffa826,
    stats: { damage: 82, cooldown: 1.0, count: 10, range: 16.5, areaRadius: 3.7, pierce: 1, bounces: 0, projectileSpeed: 19, duration: 0.52 },
  },
  evo_missile_cluster: {
    id: 'evo_missile_cluster',
    baseWeaponId: 'w_missile',
    siblingId: 'evo_missile_apoc',
    siblingName: '末日天基弹幕',
    name: '量子集束矩阵',
    codeName: 'QUANTUM CLUSTER MATRIX',
    desc: '母弹在 4.5m 天顶分裂为多枚弹跳 EMP 子弹头，对大范围区域进行二次覆盖轰炸。',
    lockNotice: '选择后锁定本进化，永久放弃兄弟分支【末日天基弹幕】。',
    color: 0xffcf40,
    stats: { damage: 72, cooldown: 0.96, count: 6, range: 16.0, areaRadius: 3.4, pierce: 1, bounces: 2, projectileSpeed: 19, duration: 0.5 },
  },
};

export const SYNERGIES: Record<SynergyId, SynergyDef> = {
  syn_afterimage: {
    id: 'syn_afterimage',
    name: '相位残影齐射',
    desc: '冲刺留下的相位残影自动向周围敌机齐射 3 道穿透脉冲能量刃。',
    requiredPassives: [{ id: 'p_phase', minLv: 2 }],
  },
  syn_vortex: {
    id: 'syn_vortex',
    name: '磁暴聚能牵引',
    desc: '高能电容过载，暴击或电磁/导弹爆炸时产生聚怪磁暴牵引力场。',
    requiredPassives: [
      { id: 'p_cap', minLv: 2 },
      { id: 'p_split', minLv: 1 },
    ],
  },
  syn_reflow: {
    id: 'syn_reflow',
    name: '超频回流',
    desc: '每次冲刺或触发极限闪避立即恢复 5 点生命，并缩减武器与冲刺冷却 0.3s。',
    requiredPassives: [
      { id: 'p_clock', minLv: 2 },
      { id: 'p_nano', minLv: 1 },
    ],
  },
  syn_zero_iaido: {
    id: 'syn_zero_iaido',
    name: '零式·瞬狱拔刀',
    desc: '零式专属：冲刺相位斩击升级为十字瞬狱双斩，伤害 +45% 且命中返还 4% 奥义能量。',
    exclusiveHeroId: 'hero_zero',
    requiredWeapon: 'w_glaive',
    requiredWeaponMinLv: 3,
  },
  syn_prism_diffraction: {
    id: 'syn_prism_diffraction',
    name: '天穹·全频衍射',
    desc: '棱镜专属：电磁激光额外折射 +2 次，折射伤害递增 +15% 且末端炸开光学星爆。',
    exclusiveHeroId: 'hero_prism',
    requiredWeapon: 'w_rail',
    requiredWeaponMinLv: 3,
  },
  syn_specter_hive: {
    id: 'syn_specter_hive',
    name: '幽影·蜂巢共振',
    desc: '幽影专属：蜂群协议暴击追加微导数量 +2，且所有导弹命中附加 +20% 易伤标记。',
    exclusiveHeroId: 'hero_specter',
    requiredWeapon: 'w_missile',
    requiredWeaponMinLv: 3,
  },
};

export const SYNERGY_LIST: SynergyDef[] = Object.values(SYNERGIES);

export interface ComputedWeaponStats extends WeaponLevelStats {
  damageMultiplier: number;
  cooldownMultiplier: number;
  areaMultiplier: number;
}

export interface StatModifierInputs {
  heroId: HeroId;
  passives: Partial<Record<PassiveId, number>>;
  activeSynergies?: Set<SynergyId> | SynergyId[];
  shopDamageBonus?: number;
  shopCooldownBonus?: number;
  overclockBuffActive?: boolean;
}

export function computeWeaponStats(
  weaponId: WeaponId,
  level: number,
  mods: StatModifierInputs
): ComputedWeaponStats {
  let base: WeaponLevelStats;
  if (weaponId in EVOLVED_WEAPONS) {
    base = EVOLVED_WEAPONS[weaponId as EvolvedWeaponId].stats;
  } else {
    const def = BASE_WEAPONS[weaponId as BaseWeaponId];
    const idx = Math.max(0, Math.min(def.levels.length - 1, level - 1));
    base = def.levels[idx];
  }

  const clockLv = mods.passives.p_clock ?? 0;
  const capLv = mods.passives.p_cap ?? 0;
  const splitLv = mods.passives.p_split ?? 0;

  const damageMultiplier =
    (1 + capLv * PASSIVE_COEFFS.p_cap_dmg_per_lv) * (1 + (mods.shopDamageBonus ?? 0));

  const rawCdr = clockLv * PASSIVE_COEFFS.p_clock_cdr_per_lv + (mods.shopCooldownBonus ?? 0);
  const buffHaste = mods.overclockBuffActive ? 0.8 : 1.0;
  const cooldownMultiplier = Math.max(0.25, (1 - rawCdr) * buffHaste);

  const hero = HEROES[mods.heroId];
  let areaMultiplier = 1.0;
  let extraBounces = 0;

  if (hero.id === 'hero_prism') {
    areaMultiplier += HERO_TRAIT_CONSTANTS.PRISM_AREA_BONUS;
    extraBounces += HERO_TRAIT_CONSTANTS.PRISM_EXTRA_BOUNCE;
  }

  const synSet =
    mods.activeSynergies instanceof Set
      ? mods.activeSynergies
      : new Set(mods.activeSynergies ?? []);

  if (
    synSet.has('syn_prism_diffraction') &&
    (weaponId === 'w_rail' || weaponId === 'evo_rail_web' || weaponId === 'evo_rail_lance')
  ) {
    extraBounces += 2;
  }

  return {
    damage: Number((base.damage * damageMultiplier).toFixed(2)),
    cooldown: Number((base.cooldown * cooldownMultiplier).toFixed(4)),
    count: base.count + splitLv * PASSIVE_COEFFS.p_split_count_per_lv,
    range: Number((base.range * areaMultiplier).toFixed(2)),
    areaRadius: Number((base.areaRadius * areaMultiplier).toFixed(2)),
    pierce: base.pierce,
    bounces: base.bounces > 0 || weaponId === 'w_rail' ? base.bounces + extraBounces : 0,
    projectileSpeed: base.projectileSpeed,
    duration: base.duration,
    damageMultiplier,
    cooldownMultiplier,
    areaMultiplier,
  };
}

export function getWeaponDisplayName(id: WeaponId): string {
  if (id in EVOLVED_WEAPONS) {
    return EVOLVED_WEAPONS[id as EvolvedWeaponId].name;
  }
  return BASE_WEAPONS[id as BaseWeaponId].name;
}
