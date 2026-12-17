import { describe, expect, it } from 'vitest';
import { ENEMY_ARCHETYPES, WAVE_TIMELINE } from '../src/data/enemies';
import { FIXED_DT, GameSim } from '../src/sim/gameSim';

describe('NEON OVERCLOCK · v1.2 On-Screen Gates, Anti-Drought Surge & 3 New Archetypes', () => {
  it('1. Strict On-Screen Caster Gate: e_sniper / e_weaver / e_interceptor do NOT trigger offscreen at 16.5m, DO trigger at 9.0m', () => {
    // Offscreen test at 16.5m
    const simFar = new GameSim({ heroId: 'hero_zero', seed: 1201 });
    simFar.weapons[0].cooldownTimer = 999; // keep weapons silent so test isolates enemy AI
    const sFar = simFar.spawnEnemy('e_sniper', 16.5, 0)!;
    const iFar = simFar.spawnEnemy('e_interceptor', -16.5, 0)!;
    const wFar = simFar.spawnEnemy('e_weaver', 0, 16.5)!;
    sFar.attackTimer = 0.01;
    iFar.attackTimer = 0.01;
    wFar.attackTimer = 0.01;

    simFar.stepFrames(3);
    expect(sFar.telegraphTimer).toBe(0);
    expect(iFar.telegraphTimer).toBe(0);
    expect(
      simFar.hazards.activeIndices.some((idx) => simFar.hazards.items[idx].kind === 'weaver_laser')
    ).toBe(false);

    // On-screen test at 9.0m
    const simNear = new GameSim({ heroId: 'hero_zero', seed: 1202 });
    simNear.weapons[0].cooldownTimer = 999;
    const sNear = simNear.spawnEnemy('e_sniper', 9.0, 0)!;
    const iNear = simNear.spawnEnemy('e_interceptor', -9.0, 0)!;
    const wNear = simNear.spawnEnemy('e_weaver', 0, 9.0)!;
    sNear.attackTimer = 0.01;
    iNear.attackTimer = 0.01;
    wNear.attackTimer = 0.01;

    simNear.stepFrames(3);
    expect(sNear.telegraphTimer).toBeGreaterThan(0.8);
    expect(iNear.telegraphTimer).toBeGreaterThan(0.6);

    // Verify interceptor dash runway capped at 9.2m
    const runwayLen = Math.hypot(iNear.telegraphX - iNear.x, iNear.telegraphZ - iNear.z);
    expect(runwayLen).toBeCloseTo(9.2, 1);

    // Verify weaver laser tactical fence length is 6.2m (±3.1m)
    const weaverHzIdx = simNear.hazards.activeIndices.find(
      (idx) => simNear.hazards.items[idx].kind === 'weaver_laser'
    );
    expect(weaverHzIdx).toBeDefined();
    const whz = simNear.hazards.items[weaverHzIdx!];
    const fenceLen = Math.hypot(whz.x2 - whz.x, whz.z2 - whz.z);
    expect(fenceLen).toBeCloseTo(6.2, 1);

    // Verify sniper cancels telegraph if player moves > 14.5m away
    simNear.player.x = -10.0; // distance to sNear (~8.9, 0) becomes ~18.9m > 14.5m
    simNear.step({ moveX: 0, moveZ: 0 }, FIXED_DT);
    expect(sNear.telegraphTimer).toBe(0);
  });

  it('2. Lv.8 evolved weapon anti-drought floor refills >= 10 enemies within 2.0s & spawns denser waves than Lv.1', () => {
    expect(WAVE_TIMELINE[0].spawnInterval).toBe(0.42);
    expect(WAVE_TIMELINE[1].spawnInterval).toBe(0.32);

    const simLv1 = new GameSim({ heroId: 'hero_zero', seed: 2026 });
    simLv1.time = 65;
    simLv1.weapons[0].cooldownTimer = 999;
    simLv1.enemies.resetAll();
    // Pre-fill above Lv.1 floor to compare steady-state spawn rate or test from empty
    simLv1.stepFrames(120); // 2.0 seconds
    const countLv1 = simLv1.enemies.activeCount;

    const simLv8 = new GameSim({ heroId: 'hero_zero', seed: 2026 });
    simLv8.time = 65;
    simLv8.player.level = 8;
    simLv8.weapons = [
      {
        id: 'evo_glaive_halo',
        baseId: 'w_glaive',
        level: 6,
        evolved: true,
        cooldownTimer: 999,
        orbitAngle: 0,
        empTimer: 0,
      },
      {
        id: 'evo_rail_web',
        baseId: 'w_rail',
        level: 6,
        evolved: true,
        cooldownTimer: 999,
        orbitAngle: 0,
        empTimer: 0,
      },
    ];
    simLv8.activeSynergies.add('syn_zero_iaido');
    simLv8.enemies.resetAll();

    // Step 6 frames (0.1s) first to verify spawn perimeter is strictly 12.6m-15.6m (zero face-spawning!)
    simLv8.stepFrames(6);
    expect(simLv8.enemies.activeCount).toBeGreaterThanOrEqual(3);
    for (const idx of simLv8.enemies.activeIndices) {
      const e = simLv8.enemies.items[idx];
      const d = Math.hypot(e.x - simLv8.player.x, e.z - simLv8.player.z);
      expect(d).toBeGreaterThanOrEqual(11.8);
      expect(d).toBeLessThanOrEqual(16.0);
    }

    // Finish 2.0s total (114 more frames) -> anti-drought surge refills well past >= 10 & denser than Lv.1
    simLv8.stepFrames(114);
    const countLv8 = simLv8.enemies.activeCount;

    expect(countLv8).toBeGreaterThanOrEqual(10);
    expect(countLv8).toBeGreaterThan(countLv1);
  });

  it('3. e_mortar fires arcing mortar_strike (1.15s) that detonates into 3.6s magma_pool DoT', () => {
    expect(ENEMY_ARCHETYPES.e_mortar).toBeDefined();
    const sim = new GameSim({ heroId: 'hero_zero', seed: 301 });
    sim.weapons[0].cooldownTimer = 999;

    // Pre-fill dummy enemies far away so wave spawner doesn't interfere with HP checks
    for (let i = 0; i < 16; i++) {
      const dummy = sim.spawnEnemy('e_hulk', 45 + i, 45)!;
      dummy.speed = 0;
    }

    const mortar = sim.spawnEnemy('e_mortar', 8.5, 0)!;
    mortar.attackTimer = 0.01;
    sim.stepFrames(2);

    const strikeIdx = sim.hazards.activeIndices.find(
      (idx) => sim.hazards.items[idx].kind === 'mortar_strike'
    );
    expect(strikeIdx).toBeDefined();
    const strike = sim.hazards.items[strikeIdx!];
    expect(strike.duration).toBeCloseTo(1.15, 2);
    expect(strike.radius).toBeCloseTo(2.25, 2);

    const hpBeforeDetonation = sim.player.hp;
    // Step past 1.15s detonation (player standing still at (0, 0) target spot)
    sim.stepFrames(72);
    expect(sim.player.hp).toBeLessThan(hpBeforeDetonation);

    const poolIdx = sim.hazards.activeIndices.find(
      (idx) => sim.hazards.items[idx].kind === 'magma_pool'
    );
    expect(poolIdx).toBeDefined();
    const pool = sim.hazards.items[poolIdx!];
    expect(pool.duration).toBeCloseTo(3.6, 2);

    // Step another 0.55s so invulnerability expires and magma_pool ticks DoT damage
    const hpAfterBlast = sim.player.hp;
    sim.stepFrames(35);
    expect(sim.player.hp).toBeLessThan(hpAfterBlast);
    expect(sim.recentHits.some((h) => h.attackKind === 'hazard')).toBe(true);
  });

  it('4. e_pulsar telegraphs 0.8s pulsar_charge then emits EMP shockwave + 5 radial saw_disc projectiles', () => {
    expect(ENEMY_ARCHETYPES.e_pulsar).toBeDefined();
    const sim = new GameSim({ heroId: 'hero_prism', seed: 302 });
    sim.weapons[0].cooldownTimer = 999;

    const pulsar = sim.spawnEnemy('e_pulsar', 7.2, 0)!;
    pulsar.attackTimer = 0.01;
    sim.stepFrames(2);

    expect(pulsar.telegraphTimer).toBeGreaterThan(0.7);
    expect(
      sim.hazards.activeIndices.some((idx) => sim.hazards.items[idx].kind === 'pulsar_charge')
    ).toBe(true);

    // Advance past 0.8s charge completion
    sim.stepFrames(52);

    const empWave = sim.hazards.activeIndices
      .map((idx) => sim.hazards.items[idx])
      .find((hz) => hz.kind === 'boss_shockwave' && hz.sourceId === 'e_pulsar');
    expect(empWave).toBeDefined();
    expect(empWave!.maxRadius).toBeCloseTo(8.5, 2);

    const sawBullets = sim.enemyBullets.activeIndices
      .map((idx) => sim.enemyBullets.items[idx])
      .filter((b) => b.sourceArchetype === 'e_pulsar' && b.visualKind === 'saw_disc');
    expect(sawBullets.length).toBe(5);
  });

  it('5. e_phantom places 0.80s phantom_sigil then blinks onto sigil & cleaves (dashable for Perfect Dodge)', () => {
    expect(ENEMY_ARCHETYPES.e_phantom).toBeDefined();
    const sim = new GameSim({ heroId: 'hero_specter', seed: 303 });
    sim.weapons[0].cooldownTimer = 999;

    const phantom = sim.spawnEnemy('e_phantom', 0, 8.5)!;
    phantom.attackTimer = 0.01;
    sim.stepFrames(2);

    expect(phantom.telegraphTimer).toBeGreaterThan(0.7);
    const sigil = sim.hazards.activeIndices
      .map((idx) => sim.hazards.items[idx])
      .find((hz) => hz.kind === 'phantom_sigil');
    expect(sigil).toBeDefined();
    expect(sigil!.radius).toBeCloseTo(2.15, 2);

    const targetX = phantom.telegraphX;
    const targetZ = phantom.telegraphZ;

    // Step right up to blink cleave while player dashes on the blink frame -> triggers Perfect Dodge!
    sim.stepFrames(46);
    sim.step({ moveX: 1, moveZ: 0, dash: true }, FIXED_DT);
    sim.stepFrames(4);

    expect(Math.hypot(phantom.x - targetX, phantom.z - targetZ)).toBeLessThan(0.5);
    expect(sim.stats.perfectDodges).toBeGreaterThanOrEqual(1);
  });

  it('6. Distinct projectile visualKinds: e_sniper -> lance, e_vanguard -> saw_disc, boss_omega -> void_orb & drone orbit = 2.85m', () => {
    const sim = new GameSim({ heroId: 'hero_zero', seed: 304 });
    sim.weapons = [
      { id: 'w_bits', baseId: 'w_bits', level: 3, evolved: false, cooldownTimer: 99, orbitAngle: 0, empTimer: 0 },
    ];
    sim.syncDroneBits();
    sim.stepFrames(30);
    const droneDist = Math.hypot(sim.droneBits[0].x - sim.player.x, sim.droneBits[0].z - sim.player.z);
    expect(droneDist).toBeCloseTo(2.85, 1);

    const sniper = sim.spawnEnemy('e_sniper', 8.0, 0)!;
    sniper.attackTimer = 0.01;
    const vanguard = sim.spawnEnemy('e_vanguard', -8.0, 0, true)!;
    vanguard.introTimer = 0;
    vanguard.attackTimer = 0.01;
    const omega = sim.spawnEnemy('boss_omega', 0, -10.0, true)!;
    omega.introTimer = 0;
    omega.attackTimer = 0.01;

    sim.stepFrames(70);

    const kindsBySource = new Map<string, string>();
    for (const idx of sim.enemyBullets.activeIndices) {
      const b = sim.enemyBullets.items[idx];
      kindsBySource.set(b.sourceArchetype, b.visualKind);
    }
    expect(kindsBySource.get('e_sniper')).toBe('lance');
    expect(kindsBySource.get('e_vanguard')).toBe('saw_disc');
    expect(kindsBySource.get('boss_omega')).toBe('void_orb');
  });
});
