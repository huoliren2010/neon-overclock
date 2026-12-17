import { LangId, ShopItemId } from './save';
import { DifficultyId, HeroId } from './types';

export interface UiTextBundle {
  brandCn: string;
  brandEn: string;
  brandFull: string;
  tagline: string;
  protocolNormal: string;
  protocolOverdrive: string;
  protocolNormalShort: string;
  protocolOverdriveShort: string;
  creditsLabel: string;
  bestTimeLabel: string;
  victoriesLabel: string;
  btnStartSelect: string;
  btnQuickDeploy: string;
  btnShop: string;
  btnBack: string;
  btnReturnTitle: string;
  btnDeployHero: string;
  btnResume: string;
  btnRestart: string;
  btnGoShop: string;
  sfxOn: string;
  sfxOff: string;
  langToggle: string;
  shakeOn: string;
  shakeOff: string;
  charSelectTitle: string;
  charSelectSub: string;
  shopTitle: string;
  shopSub: string;
  shopMaxed: string;
  shopBuy: string;
  shopNeedCredits: string;
  statHp: string;
  statSpeed: string;
  statDashCd: string;
  statCrit: string;
  starterWeaponLabel: string;
  traitLabel: string;
  ultLabel: string;
  ms2m: string;
  ms5m: string;
  ms8m: string;
  ms10m: string;
  levelUpTitle: string;
  levelUpSub: string;
  evoSwitchHint: string;
  chestTitle: string;
  chestBossTitle: string;
  chestSub: string;
  chestClaimBtn: string;
  pauseTitle: string;
  pauseSub: string;
  gameoverDefeat: string;
  gameoverVictory: string;
  killedByLabel: string;
  recentHitsLabel: string;
  evasionTipLabel: string;
  dpsBreakdownLabel: string;
  nextUpgradeGapLabel: string;
  allShopMaxed: string;
  statSurvival: string;
  statKills: string;
  statDodges: string;
  statCreditsEarned: string;
  bannerPerfectDodge: string;
  bannerVanguard: string;
  bannerOmega: string;
  bannerFirewall: string;
  bannerEncirclement: string;
  bannerReboot: string;
  ultReadyToastPrefix: string;
  touchDragHint: string;
  dashBtn: string;
  ultBtn: string;
  bossPhase1: string;
  bossPhase2: string;
}

export const UI_TEXT: Record<LangId, UiTextBundle> = {
  zh: {
    brandCn: '零界超频',
    brandEn: 'NEON OVERCLOCK',
    brandFull: '零界超频 · NEON OVERCLOCK',
    tagline: '2.5D 极简赛博朋克 · 高频神经突袭协议',
    protocolNormal: '标准协议 · NORMAL',
    protocolOverdrive: '超频炼狱 · OVERDRIVE',
    protocolNormalShort: '标准协议',
    protocolOverdriveShort: '超频炼狱',
    creditsLabel: '信用点',
    bestTimeLabel: '最高潜入',
    victoriesLabel: '肃清次数',
    btnStartSelect: '特工整备 · 出战',
    btnQuickDeploy: '立即潜入扇区',
    btnShop: '义体改装台',
    btnBack: '返回标题',
    btnReturnTitle: '返回标题',
    btnDeployHero: '确认搭载 · 出战',
    btnResume: '继续超频作战',
    btnRestart: '立即重新潜入',
    btnGoShop: '前往义体改装台',
    sfxOn: '音效: 开',
    sfxOff: '音效: 关',
    langToggle: '语言: 中文',
    shakeOn: '震屏: 开',
    shakeOff: '震屏: 关',
    charSelectTitle: '选择潜入特工',
    charSelectSub: '搭载专属 Sculta 战术机甲与终极超频奥义',
    shopTitle: '义体改装台',
    shopSub: '消耗暗网信用点，永久强化特工底层神经芯片',
    shopMaxed: '已满级 MAX',
    shopBuy: '注入改装',
    shopNeedCredits: '信用点不足',
    statHp: '机体耐久',
    statSpeed: '机动移速',
    statDashCd: '冲刺冷却',
    statCrit: '暴击率',
    starterWeaponLabel: '初始武装',
    traitLabel: '核心特性',
    ultLabel: '终极奥义',
    ms2m: '2:00 棱镜守卫',
    ms5m: '5:00 主脑奥米茄',
    ms8m: '8:00 防火墙',
    ms10m: '10:00 肃清',
    levelUpTitle: '神经超频 · 模块择一',
    levelUpSub: '选择一项武装升级或进化分支注入总线',
    evoSwitchHint: '多武满级可切换进化目标（保留第3张常规卡）：',
    chestTitle: '全息战术秘匣 · 解密完成',
    chestBossTitle: '神赐主脑秘匣 · 最高权限解锁',
    chestSub: '秘匣矩阵已预摇锁定以下全部战术补给',
    chestClaimBtn: '钤印签收 · 注入全部矩阵模块',
    pauseTitle: '战术链路挂起',
    pauseSub: '扇区时间流已冻结，可随时恢复突袭',
    gameoverDefeat: '神经链路断连 · 潜入终止',
    gameoverVictory: '零界扇区肃清 · 超频通关',
    killedByLabel: '致命来源',
    recentHitsLabel: '近 3 秒承伤溯源',
    evasionTipLabel: '战术规避建议',
    dpsBreakdownLabel: '武装输出占比',
    nextUpgradeGapLabel: '义体改装进度',
    allShopMaxed: '全部义体芯片已升至最高等级！',
    statSurvival: '存活时长',
    statKills: '歼灭敌机',
    statDodges: '极限闪避',
    statCreditsEarned: '本局信用点',
    bannerPerfectDodge: '相位极限闪避！0.6s 子弹时间 · 奥义 +25%',
    bannerVanguard: '警告：精英中 Boss【棱镜守卫 · VANGUARD】介入！',
    bannerOmega: '最高警报：扇区主脑【奥米茄 · OMEGA-CORE】降临！',
    bannerFirewall: '警告：8:00 防火墙暴走潮全面爆发！',
    bannerEncirclement: '矩阵合围启动！瞄准【青金缺口门】冲刺突围！',
    bannerReboot: '备用重启协议触发！恢复 40% 耐久并释放清场脉冲！',
    ultReadyToastPrefix: '奥义充能 100% 就绪：按 Q / 点击奥义键释放',
    touchDragHint: '按住左屏任意位置拖动移动',
    dashBtn: '冲刺',
    ultBtn: '奥义',
    bossPhase1: 'PHASE I · 轨道防卫态',
    bossPhase2: 'PHASE II · 狂暴超频态',
  },
  en: {
    brandCn: '零界超频',
    brandEn: 'NEON OVERCLOCK',
    brandFull: 'NEON OVERCLOCK · 零界超频',
    tagline: '2.5D Minimalist Cyberpunk · 60Hz Roguelite Protocol',
    protocolNormal: 'STANDARD · NORMAL',
    protocolOverdrive: 'OVERDRIVE · INFERNO',
    protocolNormalShort: 'STANDARD',
    protocolOverdriveShort: 'OVERDRIVE',
    creditsLabel: 'CREDITS',
    bestTimeLabel: 'BEST RUN',
    victoriesLabel: 'CLEARS',
    btnStartSelect: 'SELECT STRIKER',
    btnQuickDeploy: 'QUICK DEPLOY',
    btnShop: 'CYBERWARE LAB',
    btnBack: 'BACK',
    btnReturnTitle: 'TITLE SCREEN',
    btnDeployHero: 'DEPLOY STRIKER',
    btnResume: 'RESUME COMBAT',
    btnRestart: 'RE-DEPLOY NOW',
    btnGoShop: 'CYBERWARE LAB',
    sfxOn: 'SFX: ON',
    sfxOff: 'SFX: OFF',
    langToggle: 'LANG: EN',
    shakeOn: 'SHAKE: ON',
    shakeOff: 'SHAKE: OFF',
    charSelectTitle: 'SELECT CYBER STRIKER',
    charSelectSub: 'Choose your Sculta frame, starter weapon & Overclock Ultimate',
    shopTitle: 'CYBERWARE LAB',
    shopSub: 'Spend Darknet Credits on permanent neural & hull upgrades',
    shopMaxed: 'MAX LEVEL',
    shopBuy: 'INSTALL',
    shopNeedCredits: 'LOW CREDITS',
    statHp: 'HULL HP',
    statSpeed: 'MOVE SPD',
    statDashCd: 'DASH CD',
    statCrit: 'CRIT %',
    starterWeaponLabel: 'STARTER ARM',
    traitLabel: 'PASSIVE TRAIT',
    ultLabel: 'ULTIMATE',
    ms2m: '2:00 VANGUARD',
    ms5m: '5:00 OMEGA-CORE',
    ms8m: '8:00 FIREWALL',
    ms10m: '10:00 CLEAR',
    levelUpTitle: 'OVERCLOCK · SELECT MODULE',
    levelUpSub: 'Install one tactical weapon or cyberware upgrade',
    evoSwitchHint: 'Switch Lv.5 weapon evolution target (keeps Slot 3):',
    chestTitle: 'HOLO-CACHE DECRYPTED',
    chestBossTitle: 'APEX OMEGA CACHE UNLOCKED',
    chestSub: 'Pre-rolled matrix supplies locked and ready for injection',
    chestClaimBtn: 'AUTHORIZE & CLAIM ALL MATRIX REWARDS',
    pauseTitle: 'LINK SUSPENDED',
    pauseSub: 'Sector simulation paused — ready to resume',
    gameoverDefeat: 'NEURAL LINK SEVERED',
    gameoverVictory: 'SECTOR CLEARED · OVERCLOCK VICTORY',
    killedByLabel: 'LETHAL SOURCE',
    recentHitsLabel: 'LAST 3.0S DAMAGE LOG',
    evasionTipLabel: 'TACTICAL EVASION TIP',
    dpsBreakdownLabel: 'DAMAGE ATTRIBUTION',
    nextUpgradeGapLabel: 'NEXT CYBERWARE TARGET',
    allShopMaxed: 'All Cyberware modules upgraded to MAX!',
    statSurvival: 'SURVIVAL',
    statKills: 'HOSTILES',
    statDodges: 'PERFECT DODGE',
    statCreditsEarned: 'RUN CREDITS',
    bannerPerfectDodge: 'PERFECT PHASE DODGE! 0.6s Bullet-Time · Ult +25%',
    bannerVanguard: 'ALERT: Elite Mid-Boss [VANGUARD] Intercepting!',
    bannerOmega: 'CRITICAL: Sector Mainframe [OMEGA-CORE] Descends!',
    bannerFirewall: 'WARNING: 8:00 Firewall Surge Unleashed!',
    bannerEncirclement: 'MATRIX ENCIRCLEMENT! Dash through CYAN-GOLD GATE!',
    bannerReboot: 'EMERGENCY REBOOT! +40% Hull Restored & EMP Released!',
    ultReadyToastPrefix: 'ULTIMATE 100% READY: Press Q / Tap ULT for',
    touchDragHint: 'Drag left zone to move',
    dashBtn: 'DASH',
    ultBtn: 'ULT',
    bossPhase1: 'PHASE I · AEGIS GUARD',
    bossPhase2: 'PHASE II · OVERDRIVE RAGE',
  },
};

export const HERO_I18N: Record<
  LangId,
  Record<
    HeroId,
    {
      name: string;
      role: string;
      starterName: string;
      traitName: string;
      traitDesc: string;
      ultName: string;
      ultDesc: string;
    }
  >
> = {
  zh: {
    hero_zero: {
      name: '零式·脉冲',
      role: '高机动双翼斩击特工',
      starterName: '离子弧刃',
      traitName: '相位斩击',
      traitDesc: '移速 +15%，每次冲刺向前释放高穿透离子弧斩。',
      ultName: '超频·次元裂斩',
      ultDesc: '0.45s 时停聚焦，交错劈出 14 道双色弯曲次元裂隙斩波并清屏。',
    },
    hero_prism: {
      name: '棱镜·天穹',
      role: '广域光学折射架构师',
      starterName: '棱镜电磁炮',
      traitName: '光学折射',
      traitDesc: '光束与爆发范围 +22%，所有折射激光额外弹射 +1 次。',
      ultName: '天基·棱镜歼灭炮',
      ultDesc: '天降多层同心轨道主炮与地面准星法阵，扫射 6 道 360° 流光折射束。',
    },
    hero_specter: {
      name: '幽影·蜂群',
      role: '重装隐身微导指挥官',
      starterName: '天顶微导蜂群',
      traitName: '蜂群协议',
      traitDesc: '拾取范围 +35%，暴击时肩巢追加齐射跟踪微型导弹。',
      ultName: '黑客风暴·奇点过载',
      ultDesc: '召唤黑曜石奇点暗核与旋转吸积环聚拢全场，劈出分叉闪电并引爆 EMP。',
    },
  },
  en: {
    hero_zero: {
      name: 'ZERO-PULSE',
      role: 'High-Agility Twin-Wing Striker',
      starterName: 'Plasma Glaive',
      traitName: 'Phase Slash',
      traitDesc: 'Move Speed +15%; every Dash unleashes a piercing plasma arc.',
      ultName: 'Dimensional Rift Slash',
      ultDesc: '0.45s Time-Stop + 14 curved cyan-magenta dimensional rift slashes.',
    },
    hero_prism: {
      name: 'PRISM-AEGIS',
      role: 'Wide-Area Optical Architect',
      starterName: 'Prism Railgun',
      traitName: 'Optical Refraction',
      traitDesc: 'Beam & AoE range +22%; refracting lasers gain +1 extra bounce.',
      ultName: 'Orbital Prism Cannon',
      ultDesc: 'Multi-ring sky cannon + ground astrolabe sweeping 6 360° prism beams.',
    },
    hero_specter: {
      name: 'SPECTER-SWARM',
      role: 'Stealth Zenith Missile Commander',
      starterName: 'Zenith Micro-Swarm',
      traitName: 'Swarm Protocol',
      traitDesc: 'Pickup range +35%; Critical Hits fire bonus homing micro-missiles.',
      ultName: 'Singularity Overload',
      ultDesc: 'Obsidian dark-core vortex + accretion rings + forked lightning & EMP.',
    },
  },
};

export const SHOP_I18N: Record<LangId, Record<ShopItemId, { name: string; desc: string }>> = {
  zh: {
    shop_hull: { name: '钛金义体骨架', desc: '每级基础最大生命值 +10%。' },
    shop_reactor: { name: '零点超频炉', desc: '每级全武器与奥义伤害 +8%。' },
    shop_thruster: { name: '超导时钟总线', desc: '每级武器与冲刺冷却缩减 4%。' },
    shop_magnet: { name: '机动磁吸阵列', desc: '每级移速 +4%，晶钻拾取范围 +15%。' },
    shop_bounty: {
      name: '备用重启协议',
      desc: '解锁 1 次致命伤纳米重启 (40% HP)，且每级信用点 +12%。',
    },
  },
  en: {
    shop_hull: { name: 'Titanium Endo-Frame', desc: '+10% Base Max Hull HP per level.' },
    shop_reactor: { name: 'Zero-Point Reactor', desc: '+8% All Weapon & Ultimate DMG per level.' },
    shop_thruster: { name: 'Superconducting Clock', desc: '-4% Weapon & Dash Cooldown per level.' },
    shop_magnet: { name: 'Kinetic Magnet Array', desc: '+4% Move Speed & +15% Pickup Radius/lv.' },
    shop_bounty: {
      name: 'Emergency Reboot Chip',
      desc: 'Unlocks 1x Fatal Nano-Reboot (40% HP) & +12% Credits/lv.',
    },
  },
};

export function getDifficultyLabel(lang: LangId, diff: DifficultyId, short = false): string {
  const t = UI_TEXT[lang];
  if (diff === 'overdrive') return short ? t.protocolOverdriveShort : t.protocolOverdrive;
  return short ? t.protocolNormalShort : t.protocolNormal;
}
