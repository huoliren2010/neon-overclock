import { expect, test } from '@playwright/test';

const SHOT_DIR = '/tmp/neon_qa/shots';
const PREVIEW_DIR = '/tmp/neon_qa/previews';
const V12_SHOT_DIR = '/tmp/neon_v12_shots';

test.describe('NEON OVERCLOCK · Stage B Full E2E, 13 Visual Captures & 500-Mob Benchmark', () => {
  test('Full UI/UX loop, 3D volumetric Ultimates, 375x667 ergonomics & 520-enemy perf', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('requestfailed', (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText})`);
    });

    await page.goto('/?manualStep=1', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__NEON_DEBUG__?.ready), null, {
      timeout: 20000,
    });

    // Advance showcase rotation slightly so 3D mecha & cyber grid look dynamic
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.ui.setScreen('title');
      // Seed rich telemetry for title/shop showcase
      api.sim.saveData.credits = 380;
      api.sim.saveData.bestSurvivalSec = 548;
      api.sim.saveData.victories = 2;
      api.ui.renderStaticScreens();
    });

    // Verify ZERO 999px capsule buttons anywhere on Title
    const maxBtnRadiusTitle = await page.evaluate(() => {
      let maxR = 0;
      document.querySelectorAll('button').forEach((b) => {
        const r = parseFloat(getComputedStyle(b).borderTopLeftRadius || '0');
        if (r > maxR) maxR = r;
      });
      return maxR;
    });
    expect(maxBtnRadiusTitle).toBeLessThanOrEqual(12);

    // Test Language Toggle (zh -> en -> zh) & Protocol Toggle (normal -> overdrive -> normal)
    await page.click('#btn-title-lang');
    await expect(page.locator('#btn-title-start')).toContainText('SELECT STRIKER');
    await page.click('#btn-title-lang');
    await expect(page.locator('#btn-title-start')).toContainText('特工整备');

    await page.click('#btn-title-diff');
    await expect(page.locator('#btn-title-diff')).toHaveClass(/is-overdrive/);
    await page.click('#btn-title-diff');

    // SHOT 01: Title Screen + Live 3D Sculta Mecha Showcase
    await page.screenshot({ path: `${SHOT_DIR}/01-title.png` });

    // Navigate to Shop (#screen-shop), configure maxed + affordable + low-credits states & test buying
    await page.click('#btn-title-shop');
    await expect(page.locator('#screen-shop')).toBeVisible();

    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.sim.saveData.credits = 210;
      api.sim.saveData.shopLevels.shop_magnet = 5; // Maxed state
      api.sim.saveData.shopLevels.shop_reactor = 3; // Cost 355 > 130 after buying hull -> insufficient state
      api.ui.renderStaticScreens();
    });

    // Click purchase on shop_hull (cost 80 -> credits 210 -> 130, Lv.0 -> Lv.1)
    const buyHullBtn = page.getByTestId('shop-buy-shop_hull');
    await expect(buyHullBtn).toBeEnabled();
    await buyHullBtn.click();
    await expect(page.getByTestId('shop-credits')).toContainText('130');
    await expect(page.getByTestId('shop-buy-shop_magnet')).toBeDisabled();
    await expect(page.getByTestId('shop-buy-shop_reactor')).toBeDisabled();

    // SHOT 04: Cyberware Lab Shop (showing affordable gold plaque + maxed disabled + low-credits disabled)
    await page.screenshot({ path: `${SHOT_DIR}/04-shop.png` });

    await page.click('#btn-shop-back');
    await expect(page.locator('#screen-title')).toBeVisible();

    // Navigate to Character Select (#screen-charselect) on Desktop (1280x720)
    await page.click('#btn-title-start');
    await expect(page.locator('#screen-charselect')).toBeVisible();

    // Preview all 3 Strikers
    await page.locator('[data-hero-card="hero_prism"]').click();
    await page.locator('[data-hero-card="hero_specter"]').click();
    await page.locator('[data-hero-card="hero_zero"]').click();

    // SHOT 02: Desktop 3-Striker Character Select
    await page.screenshot({ path: `${SHOT_DIR}/02-charselect-desktop.png` });

    // Switch viewport to Mobile Portrait 375x667 & assert 1-Screen Zero-Cutoff Ergonomics!
    await page.setViewportSize({ width: 375, height: 667 });
    await page.locator('[data-hero-tab="hero_prism"]').click();
    await expect(page.locator('#btn-select-hero-hero_prism')).toBeVisible();

    const mobileMetrics = await page.evaluate(() => {
      const deployBtn = document.getElementById('btn-select-hero-hero_prism')!.getBoundingClientRect();
      const diffBtn = document.getElementById('btn-char-diff')!.getBoundingClientRect();
      const backBtn = document.getElementById('btn-char-back')!.getBoundingClientRect();
      return {
        deployBottom: deployBtn.bottom,
        diffBottom: diffBtn.bottom,
        backBottom: backBtn.bottom,
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(mobileMetrics.deployBottom).toBeLessThanOrEqual(667);
    expect(mobileMetrics.diffBottom).toBeLessThanOrEqual(667);
    expect(mobileMetrics.backBottom).toBeLessThanOrEqual(667);
    expect(mobileMetrics.scrollWidth).toBeLessThanOrEqual(375);

    // SHOT 03: Mobile 375x667 1-Screen Character Select
    await page.screenshot({ path: `${SHOT_DIR}/03-charselect-mobile-375x667.png` });

    // Restore 1280x720 Desktop Viewport & Deploy into Combat!
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('[data-hero-card="hero_zero"]').click();
    await page.click('#btn-select-hero-hero_zero');
    await expect(page.locator('#game-hud')).toBeVisible();

    // Verify HUD Mute & Pause Touch Targets >= 44x44px
    const hudBtnSizes = await page.evaluate(() => {
      const mute = document.getElementById('btn-hud-mute')!.getBoundingClientRect();
      const pause = document.getElementById('btn-hud-pause')!.getBoundingClientRect();
      return {
        muteW: mute.width,
        muteH: mute.height,
        pauseW: pause.width,
        pauseH: pause.height,
      };
    });
    expect(hudBtnSizes.muteW).toBeGreaterThanOrEqual(44);
    expect(hudBtnSizes.muteH).toBeGreaterThanOrEqual(44);
    expect(hudBtnSizes.pauseW).toBeGreaterThanOrEqual(44);
    expect(hudBtnSizes.pauseH).toBeGreaterThanOrEqual(44);

    // Test Pause Modal (#pause-modal) & 3-Column Footer Alignment
    await page.click('#btn-hud-pause');
    await expect(page.locator('#pause-modal')).toBeVisible();

    const pauseGridCheck = await page.evaluate(() => {
      const resume = document.getElementById('btn-pause-resume')!.getBoundingClientRect();
      const sfx = document.getElementById('btn-pause-sfx')!.getBoundingClientRect();
      const shake = document.getElementById('btn-pause-shake')!.getBoundingClientRect();
      return {
        leftDiff: Math.abs(resume.left - sfx.left),
        rightDiff: Math.abs(resume.right - shake.right),
        sameRow: Math.abs(sfx.top - shake.top) < 2,
      };
    });
    expect(pauseGridCheck.leftDiff).toBeLessThanOrEqual(2);
    expect(pauseGridCheck.rightDiff).toBeLessThanOrEqual(2);
    expect(pauseGridCheck.sameRow).toBe(true);

    // SHOT 13: Pause Modal + Flush 3-Column Footer
    await page.screenshot({ path: `${SHOT_DIR}/13-pause-modal.png` });
    await page.click('#btn-pause-resume');
    await expect(page.locator('#pause-modal')).toBeHidden();

    // SHOT 05: Closer 2.5D HD Combat Action (Glaive + Volumetric Refracting Railgun + Zenith 4.5m Missiles + Drone Bits + 6m Pylons)
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.weapons = [
        { id: 'w_glaive', baseId: 'w_glaive', level: 4, evolved: false, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
        { id: 'evo_rail_web', baseId: 'w_rail', level: 6, evolved: true, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
        { id: 'w_bits', baseId: 'w_bits', level: 4, evolved: false, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
        { id: 'w_missile', baseId: 'w_missile', level: 5, evolved: false, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
      ];
      api.sim.syncDroneBits();
      const ring: Array<[string, number, number]> = [
        ['e_crawler', -3.6, -2.4],
        ['e_hulk', 4.4, -3.2],
        ['e_hulk', -5.2, 2.2],
        ['e_sniper', -7.2, -5.8],
        ['e_cube', 5.6, 2.6],
        ['e_interceptor', 7.4, -5.2],
        ['e_weaver', -2.0, -6.5],
        ['e_crawler', 2.6, 4.0],
      ];
      for (const [arch, x, z] of ring) {
        const e = api.sim.spawnEnemy(arch as never, x, z, true);
        if (e) e.attackTimer = 0.05;
      }
      api.sim.rebuildSpatialHash();
      api.debugStepFrames(16, { moveX: 0.4, moveZ: -0.3 }, true);
    });
    await page.screenshot({ path: `${SHOT_DIR}/05-combat-vfx-hd.png` });

    // SHOT 06: Rebuilt Zero-Pulse Ultimate (14 Curved Dual-Tone Cyan+Magenta Dimensional Rift Arcs)
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.spawnEnemy('e_hulk', -4.8, -3.5, true);
      api.sim.spawnEnemy('e_weaver', 5.2, -3.2, true);
      api.sim.spawnEnemy('e_cube', 4.4, 3.4, true);
      api.sim.spawnEnemy('e_interceptor', -5.4, 2.8, true);
      api.sim.player.ultCharge = 100;
      api.debugStepFrames(8, { moveX: 0.3, moveZ: -0.5, ultimate: true }, true);
    });
    await page.screenshot({ path: `${SHOT_DIR}/06-ult-zero-pulse.png` });

    // SHOT 07: Rebuilt Prism-Aegis Ultimate (Multi-Layer Orbital Cannon + Counter-Rotating Rings + Ground Cyber Sigil + 6 Volumetric Beams w/ Node Spheres)
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_prism');
      api.sim.weapons = [
        { id: 'evo_rail_web', baseId: 'w_rail', level: 6, evolved: true, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
      ];
      api.sim.spawnEnemy('e_hulk', -5.5, -4.0, true);
      api.sim.spawnEnemy('e_hulk', 5.8, -3.6, true);
      api.sim.spawnEnemy('e_weaver', 6.2, 3.0, true);
      api.sim.spawnEnemy('e_cube', -5.2, 3.6, true);
      api.sim.player.ultCharge = 100;
      api.debugStepFrames(14, { moveX: 0, moveZ: 0, ultimate: true }, true);
    });
    await page.screenshot({ path: `${SHOT_DIR}/07-ult-prism-aegis.png` });

    // SHOT 08: Rebuilt Specter-Swarm Ultimate (Obsidian Dark Core + Skewed Accretion Rings + Shards + 10 Forked Lightning Chains)
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_specter');
      // Place enemies around perimeter so singularity forms at (-3.5, -1.5) with unobstructed dark event-horizon core!
      api.sim.player.yaw = -Math.PI * 0.42;
      api.sim.spawnEnemy('e_hulk', -8.8, -3.5, true);
      api.sim.spawnEnemy('e_weaver', -7.2, 2.8, true);
      api.sim.spawnEnemy('e_cube', 3.4, -5.2, true);
      api.sim.spawnEnemy('e_hulk', 5.2, 2.6, true);
      api.sim.player.ultCharge = 100;
      api.debugStepFrames(14, { moveX: 0.1, moveZ: 0.1, ultimate: true }, true);
    });
    await page.screenshot({ path: `${SHOT_DIR}/08-ult-specter-swarm.png` });

    // SHOT 09: Sector Boss Omega-Core Phase 2 Battle + Boss HP Bar + Crimson-Black Barrage vs Cyan/Violet Beams
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_prism');
      api.sim.time = 312;
      api.sim.omegaSpawned = true;
      api.sim.weapons = [
        { id: 'evo_rail_web', baseId: 'w_rail', level: 6, evolved: true, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
        { id: 'w_bits', baseId: 'w_bits', level: 4, evolved: false, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
      ];
      api.sim.syncDroneBits();
      // Place Boss Omega on mid-left (-5.8m, -1.2m) so full 4-node 3D boss rig & black-core crimson barrage are 100% framed below top HUD!
      const boss = api.sim.spawnEnemy('boss_omega', -6.0, -1.0, true)!;
      boss.introTimer = 0;
      boss.bossPhase = 2;
      boss.hp = Math.round(boss.maxHp * 0.42);
      boss.attackTimer = 0.02;
      api.sim.spawnOmegaShockwave(boss.x, boss.z, 16, 6.5);
      api.sim.spawnEnemy('e_crawler', 4.8, -2.2);
      api.sim.spawnEnemy('e_cube', 5.2, 2.4);
      api.debugStepFrames(18, { moveX: 0.4, moveZ: 0.15 }, true);
    });
    await expect(page.locator('#boss-hp-panel')).toBeVisible();
    await expect(page.locator('#boss-phase-tag')).toContainText('PHASE II');
    await page.screenshot({ path: `${SHOT_DIR}/09-boss-omega-core.png` });

    // SHOT 10: Upgrade 3-Choice Modal + Dynamic Canvas Skill Previews + Multi-Weapon Evolution Switcher (preserving Slot 2!)
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.overclockCores = 2;
      api.sim.weapons = [
        { id: 'w_glaive', baseId: 'w_glaive', level: 5, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
        { id: 'w_rail', baseId: 'w_rail', level: 5, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
        { id: 'w_missile', baseId: 'w_missile', level: 3, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
      ];
      api.sim.addXp(api.sim.player.xpToNext);
      api.ui.update(1 / 60);
    });
    await expect(page.locator('#levelup-modal')).toBeVisible();
    await expect(page.locator('#evo-weapon-tabs')).toBeVisible();

    const thirdCardBeforeSwitch = await page.getByTestId('upgrade-card-2').innerText();
    await page.getByTestId('evo-tab-w_rail').click();
    const thirdCardAfterSwitch = await page.getByTestId('upgrade-card-2').innerText();
    expect(thirdCardAfterSwitch).toBe(thirdCardBeforeSwitch);
    await expect(page.getByTestId('upgrade-card-0')).toContainText('光谱折射网');
    await expect(page.getByTestId('upgrade-card-0')).toContainText('永久放弃');

    await page.screenshot({ path: `${SHOT_DIR}/10-evo-tabs-upgrade.png` });
    await page.getByTestId('upgrade-card-0').click();
    await expect(page.locator('#levelup-modal')).toBeHidden();

    // SHOT 11: Ceremonial Holo-Cache Chest Modal + Burnished Gilded Claim Plaque
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.sim.rollChestReward(true);
      api.ui.update(1 / 60);
    });
    await expect(page.locator('#chest-modal')).toBeVisible();
    await expect(page.locator('#btn-claim-chest')).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/11-holo-cache-chest.png` });
    await page.click('#btn-claim-chest');
    await expect(page.locator('#chest-modal')).toBeHidden();

    // 520-Enemy InstancedMesh + 4 Evolved Weapons + Selective HDR Bloom Benchmark (< 8.0 ms)
    const benchResult = await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.weapons = [
        { id: 'evo_glaive_halo', baseId: 'w_glaive', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0 },
        { id: 'evo_rail_web', baseId: 'w_rail', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0 },
        { id: 'evo_bits_tesla', baseId: 'w_bits', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0.2 },
        { id: 'evo_missile_apoc', baseId: 'w_missile', level: 6, evolved: true, cooldownTimer: 0, orbitAngle: 0, empTimer: 0 },
      ];
      api.sim.syncDroneBits();
      const swarm = api.spawnBenchSwarm(520);
      const diag = api.getDiagnostics();
      return { swarm, diag };
    });
    console.log('STAGE-B 520-MOB BENCHMARK:', JSON.stringify(benchResult));
    expect(benchResult.swarm.avgWorkMs).toBeLessThan(8.0);

    // SHOT 12: Death Recap Modal (#gameover-modal) + DPS Attribution Bars + Flush 2-Tier Footer
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.sim.revivesLeft = 0;
      api.sim.time = 274;
      api.sim.player.invulnTimer = 0;
      api.sim.player.dashTimer = 0;
      api.sim.damagePlayer(32, 'e_sniper', '磁轨狙击手', -4.2, -3.5, 'projectile');
      api.sim.player.invulnTimer = 0;
      api.sim.damagePlayer(999, 'boss_omega', '奥米茄 · OMEGA-CORE', -3.0, -4.0, 'shockwave');
      api.debugStepFrames(1, { moveX: 0, moveZ: 0 }, false);
    });
    await expect(page.locator('#gameover-modal')).toBeVisible();
    await expect(page.locator('#recap-killer-badge')).toContainText('OMEGA-CORE');
    await expect(page.locator('#recap-evasion-tip')).toContainText('圆环冲击波');
    await expect(page.locator('#recap-dps-bars')).toBeVisible();
    await expect(page.locator('#recap-shop-gap')).toBeVisible();

    const footerAlign = await page.evaluate(() => {
      const restart = document.getElementById('restart-btn')!.getBoundingClientRect();
      const shop = document.getElementById('btn-go-shop')!.getBoundingClientRect();
      const title = document.getElementById('btn-gameover-title')!.getBoundingClientRect();
      return {
        leftAligned: Math.abs(restart.left - shop.left) <= 2,
        rightAligned: Math.abs(restart.right - title.right) <= 2,
        equalHalfWidth: Math.abs(shop.width - title.width) <= 2,
        sameRow: Math.abs(shop.top - title.top) <= 2,
      };
    });
    expect(footerAlign).toEqual({
      leftAligned: true,
      rightAligned: true,
      equalHalfWidth: true,
      sameRow: true,
    });

    await page.screenshot({ path: `${SHOT_DIR}/12-gameover-recap.png` });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
  });

  test('v1.1 True 3D Sculta Mini-Dojo Skill Previews: pixel-diff hard assertions & 4 preview captures', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/?manualStep=1', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__NEON_DEBUG__?.ready), null, {
      timeout: 20000,
    });

    // 1. P1: Exact user-reported trio [p_cap, p_clock, p_split]
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.passives = { p_split: 1 }; // p_cap Lv1->Lv2 would activate syn_vortex at Lv2, at Lv1 shows component badge!
      api.forceUpgradeCards(['p_cap', 'p_clock', 'p_split']);
    });
    await expect(page.locator('#levelup-modal')).toBeVisible();

    // Capture frame A pixels, wait 280ms of live 3D RAF animation, then capture frame B pixels & compare!
    const frameA = await page.evaluate(() => {
      const canvases = Array.from(
        document.querySelectorAll<HTMLCanvasElement>('.skill-preview-canvas')
      );
      return canvases.map((c) => {
        const ctx = c.getContext('2d')!;
        return Array.from(ctx.getImageData(0, 0, c.width, c.height).data);
      });
    });

    await page.waitForTimeout(280);
    await page.screenshot({ path: `${PREVIEW_DIR}/p1-passives-cap-clock-split.png` });

    const pixelMetrics = await page.evaluate((prevFrames) => {
      const canvases = Array.from(
        document.querySelectorAll<HTMLCanvasElement>('.skill-preview-canvas')
      );
      const curFrames = canvases.map((c) => {
        const ctx = c.getContext('2d')!;
        return ctx.getImageData(0, 0, c.width, c.height).data;
      });

      const nonBlackRatios = curFrames.map((data) => {
        const totalPx = data.length / 4;
        let lit = 0;
        // Background clear color is #050a16 => rgb(5, 10, 22)
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > 14 || data[i + 1] > 20 || data[i + 2] > 36) {
            lit++;
          }
        }
        return Number((lit / totalPx).toFixed(4));
      });

      const meanAbsDiff = (a: Uint8ClampedArray | number[], b: Uint8ClampedArray | number[]) => {
        let sum = 0;
        let channels = 0;
        for (let i = 0; i < a.length; i += 4) {
          sum +=
            Math.abs(a[i] - b[i]) +
            Math.abs(a[i + 1] - b[i + 1]) +
            Math.abs(a[i + 2] - b[i + 2]);
          channels += 3;
        }
        return Number((sum / channels).toFixed(3));
      };

      return {
        nonBlackRatios,
        pairwiseDiff_0_1: meanAbsDiff(curFrames[0], curFrames[1]),
        pairwiseDiff_0_2: meanAbsDiff(curFrames[0], curFrames[2]),
        pairwiseDiff_1_2: meanAbsDiff(curFrames[1], curFrames[2]),
        temporalMotion_0: meanAbsDiff(prevFrames[0], curFrames[0]),
        temporalMotion_1: meanAbsDiff(prevFrames[1], curFrames[1]),
        temporalMotion_2: meanAbsDiff(prevFrames[2], curFrames[2]),
      };
    }, frameA);

    console.log('V1.1 3D PREVIEW PIXEL METRICS:', JSON.stringify(pixelMetrics));

    // Hard assertions: >15% non-black pixels, distinct pairwise 3D scenes, and live temporal 3D motion!
    for (const ratio of pixelMetrics.nonBlackRatios) {
      expect(ratio).toBeGreaterThan(0.15);
    }
    expect(pixelMetrics.pairwiseDiff_0_1).toBeGreaterThan(8.0);
    expect(pixelMetrics.pairwiseDiff_0_2).toBeGreaterThan(8.0);
    expect(pixelMetrics.pairwiseDiff_1_2).toBeGreaterThan(8.0);
    expect(pixelMetrics.temporalMotion_0).toBeGreaterThan(1.5);
    expect(pixelMetrics.temporalMotion_1).toBeGreaterThan(1.5);
    expect(pixelMetrics.temporalMotion_2).toBeGreaterThan(1.5);

    // 2. P2: [p_phase (Gold Synergy Activation!), p_nano (3D Geodesic Shield), w_missile (3D Parabolic Zenith)]
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_specter');
      api.sim.passives = { p_phase: 1 }; // Selecting p_phase Lv.2 immediately activates syn_afterimage!
      api.forceUpgradeCards(['p_phase', 'p_nano', 'w_missile']);
    });
    await expect(page.getByTestId('upgrade-card-0')).toContainText('选后激活联动');
    await page.waitForTimeout(260);
    await page.screenshot({ path: `${PREVIEW_DIR}/p2-passives-phase-nano-missile.png` });

    // 3. P3: [w_glaive, w_bits (3D drone_bit orbiting), w_rail (3D refracting laser)]
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.weapons = [
        { id: 'w_glaive', baseId: 'w_glaive', level: 2, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
        { id: 'w_bits', baseId: 'w_bits', level: 2, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
      ];
      api.forceUpgradeCards(['w_glaive', 'w_bits', 'w_rail']);
    });
    await expect(page.getByTestId('upgrade-card-0')).toContainText('零式·瞬狱拔刀');
    await page.waitForTimeout(260);
    await page.screenshot({ path: `${PREVIEW_DIR}/p3-weapons-glaive-bits-rail.png` });

    // 4. P4: Evolution Tabs + 3D Spectrum Web + 3D Fusion Lance + Synergy Component Badge
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_prism');
      api.sim.overclockCores = 2;
      api.sim.passives = {};
      api.sim.weapons = [
        { id: 'w_glaive', baseId: 'w_glaive', level: 5, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
        { id: 'w_rail', baseId: 'w_rail', level: 5, evolved: false, cooldownTimer: 1, orbitAngle: 0, empTimer: 0 },
      ];
      api.forceUpgradeCards(['evo_rail_web', 'evo_rail_lance', 'p_cap']);
      api.sim.activeEvoBaseWeaponId = 'w_rail';
      api.ui.syncModals();
    });
    await expect(page.locator('#evo-weapon-tabs')).toBeVisible();
    await expect(page.getByTestId('upgrade-card-2')).toContainText('联动组件');
    await page.waitForTimeout(260);
    await page.screenshot({ path: `${PREVIEW_DIR}/p4-evolutions-3d.png` });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('v1.2 Hero Clarity, Diegetic Telegraphs, 3 New Enemies, High-Level Density, Hub Link & 6 JPG Captures', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/?manualStep=1', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__NEON_DEBUG__?.ready), null, {
      timeout: 20000,
    });

    // Verify subtle Dual Realms Arcade Hub Portal link on Title screen
    const hubLink = page.locator('#hub-portal-link');
    await expect(hubLink).toBeVisible();
    await expect(hubLink).toHaveAttribute(
      'href',
      'https://huoliren2010.github.io/dual-realms-arcade/'
    );
    await expect(hubLink).toContainText('⇄ 双界游廊');

    // 1. 01-hero-zero-clarity.jpg — Upgraded striker_zero close-up in combat
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.enemies.resetAll();
      api.sim.hazards.resetAll();
      api.sim.enemyBullets.resetAll();
      api.sim.weapons = [
        { id: 'w_glaive', baseId: 'w_glaive', level: 4, evolved: false, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
        { id: 'w_bits', baseId: 'w_bits', level: 3, evolved: false, cooldownTimer: 0.12, orbitAngle: 0.95, empTimer: 0 },
      ];
      api.sim.syncDroneBits();

      const horde: Array<[string, number, number, boolean]> = [
        ['e_crawler', -4.2, -2.6, false],
        ['e_crawler', -5.4, 1.4, false],
        ['e_hulk', 4.8, -3.0, true],
        ['e_cube', 5.4, 2.1, false],
        ['e_mortar', -6.8, -4.8, false],
        ['e_pulsar', 6.8, -4.4, false],
        ['e_phantom', 3.5, 4.2, false],
        ['e_crawler', -3.0, 4.5, false],
        ['e_hulk', -7.2, -0.6, false],
        ['e_cube', 7.4, 0.2, false],
        ['e_crawler', 0.8, -5.6, false],
        ['e_phantom', -1.8, -6.2, true],
      ];
      for (const [arch, x, z, elite] of horde) {
        const e = api.sim.spawnEnemy(arch as never, x, z, elite);
        if (e) e.attackTimer = 2.5;
      }
      api.sim.rebuildSpatialHash();
      api.debugStepFrames(8, { moveX: 0.38, moveZ: 0.55 }, true);
    });
    await page.screenshot({
      path: `${V12_SHOT_DIR}/01-hero-zero-clarity.jpg`,
      type: 'jpeg',
      quality: 92,
    });

    // 2. 02-hero-prism-specter.jpg — Upgraded striker_prism silhouette & non-blown-out two-tone armor
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_prism');
      api.sim.enemies.resetAll();
      api.sim.hazards.resetAll();
      api.sim.weapons = [
        { id: 'w_rail', baseId: 'w_rail', level: 4, evolved: false, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
        { id: 'w_bits', baseId: 'w_bits', level: 3, evolved: false, cooldownTimer: 0.08, orbitAngle: 1.1, empTimer: 0 },
      ];
      api.sim.syncDroneBits();

      const foes: Array<[string, number, number]> = [
        ['e_hulk', -4.8, -3.2],
        ['e_pulsar', 5.2, -3.4],
        ['e_mortar', -6.2, 2.2],
        ['e_phantom', 4.6, 2.8],
        ['e_cube', 0.5, -5.8],
        ['e_crawler', -3.2, 4.4],
        ['e_crawler', 6.8, -0.5],
      ];
      for (const [arch, x, z] of foes) {
        const e = api.sim.spawnEnemy(arch as never, x, z, false);
        if (e) e.attackTimer = 2.0;
      }
      api.sim.rebuildSpatialHash();
      api.debugStepFrames(6, { moveX: -0.35, moveZ: 0.5 }, true);
    });
    await page.screenshot({
      path: `${V12_SHOT_DIR}/02-hero-prism-specter.jpg`,
      type: 'jpeg',
      quality: 92,
    });

    // 3. 03-sniper-weaver-telegraphs.jpg — On-screen e_sniper dashed laser + crosshair reticle & e_weaver dual-pylon 3D plasma fence + clean interceptor runway
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_specter');
      api.sim.enemies.resetAll();
      api.sim.hazards.resetAll();
      api.sim.enemyBullets.resetAll();
      api.sim.projectiles.resetAll();
      // Silence weapons & wave spawner briefly so telegraphs render crystal-clear
      api.sim.weapons[0].cooldownTimer = 99;
      for (let i = 0; i < 18; i++) {
        const off = api.sim.spawnEnemy('e_crawler', 60 + i, 60)!;
        off.speed = 0;
      }

      // Two on-screen Snipers locking onto visible crosshair reticles + 1 fired crimson-black lance dart
      const s1 = api.sim.spawnEnemy('e_sniper', -7.2, -3.6)!;
      s1.telegraphTimer = 0.55;
      s1.telegraphX = -0.8;
      s1.telegraphZ = 0.9;
      s1.yaw = Math.atan2(s1.telegraphX - s1.x, s1.telegraphZ - s1.z);

      const s2 = api.sim.spawnEnemy('e_sniper', 7.4, -2.8)!;
      s2.telegraphTimer = 0.78;
      s2.telegraphX = 1.3;
      s2.telegraphZ = 1.6;
      s2.yaw = Math.atan2(s2.telegraphX - s2.x, s2.telegraphZ - s2.z);

      api.sim.spawnEnemyBullet('e_sniper', '磁轨狙击手', -3.6, -1.2, 11.5, 7.2, 0.34, 18, 3.5, 'lance');

      // Two on-screen Weavers + active Dual-Core Plasma Fence w/ 3D Pylons + warning fence
      const w1 = api.sim.spawnEnemy('e_weaver', -3.4, -5.6)!;
      w1.attackTimer = 4.0;
      const hzActive = api.sim.hazards.alloc()!;
      hzActive.kind = 'weaver_laser';
      hzActive.isEnemyHazard = true;
      hzActive.sourceId = 'e_weaver';
      hzActive.sourceName = '矩阵织网者';
      hzActive.x = -4.6;
      hzActive.z = -2.4;
      hzActive.x2 = 1.6;
      hzActive.z2 = -3.2;
      hzActive.width = 0.48;
      hzActive.damage = 17;
      hzActive.telegraphTimer = 0;
      hzActive.duration = 2.8;

      const w2 = api.sim.spawnEnemy('e_weaver', 5.2, 3.2)!;
      w2.attackTimer = 4.0;
      const hzWarn = api.sim.hazards.alloc()!;
      hzWarn.kind = 'weaver_laser';
      hzWarn.isEnemyHazard = true;
      hzWarn.sourceId = 'e_weaver';
      hzWarn.sourceName = '矩阵织网者';
      hzWarn.x = 1.8;
      hzWarn.z = 3.6;
      hzWarn.x2 = 7.2;
      hzWarn.z2 = 1.2;
      hzWarn.width = 0.48;
      hzWarn.damage = 17;
      hzWarn.telegraphTimer = 0.65;
      hzWarn.duration = 2.8;

      // On-screen Interceptor projecting tapered >>> chevron dive runway (9.2m)
      const inter = api.sim.spawnEnemy('e_interceptor', 6.4, -5.4)!;
      inter.telegraphTimer = 0.62;
      const dLen = Math.hypot(-6.4, 5.4);
      inter.chargeDirX = -6.4 / dLen;
      inter.chargeDirZ = 5.4 / dLen;
      inter.telegraphX = inter.x + inter.chargeDirX * 9.2;
      inter.telegraphZ = inter.z + inter.chargeDirZ * 9.2;

      api.debugStepFrames(2, { moveX: 0, moveZ: 0 }, true);
    });
    await page.screenshot({
      path: `${V12_SHOT_DIR}/03-sniper-weaver-telegraphs.jpg`,
      type: 'jpeg',
      quality: 92,
    });

    // 4. 04-new-enemies-ground-skills.jpg — e_mortar arcing bomb + hex ring + magma_pool, e_pulsar EMP charge/shockwave + saw_disc, e_phantom blink sigil
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.enemies.resetAll();
      api.sim.hazards.resetAll();
      api.sim.enemyBullets.resetAll();
      api.sim.projectiles.resetAll();
      api.sim.weapons[0].cooldownTimer = 99;
      for (let i = 0; i < 18; i++) {
        const off = api.sim.spawnEnemy('e_crawler', 60 + i, 60)!;
        off.speed = 0;
      }

      // 1) e_mortar + mid-air 3D arcing shell + hex target ring + bubbling magma_pool
      const mortar1 = api.sim.spawnEnemy('e_mortar', -6.6, -3.6)!;
      mortar1.attackTimer = 3.0;
      mortar1.chargeActiveTimer = 0.2;
      const strike = api.sim.hazards.alloc()!;
      strike.kind = 'mortar_strike';
      strike.isEnemyHazard = true;
      strike.sourceId = 'e_mortar';
      strike.sourceName = '等离子迫击蝎';
      strike.x = -6.6;
      strike.z = -3.6;
      strike.x2 = -2.2;
      strike.z2 = 1.4;
      strike.radius = 2.25;
      strike.damage = 20;
      strike.duration = 1.15;
      strike.elapsed = 0.54; // right near 4.8m apex!

      const mortar2 = api.sim.spawnEnemy('e_mortar', -7.2, 2.0)!;
      mortar2.attackTimer = 2.6;
      const magma = api.sim.hazards.alloc()!;
      magma.kind = 'magma_pool';
      magma.isEnemyHazard = true;
      magma.sourceId = 'e_mortar';
      magma.sourceName = '等离子迫击蝎';
      magma.x = -4.5;
      magma.z = -0.8;
      magma.radius = 2.25;
      magma.damage = 14;
      magma.duration = 3.6;
      magma.elapsed = 1.1;
      magma.tickTimer = 0.3;

      // 2) e_pulsar charging + e_pulsar emitting EMP shockwave & 5 spiked saw_disc shurikens
      const pulsar1 = api.sim.spawnEnemy('e_pulsar', 5.8, -3.4)!;
      pulsar1.telegraphTimer = 0.38;
      const pCharge = api.sim.hazards.alloc()!;
      pCharge.kind = 'pulsar_charge';
      pCharge.isEnemyHazard = true;
      pCharge.sourceId = 'e_pulsar';
      pCharge.sourceName = '磁暴脉冲塔';
      pCharge.x = pulsar1.x;
      pCharge.z = pulsar1.z;
      pCharge.radius = 2.6;
      pCharge.duration = 0.8;
      pCharge.elapsed = 0.48;
      pCharge.angle = pulsar1.uid;

      const pulsar2 = api.sim.spawnEnemy('e_pulsar', 4.8, 2.4)!;
      pulsar2.attackTimer = 3.0;
      const empWave = api.sim.hazards.alloc()!;
      empWave.kind = 'boss_shockwave';
      empWave.isEnemyHazard = true;
      empWave.sourceId = 'e_pulsar';
      empWave.sourceName = '磁暴脉冲塔';
      empWave.x = pulsar2.x;
      empWave.z = pulsar2.z;
      empWave.radius = 3.4;
      empWave.maxRadius = 8.5;
      empWave.width = 0.48;
      empWave.expandSpeed = 6.6;
      empWave.damage = 18;
      empWave.duration = 3.0;

      for (let k = 0; k < 5; k++) {
        const ang = 0.35 + (k / 5) * Math.PI * 2;
        api.sim.spawnEnemyBullet(
          'e_pulsar',
          '磁暴脉冲塔',
          pulsar2.x + Math.cos(ang) * 2.3,
          pulsar2.z + Math.sin(ang) * 2.3,
          Math.cos(ang) * 8.4,
          Math.sin(ang) * 8.4,
          0.38,
          17,
          3.8,
          'saw_disc'
        );
      }

      // 3) e_phantom crouched in blink lock + dual-scythe X-slash phantom_sigil beside hero
      const phantom = api.sim.spawnEnemy('e_phantom', 1.4, -5.6)!;
      phantom.telegraphTimer = 0.35;
      phantom.telegraphX = 1.1;
      phantom.telegraphZ = -1.2;
      const sig = api.sim.hazards.alloc()!;
      sig.kind = 'phantom_sigil';
      sig.isEnemyHazard = true;
      sig.sourceId = 'e_phantom';
      sig.sourceName = '折跃猎杀者';
      sig.x = 1.1;
      sig.z = -1.2;
      sig.radius = 2.15;
      sig.duration = 0.8;
      sig.elapsed = 0.46;
      sig.angle = phantom.uid;

      api.debugStepFrames(2, { moveX: 0, moveZ: 0 }, true);
    });
    await page.screenshot({
      path: `${V12_SHOT_DIR}/04-new-enemies-ground-skills.jpg`,
      type: 'jpeg',
      quality: 92,
    });

    // 5. 05-high-level-density.jpg — Lv.10 evolved build fighting dense surging wave (40+ enemies visible cleanly, avgWorkMs < 8ms)
    const densityStats = await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_zero');
      api.sim.enemies.resetAll();
      api.sim.hazards.resetAll();
      api.sim.enemyBullets.resetAll();
      api.sim.time = 155;
      api.sim.vanguardSpawned = true;
      api.sim.player.level = 10;
      api.sim.weapons = [
        { id: 'evo_glaive_halo', baseId: 'w_glaive', level: 6, evolved: true, cooldownTimer: 0.05, orbitAngle: 0, empTimer: 0 },
        { id: 'evo_rail_web', baseId: 'w_rail', level: 6, evolved: true, cooldownTimer: 0.04, orbitAngle: 0, empTimer: 0 },
        { id: 'evo_bits_tesla', baseId: 'w_bits', level: 6, evolved: true, cooldownTimer: 0.08, orbitAngle: 0, empTimer: 0.5 },
        { id: 'evo_missile_apoc', baseId: 'w_missile', level: 6, evolved: true, cooldownTimer: 0.12, orbitAngle: 0, empTimer: 0 },
      ];
      api.sim.activeSynergies.add('syn_zero_iaido');
      api.sim.activeSynergies.add('syn_vortex');
      api.sim.syncDroneBits();

      const mix = [
        'e_crawler',
        'e_hulk',
        'e_cube',
        'e_mortar',
        'e_pulsar',
        'e_phantom',
        'e_interceptor',
        'e_weaver',
        'e_sniper',
      ];
      for (let i = 0; i < 64; i++) {
        const ang = (i / 64) * Math.PI * 2 + (i % 3) * 0.18;
        const dist = 4.6 + (i % 7) * 0.95;
        const e = api.sim.spawnEnemy(
          mix[i % mix.length] as never,
          Math.cos(ang) * dist,
          Math.sin(ang) * dist,
          i % 9 === 0
        );
        if (e) {
          e.hp = e.maxHp * 3; // keep dense horde alive across burst frame capture
          e.attackTimer = 0.5 + (i % 5) * 0.4;
        }
      }
      api.sim.rebuildSpatialHash();
      const avgWorkMs = api.debugStepFrames(10, { moveX: 0.45, moveZ: -0.35 }, true);
      return {
        activeEnemies: api.sim.enemies.activeCount,
        avgWorkMs,
      };
    });
    console.log('V1.2 LV.10 HIGH-DENSITY STATS:', JSON.stringify(densityStats));
    expect(densityStats.activeEnemies).toBeGreaterThanOrEqual(45);
    expect(densityStats.avgWorkMs).toBeLessThan(8.0);
    await page.screenshot({
      path: `${V12_SHOT_DIR}/05-high-level-density.jpg`,
      type: 'jpeg',
      quality: 92,
    });

    // Also run full 520-enemy stress benchmark with all 9 archetypes!
    const stress520 = await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      return api.spawnBenchSwarm(520);
    });
    console.log('V1.2 520-ENEMY 9-ARCHETYPE BENCHMARK:', JSON.stringify(stress520));
    expect(stress520.avgWorkMs).toBeLessThan(8.0);

    // 6. 06-mobile-375x667.jpg — Mobile 375x667 combat/HUD framing check
    await page.setViewportSize({ width: 375, height: 667 });
    await page.evaluate(() => {
      const api = window.__NEON_DEBUG__!;
      api.setHero('hero_specter');
      api.sim.enemies.resetAll();
      api.sim.hazards.resetAll();
      api.sim.enemyBullets.resetAll();
      api.sim.player.level = 5;
      api.sim.player.ultCharge = 100;
      api.sim.weapons = [
        { id: 'w_missile', baseId: 'w_missile', level: 4, evolved: false, cooldownTimer: 0.02, orbitAngle: 0, empTimer: 0 },
        { id: 'w_bits', baseId: 'w_bits', level: 3, evolved: false, cooldownTimer: 0.05, orbitAngle: 0.8, empTimer: 0 },
      ];
      api.sim.syncDroneBits();
      const mobileFoes: Array<[string, number, number]> = [
        ['e_crawler', -2.8, -3.2],
        ['e_mortar', 3.2, -4.4],
        ['e_pulsar', -3.4, 2.2],
        ['e_phantom', 2.8, 2.6],
        ['e_hulk', 0.2, -5.2],
        ['e_cube', -4.2, -0.6],
      ];
      for (const [arch, x, z] of mobileFoes) {
        const e = api.sim.spawnEnemy(arch as never, x, z, false);
        if (e) e.attackTimer = 0.4;
      }
      api.sim.rebuildSpatialHash();
      api.debugStepFrames(12, { moveX: 0.2, moveZ: 0.4 }, true);
    });
    const mobileHudBounds = await page.evaluate(() => {
      const tl = document.getElementById('hud-timeline')!.getBoundingClientRect();
      const st = document.getElementById('hud-status-card')!.getBoundingClientRect();
      const mute = document.getElementById('btn-hud-mute')!.getBoundingClientRect();
      const pause = document.getElementById('btn-hud-pause')!.getBoundingClientRect();
      return {
        tlHeight: tl.height,
        tlBottom: tl.bottom,
        stTop: st.top,
        pauseRight: pause.right,
        muteW: mute.width,
        pauseW: pause.width,
      };
    });
    expect(mobileHudBounds.pauseRight).toBeLessThanOrEqual(375);
    expect(mobileHudBounds.muteW).toBeGreaterThanOrEqual(44);
    expect(mobileHudBounds.pauseW).toBeGreaterThanOrEqual(44);
    expect(mobileHudBounds.tlBottom).toBeLessThanOrEqual(mobileHudBounds.stTop + 2);

    await page.screenshot({
      path: `${V12_SHOT_DIR}/06-mobile-375x667.jpg`,
      type: 'jpeg',
      quality: 92,
    });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
