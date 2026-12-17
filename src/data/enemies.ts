import { EnemyArchetypeId } from './types';

export interface EnemyArchetypeDef {
  id: EnemyArchetypeId;
  name: string;
  codeName: string;
  modelPath: string;
  maxHp: number;
  speed: number;
  radius: number;
  contactDamage: number;
  xpValue: number;
  creditChance: number;
  knockbackResist: number;
  isBoss?: boolean;
  isMidBoss?: boolean;
  emissiveColor: number;
  evasionTip: string;
}

export const ENEMY_ARCHETYPES: Record<EnemyArchetypeId, EnemyArchetypeDef> = {
  e_crawler: {
    id: 'e_crawler',
    name: '数据猎犬',
    codeName: 'CRAWLER',
    modelPath: 'models/enemy_crawler.glb',
    maxHp: 38,
    speed: 4.5,
    radius: 0.58,
    contactDamage: 12,
    xpValue: 10,
    creditChance: 0.08,
    knockbackResist: 0.1,
    emissiveColor: 0xff1744,
    evasionTip: '数据猎犬突扑前有明显加速，迎面冲刺穿过可稳定触发 0.6s 相位极限闪避！',
  },
  e_hulk: {
    id: 'e_hulk',
    name: '重甲破城者',
    codeName: 'HULK',
    modelPath: 'models/enemy_hulk.glb',
    maxHp: 145,
    speed: 2.35,
    radius: 0.92,
    contactDamage: 22,
    xpValue: 26,
    creditChance: 0.2,
    knockbackResist: 0.78,
    emissiveColor: 0xff3d00,
    evasionTip: '重甲破城者抗击退极高，切勿站桩硬顶，利用电磁贯穿或环形走位绕背输出。',
  },
  e_sniper: {
    id: 'e_sniper',
    name: '磁轨狙击手',
    codeName: 'SNIPER',
    modelPath: 'models/enemy_sniper.glb',
    maxHp: 62,
    speed: 2.7,
    radius: 0.65,
    contactDamage: 10,
    xpValue: 18,
    creditChance: 0.14,
    knockbackResist: 0.2,
    emissiveColor: 0xff2a6d,
    evasionTip: '地面出现红色激光锁定线时代表狙击即将击发，横向微移或卡准时机冲刺闪避。',
  },
  e_cube: {
    id: 'e_cube',
    name: '分形魔方',
    codeName: 'TESSERACT',
    modelPath: 'models/enemy_cube.glb',
    maxHp: 74,
    speed: 3.2,
    radius: 0.68,
    contactDamage: 15,
    xpValue: 16,
    creditChance: 0.12,
    knockbackResist: 0.35,
    emissiveColor: 0xff1744,
    evasionTip: '分形魔方被摧毁时会分裂为 2 枚迷你魔方，留出安全身位避免贴脸击杀被残骸包围。',
  },
  e_interceptor: {
    id: 'e_interceptor',
    name: '天袭截击机',
    codeName: 'INTERCEPTOR',
    modelPath: 'models/enemy_interceptor.glb',
    maxHp: 68,
    speed: 3.9,
    radius: 0.72,
    contactDamage: 20,
    xpValue: 20,
    creditChance: 0.15,
    knockbackResist: 0.4,
    emissiveColor: 0xff2244,
    evasionTip: '注意地面 >>> 红色俯冲跑道预警，离开跑道法线方向或迎着俯冲冲刺触发子弹时间。',
  },
  e_weaver: {
    id: 'e_weaver',
    name: '矩阵织网者',
    codeName: 'WEAVER',
    modelPath: 'models/enemy_weaver.glb',
    maxHp: 118,
    speed: 2.5,
    radius: 0.74,
    contactDamage: 16,
    xpValue: 28,
    creditChance: 0.22,
    knockbackResist: 0.55,
    emissiveColor: 0xff1e56,
    evasionTip: '矩阵织网者会在地面张开猩红激光封锁线，优先集火击杀或使用冲刺无敌帧越线。',
  },
  e_vanguard: {
    id: 'e_vanguard',
    name: '棱镜守卫 · VANGUARD',
    codeName: 'VANGUARD',
    modelPath: 'models/enemy_hulk.glb',
    maxHp: 1650,
    speed: 3.05,
    radius: 1.45,
    contactDamage: 28,
    xpValue: 180,
    creditChance: 1.0,
    knockbackResist: 0.92,
    isMidBoss: true,
    emissiveColor: 0xff2a6d,
    evasionTip: '精英守卫冲锋与环形弹幕间隙明显，击败后必掉【超频核心】解锁终极进化武器！',
  },
  boss_omega: {
    id: 'boss_omega',
    name: '奥米茄 · OMEGA-CORE',
    codeName: 'OMEGA-CORE',
    modelPath: 'models/boss_omega.glb',
    maxHp: 6800,
    speed: 2.15,
    radius: 2.45,
    contactDamage: 34,
    xpValue: 600,
    creditChance: 1.0,
    knockbackResist: 1.0,
    isBoss: true,
    emissiveColor: 0xff1744,
    evasionTip: '奥米茄释放红色扩张圆环冲击波时，迎着红环冲刺可无伤穿越并白嫖 25% 奥义能量！',
  },
};

export interface WavePhaseDef {
  startSec: number;
  endSec: number;
  name: string;
  spawnInterval: number;
  maxActiveEnemies: number;
  hpScale: number;
  weights: Partial<Record<EnemyArchetypeId, number>>;
}

export const WAVE_TIMELINE: WavePhaseDef[] = [
  {
    startSec: 0,
    endSec: 60,
    name: '外围防火墙巡检',
    spawnInterval: 0.62,
    maxActiveEnemies: 90,
    hpScale: 1.0,
    weights: { e_crawler: 0.78, e_cube: 0.22 },
  },
  {
    startSec: 60,
    endSec: 120,
    name: '狙击阵列介入',
    spawnInterval: 0.48,
    maxActiveEnemies: 140,
    hpScale: 1.22,
    weights: { e_crawler: 0.46, e_cube: 0.24, e_sniper: 0.18, e_hulk: 0.12 },
  },
  {
    startSec: 120,
    endSec: 180,
    name: '棱镜守卫与织网封锁',
    spawnInterval: 0.4,
    maxActiveEnemies: 190,
    hpScale: 1.48,
    weights: { e_crawler: 0.32, e_sniper: 0.18, e_hulk: 0.18, e_interceptor: 0.16, e_weaver: 0.16 },
  },
  {
    startSec: 180,
    endSec: 300,
    name: '高空截击风暴',
    spawnInterval: 0.32,
    maxActiveEnemies: 260,
    hpScale: 1.85,
    weights: { e_crawler: 0.26, e_cube: 0.18, e_sniper: 0.16, e_hulk: 0.14, e_interceptor: 0.14, e_weaver: 0.12 },
  },
  {
    startSec: 300,
    endSec: 480,
    name: '扇区主脑 · 奥米茄降临',
    spawnInterval: 0.26,
    maxActiveEnemies: 340,
    hpScale: 2.3,
    weights: { e_crawler: 0.28, e_cube: 0.16, e_sniper: 0.15, e_hulk: 0.15, e_interceptor: 0.14, e_weaver: 0.12 },
  },
  {
    startSec: 480,
    endSec: 540,
    name: '防火墙暴走潮',
    spawnInterval: 0.14,
    maxActiveEnemies: 520,
    hpScale: 2.85,
    weights: { e_crawler: 0.34, e_interceptor: 0.2, e_hulk: 0.18, e_cube: 0.14, e_weaver: 0.14 },
  },
  {
    startSec: 540,
    endSec: 600,
    name: '矩阵合围突围战',
    spawnInterval: 0.16,
    maxActiveEnemies: 560,
    hpScale: 3.2,
    weights: { e_crawler: 0.3, e_hulk: 0.2, e_interceptor: 0.18, e_sniper: 0.16, e_weaver: 0.16 },
  },
];

export const TIMELINE_MILESTONES = {
  MID_BOSS_VANGUARD_SEC: 120,
  SECTOR_BOSS_OMEGA_SEC: 300,
  FIREWALL_SURGE_SEC: 480,
  ENCIRCLEMENT_WAVE_1_SEC: 540,
  ENCIRCLEMENT_WAVE_2_SEC: 570,
  VICTORY_SEC: 600,
} as const;
