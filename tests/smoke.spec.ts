import { expect, test } from '@playwright/test';

const SHOT_DIR = '/tmp/neon_qa/shots';
const PREVIEW_DIR = '/tmp/neon_qa/previews';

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
});
