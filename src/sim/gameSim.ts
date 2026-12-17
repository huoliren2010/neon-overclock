import { ENEMY_ARCHETYPES, TIMELINE_MILESTONES, WAVE_TIMELINE } from '../data/enemies';
import { HERO_TRAIT_CONSTANTS, HEROES } from '../data/heroes';
import {
  createDefaultSave,
  DIFFICULTIES,
  findClosestNextShopUpgrade,
  SaveDataV1,
  SHOP_ITEM_MAP,
} from '../data/save';
import {
  BaseWeaponId,
  DamageBreakdownEntry,
  DeathRecap,
  DifficultyId,
  EnemyArchetypeId,
  EvolvedWeaponId,
  HeroId,
  HitRecord,
  PassiveId,
  PendingChestReward,
  PickupKind,
  SynergyId,
  UpgradeCard,
  WeaponId,
} from '../data/types';
import {
  computeWeaponStats,
  getWeaponDisplayName,
  PASSIVE_COEFFS,
  SYNERGIES,
} from '../data/weapons';
import {
  CrateEntity,
  DroneBitRuntime,
  EncirclementState,
  EnemyBullet,
  EnemyBulletVisualKind,
  EnemyEntity,
  HazardZone,
  MISSILE_TRAIL_CAPACITY,
  PickupEntity,
  PlayerProjectile,
  VfxEvent,
  WeaponSlot,
} from './entities';
import { ObjectPool } from './pool';
import { SeededRng } from './rng';
import { SpatialHashGrid } from './spatialHash';
import {
  applyUpgradeCard,
  checkAndUnlockSynergies,
  claimPendingChestReward,
  rollPendingChestReward,
  rollUpgradeCards,
  switchEvoWeapon,
} from './upgrades';

export const FIXED_DT = 1 / 60;

export interface SimInput {
  moveX: number;
  moveZ: number;
  dash?: boolean;
  ultimate?: boolean;
}

export interface SimConfig {
  heroId?: HeroId;
  difficulty?: DifficultyId;
  seed?: number;
  saveData?: SaveDataV1;
}

export interface PlayerState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  radius: number;
  moveSpeed: number;
  dashCooldown: number;
  dashCooldownTimer: number;
  dashTimer: number;
  dashGraceTimer: number;
  dashDirX: number;
  dashDirZ: number;
  invulnTimer: number;
  perfectDodgeCooldown: number;
  pickupRadius: number;
  damageReduction: number;
  critChance: number;
  critMultiplier: number;
  ultCharge: number;
  podRecoilTimer: number;
  swarmProcCooldown: number;
  level: number;
  xp: number;
  xpToNext: number;
}

export interface RunStats {
  kills: number;
  eliteKills: number;
  perfectDodges: number;
  cratesBroken: number;
  creditsEarned: number;
  encirclementBreakouts: number;
  totalDamageDealt: number;
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): number {
  const vx = x2 - x1;
  const vz = z2 - z1;
  const wx = px - x1;
  const wz = pz - z1;
  const len2 = vx * vx + vz * vz;
  if (len2 <= 1e-6) return wx * wx + wz * wz;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / len2));
  const cx = x1 + t * vx - px;
  const cz = z1 + t * vz - pz;
  return cx * cx + cz * cz;
}

export class GameSim {
  readonly rng = new SeededRng(0x20261217);
  readonly spatialHash = new SpatialHashGrid(3.0, 1200);

  readonly enemies: ObjectPool<EnemyEntity>;
  readonly projectiles: ObjectPool<PlayerProjectile>;
  readonly enemyBullets: ObjectPool<EnemyBullet>;
  readonly hazards: ObjectPool<HazardZone>;
  readonly pickups: ObjectPool<PickupEntity>;
  readonly crates: ObjectPool<CrateEntity>;

  heroId: HeroId = 'hero_zero';
  difficulty: DifficultyId = 'normal';
  saveData: SaveDataV1 = createDefaultSave();

  status: 'running' | 'gameover' | 'victory' = 'running';
  time = 0;
  tick = 0;

  bulletTimeTimer = 0;
  ultTimeStopTimer = 0;
  overclockBuffTimer = 0;
  eliteChestCooldown = 0;
  bonusPowerMult = 0;
  creditMultiplier = 1.0;

  vanguardSpawned = false;
  omegaSpawned = false;
  firewallSurgeActive = false;
  encirclementWave1Spawned = false;
  encirclementWave2Spawned = false;

  overclockCores = 0;
  revivesLeft = 0;
  rebootTriggeredCount = 0;
  pendingLevelUp = false;
  queuedLevelUps = 0;
  currentCards: UpgradeCard[] = [];
  eligibleEvoWeapons: BaseWeaponId[] = [];
  activeEvoBaseWeaponId: BaseWeaponId | null = null;
  lockedEvolutions = new Set<EvolvedWeaponId>();
  pendingChestReward: PendingChestReward | null = null;

  cardRollSeq = 0;
  chestSeq = 0;
  private uidCounter = 1;

  weapons: WeaponSlot[] = [];
  passives: Partial<Record<PassiveId, number>> = {};
  activeSynergies = new Set<SynergyId>();
  droneBits: DroneBitRuntime[] = [];

  encirclement: EncirclementState = {
    active: false,
    waveIndex: 0,
    centerX: 0,
    centerZ: 0,
    radius: 20,
    minRadius: 4.2,
    shrinkSpeed: 2.35,
    gapAngle: 0,
    gapHalfArc: 0.44,
  };

  player: PlayerState = {
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    yaw: 0,
    hp: 100,
    maxHp: 100,
    radius: 0.52,
    moveSpeed: 8.2,
    dashCooldown: 1.2,
    dashCooldownTimer: 0,
    dashTimer: 0,
    dashGraceTimer: 0,
    dashDirX: 0,
    dashDirZ: 1,
    invulnTimer: 0,
    perfectDodgeCooldown: 0,
    pickupRadius: 3.4,
    damageReduction: 0,
    critChance: 0.12,
    critMultiplier: 1.75,
    ultCharge: 0,
    podRecoilTimer: 0,
    swarmProcCooldown: 0,
    level: 1,
    xp: 0,
    xpToNext: 40,
  };

  stats: RunStats = {
    kills: 0,
    eliteKills: 0,
    perfectDodges: 0,
    cratesBroken: 0,
    creditsEarned: 0,
    encirclementBreakouts: 0,
    totalDamageDealt: 0,
  };

  damageBySource: Record<string, number> = {};
  recentHits: HitRecord[] = [];
  deathRecap: DeathRecap | null = null;
  vfxEvents: VfxEvent[] = [];

  private spawnAccumulator = 0;
  private crateSpawnTimer = 6.0;
  private readonly queryScratch: number[] = [];
  private readonly bounceExclude = new Set<number>();

  constructor(config?: SimConfig) {
    this.enemies = new ObjectPool<EnemyEntity>(
      256,
      900,
      (poolIndex) => ({
        active: false,
        poolIndex,
        uid: 0,
        archetype: 'e_crawler',
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        yaw: 0,
        hp: 0,
        maxHp: 0,
        speed: 0,
        radius: 0.5,
        scale: 1,
        contactDamage: 0,
        xpValue: 0,
        knockbackResist: 0,
        isElite: false,
        isMidBoss: false,
        isBoss: false,
        isMiniCube: false,
        bossPhase: 1,
        introTimer: 0,
        phaseTransitionTimer: 0,
        attackTimer: 0,
        secondaryTimer: 0,
        telegraphTimer: 0,
        telegraphX: 0,
        telegraphZ: 0,
        chargeActiveTimer: 0,
        chargeDirX: 0,
        chargeDirZ: 0,
        hitFlashTimer: 0,
        vulnTimer: 0,
        contactCooldown: 0,
        spinPhase: 0,
      }),
      (e) => {
        e.uid = 0;
        e.archetype = 'e_crawler';
        e.x = 0;
        e.z = 0;
        e.vx = 0;
        e.vz = 0;
        e.yaw = 0;
        e.hp = 0;
        e.maxHp = 0;
        e.speed = 0;
        e.radius = 0.5;
        e.scale = 1;
        e.contactDamage = 0;
        e.xpValue = 0;
        e.knockbackResist = 0;
        e.isElite = false;
        e.isMidBoss = false;
        e.isBoss = false;
        e.isMiniCube = false;
        e.bossPhase = 1;
        e.introTimer = 0;
        e.phaseTransitionTimer = 0;
        e.attackTimer = 0;
        e.secondaryTimer = 0;
        e.telegraphTimer = 0;
        e.telegraphX = 0;
        e.telegraphZ = 0;
        e.chargeActiveTimer = 0;
        e.chargeDirX = 0;
        e.chargeDirZ = 0;
        e.hitFlashTimer = 0;
        e.vulnTimer = 0;
        e.contactCooldown = 0;
        e.spinPhase = 0;
      }
    );

    this.projectiles = new ObjectPool<PlayerProjectile>(
      128,
      512,
      (poolIndex) => ({
        active: false,
        poolIndex,
        kind: 'bit_bolt',
        sourceId: 'w_bits',
        x: 0,
        y: 0,
        z: 0,
        startX: 0,
        startY: 0,
        startZ: 0,
        targetX: 0,
        targetZ: 0,
        peakY: 4.5,
        vx: 0,
        vy: 0,
        vz: 0,
        damage: 0,
        areaRadius: 0,
        radius: 0.3,
        pierceLeft: 1,
        bouncesLeft: 0,
        elapsed: 0,
        duration: 1,
        homingEnemyUid: 0,
        spawnsSingularity: false,
        spawnsCluster: false,
        color: 0x00f0ff,
        trailX: new Float32Array(MISSILE_TRAIL_CAPACITY),
        trailY: new Float32Array(MISSILE_TRAIL_CAPACITY),
        trailZ: new Float32Array(MISSILE_TRAIL_CAPACITY),
        trailCount: 0,
        lastHitEnemyUid: -1,
      }),
      (p) => {
        p.kind = 'bit_bolt';
        p.sourceId = 'w_bits';
        p.x = 0;
        p.y = 0;
        p.z = 0;
        p.startX = 0;
        p.startY = 0;
        p.startZ = 0;
        p.targetX = 0;
        p.targetZ = 0;
        p.peakY = 4.5;
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        p.damage = 0;
        p.areaRadius = 0;
        p.radius = 0.3;
        p.pierceLeft = 1;
        p.bouncesLeft = 0;
        p.elapsed = 0;
        p.duration = 1;
        p.homingEnemyUid = 0;
        p.spawnsSingularity = false;
        p.spawnsCluster = false;
        p.color = 0x00f0ff;
        p.trailCount = 0;
        p.trailX.fill(0);
        p.trailY.fill(0);
        p.trailZ.fill(0);
        p.lastHitEnemyUid = -1;
      }
    );

    this.enemyBullets = new ObjectPool<EnemyBullet>(
      128,
      512,
      (poolIndex) => ({
        active: false,
        poolIndex,
        uid: 0,
        sourceArchetype: 'e_sniper',
        sourceName: '',
        visualKind: 'void_orb',
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        radius: 0.32,
        damage: 12,
        elapsed: 0,
        maxLife: 4,
        grazedByDash: false,
      }),
      (b) => {
        b.uid = 0;
        b.sourceArchetype = 'e_sniper';
        b.sourceName = '';
        b.visualKind = 'void_orb';
        b.x = 0;
        b.z = 0;
        b.vx = 0;
        b.vz = 0;
        b.radius = 0.32;
        b.damage = 12;
        b.elapsed = 0;
        b.maxLife = 4;
        b.grazedByDash = false;
      }
    );

    this.hazards = new ObjectPool<HazardZone>(
      32,
      128,
      (poolIndex) => ({
        active: false,
        poolIndex,
        kind: 'fusion_scorch',
        isEnemyHazard: false,
        sourceId: '',
        sourceName: '',
        x: 0,
        z: 0,
        x2: 0,
        z2: 0,
        radius: 1,
        maxRadius: 10,
        width: 1,
        expandSpeed: 0,
        pullStrength: 0,
        damage: 0,
        elapsed: 0,
        duration: 1,
        tickTimer: 0,
        telegraphTimer: 0,
        angle: 0,
        hitPlayer: false,
        grazedByDash: false,
      }),
      (h) => {
        h.kind = 'fusion_scorch';
        h.isEnemyHazard = false;
        h.sourceId = '';
        h.sourceName = '';
        h.x = 0;
        h.z = 0;
        h.x2 = 0;
        h.z2 = 0;
        h.radius = 1;
        h.maxRadius = 10;
        h.width = 1;
        h.expandSpeed = 0;
        h.pullStrength = 0;
        h.damage = 0;
        h.elapsed = 0;
        h.duration = 1;
        h.tickTimer = 0;
        h.telegraphTimer = 0;
        h.angle = 0;
        h.hitPlayer = false;
        h.grazedByDash = false;
      }
    );

    this.pickups = new ObjectPool<PickupEntity>(
      200,
      900,
      (poolIndex) => ({
        active: false,
        poolIndex,
        kind: 'xp',
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        value: 10,
        magnetized: false,
        isBossChest: false,
        bobPhase: 0,
      }),
      (p) => {
        p.kind = 'xp';
        p.x = 0;
        p.z = 0;
        p.vx = 0;
        p.vz = 0;
        p.value = 10;
        p.magnetized = false;
        p.isBossChest = false;
        p.bobPhase = 0;
      }
    );

    this.crates = new ObjectPool<CrateEntity>(
      16,
      48,
      (poolIndex) => ({
        active: false,
        poolIndex,
        uid: 0,
        x: 0,
        z: 0,
        hp: 30,
        maxHp: 30,
        radius: 0.75,
        hitFlashTimer: 0,
      }),
      (c) => {
        c.uid = 0;
        c.x = 0;
        c.z = 0;
        c.hp = 30;
        c.maxHp = 30;
        c.radius = 0.75;
        c.hitFlashTimer = 0;
      }
    );

    this.reset(config);
  }

  reset(config?: SimConfig): void {
    this.saveData = config?.saveData ?? createDefaultSave();
    this.heroId = config?.heroId ?? this.saveData.selectedHeroId ?? 'hero_zero';
    this.difficulty = config?.difficulty ?? this.saveData.selectedDifficulty ?? 'normal';
    this.rng.reset(config?.seed ?? 0x20261217);

    this.enemies.resetAll();
    this.projectiles.resetAll();
    this.enemyBullets.resetAll();
    this.hazards.resetAll();
    this.pickups.resetAll();
    this.crates.resetAll();
    this.spatialHash.clear();

    this.status = 'running';
    this.time = 0;
    this.tick = 0;
    this.bulletTimeTimer = 0;
    this.ultTimeStopTimer = 0;
    this.overclockBuffTimer = 0;
    this.eliteChestCooldown = 0;
    this.bonusPowerMult = 0;
    this.vanguardSpawned = false;
    this.omegaSpawned = false;
    this.firewallSurgeActive = false;
    this.encirclementWave1Spawned = false;
    this.encirclementWave2Spawned = false;

    this.overclockCores = 0;
    this.revivesLeft = (this.saveData.shopLevels.shop_bounty ?? 0) > 0 ? 1 : 0;
    this.rebootTriggeredCount = 0;
    this.pendingLevelUp = false;
    this.queuedLevelUps = 0;
    this.currentCards = [];
    this.eligibleEvoWeapons = [];
    this.activeEvoBaseWeaponId = null;
    this.lockedEvolutions.clear();
    this.pendingChestReward = null;
    this.cardRollSeq = 0;
    this.chestSeq = 0;
    this.uidCounter = 1;

    this.passives = {};
    this.activeSynergies.clear();
    this.droneBits = [];
    this.vfxEvents.length = 0;
    this.recentHits.length = 0;
    this.deathRecap = null;
    this.damageBySource = {};

    this.encirclement.active = false;
    this.encirclement.waveIndex = 0;

    this.stats = {
      kills: 0,
      eliteKills: 0,
      perfectDodges: 0,
      cratesBroken: 0,
      creditsEarned: 0,
      encirclementBreakouts: 0,
      totalDamageDealt: 0,
    };

    const hero = HEROES[this.heroId];
    this.weapons = [
      {
        id: hero.starterWeapon,
        baseId: hero.starterWeapon,
        level: 1,
        evolved: false,
        cooldownTimer: 0.15,
        orbitAngle: 0,
        empTimer: 1.5,
      },
    ];

    this.player.x = 0;
    this.player.z = 0;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.yaw = 0;
    this.player.dashCooldownTimer = 0;
    this.player.dashTimer = 0;
    this.player.dashGraceTimer = 0;
    this.player.dashDirX = 0;
    this.player.dashDirZ = 1;
    this.player.invulnTimer = 0;
    this.player.perfectDodgeCooldown = 0;
    this.player.ultCharge = 0;
    this.player.podRecoilTimer = 0;
    this.player.swarmProcCooldown = 0;
    this.player.level = 1;
    this.player.xp = 0;
    this.player.xpToNext = 40;

    this.recomputePlayerStats();
    this.player.hp = this.player.maxHp;
    this.syncDroneBits();

    this.spawnAccumulator = 0;
    this.crateSpawnTimer = 5.0;
  }

  recomputePlayerStats(): void {
    const hero = HEROES[this.heroId];
    const diff = DIFFICULTIES[this.difficulty];
    const shop = this.saveData.shopLevels;

    const hullBonus = (shop.shop_hull ?? 0) * SHOP_ITEM_MAP.shop_hull.perLevelBonus;
    const thrusterBonus = (shop.shop_thruster ?? 0) * SHOP_ITEM_MAP.shop_thruster.perLevelBonus;
    const magnetBonus = (shop.shop_magnet ?? 0) * SHOP_ITEM_MAP.shop_magnet.perLevelBonus;
    const bountyBonus = (shop.shop_bounty ?? 0) * SHOP_ITEM_MAP.shop_bounty.perLevelBonus;

    const nanoLv = this.passives.p_nano ?? 0;
    const phaseLv = this.passives.p_phase ?? 0;

    const hpMult = (1 + hullBonus) * (1 + nanoLv * PASSIVE_COEFFS.p_nano_hp_per_lv);
    this.player.maxHp = Math.round(hero.baseHp * hpMult);
    this.player.damageReduction = Math.min(0.55, nanoLv * PASSIVE_COEFFS.p_nano_dr_per_lv);

    const zeroSpeedTrait = this.heroId === 'hero_zero' ? HERO_TRAIT_CONSTANTS.ZERO_MOVE_SPEED_BONUS : 0;
    const magnetSpeedBonus = (shop.shop_magnet ?? 0) * 0.04;
    const buffSpeed = this.overclockBuffTimer > 0 ? 0.3 : 0;
    const speedMult =
      (1 + zeroSpeedTrait + magnetSpeedBonus + buffSpeed) *
      (1 + phaseLv * PASSIVE_COEFFS.p_phase_speed_per_lv);
    this.player.moveSpeed = Number((hero.moveSpeed * speedMult).toFixed(3));

    const dashCdr =
      phaseLv * PASSIVE_COEFFS.p_phase_dash_cdr_per_lv + thrusterBonus;
    this.player.dashCooldown = Math.max(0.45, Number((hero.dashCooldown * (1 - dashCdr)).toFixed(3)));

    const specterMagnetTrait =
      this.heroId === 'hero_specter' ? HERO_TRAIT_CONSTANTS.SPECTER_MAGNET_BONUS : 0;
    this.player.pickupRadius = Number(
      (hero.pickupRadius * (1 + specterMagnetTrait + magnetBonus)).toFixed(3)
    );

    this.player.critChance = hero.critChance;
    this.player.critMultiplier = hero.critMultiplier;
    this.creditMultiplier = diff.creditMult * (1 + bountyBonus);
  }

  getShopDamageBonus(): number {
    return (
      (this.saveData.shopLevels.shop_reactor ?? 0) * SHOP_ITEM_MAP.shop_reactor.perLevelBonus +
      this.bonusPowerMult
    );
  }

  getWeaponStats(weaponId: WeaponId, level: number) {
    const shopCdr =
      (this.saveData.shopLevels.shop_thruster ?? 0) * SHOP_ITEM_MAP.shop_thruster.perLevelBonus;
    return computeWeaponStats(weaponId, level, {
      heroId: this.heroId,
      passives: this.passives,
      activeSynergies: this.activeSynergies,
      shopDamageBonus: this.getShopDamageBonus(),
      shopCooldownBonus: shopCdr,
      overclockBuffActive: this.overclockBuffTimer > 0,
    });
  }

  syncDroneBits(): void {
    const slot = this.weapons.find((w) => w.baseId === 'w_bits');
    if (!slot) {
      this.droneBits.length = 0;
      return;
    }
    const st = this.getWeaponStats(slot.id, slot.level);
    const mode: DroneBitRuntime['mode'] =
      slot.id === 'evo_bits_valkyrie'
        ? 'valkyrie'
        : slot.id === 'evo_bits_tesla'
          ? 'tesla'
          : 'orbit';
    while (this.droneBits.length < st.count) {
      const idx = this.droneBits.length;
      const ang = (idx / Math.max(1, st.count)) * Math.PI * 2;
      this.droneBits.push({
        index: idx,
        x: this.player.x + Math.cos(ang) * 2.8,
        y: 1.15,
        z: this.player.z + Math.sin(ang) * 2.8,
        yaw: ang,
        orbitAngle: ang,
        targetEnemyUid: 0,
        mode,
      });
    }
    if (this.droneBits.length > st.count) {
      this.droneBits.length = st.count;
    }
    for (let i = 0; i < this.droneBits.length; i++) {
      this.droneBits[i].mode = mode;
    }
  }

  chooseUpgrade(cardIndex: number): boolean {
    return applyUpgradeCard(this, cardIndex);
  }

  switchEvolutionWeapon(targetBaseWeaponId: BaseWeaponId): boolean {
    return switchEvoWeapon(this, targetBaseWeaponId);
  }

  rollChestReward(isBossChest = false): PendingChestReward {
    return rollPendingChestReward(this, isBossChest);
  }

  claimChestReward(): PendingChestReward | null {
    return claimPendingChestReward(this);
  }

  healPlayer(amount: number): void {
    if (amount <= 0 || this.status !== 'running') return;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
  }

  addCredits(rawAmount: number): void {
    const gain = Math.max(1, Math.round(rawAmount));
    this.stats.creditsEarned += gain;
    this.saveData.credits += gain;
  }

  stepFrames(frames: number, input: SimInput = { moveX: 0, moveZ: 0 }): void {
    for (let i = 0; i < frames; i++) {
      if (this.status !== 'running') break;
      this.step(input, FIXED_DT);
    }
  }

  step(input: SimInput, dt = FIXED_DT): void {
    if (this.status !== 'running') return;
    if (this.pendingLevelUp || this.pendingChestReward) return;

    this.tick += 1;
    this.time += dt;

    const prevBuff = this.overclockBuffTimer > 0;
    if (this.overclockBuffTimer > 0) {
      this.overclockBuffTimer = Math.max(0, this.overclockBuffTimer - dt);
      if (prevBuff && this.overclockBuffTimer === 0) {
        this.recomputePlayerStats();
      }
    }

    if (this.bulletTimeTimer > 0) this.bulletTimeTimer = Math.max(0, this.bulletTimeTimer - dt);
    if (this.ultTimeStopTimer > 0) this.ultTimeStopTimer = Math.max(0, this.ultTimeStopTimer - dt);
    if (this.eliteChestCooldown > 0) this.eliteChestCooldown = Math.max(0, this.eliteChestCooldown - dt);

    const enemyTimeScale =
      this.ultTimeStopTimer > 0 ? 0.0 : this.bulletTimeTimer > 0 ? 0.25 : 1.0;
    const enemyDt = dt * enemyTimeScale;

    // Passive trickle ultimate charge
    this.player.ultCharge = Math.min(100, this.player.ultCharge + dt * 1.4);

    this.updatePlayerMovementAndActions(input, dt);
    this.updateTimelineMilestones();

    if (this.status !== 'running') return;

    this.rebuildSpatialHash();
    if (enemyDt > 0) {
      this.updateWaveSpawner(enemyDt);
      this.updateCrateSpawner(enemyDt);
    }

    this.updateWeapons(dt);
    this.updatePlayerProjectiles(dt);
    this.updateHazards(dt, enemyDt);

    if (enemyDt > 0) {
      this.updateEnemies(enemyDt);
      this.updateEnemyBullets(enemyDt);
    } else {
      // Still allow player dash to graze frozen/slowed bullets & melee during dash!
      this.checkDashPerfectDodgeWhileFrozen();
    }

    this.updateEncirclement(dt, enemyDt);
    this.updatePickups(dt);
    this.pruneRecentHits();
  }

  private updatePlayerMovementAndActions(input: SimInput, dt: number): void {
    const p = this.player;
    if (p.dashCooldownTimer > 0) p.dashCooldownTimer = Math.max(0, p.dashCooldownTimer - dt);
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.perfectDodgeCooldown > 0) p.perfectDodgeCooldown = Math.max(0, p.perfectDodgeCooldown - dt);
    if (p.podRecoilTimer > 0) p.podRecoilTimer = Math.max(0, p.podRecoilTimer - dt);
    if (p.swarmProcCooldown > 0) p.swarmProcCooldown = Math.max(0, p.swarmProcCooldown - dt);

    let mx = input.moveX;
    let mz = input.moveZ;
    const mag = Math.hypot(mx, mz);
    if (mag > 1e-4) {
      mx /= mag;
      mz /= mag;
      p.yaw = Math.atan2(mx, mz);
    }

    if (input.ultimate && p.ultCharge >= 100) {
      this.triggerUltimate();
    }

    if (input.dash && p.dashCooldownTimer <= 0 && p.dashTimer <= 0) {
      this.triggerDash(mx, mz);
    }

    const hero = HEROES[this.heroId];
    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vx = p.dashDirX * hero.dashSpeed;
      p.vz = p.dashDirZ * hero.dashSpeed;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (p.dashTimer === 0) {
        p.dashGraceTimer = 0.08;
      }
    } else {
      if (p.dashGraceTimer > 0) p.dashGraceTimer = Math.max(0, p.dashGraceTimer - dt);
      const targetVx = mx * p.moveSpeed;
      const targetVz = mz * p.moveSpeed;
      const accel = mag > 0.01 ? 18.0 : 14.0;
      const blend = Math.min(1, accel * dt);
      p.vx += (targetVx - p.vx) * blend;
      p.vz += (targetVz - p.vz) * blend;
      if (Math.hypot(p.vx, p.vz) < 0.02 && mag <= 0.01) {
        p.vx = 0;
        p.vz = 0;
      }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
    }
  }

  triggerDash(moveX = 0, moveZ = 0): boolean {
    const p = this.player;
    if (p.dashCooldownTimer > 0 || p.dashTimer > 0) return false;
    const hero = HEROES[this.heroId];

    let dx = moveX;
    let dz = moveZ;
    const m = Math.hypot(dx, dz);
    if (m > 1e-4) {
      dx /= m;
      dz /= m;
    } else {
      dx = Math.sin(p.yaw);
      dz = Math.cos(p.yaw);
    }

    const originX = p.x;
    const originZ = p.z;

    p.dashDirX = dx;
    p.dashDirZ = dz;
    p.yaw = Math.atan2(dx, dz);
    p.dashTimer = hero.dashDuration;
    p.dashCooldownTimer = p.dashCooldown;
    p.invulnTimer = Math.max(p.invulnTimer, hero.dashDuration + 0.08);

    this.vfxEvents.push(
      { kind: 'afterimage', x: originX, z: originZ, yaw: p.yaw, colorHex: hero.primaryColor },
      { kind: 'floor_pulse', x: originX, z: originZ, strength: 0.75, radius: 5.5, colorHex: hero.primaryColor }
    );

    // Hero Zero Trait: Phase Slash on every dash (+ Zero exclusive synergy)
    if (this.heroId === 'hero_zero') {
      const hasIaido = this.activeSynergies.has('syn_zero_iaido');
      const baseDmg = (38 + p.level * 5) * (1 + this.getShopDamageBonus()) * (hasIaido ? 1.45 : 1.0);
      const reach = hasIaido ? 6.8 : 5.2;
      this.rebuildSpatialHash();
      this.performArcSlash(
        originX + dx * 1.4,
        originZ + dz * 1.4,
        p.yaw,
        reach,
        hasIaido ? Math.PI * 1.25 : Math.PI * 0.75,
        baseDmg,
        hasIaido ? 'syn_zero_iaido' : 'trait_zero_dash',
        hero.primaryColor,
        hasIaido,
        hasIaido ? 4 : 0
      );
    }

    // Evolved Glaive Branch B: Void Iaido leaves delayed spatial blast at dash origin
    if (this.weapons.some((w) => w.id === 'evo_glaive_void')) {
      const st = this.getWeaponStats('evo_glaive_void', 6);
      const hz = this.hazards.alloc();
      if (hz) {
        hz.kind = 'void_afterimage';
        hz.isEnemyHazard = false;
        hz.sourceId = 'evo_glaive_void';
        hz.sourceName = '次元拔刀·瞬影';
        hz.x = originX;
        hz.z = originZ;
        hz.radius = st.areaRadius * 0.72;
        hz.damage = st.damage * 0.95;
        hz.duration = 0.45;
      }
    }

    // Universal Synergy: syn_afterimage fires 3 piercing blades from dash origin
    if (this.activeSynergies.has('syn_afterimage')) {
      const baseAngle = p.yaw;
      const dmg = (30 + p.level * 4) * (1 + this.getShopDamageBonus());
      for (let k = -1; k <= 1; k++) {
        const ang = baseAngle + k * 0.28;
        const proj = this.projectiles.alloc();
        if (proj) {
          proj.kind = 'afterimage_blade';
          proj.sourceId = 'syn_afterimage';
          proj.x = originX;
          proj.y = 0.9;
          proj.z = originZ;
          proj.vx = Math.sin(ang) * 26;
          proj.vz = Math.cos(ang) * 26;
          proj.damage = dmg;
          proj.radius = 0.55;
          proj.pierceLeft = 5;
          proj.duration = 0.55;
          proj.color = hero.primaryColor;
        }
      }
    }

    // Universal Synergy: syn_reflow heals & reduces cooldowns on dash
    if (this.activeSynergies.has('syn_reflow')) {
      this.applyReflowProc();
    }

    return true;
  }

  private applyReflowProc(): void {
    this.healPlayer(5);
    for (const w of this.weapons) {
      w.cooldownTimer = Math.max(0, w.cooldownTimer - 0.3);
    }
    this.player.dashCooldownTimer = Math.max(0.15, this.player.dashCooldownTimer - 0.25);
  }

  triggerPerfectDodge(dodgeX: number, dodgeZ: number): void {
    const p = this.player;
    if (p.perfectDodgeCooldown > 0) return;
    p.perfectDodgeCooldown = 0.95;
    p.invulnTimer = Math.max(p.invulnTimer, 0.45);
    this.bulletTimeTimer = 0.6;
    p.ultCharge = Math.min(100, p.ultCharge + 25);
    this.stats.perfectDodges += 1;

    if (this.activeSynergies.has('syn_reflow')) {
      this.applyReflowProc();
    }

    this.vfxEvents.push(
      { kind: 'perfect_dodge', x: dodgeX, z: dodgeZ },
      { kind: 'floor_pulse', x: dodgeX, z: dodgeZ, strength: 1.25, radius: 9.0, colorHex: 0x00f7ff }
    );
  }

  triggerUltimate(): boolean {
    const p = this.player;
    if (p.ultCharge < 100) return false;
    p.ultCharge = 0;
    p.invulnTimer = Math.max(p.invulnTimer, 0.9);
    const hero = HEROES[this.heroId];
    const dmgScale = 1 + this.getShopDamageBonus() + (this.passives.p_cap ?? 0) * PASSIVE_COEFFS.p_cap_dmg_per_lv;

    this.clearEnemyBulletsInRadius(p.x, p.z, 24);
    this.vfxEvents.push({
      kind: 'floor_pulse',
      x: p.x,
      z: p.z,
      strength: 1.6,
      radius: 18,
      colorHex: hero.primaryColor,
    });

    if (this.heroId === 'hero_zero') {
      // 超频·次元裂斩: 0.45s time-stop + 14 fullscreen 3D laser slashes + shockwave
      this.ultTimeStopTimer = 0.45;
      this.vfxEvents.push({ kind: 'ult_zero_slashes', x: p.x, z: p.z, slashCount: 14 });
      const totalDmg = (260 + p.level * 24) * dmgScale;
      this.rebuildSpatialHash();
      this.spatialHash.queryRadius(p.x, p.z, 22, this.queryScratch);
      for (let i = 0; i < this.queryScratch.length; i++) {
        const e = this.enemies.items[this.queryScratch[i]];
        if (e && e.active) {
          this.damageEnemy(e, totalDmg, 'ult_hero_zero', true, p.x, p.z, 2.5);
        }
      }
    } else if (this.heroId === 'hero_prism') {
      // 天基·棱镜歼灭炮: Giant orbital pillar + 6 360° sweeping refraction beams
      const hz = this.hazards.alloc();
      if (hz) {
        hz.kind = 'prism_orbital';
        hz.isEnemyHazard = false;
        hz.sourceId = 'ult_hero_prism';
        hz.sourceName = hero.ultName;
        hz.x = p.x;
        hz.z = p.z;
        hz.radius = 15.5;
        hz.damage = (95 + p.level * 10) * dmgScale;
        hz.duration = 2.4;
        hz.tickTimer = 0;
        hz.angle = p.yaw;
      }
      // Initial orbital pillar strike
      this.rebuildSpatialHash();
      this.spatialHash.queryRadius(p.x, p.z, 9.0, this.queryScratch);
      for (let i = 0; i < this.queryScratch.length; i++) {
        const e = this.enemies.items[this.queryScratch[i]];
        if (e && e.active) {
          this.damageEnemy(e, (190 + p.level * 18) * dmgScale, 'ult_hero_prism', true, p.x, p.z, 3.0);
        }
      }
    } else {
      // 黑客风暴·奇点过载: Voxel singularity traction + chain lightning + final EMP blast
      let cx = p.x + Math.sin(p.yaw) * 4.0;
      let cz = p.z + Math.cos(p.yaw) * 4.0;
      this.rebuildSpatialHash();
      const nearestIdx = this.spatialHash.findNearest(p.x, p.z, 12);
      if (nearestIdx !== -1) {
        const ne = this.enemies.items[nearestIdx];
        cx = ne.x;
        cz = ne.z;
      }
      const hz = this.hazards.alloc();
      if (hz) {
        hz.kind = 'specter_singularity';
        hz.isEnemyHazard = false;
        hz.sourceId = 'ult_hero_specter';
        hz.sourceName = hero.ultName;
        hz.x = cx;
        hz.z = cz;
        hz.radius = 14.0;
        hz.pullStrength = 11.5;
        hz.damage = (78 + p.level * 9) * dmgScale;
        hz.duration = 2.4;
        hz.tickTimer = 0;
      }
    }

    return true;
  }

  clearEnemyBulletsInRadius(x: number, z: number, radius: number): number {
    let cleared = 0;
    const r2 = radius * radius;
    for (let i = this.enemyBullets.activeIndices.length - 1; i >= 0; i--) {
      const b = this.enemyBullets.items[this.enemyBullets.activeIndices[i]];
      const dx = b.x - x;
      const dz = b.z - z;
      if (dx * dx + dz * dz <= r2) {
        this.enemyBullets.releaseAtActiveListPos(i);
        cleared += 1;
      }
    }
    return cleared;
  }

  private updateTimelineMilestones(): void {
    if (!this.vanguardSpawned && this.time >= TIMELINE_MILESTONES.MID_BOSS_VANGUARD_SEC) {
      this.vanguardSpawned = true;
      this.spawnBossOrMidBoss('e_vanguard', 14.0);
    }

    if (!this.omegaSpawned && this.time >= TIMELINE_MILESTONES.SECTOR_BOSS_OMEGA_SEC) {
      this.omegaSpawned = true;
      this.spawnBossOrMidBoss('boss_omega', 18.0);
    }

    if (!this.firewallSurgeActive && this.time >= TIMELINE_MILESTONES.FIREWALL_SURGE_SEC) {
      this.firewallSurgeActive = true;
    }

    if (!this.encirclementWave1Spawned && this.time >= TIMELINE_MILESTONES.ENCIRCLEMENT_WAVE_1_SEC) {
      this.encirclementWave1Spawned = true;
      this.startEncirclementRing(1);
    }

    if (!this.encirclementWave2Spawned && this.time >= TIMELINE_MILESTONES.ENCIRCLEMENT_WAVE_2_SEC) {
      this.encirclementWave2Spawned = true;
      this.startEncirclementRing(2);
    }

    if (this.time >= TIMELINE_MILESTONES.VICTORY_SEC && this.status === 'running') {
      this.status = 'victory';
      this.saveData.totalRuns += 1;
      this.saveData.victories += 1;
      this.saveData.bestSurvivalSec = Math.max(this.saveData.bestSurvivalSec, TIMELINE_MILESTONES.VICTORY_SEC);
    }
  }

  startEncirclementRing(waveIndex: number, fixedGapAngle?: number): void {
    this.encirclement.active = true;
    this.encirclement.waveIndex = waveIndex;
    this.encirclement.centerX = this.player.x;
    this.encirclement.centerZ = this.player.z;
    this.encirclement.radius = 20.0;
    this.encirclement.minRadius = 4.0;
    this.encirclement.shrinkSpeed = 2.45;
    this.encirclement.gapAngle =
      fixedGapAngle !== undefined ? fixedGapAngle : this.rng.range(-Math.PI, Math.PI);
    this.encirclement.gapHalfArc = 0.44;
  }

  private updateEncirclement(_playerDt: number, enemyDt: number): void {
    const ring = this.encirclement;
    if (!ring.active) return;

    ring.radius -= ring.shrinkSpeed * enemyDt;

    const dx = this.player.x - ring.centerX;
    const dz = this.player.z - ring.centerZ;
    const dist = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    const inGap = Math.abs(angleDiff(ang, ring.gapAngle)) <= ring.gapHalfArc;
    const isDashing = this.player.dashTimer > 0 || this.player.dashGraceTimer > 0;

    if (Math.abs(dist - ring.radius) <= 1.35 || dist >= ring.radius) {
      if (inGap && isDashing) {
        // Breakout success! +25% Ult charge & Overclock Speed/Haste buff!
        ring.active = false;
        this.player.ultCharge = Math.min(100, this.player.ultCharge + 25);
        this.overclockBuffTimer = 4.5;
        this.recomputePlayerStats();
        this.stats.encirclementBreakouts += 1;
        this.vfxEvents.push({
          kind: 'floor_pulse',
          x: this.player.x,
          z: this.player.z,
          strength: 1.5,
          radius: 14,
          colorHex: 0xffc845,
        });
        return;
      } else if (!inGap && dist >= ring.radius - 0.45) {
        // Collided with firewall laser ring
        ring.active = false;
        this.damagePlayer(24, 'matrix_encirclement', '矩阵合围防火墙', ring.centerX, ring.centerZ, 'encirclement');
        return;
      }
    }

    if (ring.radius <= ring.minRadius) {
      ring.active = false;
      if (!inGap) {
        this.damagePlayer(24, 'matrix_encirclement', '矩阵合围防火墙', ring.centerX, ring.centerZ, 'encirclement');
      }
    }
  }

  spawnBossOrMidBoss(archetype: 'e_vanguard' | 'boss_omega', safeDist = 18.0, angleOverride?: number): EnemyEntity | null {
    const ang = angleOverride !== undefined ? angleOverride : this.rng.range(0, Math.PI * 2);
    // Strict anti-face-spawn minimum distance (>= 14m for midboss, >= 16m for Omega Boss)
    const dist = Math.max(archetype === 'boss_omega' ? 16.5 : 13.5, safeDist);
    const x = this.player.x + Math.cos(ang) * dist;
    const z = this.player.z + Math.sin(ang) * dist;
    const boss = this.spawnEnemy(archetype, x, z, true);
    if (boss) {
      boss.introTimer = archetype === 'boss_omega' ? 1.2 : 0.6;
      boss.attackTimer = 1.8;
      boss.secondaryTimer = 3.2;
      this.vfxEvents.push({
        kind: 'floor_pulse',
        x,
        z,
        strength: 1.5,
        radius: 15,
        colorHex: 0xff1744,
      });
    }
    return boss;
  }

  spawnEnemy(
    archetype: EnemyArchetypeId,
    x: number,
    z: number,
    isElite = false,
    isMiniCube = false
  ): EnemyEntity | null {
    const e = this.enemies.alloc();
    if (!e) return null;
    const def = ENEMY_ARCHETYPES[archetype];
    const diff = DIFFICULTIES[this.difficulty];
    const phase = this.getCurrentWavePhase();

    e.uid = this.uidCounter++;
    e.archetype = archetype;
    e.x = x;
    e.z = z;
    e.yaw = Math.atan2(this.player.x - x, this.player.z - z);

    const miniMult = isMiniCube ? 0.45 : 1.0;
    const eliteMult = isElite && !def.isBoss && !def.isMidBoss ? 2.6 : 1.0;
    const timeScale = def.isBoss || def.isMidBoss ? 1.0 : phase.hpScale;
    let evolvedCount = 0;
    for (let i = 0; i < this.weapons.length; i++) {
      if (this.weapons[i].evolved) evolvedCount++;
    }
    const playerPowerHpScale =
      def.isBoss || def.isMidBoss
        ? 1.0
        : 1 + Math.max(0, this.player.level - 2) * 0.08 + evolvedCount * 0.16;

    e.maxHp = Math.round(
      def.maxHp * diff.enemyHpMult * timeScale * playerPowerHpScale * eliteMult * miniMult
    );
    e.hp = e.maxHp;
    e.speed = def.speed * (isMiniCube ? 1.28 : 1.0);
    e.scale = isMiniCube ? 0.58 : isElite && !def.isBoss && !def.isMidBoss ? 1.28 : 1.0;
    e.radius = def.radius * e.scale;
    e.contactDamage = Math.round(def.contactDamage * diff.enemyDmgMult * (isMiniCube ? 0.7 : 1.0));
    e.xpValue = isMiniCube ? Math.max(4, Math.round(def.xpValue * 0.4)) : def.xpValue * (isElite ? 3 : 1);
    e.knockbackResist = def.knockbackResist;
    e.isElite = isElite || Boolean(def.isMidBoss) || Boolean(def.isBoss);
    e.isMidBoss = Boolean(def.isMidBoss);
    e.isBoss = Boolean(def.isBoss);
    e.isMiniCube = isMiniCube;
    e.bossPhase = 1;
    e.attackTimer = this.rng.range(1.1, 2.4);
    e.secondaryTimer = this.rng.range(2.2, 3.8);
    e.spinPhase = this.rng.range(0, Math.PI * 2);

    return e;
  }

  spawnCrate(x: number, z: number): CrateEntity | null {
    const c = this.crates.alloc();
    if (!c) return null;
    c.uid = this.uidCounter++;
    c.x = x;
    c.z = z;
    c.maxHp = 24;
    c.hp = 24;
    c.radius = 0.75;
    c.hitFlashTimer = 0;
    return c;
  }

  spawnPickup(kind: PickupKind, x: number, z: number, value = 10, isBossChest = false): PickupEntity | null {
    const pk = this.pickups.alloc();
    if (!pk) return null;
    pk.kind = kind;
    pk.x = x;
    pk.z = z;
    pk.value = value;
    pk.isBossChest = isBossChest;
    pk.bobPhase = this.rng.range(0, Math.PI * 2);
    return pk;
  }

  private getCurrentWavePhase() {
    for (let i = WAVE_TIMELINE.length - 1; i >= 0; i--) {
      if (this.time >= WAVE_TIMELINE[i].startSec) {
        return WAVE_TIMELINE[i];
      }
    }
    return WAVE_TIMELINE[0];
  }

  private pickWaveArchetype(
    entries: Array<[EnemyArchetypeId, number]>
  ): EnemyArchetypeId {
    let totalW = 0;
    for (let i = 0; i < entries.length; i++) {
      const [arch, w] = entries[i];
      if (arch === 'e_mortar' && this.time < 40) continue;
      if (arch === 'e_pulsar' && this.time < 75) continue;
      if (arch === 'e_phantom' && this.time < 105) continue;
      if (arch === 'e_weaver' && this.time < 120) continue;
      totalW += w;
    }
    if (totalW <= 1e-6) return 'e_crawler';

    let roll = this.rng.next() * totalW;
    for (let i = 0; i < entries.length; i++) {
      const [arch, w] = entries[i];
      if (arch === 'e_mortar' && this.time < 40) continue;
      if (arch === 'e_pulsar' && this.time < 75) continue;
      if (arch === 'e_phantom' && this.time < 105) continue;
      if (arch === 'e_weaver' && this.time < 120) continue;
      if (roll <= w) return arch;
      roll -= w;
    }
    return 'e_crawler';
  }

  private updateWaveSpawner(dt: number): void {
    const phase = this.getCurrentWavePhase();
    const diff = DIFFICULTIES[this.difficulty];
    let evolvedCount = 0;
    for (let i = 0; i < this.weapons.length; i++) {
      if (this.weapons[i].evolved) evolvedCount++;
    }
    const powerScale =
      1 +
      Math.max(0, this.player.level - 1) * 0.105 +
      evolvedCount * 0.28 +
      this.activeSynergies.size * 0.12;
    const effectiveInterval = Math.max(
      0.08,
      phase.spawnInterval / (diff.spawnRateMult * powerScale)
    );
    const effectiveMaxActive = Math.min(
      520,
      Math.round(phase.maxActiveEnemies * (1 + Math.max(0, this.player.level - 1) * 0.055))
    );
    const minActiveFloor = Math.min(
      Math.floor(effectiveMaxActive * 0.65),
      Math.round(
        (12 + this.time * 0.24 + Math.max(0, this.player.level - 1) * 3.4) * diff.spawnRateMult
      )
    );

    const underFloor = this.enemies.activeCount < minActiveFloor;
    this.spawnAccumulator += underFloor ? dt * 4.2 : dt;

    const entries = Object.entries(phase.weights) as Array<[EnemyArchetypeId, number]>;
    const packSize = Math.min(4, 1 + Math.floor((this.player.level + this.time / 50) / 4));

    while (this.spawnAccumulator >= effectiveInterval) {
      this.spawnAccumulator -= effectiveInterval;
      if (this.enemies.activeCount >= effectiveMaxActive) break;

      const surgePack = this.enemies.activeCount < minActiveFloor ? packSize : 1;
      const baseAng = this.rng.range(0, Math.PI * 2);

      for (let p = 0; p < surgePack; p++) {
        if (this.enemies.activeCount >= effectiveMaxActive) break;
        const chosen = this.pickWaveArchetype(entries);
        const ang =
          surgePack > 1
            ? baseAng + (p / surgePack) * Math.PI * 2 + this.rng.range(-0.28, 0.28)
            : baseAng;
        const dist =
          surgePack > 1 || underFloor
            ? this.rng.range(12.6, 15.6)
            : this.rng.range(13.2, 16.8);
        const sx = this.player.x + Math.cos(ang) * dist;
        const sz = this.player.z + Math.sin(ang) * dist;
        const isElite = this.time > 45 && this.rng.chance(this.firewallSurgeActive ? 0.08 : 0.03);
        this.spawnEnemy(chosen, sx, sz, isElite, false);
      }
    }
  }

  private updateCrateSpawner(dt: number): void {
    this.crateSpawnTimer -= dt;
    if (this.crateSpawnTimer <= 0) {
      this.crateSpawnTimer = this.rng.range(9.5, 14.0);
      if (this.crates.activeCount < 8) {
        const ang = this.rng.range(0, Math.PI * 2);
        const dist = this.rng.range(8.5, 16.0);
        this.spawnCrate(this.player.x + Math.cos(ang) * dist, this.player.z + Math.sin(ang) * dist);
      }
    }
  }

  rebuildSpatialHash(): void {
    this.spatialHash.clear();
    const active = this.enemies.activeIndices;
    for (let i = 0; i < active.length; i++) {
      const idx = active[i];
      const e = this.enemies.items[idx];
      if (e.active && e.hp > 0) {
        this.spatialHash.insert(idx, e.x, e.z, e.radius);
      }
    }
  }

  private updateWeapons(dt: number): void {
    for (let i = 0; i < this.weapons.length; i++) {
      const slot = this.weapons[i];
      const st = this.getWeaponStats(slot.id, slot.level);

      if (slot.id === 'evo_glaive_halo') {
        slot.orbitAngle += dt * 4.8;
      } else if (slot.baseId === 'w_bits') {
        this.updateDroneBitsFormation(slot, st, dt);
      }

      slot.cooldownTimer -= dt;
      if (slot.cooldownTimer <= 0) {
        const fired = this.fireWeaponSlot(slot, st);
        slot.cooldownTimer = fired ? st.cooldown : 0.08;
      }
    }
  }

  private updateDroneBitsFormation(
    slot: WeaponSlot,
    st: ReturnType<GameSim['getWeaponStats']>,
    dt: number
  ): void {
    this.syncDroneBits();
    const n = this.droneBits.length;
    if (n === 0) return;

    const isValkyrie = slot.id === 'evo_bits_valkyrie';
    const isTesla = slot.id === 'evo_bits_tesla';
    slot.orbitAngle += dt * (isTesla ? 4.4 : 2.2);

    // Find priority high-threat target for Valkyrie formation
    let priorityEnemy: EnemyEntity | null = null;
    if (isValkyrie) {
      let bestScore = -1;
      for (let i = 0; i < this.enemies.activeIndices.length; i++) {
        const e = this.enemies.items[this.enemies.activeIndices[i]];
        const d = Math.hypot(e.x - this.player.x, e.z - this.player.z);
        if (d <= st.range) {
          const score = (e.isBoss ? 100000 : e.isMidBoss ? 50000 : e.isElite ? 10000 : 0) + e.hp - d * 8;
          if (score > bestScore) {
            bestScore = score;
            priorityEnemy = e;
          }
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const bit = this.droneBits[i];
      const ang = slot.orbitAngle + (i / n) * Math.PI * 2;
      bit.orbitAngle = ang;

      let tx: number;
      let ty: number;
      let tz: number;

      if (isValkyrie && priorityEnemy) {
        const cageR = Math.max(2.2, priorityEnemy.radius + 1.8);
        tx = priorityEnemy.x + Math.cos(ang) * cageR;
        tz = priorityEnemy.z + Math.sin(ang) * cageR;
        ty = 1.45 + Math.sin(ang * 2) * 0.25;
        bit.targetEnemyUid = priorityEnemy.uid;
      } else {
        const orbitR = isTesla ? st.areaRadius : 2.85;
        tx = this.player.x + Math.cos(ang) * orbitR;
        tz = this.player.z + Math.sin(ang) * orbitR;
        ty = 1.2 + Math.sin(ang + i) * 0.24;
        bit.targetEnemyUid = 0;
      }

      const follow = Math.min(1, dt * (isValkyrie ? 11.0 : 16.0));
      bit.x += (tx - bit.x) * follow;
      bit.y += (ty - bit.y) * follow;
      bit.z += (tz - bit.z) * follow;
      bit.yaw = ang + Math.PI * 0.5;
    }

    // Aegis Tesla Ring periodic bullet-crushing EMP pulse
    if (isTesla) {
      slot.empTimer -= dt;
      if (slot.empTimer <= 0) {
        slot.empTimer = 1.6;
        this.clearEnemyBulletsInRadius(this.player.x, this.player.z, st.areaRadius + 1.4);
        this.vfxEvents.push({
          kind: 'emp_ring',
          x: this.player.x,
          z: this.player.z,
          radius: st.areaRadius + 1.2,
          colorHex: 0x62e8ff,
        });
      }
    }
  }

  private fireWeaponSlot(slot: WeaponSlot, st: ReturnType<GameSim['getWeaponStats']>): boolean {
    const px = this.player.x;
    const pz = this.player.z;

    switch (slot.id) {
      case 'w_glaive': {
        const nearestIdx = this.spatialHash.findNearest(px, pz, st.range + 2.5);
        const baseYaw =
          nearestIdx !== -1
            ? Math.atan2(
                this.enemies.items[nearestIdx].x - px,
                this.enemies.items[nearestIdx].z - pz
              )
            : this.player.yaw;

        for (let k = 0; k < st.count; k++) {
          const offset = st.count === 1 ? 0 : (k - (st.count - 1) * 0.5) * 0.52;
          this.performArcSlash(
            px,
            pz,
            baseYaw + offset,
            st.range,
            Math.PI * 0.82,
            st.damage,
            'w_glaive',
            0x00f0ff,
            false,
            0
          );
        }
        this.damageCratesInRadius(px, pz, st.range, st.damage);
        return true;
      }

      case 'evo_glaive_halo': {
        // 3 tilted 3D high-speed laser saw rings around player
        this.spatialHash.queryRadius(px, pz, st.range, this.queryScratch);
        for (let i = 0; i < this.queryScratch.length; i++) {
          const e = this.enemies.items[this.queryScratch[i]];
          if (e && e.active) {
            this.damageEnemy(e, st.damage, 'evo_glaive_halo', false, px, pz, 0.8);
          }
        }
        this.damageCratesInRadius(px, pz, st.range, st.damage);
        return true;
      }

      case 'evo_glaive_void': {
        const nearestIdx = this.spatialHash.findNearest(px, pz, st.range + 3.0);
        const baseYaw =
          nearestIdx !== -1
            ? Math.atan2(
                this.enemies.items[nearestIdx].x - px,
                this.enemies.items[nearestIdx].z - pz
              )
            : this.player.yaw;
        // Giant cross double-slash wave
        this.performArcSlash(
          px,
          pz,
          baseYaw,
          st.range,
          Math.PI * 1.15,
          st.damage,
          'evo_glaive_void',
          0x70f8ff,
          true,
          0
        );
        this.damageCratesInRadius(px, pz, st.range, st.damage);
        return true;
      }

      case 'w_rail':
      case 'evo_rail_web': {
        const nearestIdx = this.spatialHash.findNearest(px, pz, st.range);
        if (nearestIdx === -1) return false;
        const isWeb = slot.id === 'evo_rail_web';
        for (let shot = 0; shot < st.count; shot++) {
          this.fireRefractingRail(slot.id, st, shot);
        }
        if (isWeb) {
          this.vfxEvents.push({
            kind: 'floor_pulse',
            x: px,
            z: pz,
            strength: 0.55,
            radius: 7.5,
            colorHex: 0x9d6bff,
          });
        }
        return true;
      }

      case 'evo_rail_lance': {
        const nearestIdx = this.spatialHash.findNearest(px, pz, st.range);
        if (nearestIdx === -1) return false;
        const target = this.enemies.items[nearestIdx];
        const ang = Math.atan2(target.x - px, target.z - pz);
        const endX = px + Math.sin(ang) * st.range;
        const endZ = pz + Math.cos(ang) * st.range;

        // Pierces ALL enemies along the super-thick twin-helix lance
        const halfW = st.areaRadius;
        for (let i = 0; i < this.enemies.activeIndices.length; i++) {
          const e = this.enemies.items[this.enemies.activeIndices[i]];
          const d2 = pointToSegmentDistSq(e.x, e.z, px, pz, endX, endZ);
          const hitW = halfW + e.radius;
          if (d2 <= hitW * hitW) {
            this.damageEnemy(e, st.damage, 'evo_rail_lance', false, px, pz, 1.8);
          }
        }
        this.damageCratesAlongSegment(px, pz, endX, endZ, halfW, st.damage);

        // Leaves ionized ground burn strip
        const hz = this.hazards.alloc();
        if (hz) {
          hz.kind = 'fusion_scorch';
          hz.isEnemyHazard = false;
          hz.sourceId = 'evo_rail_lance';
          hz.sourceName = '聚变贯穿枪';
          hz.x = px;
          hz.z = pz;
          hz.x2 = endX;
          hz.z2 = endZ;
          hz.width = halfW * 0.9;
          hz.damage = st.damage * 0.28;
          hz.duration = st.duration;
          hz.tickTimer = 0.2;
        }

        this.vfxEvents.push(
          {
            kind: 'rail_beam',
            points: [
              { x: px, y: 1.05, z: pz },
              { x: endX, y: 0.6, z: endZ },
            ],
            width: halfW,
            colorHex: 0x00ffe0,
            isHelix: true,
          },
          {
            kind: 'floor_pulse',
            x: (px + endX) * 0.5,
            z: (pz + endZ) * 0.5,
            strength: 0.95,
            radius: 10,
            colorHex: 0x00ffe0,
          }
        );
        return true;
      }

      case 'w_bits':
      case 'evo_bits_valkyrie': {
        if (this.droneBits.length === 0) return false;
        let anyFired = false;
        for (let i = 0; i < this.droneBits.length; i++) {
          const bit = this.droneBits[i];
          const targetIdx = this.spatialHash.findNearest(bit.x, bit.z, st.range);
          if (targetIdx === -1) continue;
          const target = this.enemies.items[targetIdx];
          const dx = target.x - bit.x;
          const dz = target.z - bit.z;
          const dist = Math.max(0.01, Math.hypot(dx, dz));
          const proj = this.projectiles.alloc();
          if (proj) {
            proj.kind = 'bit_bolt';
            proj.sourceId = slot.id;
            proj.x = bit.x;
            proj.y = bit.y;
            proj.z = bit.z;
            proj.vx = (dx / dist) * st.projectileSpeed;
            proj.vz = (dz / dist) * st.projectileSpeed;
            proj.damage = st.damage;
            proj.radius = 0.34;
            proj.pierceLeft = st.pierce;
            proj.duration = st.duration;
            proj.color = 0x38f8ff;
            bit.yaw = Math.atan2(dx, dz);
            anyFired = true;
          }
        }
        return anyFired;
      }

      case 'evo_bits_tesla': {
        // Jagged 3D lightning chain connecting orbiting drones + arcing to enemies in ring
        const pts: Array<{ x: number; y: number; z: number }> = [];
        for (let i = 0; i < this.droneBits.length; i++) {
          const b = this.droneBits[i];
          pts.push({ x: b.x, y: b.y, z: b.z });
        }
        if (pts.length > 1) {
          pts.push({ ...pts[0] });
          this.vfxEvents.push({ kind: 'lightning_chain', points: pts, colorHex: 0x62e8ff });
        }
        this.spatialHash.queryRadius(px, pz, st.areaRadius + 1.1, this.queryScratch);
        for (let i = 0; i < this.queryScratch.length; i++) {
          const e = this.enemies.items[this.queryScratch[i]];
          if (e && e.active) {
            this.damageEnemy(e, st.damage, 'evo_bits_tesla', false, px, pz, 0.45);
          }
        }
        this.damageCratesInRadius(px, pz, st.areaRadius + 0.8, st.damage);
        return true;
      }

      case 'w_missile':
      case 'evo_missile_apoc':
      case 'evo_missile_cluster': {
        const nearestIdx = this.spatialHash.findNearest(px, pz, st.range);
        if (nearestIdx === -1 && this.crates.activeCount === 0) return false;
        this.player.podRecoilTimer = 0.22;

        const activeEnemyCount = this.enemies.activeCount;
        for (let m = 0; m < st.count; m++) {
          let tx: number;
          let tz: number;
          let targetUid = 0;
          if (activeEnemyCount > 0) {
            const pickPos = (m + this.rng.int(0, activeEnemyCount - 1)) % activeEnemyCount;
            const e = this.enemies.items[this.enemies.activeIndices[pickPos]];
            const d = Math.hypot(e.x - px, e.z - pz);
            if (d <= st.range * 1.15) {
              tx = e.x + this.rng.range(-0.6, 0.6);
              tz = e.z + this.rng.range(-0.6, 0.6);
              targetUid = e.uid;
            } else if (nearestIdx !== -1) {
              const ne = this.enemies.items[nearestIdx];
              tx = ne.x + this.rng.range(-0.9, 0.9);
              tz = ne.z + this.rng.range(-0.9, 0.9);
              targetUid = ne.uid;
            } else {
              const ang = (m / st.count) * Math.PI * 2;
              tx = px + Math.cos(ang) * 5.0;
              tz = pz + Math.sin(ang) * 5.0;
            }
          } else {
            const c = this.crates.items[this.crates.activeIndices[0]];
            tx = c ? c.x : px + Math.sin(this.player.yaw) * 5;
            tz = c ? c.z : pz + Math.cos(this.player.yaw) * 5;
          }

          const side = m % 2 === 0 ? -0.45 : 0.45;
          const sx = px + Math.cos(this.player.yaw) * side;
          const sz = pz - Math.sin(this.player.yaw) * side;
          this.launchZenithMissile(
            slot.id,
            'zenith_missile',
            sx,
            1.28,
            sz,
            tx,
            tz,
            slot.id === 'evo_missile_apoc' ? 4.9 : 4.55,
            st.duration + m * 0.03,
            st.damage,
            st.areaRadius,
            targetUid,
            slot.id === 'evo_missile_apoc',
            slot.id === 'evo_missile_cluster',
            slot.id === 'evo_missile_cluster' ? 0xffcf40 : 0xffa826
          );
        }
        return true;
      }
    }
    return false;
  }

  private launchZenithMissile(
    sourceId: string,
    kind: 'zenith_missile' | 'cluster_sub' | 'swarm_micro',
    startX: number,
    startY: number,
    startZ: number,
    targetX: number,
    targetZ: number,
    peakY: number,
    duration: number,
    damage: number,
    areaRadius: number,
    homingEnemyUid: number,
    spawnsSingularity: boolean,
    spawnsCluster: boolean,
    color: number
  ): PlayerProjectile | null {
    const proj = this.projectiles.alloc();
    if (!proj) return null;
    proj.kind = kind;
    proj.sourceId = sourceId;
    proj.startX = startX;
    proj.startY = startY;
    proj.startZ = startZ;
    proj.x = startX;
    proj.y = startY;
    proj.z = startZ;
    proj.targetX = targetX;
    proj.targetZ = targetZ;
    proj.peakY = peakY;
    proj.duration = Math.max(0.22, duration);
    proj.damage = damage;
    proj.areaRadius = areaRadius;
    proj.homingEnemyUid = homingEnemyUid;
    proj.spawnsSingularity = spawnsSingularity;
    proj.spawnsCluster = spawnsCluster;
    proj.color = color;
    proj.trailX[0] = startX;
    proj.trailY[0] = startY;
    proj.trailZ[0] = startZ;
    proj.trailCount = 1;
    return proj;
  }

  private fireRefractingRail(
    sourceId: 'w_rail' | 'evo_rail_web',
    st: ReturnType<GameSim['getWeaponStats']>,
    shotIndex: number
  ): void {
    this.bounceExclude.clear();
    let curX = this.player.x;
    let curZ = this.player.z;

    // Offset second beam target selection slightly if multi-beam
    if (shotIndex > 0) {
      const first = this.spatialHash.findNearest(curX, curZ, st.range);
      if (first !== -1 && this.enemies.activeCount > 1) {
        this.bounceExclude.add(first);
      }
    }

    const firstIdx = this.spatialHash.findNearest(curX, curZ, st.range, this.bounceExclude);
    this.bounceExclude.clear();
    if (firstIdx === -1) return;

    const firstTarget = this.enemies.items[firstIdx];
    const mDx = firstTarget.x - curX;
    const mDz = firstTarget.z - curZ;
    const mDist = Math.max(0.01, Math.hypot(mDx, mDz));
    const muzzleOffset = Math.min(0.75, mDist * 0.4);

    const hasDiffraction = this.activeSynergies.has('syn_prism_diffraction');
    const isWeb = sourceId === 'evo_rail_web';
    const maxHops = 1 + st.bounces;
    const beamPoints: Array<{ x: number; y: number; z: number }> = [
      {
        x: curX + (mDx / mDist) * muzzleOffset,
        y: 1.05,
        z: curZ + (mDz / mDist) * muzzleOffset,
      },
    ];
    const hitEnemies: EnemyEntity[] = [];

    let nextIdx = firstIdx;
    let curDamage = st.damage;

    for (let hop = 0; hop < maxHops && nextIdx !== -1; hop++) {
      const target = this.enemies.items[nextIdx];
      if (!target || !target.active) break;

      this.bounceExclude.add(nextIdx);
      beamPoints.push({ x: target.x, y: 0.9, z: target.z });
      hitEnemies.push(target);

      this.damageEnemy(target, curDamage, sourceId, false, curX, curZ, 1.1);
      curX = target.x;
      curZ = target.z;

      if (hasDiffraction) {
        curDamage *= 1.15;
      } else {
        curDamage *= isWeb ? 0.96 : 0.88;
      }

      nextIdx = this.spatialHash.findNearest(curX, curZ, isWeb ? 11.5 : 8.5, this.bounceExclude);
    }

    // Spectrum Constellation Web cross-links between refracted nodes!
    if (isWeb && hitEnemies.length >= 3) {
      const firstHit = hitEnemies[0];
      const lastHit = hitEnemies[hitEnemies.length - 1];
      beamPoints.push({ x: firstHit.x, y: 0.9, z: firstHit.z });
      for (const he of hitEnemies) {
        if (he.active && he.hp > 0) {
          this.damageEnemy(he, st.damage * 0.25, sourceId, false, lastHit.x, lastHit.z, 0.4);
        }
      }
    }

    // Terminal optical starburst with syn_prism_diffraction
    if (hasDiffraction && beamPoints.length > 1) {
      const endPt = beamPoints[beamPoints.length - 1];
      this.spatialHash.queryRadius(endPt.x, endPt.z, 2.8, this.queryScratch);
      for (let i = 0; i < this.queryScratch.length; i++) {
        const e = this.enemies.items[this.queryScratch[i]];
        if (e && e.active) {
          this.damageEnemy(e, st.damage * 0.45, 'syn_prism_diffraction', false, endPt.x, endPt.z, 0.8);
        }
      }
      this.vfxEvents.push({
        kind: 'explosion',
        x: endPt.x,
        y: 0.8,
        z: endPt.z,
        radius: 2.8,
        colorHex: 0xb366ff,
      });
    }

    this.vfxEvents.push({
      kind: 'rail_beam',
      points: beamPoints,
      width: st.areaRadius * 0.35,
      colorHex: isWeb ? 0x9d6bff : 0x38f8ff,
    });
  }

  private performArcSlash(
    cx: number,
    cz: number,
    yaw: number,
    radius: number,
    arcAngle: number,
    damage: number,
    sourceId: string,
    colorHex: number,
    isCross: boolean,
    ultChargePerHit: number
  ): number {
    this.vfxEvents.push({
      kind: 'glaive_slash',
      x: cx,
      z: cz,
      angle: yaw,
      radius,
      arcAngle,
      colorHex,
      isCross,
    });

    let hits = 0;
    const halfArc = arcAngle * 0.5;
    this.spatialHash.queryRadius(cx, cz, radius, this.queryScratch);
    for (let i = 0; i < this.queryScratch.length; i++) {
      const e = this.enemies.items[this.queryScratch[i]];
      if (!e || !e.active) continue;
      const ang = Math.atan2(e.x - cx, e.z - cz);
      if (isCross || Math.abs(angleDiff(ang, yaw)) <= halfArc + 0.25) {
        this.damageEnemy(e, damage, sourceId, false, cx, cz, 2.2);
        hits += 1;
        if (ultChargePerHit > 0) {
          this.player.ultCharge = Math.min(100, this.player.ultCharge + ultChargePerHit);
        }
      }
    }
    return hits;
  }

  private updatePlayerProjectiles(dt: number): void {
    for (let i = this.projectiles.activeIndices.length - 1; i >= 0; i--) {
      const p = this.projectiles.items[this.projectiles.activeIndices[i]];
      p.elapsed += dt;

      if (p.kind === 'zenith_missile' || p.kind === 'cluster_sub' || p.kind === 'swarm_micro') {
        const t = Math.min(1, p.elapsed / p.duration);

        // Gentle homing update during ascent/midflight if target alive
        if (p.homingEnemyUid > 0 && t < 0.78) {
          const target = this.findActiveEnemyByUid(p.homingEnemyUid);
          if (target) {
            const track = dt * 6.5;
            p.targetX += (target.x - p.targetX) * Math.min(1, track);
            p.targetZ += (target.z - p.targetZ) * Math.min(1, track);
          }
        }

        // True 3D parabolic zenith trajectory reaching peakY >= 4.5m at t = 0.5!
        p.x = p.startX + (p.targetX - p.startX) * t;
        p.z = p.startZ + (p.targetZ - p.startZ) * t;
        const groundLerpY = p.startY * (1 - t);
        const arch = 4 * t * (1 - t) * (p.peakY - p.startY * 0.5);
        p.y = Math.max(0.05, groundLerpY + arch);

        // Record zero-alloc ring trail
        if (p.trailCount < MISSILE_TRAIL_CAPACITY) {
          p.trailX[p.trailCount] = p.x;
          p.trailY[p.trailCount] = p.y;
          p.trailZ[p.trailCount] = p.z;
          p.trailCount += 1;
        } else {
          p.trailX.copyWithin(0, 1);
          p.trailY.copyWithin(0, 1);
          p.trailZ.copyWithin(0, 1);
          p.trailX[MISSILE_TRAIL_CAPACITY - 1] = p.x;
          p.trailY[MISSILE_TRAIL_CAPACITY - 1] = p.y;
          p.trailZ[MISSILE_TRAIL_CAPACITY - 1] = p.z;
        }

        // Quantum Cluster Matrix splits at zenith (t >= 0.54, y ~ 4.5m) into 3 bouncing EMP sub-munitions!
        if (p.spawnsCluster && t >= 0.54) {
          p.spawnsCluster = false;
          for (let s = 0; s < 3; s++) {
            const ang = (s / 3) * Math.PI * 2 + this.rng.range(0, 0.8);
            const spread = this.rng.range(1.8, 3.6);
            this.launchZenithMissile(
              p.sourceId,
              'cluster_sub',
              p.x,
              p.y,
              p.z,
              p.targetX + Math.cos(ang) * spread,
              p.targetZ + Math.sin(ang) * spread,
              p.y + 0.4,
              0.38,
              p.damage * 0.58,
              p.areaRadius * 0.82,
              0,
              false,
              false,
              0xffcf40
            );
          }
        }

        if (t >= 1) {
          this.detonateMissileImpact(p);
          this.projectiles.releaseAtActiveListPos(i);
        }
      } else {
        // Linear pulse bolts & afterimage blades
        p.x += p.vx * dt;
        p.z += p.vz * dt;

        let consumed = false;
        this.spatialHash.queryRadius(p.x, p.z, p.radius, this.queryScratch);
        for (let k = 0; k < this.queryScratch.length; k++) {
          const e = this.enemies.items[this.queryScratch[k]];
          if (!e || !e.active || e.uid === p.lastHitEnemyUid) continue;
          p.lastHitEnemyUid = e.uid;
          this.damageEnemy(e, p.damage, p.sourceId, false, p.x - p.vx * 0.05, p.z - p.vz * 0.05, 0.65);
          p.pierceLeft -= 1;
          if (p.pierceLeft <= 0) {
            consumed = true;
            break;
          }
        }

        if (!consumed) {
          this.damageCratesInRadius(p.x, p.z, p.radius + 0.2, p.damage);
        }

        if (consumed || p.elapsed >= p.duration) {
          this.projectiles.releaseAtActiveListPos(i);
        }
      }
    }
  }

  private detonateMissileImpact(p: PlayerProjectile): void {
    const ix = p.targetX;
    const iz = p.targetZ;
    const applyHiveVuln =
      this.activeSynergies.has('syn_specter_hive') &&
      (p.kind === 'zenith_missile' || p.kind === 'cluster_sub' || p.kind === 'swarm_micro');

    this.spatialHash.queryRadius(ix, iz, p.areaRadius, this.queryScratch);
    for (let i = 0; i < this.queryScratch.length; i++) {
      const e = this.enemies.items[this.queryScratch[i]];
      if (!e || !e.active) continue;
      if (applyHiveVuln) {
        e.vulnTimer = Math.max(e.vulnTimer, 3.5);
      }
      this.damageEnemy(e, p.damage, p.sourceId, false, ix, iz, 1.35);
    }

    this.damageCratesInRadius(ix, iz, p.areaRadius, p.damage);

    if (p.kind === 'cluster_sub') {
      this.clearEnemyBulletsInRadius(ix, iz, p.areaRadius * 0.9);
    }

    if (p.spawnsSingularity || this.activeSynergies.has('syn_vortex')) {
      // Spawn mini traction singularity (cap count to prevent pool spam)
      if (this.hazards.activeCount < 42) {
        const hz = this.hazards.alloc();
        if (hz) {
          hz.kind = 'mini_singularity';
          hz.isEnemyHazard = false;
          hz.sourceId = p.spawnsSingularity ? 'evo_missile_apoc' : 'syn_vortex';
          hz.sourceName = '奇点牵引场';
          hz.x = ix;
          hz.z = iz;
          hz.radius = p.spawnsSingularity ? 4.2 : 3.2;
          hz.pullStrength = p.spawnsSingularity ? 7.5 : 5.2;
          hz.damage = p.damage * 0.22;
          hz.duration = p.spawnsSingularity ? 1.15 : 0.75;
          hz.tickTimer = 0.25;
        }
      }
    }

    this.vfxEvents.push(
      { kind: 'explosion', x: ix, y: 0.15, z: iz, radius: p.areaRadius, colorHex: p.color },
      { kind: 'floor_pulse', x: ix, z: iz, strength: 0.7, radius: p.areaRadius * 2.1, colorHex: p.color }
    );
  }

  private updateHazards(playerDt: number, enemyDt: number): void {
    const isDashing = this.player.dashTimer > 0 || this.player.dashGraceTimer > 0;

    for (let i = this.hazards.activeIndices.length - 1; i >= 0; i--) {
      const hz = this.hazards.items[this.hazards.activeIndices[i]];
      const dt = hz.isEnemyHazard ? enemyDt : playerDt;
      hz.elapsed += dt;

      if (hz.kind === 'void_afterimage') {
        if (hz.elapsed >= hz.duration) {
          this.spatialHash.queryRadius(hz.x, hz.z, hz.radius, this.queryScratch);
          for (let k = 0; k < this.queryScratch.length; k++) {
            const e = this.enemies.items[this.queryScratch[k]];
            if (e && e.active) {
              this.damageEnemy(e, hz.damage, hz.sourceId, false, hz.x, hz.z, 2.0);
            }
          }
          this.vfxEvents.push(
            { kind: 'explosion', x: hz.x, y: 0.5, z: hz.z, radius: hz.radius, colorHex: 0x70f8ff },
            { kind: 'floor_pulse', x: hz.x, z: hz.z, strength: 0.9, radius: hz.radius * 2, colorHex: 0x70f8ff }
          );
          this.hazards.releaseAtActiveListPos(i);
        }
        continue;
      }

      if (hz.kind === 'fusion_scorch') {
        hz.tickTimer -= dt;
        if (hz.tickTimer <= 0) {
          hz.tickTimer = 0.25;
          const hitW = hz.width;
          for (let k = 0; k < this.enemies.activeIndices.length; k++) {
            const e = this.enemies.items[this.enemies.activeIndices[k]];
            const d2 = pointToSegmentDistSq(e.x, e.z, hz.x, hz.z, hz.x2, hz.z2);
            const r = hitW + e.radius;
            if (d2 <= r * r) {
              this.damageEnemy(e, hz.damage, hz.sourceId, false, e.x, e.z, 0.1);
            }
          }
        }
      } else if (hz.kind === 'mini_singularity' || hz.kind === 'specter_singularity') {
        // Pull enemies toward singularity center
        this.spatialHash.queryRadius(hz.x, hz.z, hz.radius, this.queryScratch);
        for (let k = 0; k < this.queryScratch.length; k++) {
          const e = this.enemies.items[this.queryScratch[k]];
          if (!e || !e.active) continue;
          const dx = hz.x - e.x;
          const dz = hz.z - e.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.35) {
            const pull = hz.pullStrength * (1 - e.knockbackResist * 0.65) * dt;
            e.x += (dx / dist) * pull;
            e.z += (dz / dist) * pull;
          }
        }

        hz.tickTimer -= dt;
        if (hz.tickTimer <= 0) {
          hz.tickTimer = 0.3;
          const chainPts: Array<{ x: number; y: number; z: number }> = [
            { x: hz.x, y: 1.4, z: hz.z },
          ];
          for (let k = 0; k < this.queryScratch.length; k++) {
            const e = this.enemies.items[this.queryScratch[k]];
            if (e && e.active) {
              this.damageEnemy(e, hz.damage, hz.sourceId, hz.kind === 'specter_singularity', hz.x, hz.z, 0);
              if (hz.kind === 'specter_singularity' && chainPts.length < 8) {
                chainPts.push({ x: e.x, y: 0.9, z: e.z });
              }
            }
          }
          if (chainPts.length > 1) {
            this.vfxEvents.push({ kind: 'lightning_chain', points: chainPts, colorHex: 0xc084fc });
          }
        }

        if (hz.kind === 'specter_singularity' && hz.elapsed >= hz.duration) {
          // Final massive EMP detonation
          this.clearEnemyBulletsInRadius(hz.x, hz.z, hz.radius + 4);
          this.spatialHash.queryRadius(hz.x, hz.z, hz.radius, this.queryScratch);
          for (let k = 0; k < this.queryScratch.length; k++) {
            const e = this.enemies.items[this.queryScratch[k]];
            if (e && e.active) {
              this.damageEnemy(e, hz.damage * 2.8, hz.sourceId, true, hz.x, hz.z, 3.0);
            }
          }
          this.vfxEvents.push(
            { kind: 'emp_ring', x: hz.x, z: hz.z, radius: hz.radius, colorHex: 0xffb02e },
            { kind: 'floor_pulse', x: hz.x, z: hz.z, strength: 1.5, radius: hz.radius * 1.4, colorHex: 0xa855f7 }
          );
        }
      } else if (hz.kind === 'prism_orbital') {
        hz.angle += dt * 3.2;
        hz.x = this.player.x;
        hz.z = this.player.z;
        hz.tickTimer -= dt;
        if (hz.tickTimer <= 0) {
          hz.tickTimer = 0.22;
          this.clearEnemyBulletsInRadius(hz.x, hz.z, 10);
          this.spatialHash.queryRadius(hz.x, hz.z, hz.radius, this.queryScratch);
          for (let k = 0; k < this.queryScratch.length; k++) {
            const e = this.enemies.items[this.queryScratch[k]];
            if (e && e.active) {
              this.damageEnemy(e, hz.damage, hz.sourceId, true, hz.x, hz.z, 1.0);
            }
          }
        }
      } else if (hz.kind === 'boss_shockwave') {
        hz.radius += hz.expandSpeed * dt;
        const dist = Math.hypot(this.player.x - hz.x, this.player.z - hz.z);
        const band = hz.width + this.player.radius;
        if (Math.abs(dist - hz.radius) <= band + (isDashing ? 0.85 : 0)) {
          if (isDashing && !hz.grazedByDash) {
            hz.grazedByDash = true;
            this.triggerPerfectDodge(this.player.x, this.player.z);
          } else if (!isDashing && !hz.hitPlayer) {
            hz.hitPlayer = true;
            this.damagePlayer(hz.damage, hz.sourceId, hz.sourceName, hz.x, hz.z, 'shockwave');
          }
        }
        if (hz.radius >= hz.maxRadius) {
          this.hazards.releaseAtActiveListPos(i);
          continue;
        }
      } else if (hz.kind === 'weaver_laser') {
        if (hz.telegraphTimer > 0) {
          hz.telegraphTimer = Math.max(0, hz.telegraphTimer - dt);
        } else {
          const d2 = pointToSegmentDistSq(
            this.player.x,
            this.player.z,
            hz.x,
            hz.z,
            hz.x2,
            hz.z2
          );
          const hitR = hz.width + this.player.radius;
          if (d2 <= (hitR + (isDashing ? 0.7 : 0)) ** 2) {
            if (isDashing && !hz.grazedByDash) {
              hz.grazedByDash = true;
              this.triggerPerfectDodge(this.player.x, this.player.z);
            } else if (!isDashing && hz.tickTimer <= 0) {
              hz.tickTimer = 0.55;
              this.damagePlayer(hz.damage, hz.sourceId, hz.sourceName, hz.x, hz.z, 'laser');
            }
          }
          if (hz.tickTimer > 0) hz.tickTimer -= dt;
        }
      } else if (hz.kind === 'mortar_strike') {
        if (hz.elapsed >= hz.duration) {
          const dImpact = Math.hypot(this.player.x - hz.x2, this.player.z - hz.z2);
          if (isDashing && dImpact <= hz.radius + this.player.radius + 0.85) {
            this.triggerPerfectDodge(this.player.x, this.player.z);
          } else if (!isDashing && dImpact <= hz.radius + this.player.radius) {
            this.damagePlayer(hz.damage, hz.sourceId, hz.sourceName, hz.x2, hz.z2, 'hazard');
          }

          this.vfxEvents.push(
            { kind: 'explosion', x: hz.x2, y: 0.2, z: hz.z2, radius: hz.radius, colorHex: 0xff2244 },
            { kind: 'floor_pulse', x: hz.x2, z: hz.z2, strength: 0.85, radius: hz.radius * 2.1, colorHex: 0xff2244 }
          );

          const pool = this.hazards.alloc();
          if (pool) {
            pool.kind = 'magma_pool';
            pool.isEnemyHazard = true;
            pool.sourceId = hz.sourceId;
            pool.sourceName = hz.sourceName;
            pool.x = hz.x2;
            pool.z = hz.z2;
            pool.radius = 2.25;
            pool.damage = Math.round(14 * DIFFICULTIES[this.difficulty].enemyDmgMult);
            pool.duration = 3.6;
            pool.tickTimer = 0.15;
          }

          this.hazards.releaseAtActiveListPos(i);
          continue;
        }
      } else if (hz.kind === 'magma_pool') {
        if (hz.tickTimer > 0) hz.tickTimer -= dt;
        const dPool = Math.hypot(this.player.x - hz.x, this.player.z - hz.z);
        if (dPool <= hz.radius + this.player.radius + (isDashing ? 0.55 : 0)) {
          if (isDashing && !hz.grazedByDash) {
            hz.grazedByDash = true;
            this.triggerPerfectDodge(this.player.x, this.player.z);
          } else if (!isDashing && dPool <= hz.radius + this.player.radius && hz.tickTimer <= 0) {
            hz.tickTimer = 0.45;
            this.damagePlayer(hz.damage, hz.sourceId, hz.sourceName, hz.x, hz.z, 'hazard');
          }
        }
      } else if (hz.kind === 'pulsar_charge') {
        const owner = hz.angle > 0 ? this.findActiveEnemyByUid(Math.round(hz.angle)) : null;
        if (owner) {
          hz.x = owner.x;
          hz.z = owner.z;
        } else if (hz.angle > 0) {
          this.hazards.releaseAtActiveListPos(i);
          continue;
        }
      } else if (hz.kind === 'phantom_sigil') {
        if (hz.angle > 0 && !this.findActiveEnemyByUid(Math.round(hz.angle))) {
          this.hazards.releaseAtActiveListPos(i);
          continue;
        }
      }

      if (hz.elapsed >= hz.duration) {
        this.hazards.releaseAtActiveListPos(i);
      }
    }
  }

  private updateEnemies(dt: number): void {
    const px = this.player.x;
    const pz = this.player.z;
    const isDashing = this.player.dashTimer > 0 || this.player.dashGraceTimer > 0;

    for (let i = this.enemies.activeIndices.length - 1; i >= 0; i--) {
      const e = this.enemies.items[this.enemies.activeIndices[i]];
      if (!e.active) continue;

      if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
      if (e.vulnTimer > 0) e.vulnTimer = Math.max(0, e.vulnTimer - dt);
      if (e.contactCooldown > 0) e.contactCooldown = Math.max(0, e.contactCooldown - dt);
      e.spinPhase += dt * (e.isMiniCube ? 5.5 : 2.8);

      if (e.introTimer > 0) {
        e.introTimer = Math.max(0, e.introTimer - dt);
        continue;
      }

      if (e.phaseTransitionTimer > 0) {
        e.phaseTransitionTimer = Math.max(0, e.phaseTransitionTimer - dt);
        continue;
      }

      const dx = px - e.x;
      const dz = pz - e.z;
      const dist = Math.max(0.001, Math.hypot(dx, dz));
      const dirX = dx / dist;
      const dirZ = dz / dist;

      // Archetype specific AI
      if (e.archetype === 'e_sniper') {
        if (e.telegraphTimer > 0) {
          if (dist > 14.5) {
            e.telegraphTimer = 0;
            e.attackTimer = 0.75;
          } else {
            e.yaw = Math.atan2(e.telegraphX - e.x, e.telegraphZ - e.z);
            e.telegraphTimer -= dt;
            if (e.telegraphTimer <= 0) {
              const aimDx = e.telegraphX - e.x;
              const aimDz = e.telegraphZ - e.z;
              const aimDist = Math.max(0.01, Math.hypot(aimDx, aimDz));
              this.spawnEnemyBullet(
                'e_sniper',
                ENEMY_ARCHETYPES.e_sniper.name,
                e.x,
                e.z,
                (aimDx / aimDist) * 16.5,
                (aimDz / aimDist) * 16.5,
                0.34,
                Math.round(18 * DIFFICULTIES[this.difficulty].enemyDmgMult),
                3.5,
                'lance'
              );
              e.attackTimer = 2.8;
            }
          }
        } else {
          // Strict on-screen caster gate: advance until visibly inside combat viewport!
          const onScreen =
            dist <= 11.8 && Math.abs(e.x - px) <= 11.5 && Math.abs(e.z - pz) <= 9.2;
          const moveSign = !onScreen || dist > 9.6 ? 1 : dist < 6.6 ? -0.65 : 0.15;
          e.vx = dirX * e.speed * moveSign;
          e.vz = dirZ * e.speed * moveSign;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          e.yaw = Math.atan2(dirX, dirZ);

          e.attackTimer -= dt;
          const nowOnScreen =
            Math.hypot(px - e.x, pz - e.z) <= 11.8 &&
            Math.abs(e.x - px) <= 11.5 &&
            Math.abs(e.z - pz) <= 9.2;
          if (e.attackTimer <= 0 && nowOnScreen) {
            e.telegraphTimer = 1.05;
            e.telegraphX = px;
            e.telegraphZ = pz;
          }
        }
      } else if (e.archetype === 'e_interceptor') {
        if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          if (e.telegraphTimer <= 0) {
            e.chargeActiveTimer = 0.58;
          }
        } else if (e.chargeActiveTimer > 0) {
          e.chargeActiveTimer -= dt;
          const chargeSpd = e.speed * 4.05;
          e.vx = e.chargeDirX * chargeSpd;
          e.vz = e.chargeDirZ * chargeSpd;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          e.yaw = Math.atan2(e.chargeDirX, e.chargeDirZ);
          if (e.chargeActiveTimer <= 0) {
            e.attackTimer = 2.6;
          }
        } else {
          e.vx = dirX * e.speed;
          e.vz = dirZ * e.speed;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          e.yaw = Math.atan2(dirX, dirZ);

          e.attackTimer -= dt;
          if (e.attackTimer <= 0 && dist <= 10.8) {
            e.telegraphTimer = 0.85;
            e.chargeDirX = dirX;
            e.chargeDirZ = dirZ;
            e.telegraphX = e.x + dirX * 9.2;
            e.telegraphZ = e.z + dirZ * 9.2;
          }
        }
      } else if (e.archetype === 'e_weaver') {
        const moveSign = dist > 9.0 ? 1 : 0.2;
        e.vx = dirX * e.speed * moveSign - dirZ * e.speed * 0.45;
        e.vz = dirZ * e.speed * moveSign + dirX * e.speed * 0.45;
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        e.yaw = Math.atan2(dirX, dirZ);

        e.attackTimer -= dt;
        if (e.attackTimer <= 0 && dist <= 11.5) {
          e.attackTimer = 4.2;
          const perpX = -dirZ;
          const perpZ = dirX;
          const anchorX = px * 0.72 + e.x * 0.28;
          const anchorZ = pz * 0.72 + e.z * 0.28;
          const hz = this.hazards.alloc();
          if (hz) {
            hz.kind = 'weaver_laser';
            hz.isEnemyHazard = true;
            hz.sourceId = 'e_weaver';
            hz.sourceName = ENEMY_ARCHETYPES.e_weaver.name;
            hz.x = anchorX - perpX * 3.1;
            hz.z = anchorZ - perpZ * 3.1;
            hz.x2 = anchorX + perpX * 3.1;
            hz.z2 = anchorZ + perpZ * 3.1;
            hz.width = 0.48;
            hz.damage = Math.round(17 * DIFFICULTIES[this.difficulty].enemyDmgMult);
            hz.telegraphTimer = 0.95;
            hz.duration = 2.8;
          }
        }
      } else if (e.archetype === 'e_mortar') {
        if (e.chargeActiveTimer > 0) {
          e.chargeActiveTimer = Math.max(0, e.chargeActiveTimer - dt);
        }
        const onScreen =
          dist <= 12.2 && Math.abs(e.x - px) <= 11.8 && Math.abs(e.z - pz) <= 9.6;
        const moveSign = !onScreen || dist > 10.6 ? 1 : dist < 7.5 ? -0.6 : 0.12;
        e.vx = dirX * e.speed * moveSign - dirZ * e.speed * 0.22;
        e.vz = dirZ * e.speed * moveSign + dirX * e.speed * 0.22;
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        e.yaw = Math.atan2(dirX, dirZ);

        e.attackTimer -= dt;
        if (e.attackTimer <= 0 && onScreen) {
          e.attackTimer = 3.25;
          e.chargeActiveTimer = 0.28;
          const hz = this.hazards.alloc();
          if (hz) {
            hz.kind = 'mortar_strike';
            hz.isEnemyHazard = true;
            hz.sourceId = 'e_mortar';
            hz.sourceName = ENEMY_ARCHETYPES.e_mortar.name;
            hz.x = e.x;
            hz.z = e.z;
            hz.x2 = px + this.player.vx * 0.25;
            hz.z2 = pz + this.player.vz * 0.25;
            hz.radius = 2.25;
            hz.damage = Math.round(20 * DIFFICULTIES[this.difficulty].enemyDmgMult);
            hz.duration = 1.15;
          }
        }
      } else if (e.archetype === 'e_pulsar') {
        if (e.telegraphTimer > 0) {
          e.spinPhase += dt * 5.2;
          e.telegraphTimer -= dt;
          if (e.telegraphTimer <= 0) {
            const wave = this.hazards.alloc();
            if (wave) {
              wave.kind = 'boss_shockwave';
              wave.isEnemyHazard = true;
              wave.sourceId = 'e_pulsar';
              wave.sourceName = ENEMY_ARCHETYPES.e_pulsar.name;
              wave.x = e.x;
              wave.z = e.z;
              wave.radius = 0.9;
              wave.maxRadius = 8.5;
              wave.width = 0.48;
              wave.expandSpeed = 6.6;
              wave.damage = Math.round(18 * DIFFICULTIES[this.difficulty].enemyDmgMult);
              wave.duration = 3.0;
            }
            const baseAng = Math.atan2(pz - e.z, px - e.x);
            for (let k = 0; k < 5; k++) {
              const ang = baseAng + (k / 5) * Math.PI * 2;
              this.spawnEnemyBullet(
                'e_pulsar',
                ENEMY_ARCHETYPES.e_pulsar.name,
                e.x + Math.cos(ang) * 0.7,
                e.z + Math.sin(ang) * 0.7,
                Math.cos(ang) * 8.4,
                Math.sin(ang) * 8.4,
                0.38,
                Math.round(17 * DIFFICULTIES[this.difficulty].enemyDmgMult),
                3.8,
                'saw_disc'
              );
            }
            this.vfxEvents.push({
              kind: 'floor_pulse',
              x: e.x,
              z: e.z,
              strength: 0.95,
              radius: 8.5,
              colorHex: 0xff1e56,
            });
            e.attackTimer = 3.6;
          }
        } else {
          const onScreen =
            dist <= 12.2 && Math.abs(e.x - px) <= 11.6 && Math.abs(e.z - pz) <= 9.4;
          const moveSign = !onScreen || dist > 8.8 ? 1 : dist < 6.0 ? -0.55 : 0.15;
          e.vx = dirX * e.speed * moveSign - dirZ * e.speed * 0.28;
          e.vz = dirZ * e.speed * moveSign + dirX * e.speed * 0.28;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          e.yaw = Math.atan2(dirX, dirZ);

          e.attackTimer -= dt;
          if (e.attackTimer <= 0 && onScreen) {
            e.telegraphTimer = 0.8;
            const chg = this.hazards.alloc();
            if (chg) {
              chg.kind = 'pulsar_charge';
              chg.isEnemyHazard = true;
              chg.sourceId = 'e_pulsar';
              chg.sourceName = ENEMY_ARCHETYPES.e_pulsar.name;
              chg.x = e.x;
              chg.z = e.z;
              chg.radius = 2.6;
              chg.duration = 0.8;
              chg.telegraphTimer = 0.8;
              chg.angle = e.uid;
            }
          }
        }
      } else if (e.archetype === 'e_phantom') {
        if (e.chargeActiveTimer > 0) {
          e.chargeActiveTimer = Math.max(0, e.chargeActiveTimer - dt);
        }
        if (e.telegraphTimer > 0) {
          e.vx = 0;
          e.vz = 0;
          e.yaw = Math.atan2(e.telegraphX - e.x, e.telegraphZ - e.z);
          e.telegraphTimer -= dt;
          if (e.telegraphTimer <= 0) {
            this.vfxEvents.push({
              kind: 'hit_spark',
              x: e.x,
              y: 0.9,
              z: e.z,
              colorHex: 0xff1744,
              isCrit: true,
            });
            e.x = e.telegraphX;
            e.z = e.telegraphZ;
            e.yaw = Math.atan2(px - e.x, pz - e.z);
            e.chargeActiveTimer = 0.32;
            e.contactCooldown = Math.max(e.contactCooldown, 0.45);

            const cleaveDist = Math.hypot(px - e.x, pz - e.z);
            if (isDashing && cleaveDist <= 2.15 + this.player.radius + 0.85) {
              this.triggerPerfectDodge(px, pz);
            } else if (!isDashing && cleaveDist <= 2.15 + this.player.radius) {
              this.damagePlayer(
                Math.round(22 * DIFFICULTIES[this.difficulty].enemyDmgMult),
                'e_phantom',
                ENEMY_ARCHETYPES.e_phantom.name,
                e.x,
                e.z,
                'hazard'
              );
            }

            this.vfxEvents.push(
              { kind: 'explosion', x: e.x, y: 0.7, z: e.z, radius: 2.15, colorHex: 0xff1744 },
              { kind: 'floor_pulse', x: e.x, z: e.z, strength: 0.9, radius: 4.8, colorHex: 0xff1744 }
            );
            e.attackTimer = 3.1;
          }
        } else {
          e.vx = dirX * e.speed;
          e.vz = dirZ * e.speed;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          e.yaw = Math.atan2(dirX, dirZ);

          e.attackTimer -= dt;
          const onScreen =
            dist <= 11.0 && Math.abs(e.x - px) <= 11.0 && Math.abs(e.z - pz) <= 9.2;
          if (e.attackTimer <= 0 && onScreen) {
            const tx = px - dirX * 1.0;
            const tz = pz - dirZ * 1.0;
            e.telegraphTimer = 0.8;
            e.telegraphX = tx;
            e.telegraphZ = tz;
            const sig = this.hazards.alloc();
            if (sig) {
              sig.kind = 'phantom_sigil';
              sig.isEnemyHazard = true;
              sig.sourceId = 'e_phantom';
              sig.sourceName = ENEMY_ARCHETYPES.e_phantom.name;
              sig.x = tx;
              sig.z = tz;
              sig.radius = 2.15;
              sig.duration = 0.8;
              sig.telegraphTimer = 0.8;
              sig.angle = e.uid;
            }
          }
        }
      } else if (e.archetype === 'e_vanguard') {
        e.vx = dirX * e.speed;
        e.vz = dirZ * e.speed;
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        e.yaw = Math.atan2(dirX, dirZ);

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 2.6;
          const baseAng = Math.atan2(dz, dx);
          for (let k = -2; k <= 2; k++) {
            const ang = baseAng + k * 0.24;
            this.spawnEnemyBullet(
              'e_vanguard',
              ENEMY_ARCHETYPES.e_vanguard.name,
              e.x,
              e.z,
              Math.cos(ang) * 9.5,
              Math.sin(ang) * 9.5,
              0.38,
              Math.round(20 * DIFFICULTIES[this.difficulty].enemyDmgMult),
              4.2,
              'saw_disc'
            );
          }
        }
      } else if (e.archetype === 'boss_omega') {
        this.updateOmegaBossAI(e, dirX, dirZ, dist, dt);
      } else {
        // Crawler, Hulk, Cube
        const lungeMult = e.archetype === 'e_crawler' && dist < 3.6 ? 1.24 : 1.0;
        e.vx = dirX * e.speed * lungeMult;
        e.vz = dirZ * e.speed * lungeMult;
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        e.yaw = Math.atan2(dirX, dirZ);
      }

      // Player collision, soft depenetration (prevents swarm burying player mesh) & melee Phase Perfect Dodge check
      const curDist = Math.hypot(px - e.x, pz - e.z);
      const hitSum = this.player.radius + e.radius;
      if (isDashing && curDist <= hitSum + 0.95) {
        this.triggerPerfectDodge(px, pz);
      } else if (!isDashing && curDist <= hitSum) {
        if (curDist > 1e-4 && !e.isBoss) {
          const overlap = hitSum - curDist;
          e.x -= ((px - e.x) / curDist) * overlap;
          e.z -= ((pz - e.z) / curDist) * overlap;
        }
        if (e.contactCooldown <= 0) {
          e.contactCooldown = 0.55;
          this.damagePlayer(
            e.contactDamage,
            e.archetype,
            ENEMY_ARCHETYPES[e.archetype].name,
            e.x,
            e.z,
            'melee'
          );
        }
      }
    }
  }

  private updateOmegaBossAI(
    boss: EnemyEntity,
    dirX: number,
    dirZ: number,
    dist: number,
    dt: number
  ): void {
    const isPhase2 = boss.bossPhase === 2;
    const spd = boss.speed * (isPhase2 ? 1.32 : 1.0);
    if (dist > 4.2) {
      boss.vx = dirX * spd;
      boss.vz = dirZ * spd;
      boss.x += boss.vx * dt;
      boss.z += boss.vz * dt;
    }
    boss.yaw = Math.atan2(dirX, dirZ);

    // Attack 1: Fan / Spiral black-core crimson barrage
    boss.attackTimer -= dt;
    if (boss.attackTimer <= 0) {
      boss.attackTimer = isPhase2 ? 1.65 : 2.35;
      const baseAng = Math.atan2(this.player.z - boss.z, this.player.x - boss.x);
      const count = isPhase2 ? 12 : 7;
      for (let k = 0; k < count; k++) {
        const ang = isPhase2
          ? baseAng + (k / count) * Math.PI * 2 + boss.spinPhase * 0.25
          : baseAng + (k - (count - 1) * 0.5) * 0.22;
        this.spawnEnemyBullet(
          'boss_omega',
          ENEMY_ARCHETYPES.boss_omega.name,
          boss.x + Math.cos(ang) * 1.8,
          boss.z + Math.sin(ang) * 1.8,
          Math.cos(ang) * (isPhase2 ? 10.5 : 8.8),
          Math.sin(ang) * (isPhase2 ? 10.5 : 8.8),
          0.42,
          Math.round(24 * DIFFICULTIES[this.difficulty].enemyDmgMult),
          5.0,
          'void_orb'
        );
      }
    }

    // Attack 2: Expanding 3D crimson shockwave ring (+ Phase 2 local 7.6m plasma barrier)
    boss.secondaryTimer -= dt;
    if (boss.secondaryTimer <= 0) {
      boss.secondaryTimer = isPhase2 ? 3.2 : 4.4;
      this.spawnOmegaShockwave(boss.x, boss.z, isPhase2 ? 19.5 : 16.5, isPhase2 ? 8.2 : 6.8);

      if (isPhase2) {
        const hz = this.hazards.alloc();
        if (hz) {
          hz.kind = 'weaver_laser';
          hz.isEnemyHazard = true;
          hz.sourceId = 'boss_omega';
          hz.sourceName = ENEMY_ARCHETYPES.boss_omega.name;
          hz.x = this.player.x - 3.8;
          hz.z = this.player.z;
          hz.x2 = this.player.x + 3.8;
          hz.z2 = this.player.z;
          hz.width = 0.56;
          hz.damage = Math.round(26 * DIFFICULTIES[this.difficulty].enemyDmgMult);
          hz.telegraphTimer = 0.85;
          hz.duration = 2.2;
        }
      }

      this.vfxEvents.push({
        kind: 'floor_pulse',
        x: boss.x,
        z: boss.z,
        strength: 1.35,
        radius: 14,
        colorHex: 0xff1744,
      });
    }
  }

  spawnOmegaShockwave(x: number, z: number, maxRadius = 17.0, expandSpeed = 7.2): HazardZone | null {
    const hz = this.hazards.alloc();
    if (!hz) return null;
    hz.kind = 'boss_shockwave';
    hz.isEnemyHazard = true;
    hz.sourceId = 'boss_omega';
    hz.sourceName = ENEMY_ARCHETYPES.boss_omega.name;
    hz.x = x;
    hz.z = z;
    hz.radius = 1.6;
    hz.maxRadius = maxRadius;
    hz.width = 0.65;
    hz.expandSpeed = expandSpeed;
    hz.damage = Math.round(26 * DIFFICULTIES[this.difficulty].enemyDmgMult);
    hz.duration = 6.0;
    return hz;
  }

  spawnEnemyBullet(
    sourceArchetype: EnemyArchetypeId,
    sourceName: string,
    x: number,
    z: number,
    vx: number,
    vz: number,
    radius: number,
    damage: number,
    maxLife: number,
    visualKind: EnemyBulletVisualKind = 'void_orb'
  ): EnemyBullet | null {
    const b = this.enemyBullets.alloc();
    if (!b) return null;
    b.uid = this.uidCounter++;
    b.sourceArchetype = sourceArchetype;
    b.sourceName = sourceName;
    b.visualKind = visualKind;
    b.x = x;
    b.z = z;
    b.vx = vx;
    b.vz = vz;
    b.radius = radius;
    b.damage = damage;
    b.maxLife = maxLife;
    return b;
  }

  private updateEnemyBullets(dt: number): void {
    const px = this.player.x;
    const pz = this.player.z;
    const isDashing = this.player.dashTimer > 0 || this.player.dashGraceTimer > 0;

    for (let i = this.enemyBullets.activeIndices.length - 1; i >= 0; i--) {
      const b = this.enemyBullets.items[this.enemyBullets.activeIndices[i]];
      b.elapsed += dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;

      const dist = Math.hypot(px - b.x, pz - b.z);
      const hitR = this.player.radius + b.radius;

      if (isDashing && !b.grazedByDash && dist <= hitR + 1.05) {
        b.grazedByDash = true;
        this.triggerPerfectDodge(px, pz);
      } else if (!isDashing && dist <= hitR) {
        this.damagePlayer(b.damage, b.sourceArchetype, b.sourceName, b.x, b.z, 'projectile');
        this.enemyBullets.releaseAtActiveListPos(i);
        continue;
      }

      if (b.elapsed >= b.maxLife) {
        this.enemyBullets.releaseAtActiveListPos(i);
      }
    }
  }

  private checkDashPerfectDodgeWhileFrozen(): void {
    const isDashing = this.player.dashTimer > 0 || this.player.dashGraceTimer > 0;
    if (!isDashing || this.player.perfectDodgeCooldown > 0) return;
    const px = this.player.x;
    const pz = this.player.z;

    for (let i = 0; i < this.enemyBullets.activeIndices.length; i++) {
      const b = this.enemyBullets.items[this.enemyBullets.activeIndices[i]];
      if (Math.hypot(px - b.x, pz - b.z) <= this.player.radius + b.radius + 1.05) {
        b.grazedByDash = true;
        this.triggerPerfectDodge(px, pz);
        return;
      }
    }
  }

  damageEnemy(
    e: EnemyEntity,
    rawAmount: number,
    sourceId: string,
    forceCrit = false,
    knockOriginX = this.player.x,
    knockOriginZ = this.player.z,
    knockForce = 1.0
  ): number {
    if (!e.active || e.hp <= 0 || e.phaseTransitionTimer > 0) return 0;

    const isCrit = forceCrit || this.rng.chance(this.player.critChance);
    const critMult = isCrit ? this.player.critMultiplier : 1.0;
    const vulnMult = e.vulnTimer > 0 ? 1.2 : 1.0;
    let finalDmg = Math.max(1, Math.round(rawAmount * critMult * vulnMult));

    // Boss Omega Phase 1 -> Phase 2 threshold gate (prevents skipping phase 2 transition!)
    if (e.isBoss && e.bossPhase === 1 && e.hp - finalDmg <= e.maxHp * 0.5) {
      finalDmg = Math.max(1, Math.ceil(e.hp - e.maxHp * 0.5));
      e.hp -= finalDmg;
      e.bossPhase = 2;
      e.phaseTransitionTimer = 0.55;
      e.attackTimer = 0.9;
      e.secondaryTimer = 1.2;
      this.spawnOmegaShockwave(e.x, e.z, 20.0, 9.0);
      this.vfxEvents.push({
        kind: 'floor_pulse',
        x: e.x,
        z: e.z,
        strength: 1.7,
        radius: 18,
        colorHex: 0xff1744,
      });
    } else {
      e.hp -= finalDmg;
    }

    e.hitFlashTimer = 0.11;

    // Knockback
    if (knockForce > 0 && e.knockbackResist < 1.0) {
      const kx = e.x - knockOriginX;
      const kz = e.z - knockOriginZ;
      const kd = Math.hypot(kx, kz);
      if (kd > 0.01) {
        const push = knockForce * 0.24 * (1 - e.knockbackResist);
        e.x += (kx / kd) * push;
        e.z += (kz / kd) * push;
      }
    }

    // Record damage attribution
    this.damageBySource[sourceId] = (this.damageBySource[sourceId] ?? 0) + finalDmg;
    this.stats.totalDamageDealt += finalDmg;

    this.vfxEvents.push({
      kind: 'hit_spark',
      x: e.x,
      y: 0.75,
      z: e.z,
      colorHex: isCrit ? 0xffd166 : HEROES[this.heroId].primaryColor,
      isCrit,
    });

    // Hero Specter Trait: Swarm Protocol fires tracking micro-missiles on Critical Hit!
    if (
      isCrit &&
      this.heroId === 'hero_specter' &&
      sourceId !== 'trait_specter_swarm' &&
      this.player.swarmProcCooldown <= 0
    ) {
      this.player.swarmProcCooldown = 0.2;
      this.player.podRecoilTimer = 0.2;
      const count =
        HERO_TRAIT_CONSTANTS.SPECTER_CRIT_MISSILE_COUNT +
        (this.activeSynergies.has('syn_specter_hive') ? 2 : 0);
      const microDmg = (24 + this.player.level * 4) * (1 + this.getShopDamageBonus());
      for (let m = 0; m < count; m++) {
        const side = m % 2 === 0 ? -0.45 : 0.45;
        this.launchZenithMissile(
          'trait_specter_swarm',
          'swarm_micro',
          this.player.x + side,
          1.3,
          this.player.z,
          e.x + this.rng.range(-0.7, 0.7),
          e.z + this.rng.range(-0.7, 0.7),
          3.8,
          0.44 + m * 0.04,
          microDmg,
          1.8,
          e.uid,
          false,
          false,
          0xff9e1b
        );
      }
    }

    if (e.hp <= 0) {
      this.handleEnemyDeath(e);
    }

    return finalDmg;
  }

  private handleEnemyDeath(e: EnemyEntity): void {
    const ex = e.x;
    const ez = e.z;
    const arch = e.archetype;
    const wasMiniCube = e.isMiniCube;
    const wasElite = e.isElite;
    const wasMidBoss = e.isMidBoss;
    const wasBoss = e.isBoss;
    const xpVal = e.xpValue;

    this.enemies.release(e);

    this.stats.kills += 1;
    this.player.ultCharge = Math.min(100, this.player.ultCharge + (wasBoss ? 30 : wasMidBoss ? 15 : 0.75));

    // XP diamond pickup
    this.spawnPickup('xp', ex, ez, xpVal);

    // Credit drop
    const def = ENEMY_ARCHETYPES[arch];
    if (this.rng.chance(def.creditChance)) {
      this.spawnPickup('credit', ex + 0.35, ez - 0.25, wasBoss ? 90 : wasMidBoss ? 40 : 8);
    }

    // Tesseract Cube splits into 2 mini cubes (NO infinite recursion!)
    if (arch === 'e_cube' && !wasMiniCube) {
      this.spawnEnemy('e_cube', ex - 0.65, ez - 0.35, false, true);
      this.spawnEnemy('e_cube', ex + 0.65, ez + 0.35, false, true);
    }

    if (wasBoss) {
      this.stats.eliteKills += 1;
      this.spawnPickup('overclock_core', ex - 0.8, ez, 1);
      this.spawnPickup('holo_cache', ex + 0.8, ez, 1, true);
      this.vfxEvents.push(
        { kind: 'explosion', x: ex, y: 1.2, z: ez, radius: 5.5, colorHex: 0xff1744 },
        { kind: 'floor_pulse', x: ex, z: ez, strength: 1.8, radius: 20, colorHex: 0xffc845 }
      );
    } else if (wasMidBoss) {
      this.stats.eliteKills += 1;
      // 2:00 Vanguard guaranteed Overclock Core + Holo Cache
      this.spawnPickup('overclock_core', ex - 0.6, ez, 1);
      this.spawnPickup('holo_cache', ex + 0.6, ez, 1, false);
    } else if (wasElite) {
      this.stats.eliteKills += 1;
      // 45s elite chest cooldown for regular elites
      if (this.eliteChestCooldown <= 0) {
        this.eliteChestCooldown = 45.0;
        this.spawnPickup('holo_cache', ex, ez, 1, false);
      }
    }
  }

  private damageCratesInRadius(x: number, z: number, radius: number, damage: number): void {
    for (let i = this.crates.activeIndices.length - 1; i >= 0; i--) {
      const c = this.crates.items[this.crates.activeIndices[i]];
      if (Math.hypot(c.x - x, c.z - z) <= radius + c.radius) {
        this.hitCrateAtActivePos(i, damage);
      }
    }
  }

  private damageCratesAlongSegment(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    halfWidth: number,
    damage: number
  ): void {
    for (let i = this.crates.activeIndices.length - 1; i >= 0; i--) {
      const c = this.crates.items[this.crates.activeIndices[i]];
      const d2 = pointToSegmentDistSq(c.x, c.z, x1, z1, x2, z2);
      if (d2 <= (halfWidth + c.radius) ** 2) {
        this.hitCrateAtActivePos(i, damage);
      }
    }
  }

  private hitCrateAtActivePos(activePos: number, damage: number): void {
    const c = this.crates.items[this.crates.activeIndices[activePos]];
    c.hp -= damage;
    c.hitFlashTimer = 0.1;
    if (c.hp <= 0) {
      const cx = c.x;
      const cz = c.z;
      this.crates.releaseAtActiveListPos(activePos);
      this.stats.cratesBroken += 1;

      const roll = this.rng.next();
      if (roll < 0.36) {
        this.spawnPickup('heal', cx, cz, 0.2); // +20% Max HP Red Nano Repair!
      } else if (roll < 0.6) {
        this.spawnPickup('magnet', cx, cz, 1);
      } else if (roll < 0.8) {
        this.spawnPickup('emp', cx, cz, 1);
      } else {
        this.spawnPickup('credit', cx, cz, 18);
      }

      this.vfxEvents.push({
        kind: 'explosion',
        x: cx,
        y: 0.5,
        z: cz,
        radius: 1.6,
        colorHex: 0x00f0ff,
      });
    }
  }

  private updatePickups(dt: number): void {
    const px = this.player.x;
    const pz = this.player.z;

    for (let i = this.crates.activeIndices.length - 1; i >= 0; i--) {
      const c = this.crates.items[this.crates.activeIndices[i]];
      if (c.hitFlashTimer > 0) c.hitFlashTimer = Math.max(0, c.hitFlashTimer - dt);
    }

    for (let i = this.pickups.activeIndices.length - 1; i >= 0; i--) {
      const pk = this.pickups.items[this.pickups.activeIndices[i]];
      pk.bobPhase += dt * 3.5;

      const dx = px - pk.x;
      const dz = pz - pk.z;
      const dist = Math.hypot(dx, dz);

      const attractR =
        pk.kind === 'holo_cache' || pk.kind === 'overclock_core'
          ? Math.max(2.2, this.player.pickupRadius * 0.7)
          : this.player.pickupRadius;

      if (dist <= attractR) {
        pk.magnetized = true;
      }

      if (pk.magnetized && dist > 0.05) {
        const pullSpd = 17.5;
        pk.x += (dx / dist) * pullSpd * dt;
        pk.z += (dz / dist) * pullSpd * dt;
      }

      if (dist <= this.player.radius + 0.55) {
        this.collectPickupAtActivePos(i);
      }
    }
  }

  private collectPickupAtActivePos(activePos: number): void {
    const pk = this.pickups.items[this.pickups.activeIndices[activePos]];
    const kind = pk.kind;
    const val = pk.value;
    const isBossChest = pk.isBossChest;
    const kx = pk.x;
    const kz = pk.z;

    this.pickups.releaseAtActiveListPos(activePos);

    switch (kind) {
      case 'xp': {
        this.addXp(val);
        break;
      }
      case 'heal': {
        // Red Nano Repair restores +20% Max HP
        this.healPlayer(Math.round(this.player.maxHp * 0.2));
        break;
      }
      case 'magnet': {
        for (let i = 0; i < this.pickups.activeIndices.length; i++) {
          const other = this.pickups.items[this.pickups.activeIndices[i]];
          if (other.kind === 'xp' || other.kind === 'credit') {
            other.magnetized = true;
          }
        }
        this.vfxEvents.push({
          kind: 'floor_pulse',
          x: kx,
          z: kz,
          strength: 0.9,
          radius: 14,
          colorHex: 0x38f8ff,
        });
        break;
      }
      case 'emp': {
        this.clearEnemyBulletsInRadius(this.player.x, this.player.z, 18);
        this.spatialHash.queryRadius(this.player.x, this.player.z, 10, this.queryScratch);
        for (let i = 0; i < this.queryScratch.length; i++) {
          const e = this.enemies.items[this.queryScratch[i]];
          if (e && e.active) {
            this.damageEnemy(e, 45 + this.player.level * 6, 'pickup_emp', false, this.player.x, this.player.z, 2.0);
          }
        }
        this.vfxEvents.push({
          kind: 'emp_ring',
          x: this.player.x,
          z: this.player.z,
          radius: 12,
          colorHex: 0x00f7ff,
        });
        break;
      }
      case 'credit': {
        this.addCredits(Math.round(val * this.creditMultiplier));
        break;
      }
      case 'overclock_core': {
        this.overclockCores += Math.max(1, val);
        break;
      }
      case 'holo_cache': {
        // Immediately pre-roll and lock reward BEFORE modal opens!
        rollPendingChestReward(this, isBossChest);
        break;
      }
    }
  }

  addXp(amount: number): void {
    this.player.xp += amount;
    while (this.player.xp >= this.player.xpToNext) {
      this.player.xp -= this.player.xpToNext;
      this.player.level += 1;
      this.player.xpToNext = Math.round(40 + (this.player.level - 1) * 28 + Math.pow(this.player.level - 1, 1.35) * 8);
      if (this.pendingLevelUp) {
        this.queuedLevelUps += 1;
      } else {
        rollUpgradeCards(this);
      }
    }
  }

  damagePlayer(
    rawAmount: number,
    sourceId: string,
    sourceName: string,
    sourceX: number,
    sourceZ: number,
    attackKind: HitRecord['attackKind']
  ): number {
    const p = this.player;
    if (this.status !== 'running') return 0;
    if (p.invulnTimer > 0 || p.dashTimer > 0) return 0;

    const reduced = Math.max(1, Math.round(rawAmount * (1 - p.damageReduction)));
    p.hp = Math.max(0, p.hp - reduced);
    p.invulnTimer = 0.35;

    const hit: HitRecord = {
      time: Number(this.time.toFixed(3)),
      sourceId,
      sourceName,
      amount: reduced,
      x: Number(sourceX.toFixed(2)),
      z: Number(sourceZ.toFixed(2)),
      attackKind,
    };
    this.recentHits.push(hit);
    this.pruneRecentHits();

    if (p.hp <= 0) {
      if (this.revivesLeft > 0) {
        this.revivesLeft -= 1;
        this.rebootTriggeredCount += 1;
        p.hp = Math.max(1, Math.round(p.maxHp * 0.4));
        p.invulnTimer = 1.5;
        this.clearEnemyBulletsInRadius(p.x, p.z, 16);
        this.vfxEvents.push(
          { kind: 'emp_ring', x: p.x, z: p.z, radius: 13, colorHex: 0xffc845 },
          { kind: 'floor_pulse', x: p.x, z: p.z, strength: 1.4, radius: 14, colorHex: 0xffc845 }
        );
        return reduced;
      }
      this.status = 'gameover';
      this.saveData.totalRuns += 1;
      this.saveData.bestSurvivalSec = Math.max(this.saveData.bestSurvivalSec, Math.floor(this.time));
      this.deathRecap = this.buildDeathRecap(hit);
    }

    return reduced;
  }

  private pruneRecentHits(): void {
    const cutoff = this.time - 3.0;
    while (this.recentHits.length > 0 && this.recentHits[0].time < cutoff - 1e-5) {
      this.recentHits.shift();
    }
  }

  private buildDeathRecap(killingHit: HitRecord): DeathRecap {
    this.pruneRecentHits();

    let evasionTip = '保持高频移动，观察地面红光预警并使用冲刺穿越敌方火力线触发 0.6s 极限闪避！';
    if (killingHit.sourceId in ENEMY_ARCHETYPES) {
      evasionTip = ENEMY_ARCHETYPES[killingHit.sourceId as EnemyArchetypeId].evasionTip;
    } else if (killingHit.attackKind === 'encirclement') {
      evasionTip = '矩阵合围缩圈时，寻找环上唯一的【青金色缺口门】并冲刺穿越，可破环并获 +25% 奥义与超频加速！';
    }

    const entries: DamageBreakdownEntry[] = [];
    let sumDmg = 0;
    for (const val of Object.values(this.damageBySource)) {
      sumDmg += val;
    }

    for (const [srcId, dmg] of Object.entries(this.damageBySource)) {
      entries.push({
        sourceId: srcId,
        name: this.resolveDamageSourceDisplayName(srcId),
        damage: dmg,
        sharePercent: sumDmg > 0 ? Number(((dmg / sumDmg) * 100).toFixed(1)) : 0,
      });
    }
    entries.sort((a, b) => b.damage - a.damage);

    const nextShopItem = findClosestNextShopUpgrade(this.saveData);

    return {
      killerId: killingHit.sourceId,
      killerName: killingHit.sourceName,
      killerPos: { x: killingHit.x, z: killingHit.z },
      killingBlowAmount: killingHit.amount,
      attackKind: killingHit.attackKind,
      survivalTime: Number(this.time.toFixed(2)),
      recentHits: this.recentHits.map((h) => ({ ...h })),
      evasionTip,
      damageBreakdown: entries,
      nextShopItem,
    };
  }

  resolveDamageSourceDisplayName(sourceId: string): string {
    if (sourceId === 'ult_hero_zero') return HEROES.hero_zero.ultName;
    if (sourceId === 'ult_hero_prism') return HEROES.hero_prism.ultName;
    if (sourceId === 'ult_hero_specter') return HEROES.hero_specter.ultName;
    if (sourceId === 'trait_zero_dash') return HEROES.hero_zero.traitName;
    if (sourceId === 'trait_specter_swarm') return HEROES.hero_specter.traitName;
    if (sourceId === 'pickup_emp') return '战术 EMP 震爆';
    if (sourceId in SYNERGIES) return SYNERGIES[sourceId as SynergyId].name;
    try {
      return getWeaponDisplayName(sourceId as WeaponId);
    } catch {
      return sourceId;
    }
  }

  private findActiveEnemyByUid(uid: number): EnemyEntity | null {
    for (let i = 0; i < this.enemies.activeIndices.length; i++) {
      const e = this.enemies.items[this.enemies.activeIndices[i]];
      if (e.active && e.uid === uid) return e;
    }
    return null;
  }

  checkSynergies(): string[] {
    return checkAndUnlockSynergies(this);
  }
}
