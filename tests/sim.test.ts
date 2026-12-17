import { describe, expect, it } from 'vitest';
import { ENEMY_ARCHETYPES, TIMELINE_MILESTONES } from '../src/data/enemies';
import { HERO_TRAIT_CONSTANTS, HEROES } from '../src/data/heroes';
import {
  createDefaultSave,
  DIFFICULTIES,
  loadSave,
  purchaseShopUpgrade,
  SAVE_STORAGE_KEY,
  saveGameData,
  SHOP_ITEMS,
  StorageLike,
} from '../src/data/save';
import {
  BASE_WEAPONS,
  computeWeaponStats,
  EVOLVED_WEAPONS,
  PASSIVE_COEFFS,
  PASSIVES,
} from '../src/data/weapons';
import { rollUpgradeCards } from '../src/sim/upgrades';
import { FIXED_DT, GameSim } from '../src/sim/gameSim';

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe('NEON OVERCLOCK · 60Hz Deterministic Simulation Suite', () => {
  it('1. deterministic RNG & 60Hz simulation replay produces identical state', () => {
    const simA = new GameSim({ heroId: 'hero_zero', seed: 1337 });
    const simB = new GameSim({ heroId: 'hero_zero', seed: 1337 });

    for (let f = 0; f < 360; f++) {
      const inp = { moveX: Math.sin(f * 0.05), moveZ: Math.cos(f * 0.03), dash: f % 90 === 10 };
      simA.step(inp, FIXED_DT);
      simB.step(inp, FIXED_DT);
    }

    expect(simA.player.x).toBe(simB.player.x);
    expect(simA.player.z).toBe(simB.player.z);
    expect(simA.enemies.activeCount).toBe(simB.enemies.activeCount);
    expect(simA.rng.getState()).toBe(simB.rng.getState());
  });

  it('2. ObjectPool alloc() and resetAll() completely zero missile trail buffers & timers', () => {
    const sim = new GameSim({ heroId: 'hero_specter', seed: 42 });
    const p = sim.projectiles.alloc()!;
    p.trailX[0] = 99;
    p.trailY[0] = 4.5;
    p.trailCount = 8;
    p.spawnsCluster = true;
    p.homingEnemyUid = 777;

    sim.projectiles.release(p);
    const reused = sim.projectiles.alloc()!;
    expect(reused.trailCount).toBe(0);
    expect(reused.trailX[0]).toBe(0);
    expect(reused.trailY[0]).toBe(0);
    expect(reused.spawnsCluster).toBe(false);
    expect(reused.homingEnemyUid).toBe(0);
  });

  it('3. SpatialHashGrid O(1) queryRadius & findNearest with exclusion set', () => {
    const sim = new GameSim();
    const e1 = sim.spawnEnemy('e_crawler', 2, 0)!;
    const e2 = sim.spawnEnemy('e_hulk', 4, 0)!;
    sim.spawnEnemy('e_sniper', 25, 25);
    sim.rebuildSpatialHash();

    const out: number[] = [];
    sim.spatialHash.queryRadius(0, 0, 5.5, out);
    expect(out).toContain(e1.poolIndex);
    expect(out).toContain(e2.poolIndex);
    expect(out.length).toBe(2);

    const nearest1 = sim.spatialHash.findNearest(0, 0, 10);
    expect(nearest1).toBe(e1.poolIndex);

    const nearest2 = sim.spatialHash.findNearest(0, 0, 10, new Set([e1.poolIndex]));
    expect(nearest2).toBe(e2.poolIndex);
  });

  it('4. Passive Single Source of Truth: descriptions strictly match formula coefficients', () => {
    expect(PASSIVES.p_clock.desc).toContain(`${Math.round(PASSIVE_COEFFS.p_clock_cdr_per_lv * 100)}%`);
    expect(PASSIVES.p_cap.desc).toContain(`${Math.round(PASSIVE_COEFFS.p_cap_dmg_per_lv * 100)}%`);
    expect(PASSIVES.p_split.desc).toContain(`+${PASSIVE_COEFFS.p_split_count_per_lv}`);
    expect(PASSIVES.p_phase.desc).toContain(`${Math.round(PASSIVE_COEFFS.p_phase_speed_per_lv * 100)}%`);
    expect(PASSIVES.p_nano.desc).toContain(`${Math.round(PASSIVE_COEFFS.p_nano_hp_per_lv * 100)}%`);

    const base = computeWeaponStats('w_rail', 1, { heroId: 'hero_zero', passives: {} });
    const boosted = computeWeaponStats('w_rail', 1, {
      heroId: 'hero_zero',
      passives: { p_cap: 2, p_clock: 2, p_split: 2 },
    });
    expect(boosted.damage).toBeCloseTo(base.damage * (1 + 2 * PASSIVE_COEFFS.p_cap_dmg_per_lv), 2);
    expect(boosted.cooldown).toBeCloseTo(base.cooldown * (1 - 2 * PASSIVE_COEFFS.p_clock_cdr_per_lv), 3);
    expect(boosted.count).toBe(base.count + 2 * PASSIVE_COEFFS.p_split_count_per_lv);
  });

  it('5. Fallback upgrade cards are always provided when all weapons & passives are maxed', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    sim.weapons = [
      { id: 'evo_glaive_halo', baseId: 'w_glaive', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0 },
      { id: 'evo_rail_web', baseId: 'w_rail', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0 },
      { id: 'evo_bits_tesla', baseId: 'w_bits', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0 },
      { id: 'evo_missile_apoc', baseId: 'w_missile', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0 },
    ];
    sim.passives = { p_clock: 5, p_cap: 5, p_split: 5, p_phase: 5, p_nano: 5 };

    const cards = rollUpgradeCards(sim);
    expect(cards.length).toBe(3);
    expect(cards.every((c) => c.kind.startsWith('fallback_'))).toBe(true);
  });

  it('6. Phase Perfect Dodge triggers in real melee combat against Crawler (+25% Ult & 0.6s bullet time)', () => {
    const sim = new GameSim({ heroId: 'hero_zero', seed: 100 });
    sim.spawnEnemy('e_crawler', 0, 1.35);
    const startHp = sim.player.hp;

    sim.step({ moveX: 0, moveZ: 1, dash: true }, FIXED_DT);
    expect(sim.stats.perfectDodges).toBe(1);
    expect(sim.bulletTimeTimer).toBeGreaterThanOrEqual(0.58);
    expect(sim.player.ultCharge).toBeGreaterThanOrEqual(25);
    expect(sim.player.hp).toBe(startHp);
  });

  it('7. Phase Perfect Dodge triggers when dashing through enemy projectile', () => {
    const sim = new GameSim({ heroId: 'hero_prism', seed: 101 });
    sim.spawnEnemyBullet('e_sniper', '磁轨狙击手', 0, 1.2, 0, -10, 0.35, 20, 3.0);

    sim.step({ moveX: 0, moveZ: 1, dash: true }, FIXED_DT);
    expect(sim.stats.perfectDodges).toBe(1);
    expect(sim.bulletTimeTimer).toBeCloseTo(0.6, 1);
    expect(sim.player.ultCharge).toBeGreaterThanOrEqual(25);
  });

  it('8. Phase Perfect Dodge triggers when dashing across Boss Omega expanding shockwave ring', () => {
    const sim = new GameSim({ heroId: 'hero_specter', seed: 102 });
    const ring = sim.spawnOmegaShockwave(0, 5.0, 18.0, 7.0)!;
    ring.radius = 4.8; // Ring edge right near player (0,0)

    sim.step({ moveX: 0, moveZ: 1, dash: true }, FIXED_DT);
    expect(sim.stats.perfectDodges).toBe(1);
    expect(sim.bulletTimeTimer).toBeGreaterThan(0.5);
    expect(sim.player.ultCharge).toBeGreaterThanOrEqual(25);
  });

  it('9. Bullet-time slows enemy movement to 0.25x while player moves at full 1.0x speed', () => {
    const simNormal = new GameSim({ heroId: 'hero_zero', seed: 7 });
    const eN = simNormal.spawnEnemy('e_crawler', 10, 0)!;
    simNormal.step({ moveX: 0, moveZ: 1 }, FIXED_DT);
    const enemyStepNormal = 10 - eN.x;
    const playerStepNormal = simNormal.player.z;

    const simSlow = new GameSim({ heroId: 'hero_zero', seed: 7 });
    const eS = simSlow.spawnEnemy('e_crawler', 10, 0)!;
    simSlow.bulletTimeTimer = 0.5;
    simSlow.step({ moveX: 0, moveZ: 1 }, FIXED_DT);
    const enemyStepSlow = 10 - eS.x;
    const playerStepSlow = simSlow.player.z;

    expect(playerStepSlow).toBeCloseTo(playerStepNormal, 4);
    expect(enemyStepSlow).toBeCloseTo(enemyStepNormal * 0.25, 3);
  });

  it('10. Hero Zero: +15% moveSpeed trait, dash phase slash & Ultimate 0.45s time-stop + 14 slashes', () => {
    const sim = new GameSim({ heroId: 'hero_zero', seed: 12 });
    expect(sim.player.moveSpeed).toBeCloseTo(
      HEROES.hero_zero.moveSpeed * (1 + HERO_TRAIT_CONSTANTS.ZERO_MOVE_SPEED_BONUS),
      2
    );

    const target = sim.spawnEnemy('e_hulk', 0, 3.0)!;
    const prevHp = target.hp;
    sim.triggerDash(0, 1);
    expect(target.hp).toBeLessThan(prevHp);
    expect(sim.damageBySource.trait_zero_dash).toBeGreaterThan(0);

    sim.player.ultCharge = 100;
    sim.spawnEnemyBullet('e_sniper', 'Sniper', 2, 2, 0, 0, 0.3, 10, 3);
    expect(sim.triggerUltimate()).toBe(true);
    expect(sim.ultTimeStopTimer).toBeCloseTo(0.45, 2);
    expect(sim.enemyBullets.activeCount).toBe(0);
    expect(sim.vfxEvents.some((e) => e.kind === 'ult_zero_slashes' && e.slashCount === 14)).toBe(true);
    expect(sim.damageBySource.ult_hero_zero).toBeGreaterThan(0);
  });

  it('11. Hero Prism: +22% area & +1 laser bounce trait + Orbital Annihilator Ultimate', () => {
    const zeroRail = computeWeaponStats('w_rail', 1, { heroId: 'hero_zero', passives: {} });
    const prismRail = computeWeaponStats('w_rail', 1, { heroId: 'hero_prism', passives: {} });

    expect(prismRail.range).toBeCloseTo(zeroRail.range * 1.22, 1);
    expect(prismRail.bounces).toBe(zeroRail.bounces + 1);

    const sim = new GameSim({ heroId: 'hero_prism', seed: 22 });
    const foe = sim.spawnEnemy('e_hulk', 2.5, 2.5, true)!;
    const startHp = foe.hp;
    const foeUid = foe.uid;
    sim.player.ultCharge = 100;
    expect(sim.triggerUltimate()).toBe(true);
    sim.stepFrames(20);
    expect(!foe.active || foe.uid !== foeUid || foe.hp < startHp).toBe(true);
    expect(sim.damageBySource.ult_hero_prism).toBeGreaterThan(0);
  });

  it('12. Hero Specter: +35% magnet radius, Crit Swarm micro-missiles & Voxel Singularity Ultimate', () => {
    const sim = new GameSim({ heroId: 'hero_specter', seed: 33 });
    expect(sim.player.pickupRadius).toBeCloseTo(HEROES.hero_specter.pickupRadius * 1.35, 2);

    const hulk = sim.spawnEnemy('e_hulk', 4, 4, true)!;
    sim.damageEnemy(hulk, 20, 'w_missile', true); // Force crit -> triggers Swarm Protocol
    expect(sim.projectiles.activeCount).toBeGreaterThanOrEqual(2);
    expect(
      sim.projectiles.activeIndices.some(
        (idx) => sim.projectiles.items[idx].sourceId === 'trait_specter_swarm'
      )
    ).toBe(true);

    sim.player.ultCharge = 100;
    expect(sim.triggerUltimate()).toBe(true);
    const bossTarget = sim.spawnBossOrMidBoss('e_vanguard', 10.0, 0)!;
    bossTarget.knockbackResist = 0.2;
    const initialDist = Math.hypot(bossTarget.x - 4, bossTarget.z - 4);
    sim.stepFrames(30); // Check singularity inward pull while target is alive
    const pulledDist = Math.hypot(bossTarget.x - 4, bossTarget.z - 4);
    expect(pulledDist).toBeLessThan(initialDist);
    sim.stepFrames(130); // Finish 2.4s duration & final EMP ring
    expect(sim.damageBySource.ult_hero_specter).toBeGreaterThan(0);
  });

  it('13. All 4 base weapons & 8 evolved weapons exist with sibling lock metadata', () => {
    expect(Object.keys(BASE_WEAPONS).length).toBe(4);
    expect(Object.keys(EVOLVED_WEAPONS).length).toBe(8);
    for (const evo of Object.values(EVOLVED_WEAPONS)) {
      expect(EVOLVED_WEAPONS[evo.siblingId]).toBeDefined();
      expect(evo.lockNotice).toContain(evo.siblingName);
    }
  });

  it('14. Glaive evolutions: Infinite Halo Saw (3 rings) & Void Iaido Cross (delayed dash blast)', () => {
    const simA = new GameSim({ heroId: 'hero_zero' });
    simA.weapons[0] = {
      id: 'evo_glaive_halo',
      baseId: 'w_glaive',
      level: 6,
      evolved: true,
      cooldownTimer: 0,
      orbitAngle: 0,
      empTimer: 0,
    };
    const mob = simA.spawnEnemy('e_hulk', 2.5, 0)!;
    simA.stepFrames(20);
    expect(mob.hp).toBeLessThan(mob.maxHp);
    expect(simA.damageBySource.evo_glaive_halo).toBeGreaterThan(0);

    const simB = new GameSim({ heroId: 'hero_zero' });
    simB.weapons[0] = {
      id: 'evo_glaive_void',
      baseId: 'w_glaive',
      level: 6,
      evolved: true,
      cooldownTimer: 5,
      orbitAngle: 0,
      empTimer: 0,
    };
    const mobB = simB.spawnEnemy('e_hulk', 0.5, 0.5)!;
    const hpBefore = mobB.hp;
    simB.triggerDash(0, 1);
    // Step past 0.45s delayed void_afterimage spatial blast
    simB.stepFrames(35);
    expect(mobB.hp).toBeLessThan(hpBefore);
    expect(simB.damageBySource.evo_glaive_void).toBeGreaterThan(0);
  });

  it('15. Railgun evolutions: Spectrum Web (6+ refraction hops) & Fusion Lance (persistent scorch DoT)', () => {
    const simWeb = new GameSim({ heroId: 'hero_prism' });
    simWeb.weapons[0] = {
      id: 'evo_rail_web',
      baseId: 'w_rail',
      level: 6,
      evolved: true,
      cooldownTimer: 0,
      orbitAngle: 0,
      empTimer: 0,
    };
    const foes = [
      simWeb.spawnEnemy('e_hulk', 3, 0, true)!,
      simWeb.spawnEnemy('e_hulk', 5, 2, true)!,
      simWeb.spawnEnemy('e_hulk', 7, 0, true)!,
      simWeb.spawnEnemy('e_hulk', 9, 2, true)!,
      simWeb.spawnEnemy('e_hulk', 11, 0, true)!,
    ];
    const initialMax = foes[0].maxHp;
    simWeb.stepFrames(3);
    expect(foes.every((f) => !f.active || f.hp < initialMax)).toBe(true);

    const simLance = new GameSim({ heroId: 'hero_prism' });
    simLance.weapons[0] = {
      id: 'evo_rail_lance',
      baseId: 'w_rail',
      level: 6,
      evolved: true,
      cooldownTimer: 0,
      orbitAngle: 0,
      empTimer: 0,
    };
    simLance.spawnEnemy('e_hulk', 0, 6);
    simLance.stepFrames(2);
    expect(
      simLance.hazards.activeIndices.some(
        (idx) => simLance.hazards.items[idx].kind === 'fusion_scorch'
      )
    ).toBe(true);
  });

  it('16. Drone Bits evolutions: Valkyrie Kill-Cage surrounds elite & Aegis Tesla crushes bullets', () => {
    const simV = new GameSim({ heroId: 'hero_zero' });
    simV.weapons = [
      { id: 'evo_bits_valkyrie', baseId: 'w_bits', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 1 },
    ];
    simV.syncDroneBits();
    const elite = simV.spawnEnemy('e_vanguard', 8, 6, true)!;
    simV.stepFrames(24);
    expect(simV.droneBits.length).toBeGreaterThanOrEqual(6);
    expect(simV.droneBits[0].targetEnemyUid).toBe(elite.uid);
    const distToElite = Math.hypot(simV.droneBits[0].x - elite.x, simV.droneBits[0].z - elite.z);
    expect(distToElite).toBeLessThan(5.2);

    const simT = new GameSim({ heroId: 'hero_zero' });
    simT.weapons = [
      { id: 'evo_bits_tesla', baseId: 'w_bits', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0.05 },
    ];
    simT.syncDroneBits();
    simT.spawnEnemyBullet('e_sniper', 'Sniper', 2.0, 0, 0, 0, 0.3, 15, 5);
    simT.stepFrames(10);
    expect(simT.enemyBullets.activeCount).toBe(0);
  });

  it('17. Zenith Missiles launch along 3D +Y >= 4.5m parabola; Apoc spawns singularity; Cluster splits at zenith', () => {
    const sim = new GameSim({ heroId: 'hero_specter' });
    sim.spawnEnemy('e_hulk', 8, 0);
    sim.weapons[0].cooldownTimer = 0;

    let maxObservedY = 0;
    for (let f = 0; f < 40; f++) {
      sim.step({ moveX: 0, moveZ: 0 }, FIXED_DT);
      for (const idx of sim.projectiles.activeIndices) {
        maxObservedY = Math.max(maxObservedY, sim.projectiles.items[idx].y);
      }
    }
    expect(maxObservedY).toBeGreaterThanOrEqual(4.45);

    // Cluster evolution splits into sub-munitions mid-air
    const simC = new GameSim({ heroId: 'hero_specter' });
    simC.weapons[0] = {
      id: 'evo_missile_cluster',
      baseId: 'w_missile',
      level: 6,
      evolved: true,
      cooldownTimer: 0,
      orbitAngle: 0,
      empTimer: 0,
    };
    simC.spawnEnemy('e_hulk', 9, 0);
    let sawClusterSub = false;
    for (let f = 0; f < 30; f++) {
      simC.step({ moveX: 0, moveZ: 0 }, FIXED_DT);
      if (
        simC.projectiles.activeIndices.some(
          (idx) => simC.projectiles.items[idx].kind === 'cluster_sub'
        )
      ) {
        sawClusterSub = true;
      }
    }
    expect(sawClusterSub).toBe(true);

    // Apocalypse evolution spawns mini_singularity on impact
    const simA = new GameSim({ heroId: 'hero_specter' });
    simA.weapons[0] = {
      id: 'evo_missile_apoc',
      baseId: 'w_missile',
      level: 6,
      evolved: true,
      cooldownTimer: 0,
      orbitAngle: 0,
      empTimer: 0,
    };
    simA.spawnEnemy('e_hulk', 6, 0);
    simA.stepFrames(50);
    expect(
      simA.hazards.activeIndices.some(
        (idx) => simA.hazards.items[idx].kind === 'mini_singularity'
      )
    ).toBe(true);
  });

  it('18. 3 Universal Synergies unlock & function (syn_afterimage, syn_vortex, syn_reflow)', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    sim.passives = { p_phase: 2, p_cap: 2, p_split: 1, p_clock: 2, p_nano: 1 };
    sim.recomputePlayerStats();
    const unlocked = sim.checkSynergies();

    expect(unlocked).toContain('syn_afterimage');
    expect(unlocked).toContain('syn_vortex');
    expect(unlocked).toContain('syn_reflow');

    sim.player.hp = sim.player.maxHp - 20;
    const hpBefore = sim.player.hp;
    sim.triggerDash(0, 1);

    // syn_reflow healed +5 HP & syn_afterimage spawned 3 blades
    expect(sim.player.hp).toBe(hpBefore + 5);
    const blades = sim.projectiles.activeIndices.filter(
      (idx) => sim.projectiles.items[idx].kind === 'afterimage_blade'
    );
    expect(blades.length).toBe(3);
  });

  it('19. 3 Hero-Exclusive Synergies unlock only for their matching striker', () => {
    const simZero = new GameSim({ heroId: 'hero_zero' });
    simZero.weapons[0].level = 3;
    simZero.checkSynergies();
    expect(simZero.activeSynergies.has('syn_zero_iaido')).toBe(true);
    expect(simZero.activeSynergies.has('syn_prism_diffraction')).toBe(false);

    const simPrism = new GameSim({ heroId: 'hero_prism' });
    simPrism.weapons[0].level = 3;
    simPrism.checkSynergies();
    expect(simPrism.activeSynergies.has('syn_prism_diffraction')).toBe(true);
    expect(simPrism.activeSynergies.has('syn_zero_iaido')).toBe(false);

    const simSpecter = new GameSim({ heroId: 'hero_specter' });
    simSpecter.weapons[0].level = 3;
    simSpecter.checkSynergies();
    expect(simSpecter.activeSynergies.has('syn_specter_hive')).toBe(true);
  });

  it('20. Tesseract Cube splits into 2 mini-cubes on death and mini-cubes NEVER split again', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    const cube = sim.spawnEnemy('e_cube', 3, 0)!;
    sim.damageEnemy(cube, 9999, 'w_glaive');
    expect(sim.enemies.activeCount).toBe(2);

    const minis = sim.enemies.activeIndices.map((i) => sim.enemies.items[i]);
    expect(minis.every((m) => m.isMiniCube)).toBe(true);

    sim.damageEnemy(minis[0], 9999, 'w_glaive');
    sim.damageEnemy(minis[1], 9999, 'w_glaive');
    expect(sim.enemies.activeCount).toBe(0);
  });

  it('21. Sniper laser telegraph, Interceptor >>> dive runway & Weaver 120s+ laser blockade', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    const sniper = sim.spawnEnemy('e_sniper', 0, 9.0)!;
    sniper.attackTimer = 0.02;
    sim.stepFrames(5);
    expect(sniper.telegraphTimer).toBeGreaterThan(0.5);
    sim.stepFrames(70);
    expect(sim.enemyBullets.activeCount).toBeGreaterThanOrEqual(1);

    const inter = sim.spawnEnemy('e_interceptor', 8, 0)!;
    inter.attackTimer = 0.02;
    sim.stepFrames(5);
    expect(inter.telegraphTimer).toBeGreaterThan(0.4);
    sim.stepFrames(60);
    expect(inter.chargeActiveTimer).toBeGreaterThan(0);

    const weaver = sim.spawnEnemy('e_weaver', 0, -9)!;
    weaver.attackTimer = 0.02;
    sim.stepFrames(5);
    expect(
      sim.hazards.activeIndices.some((idx) => sim.hazards.items[idx].kind === 'weaver_laser')
    ).toBe(true);
  });

  it('22. 2:00 Mid-Boss Vanguard spawns at 120s and guarantees Overclock Core + Holo Cache drop', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    sim.time = TIMELINE_MILESTONES.MID_BOSS_VANGUARD_SEC - FIXED_DT;
    sim.step({ moveX: 0, moveZ: 0 }, FIXED_DT);

    expect(sim.vanguardSpawned).toBe(true);
    const vanguardIdx = sim.enemies.activeIndices.find(
      (idx) => sim.enemies.items[idx].archetype === 'e_vanguard'
    );
    expect(vanguardIdx).toBeDefined();

    const vanguard = sim.enemies.items[vanguardIdx!];
    sim.damageEnemy(vanguard, 99999, 'w_glaive');

    const kinds = sim.pickups.activeIndices.map((idx) => sim.pickups.items[idx].kind);
    expect(kinds).toContain('overclock_core');
    expect(kinds).toContain('holo_cache');
  });

  it('23. 5:00 Boss Omega: anti-face-spawn (>=16.5m), Phase 1->2 transition gate & guaranteed drops', () => {
    const sim = new GameSim({ heroId: 'hero_prism' });
    sim.player.x = 15;
    sim.player.z = -12;
    sim.time = TIMELINE_MILESTONES.SECTOR_BOSS_OMEGA_SEC - FIXED_DT;
    sim.step({ moveX: 0, moveZ: 0 }, FIXED_DT);

    expect(sim.omegaSpawned).toBe(true);
    const bossIdx = sim.enemies.activeIndices.find(
      (idx) => sim.enemies.items[idx].archetype === 'boss_omega'
    )!;
    const boss = sim.enemies.items[bossIdx];
    const spawnDist = Math.hypot(boss.x - sim.player.x, boss.z - sim.player.z);
    expect(spawnDist).toBeGreaterThanOrEqual(16.4);
    expect(boss.bossPhase).toBe(1);

    // Even massive single-hit damage stops at 50% HP Phase 2 transition gate!
    sim.damageEnemy(boss, 999999, 'w_rail');
    expect(boss.active).toBe(true);
    expect(boss.bossPhase).toBe(2);
    expect(boss.hp).toBeCloseTo(boss.maxHp * 0.5, 0);

    // Clear phase transition invulnerability and finish Phase 2
    boss.phaseTransitionTimer = 0;
    sim.damageEnemy(boss, 999999, 'w_rail');
    expect(boss.active).toBe(false);

    const bossChest = sim.pickups.activeIndices
      .map((i) => sim.pickups.items[i])
      .find((p) => p.kind === 'holo_cache' && p.isBossChest);
    expect(bossChest).toBeDefined();
  });

  it('24. Destructible Crates drop +20% HP Red Nano Repair & regular elites obey 45s chest cooldown', () => {
    const sim = new GameSim({ heroId: 'hero_zero', seed: 1 });
    const crate = sim.spawnCrate(1.5, 0)!;
    sim.weapons[0].cooldownTimer = 0;
    sim.stepFrames(5);
    expect(crate.active).toBe(false);
    expect(sim.stats.cratesBroken).toBe(1);

    // Verify heal pickup restores +20% maxHp
    sim.player.hp = 50;
    sim.spawnPickup('heal', sim.player.x, sim.player.z, 0.2);
    sim.stepFrames(2);
    expect(sim.player.hp).toBe(50 + Math.round(sim.player.maxHp * 0.2));

    // 45s regular elite chest cooldown
    const e1 = sim.spawnEnemy('e_hulk', 10, 10, true)!;
    sim.damageEnemy(e1, 99999, 'w_glaive');
    expect(sim.eliteChestCooldown).toBe(45);

    const cachesAfterFirst = sim.pickups.activeIndices.filter(
      (i) => sim.pickups.items[i].kind === 'holo_cache'
    ).length;
    expect(cachesAfterFirst).toBe(1);

    const e2 = sim.spawnEnemy('e_hulk', 12, 10, true)!;
    sim.damageEnemy(e2, 99999, 'w_glaive');
    const cachesAfterSecond = sim.pickups.activeIndices.filter(
      (i) => sim.pickups.items[i].kind === 'holo_cache'
    ).length;
    expect(cachesAfterSecond).toBe(1); // Blocked by 45s cooldown!
  });

  it('25. Holo Cache Pre-Roll locks reward before modal open & prevents re-roll exploit', () => {
    const sim = new GameSim({ heroId: 'hero_zero', seed: 99 });
    sim.spawnPickup('holo_cache', sim.player.x, sim.player.z, 1, false);
    sim.step({ moveX: 0, moveZ: 0 }, FIXED_DT);

    const preRolled = sim.pendingChestReward!;
    expect(preRolled).not.toBeNull();

    // Attempting to roll again before claiming returns the exact locked reward!
    const secondCall = sim.rollChestReward(true);
    expect(secondCall.chestId).toBe(preRolled.chestId);
    expect(secondCall.title).toBe(preRolled.title);

    const prevLv = sim.weapons[0].level;
    const claimed = sim.claimChestReward();
    expect(claimed?.chestId).toBe(preRolled.chestId);
    expect(sim.pendingChestReward).toBeNull();
    expect(sim.weapons[0].level).toBe(prevLv + 1);
  });

  it('26. Multi-weapon evolution switch swaps Slots 0 & 1 while preserving Slot 2 normal card', () => {
    const sim = new GameSim({ heroId: 'hero_zero', seed: 55 });
    sim.overclockCores = 2;
    sim.weapons = [
      { id: 'w_glaive', baseId: 'w_glaive', level: 5, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
      { id: 'w_rail', baseId: 'w_rail', level: 5, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
    ];

    const initialCards = rollUpgradeCards(sim);
    expect(initialCards[0].kind).toBe('weapon_evo');
    expect(initialCards[1].kind).toBe('weapon_evo');
    expect(initialCards[0].baseWeaponId).toBe('w_glaive');
    const thirdCardBefore = initialCards[2];

    const switched = sim.switchEvolutionWeapon('w_rail');
    expect(switched).toBe(true);
    expect(sim.currentCards[0].baseWeaponId).toBe('w_rail');
    expect(sim.currentCards[1].baseWeaponId).toBe('w_rail');
    expect(sim.currentCards[0].lockedSiblingId).toBe('evo_rail_lance');
    expect(sim.currentCards[1].lockedSiblingId).toBe('evo_rail_web');
    // Slot 2 MUST remain strictly identical (no card-reroll exploit!)
    expect(sim.currentCards[2].uid).toBe(thirdCardBefore.uid);
    expect(sim.currentCards[2].targetId).toBe(thirdCardBefore.targetId);

    // Choose Branch A and verify sibling is locked & core consumed
    sim.chooseUpgrade(0);
    expect(sim.overclockCores).toBe(1);
    expect(sim.weapons[1].id).toBe('evo_rail_web');
    expect(sim.lockedEvolutions.has('evo_rail_lance')).toBe(true);
  });

  it('27. 9:00 Matrix Encirclement: dashing through cyan-gold gap breaks ring & grants +25% Ult + haste buff', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    // Gap at +X (angle 0 in atan2(dz, dx) -> dx > 0, dz = 0)
    sim.startEncirclementRing(1, 0);
    sim.encirclement.radius = 5.0;
    sim.player.x = 4.6;
    sim.player.z = 0;

    const baseSpeed = sim.player.moveSpeed;
    sim.step({ moveX: 1, moveZ: 0, dash: true }, FIXED_DT);

    expect(sim.encirclement.active).toBe(false);
    expect(sim.stats.encirclementBreakouts).toBe(1);
    expect(sim.player.ultCharge).toBeGreaterThanOrEqual(25);
    expect(sim.overclockBuffTimer).toBeGreaterThan(4.0);
    expect(sim.player.moveSpeed).toBeGreaterThan(baseSpeed);
  });

  it('28. 8:00 Firewall Surge & 10:00 Sector Victory trigger on timeline', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    sim.time = TIMELINE_MILESTONES.FIREWALL_SURGE_SEC - FIXED_DT;
    sim.step({ moveX: 0, moveZ: 0 }, FIXED_DT);
    expect(sim.firewallSurgeActive).toBe(true);

    sim.time = TIMELINE_MILESTONES.VICTORY_SEC - FIXED_DT;
    sim.step({ moveX: 0, moveZ: 0 }, FIXED_DT);
    expect(sim.status).toBe('victory');
    expect(sim.saveData.victories).toBe(1);
  });

  it('29. 3-second recentHits window & DeathRecap with killer pos, evasion tip, DPS share & shop gap', () => {
    const save = createDefaultSave();
    save.credits = 50; // Closest upgrade is shop_magnet (cost 70 -> gap 20)
    const sim = new GameSim({ heroId: 'hero_zero', saveData: save });

    const foe = sim.spawnEnemy('e_sniper', 6, 4)!;
    sim.damageEnemy(foe, 40, 'w_glaive');

    // Early hit at t = 1.0s (should be pruned once t > 4.0s)
    sim.time = 1.0;
    sim.damagePlayer(20, 'e_crawler', ENEMY_ARCHETYPES.e_crawler.name, 1, 1, 'melee');
    sim.player.invulnTimer = 0;

    // Recent hits at t = 5.0s and fatal hit at t = 6.2s
    sim.time = 5.0;
    sim.damagePlayer(35, 'e_sniper', ENEMY_ARCHETYPES.e_sniper.name, 6, 4, 'projectile');
    sim.player.invulnTimer = 0;

    sim.time = 6.2;
    sim.damagePlayer(999, 'e_sniper', ENEMY_ARCHETYPES.e_sniper.name, 6, 4, 'projectile');

    expect(sim.status).toBe('gameover');
    const recap = sim.deathRecap!;
    expect(recap).not.toBeNull();
    expect(recap.killerId).toBe('e_sniper');
    expect(recap.killerPos).toEqual({ x: 6, z: 4 });
    // Hit at t=1.0s was > 3s ago and pruned; only t=5.0s and t=6.2s remain!
    expect(recap.recentHits.length).toBe(2);
    expect(recap.evasionTip).toContain('红色激光');
    expect(recap.damageBreakdown[0].sourceId).toBe('w_glaive');
    expect(recap.damageBreakdown[0].sharePercent).toBe(100);
    expect(recap.nextShopItem?.id).toBe('shop_magnet');
    expect(recap.nextShopItem?.creditsNeeded).toBe(20);
  });

  it('30. Save storage key neon_overclock_save_v1, Overdrive difficulty & Cyberware Shop upgrades', () => {
    expect(SAVE_STORAGE_KEY).toBe('neon_overclock_save_v1');
    const mem = new MemoryStorage();
    const save = createDefaultSave();
    save.credits = 500;
    save.selectedHeroId = 'hero_specter';
    save.selectedDifficulty = 'overdrive';
    saveGameData(save, mem);

    const loaded = loadSave(mem);
    expect(loaded.selectedHeroId).toBe('hero_specter');
    expect(loaded.selectedDifficulty).toBe('overdrive');
    expect(SHOP_ITEMS.length).toBe(5);

    const buyHull = purchaseShopUpgrade(loaded, 'shop_hull', mem);
    const buyReactor = purchaseShopUpgrade(loaded, 'shop_reactor', mem);
    expect(buyHull.ok).toBe(true);
    expect(buyReactor.ok).toBe(true);
    expect(loaded.shopLevels.shop_hull).toBe(1);

    const simNormal = new GameSim({ heroId: 'hero_specter', difficulty: 'normal' });
    const simOver = new GameSim({
      heroId: 'hero_specter',
      difficulty: 'overdrive',
      saveData: loaded,
    });
    expect(simOver.player.maxHp).toBeGreaterThan(simNormal.player.maxHp);

    const mobN = simNormal.spawnEnemy('e_hulk', 5, 5)!;
    const mobO = simOver.spawnEnemy('e_hulk', 5, 5)!;
    expect(mobO.maxHp).toBe(Math.round(mobN.maxHp * DIFFICULTIES.overdrive.enemyHpMult));
  });

  it('31. Shop upgrade enforces max level cap and insufficient credits guard', () => {
    const mem = new MemoryStorage();
    const save = createDefaultSave();
    save.credits = 10;
    expect(purchaseShopUpgrade(save, 'shop_hull', mem).reason).toBe('insufficient_credits');

    save.credits = 10000;
    for (let i = 0; i < 5; i++) {
      expect(purchaseShopUpgrade(save, 'shop_hull', mem).ok).toBe(true);
    }
    expect(purchaseShopUpgrade(save, 'shop_hull', mem).reason).toBe('max_level');
  });

  it('32. Resetting simulation clears all active pools, synergies, encirclement & deathRecap', () => {
    const sim = new GameSim({ heroId: 'hero_zero' });
    sim.spawnEnemy('e_crawler', 3, 3);
    sim.spawnEnemyBullet('e_sniper', 'Sniper', 2, 2, 1, 1, 0.3, 10, 4);
    sim.startEncirclementRing(1);
    sim.damagePlayer(999, 'e_crawler', '数据猎犬', 1, 1, 'melee');
    expect(sim.status).toBe('gameover');
    expect(sim.deathRecap).not.toBeNull();

    sim.reset({ heroId: 'hero_prism', seed: 2026 });
    expect(sim.status).toBe('running');
    expect(sim.heroId).toBe('hero_prism');
    expect(sim.enemies.activeCount).toBe(0);
    expect(sim.enemyBullets.activeCount).toBe(0);
    expect(sim.encirclement.active).toBe(false);
    expect(sim.deathRecap).toBeNull();
  });

  it('33. Emergency Reboot chip (shop_bounty >= 1) saves from fatal blow once & shop_thruster reduces weapon CD', () => {
    const save = createDefaultSave();
    save.shopLevels.shop_bounty = 1;
    save.shopLevels.shop_thruster = 3;

    const simBase = new GameSim({ heroId: 'hero_zero' });
    const simUp = new GameSim({ heroId: 'hero_zero', saveData: save });

    expect(simUp.getWeaponStats('w_glaive', 1).cooldown).toBeLessThan(
      simBase.getWeaponStats('w_glaive', 1).cooldown
    );
    expect(simUp.revivesLeft).toBe(1);

    simUp.spawnEnemyBullet('e_sniper', 'Sniper', 1.5, 1.5, 0, 0, 0.3, 15, 3);
    simUp.damagePlayer(9999, 'e_hulk', '重甲破城者', 1, 1, 'melee');
    expect(simUp.status).toBe('running');
    expect(simUp.revivesLeft).toBe(0);
    expect(simUp.rebootTriggeredCount).toBe(1);
    expect(simUp.player.hp).toBe(Math.round(simUp.player.maxHp * 0.4));
    expect(simUp.enemyBullets.activeCount).toBe(0);

    // Second fatal blow after invulnerability expires ends run normally
    simUp.player.invulnTimer = 0;
    simUp.damagePlayer(9999, 'e_hulk', '重甲破城者', 1, 1, 'melee');
    expect(simUp.status).toBe('gameover');
  });
});
