import './ui/styles.css';
import { SynthAudioEngine } from './audio/synthAudio';
import { loadSave, saveGameData } from './data/save';
import { EnemyArchetypeId, HeroId } from './data/types';
import { CyberScene } from './render/cyberScene';
import { CyberFloor } from './render/floorShader';
import { HeroAnimator } from './render/heroAnimator';
import { ModelRegistry } from './render/modelLoader';
import { VfxRenderer } from './render/vfxRenderer';
import { WorldRenderer } from './render/worldRenderer';
import { FIXED_DT, GameSim, SimInput } from './sim/gameSim';
import { forceUpgradeCardsOnSim } from './sim/upgrades';
import { GameUiController, ScreenMode } from './ui/hud';

export interface NeonDebugApi {
  ready: boolean;
  sim: GameSim;
  ui: GameUiController;
  setScreen(mode: ScreenMode): void;
  startRun(heroId?: HeroId): void;
  setHero(heroId: HeroId): void;
  forceUpgradeCards(targetIds: string[]): void;
  debugStepFrames(frames: number, input?: SimInput, autoResolveModals?: boolean): number;
  spawnBenchSwarm(count: number): { spawned: number; avgWorkMs: number; drawCalls: number };
  getDiagnostics(): {
    isWebGL2: boolean;
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    activeEnemies: number;
    avgWorkMs: number;
  };
}

declare global {
  interface Window {
    __NEON_DEBUG__?: NeonDebugApi;
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root') as HTMLElement | null;
  if (!canvas || !uiRoot) return;

  const urlParams = new URLSearchParams(window.location.search);
  const lowPerf = urlParams.get('lowPerf') === '1';
  const heroParam = urlParams.get('hero') as HeroId | null;
  const pausedForTest = urlParams.get('manualStep') === '1';

  const save = loadSave();
  if (
    heroParam === 'hero_zero' ||
    heroParam === 'hero_prism' ||
    heroParam === 'hero_specter'
  ) {
    save.selectedHeroId = heroParam;
  }

  const audio = new SynthAudioEngine(Boolean(save.sfxMuted));
  const cyberScene = new CyberScene({ canvas, lowPerf });
  cyberScene.setScreenShakeEnabled(save.screenShake !== false);

  const floor = new CyberFloor();
  cyberScene.scene.add(floor.mesh);

  const models = new ModelRegistry();
  await models.loadAll('./');

  const sim = new GameSim({
    heroId: save.selectedHeroId,
    difficulty: save.selectedDifficulty,
    saveData: save,
  });

  const heroAnim = new HeroAnimator(cyberScene.scene, models);
  const worldRenderer = new WorldRenderer(cyberScene.scene, models);
  const vfxRenderer = new VfxRenderer(cyberScene, floor, heroAnim, models, audio);

  heroAnim.reset(sim);
  worldRenderer.prewarmShaders(cyberScene.renderer, cyberScene.camera);
  vfxRenderer.prewarmShaders();

  const startNewRun = (heroId: HeroId) => {
    save.selectedHeroId = heroId;
    saveGameData(save);
    sim.reset({
      heroId,
      difficulty: save.selectedDifficulty,
      saveData: save,
      seed: ((Date.now() ^ 0x9e3779b9) >>> 0) || 0x20261217,
    });
    worldRenderer.reset();
    vfxRenderer.reset();
    heroAnim.reset(sim);
    ui.resetRunTrackers();
    ui.setScreen('playing');
    audio.startBgm();
  };

  const returnToTitle = () => {
    audio.stopBgm();
    sim.reset({
      heroId: save.selectedHeroId,
      difficulty: save.selectedDifficulty,
      saveData: save,
    });
    worldRenderer.reset();
    vfxRenderer.reset();
    heroAnim.reset(sim);
    ui.resetRunTrackers();
    ui.setScreen('title');
  };

  let dashQueued = false;
  let ultQueued = false;

  const ui = new GameUiController(uiRoot, sim, save, audio, cyberScene, models, {
    onStartRun(heroId) {
      startNewRun(heroId);
    },
    onRestartRun() {
      startNewRun(sim.heroId);
    },
    onReturnToTitle() {
      returnToTitle();
    },
    onHeroPreviewChange(heroId) {
      heroAnim.ensureHeroModel(heroId);
    },
    onPauseChange(_paused) {
      // handled in loop
    },
    onTouchDash() {
      dashQueued = true;
    },
    onTouchUlt() {
      ultQueued = true;
    },
  });

  // Keyboard & Lifecycle controls
  const keys = new Set<string>();

  window.addEventListener('pointerdown', () => {
    audio.unlock();
  });

  window.addEventListener('keydown', (ev) => {
    audio.unlock();
    keys.add(ev.code);

    if (ev.code === 'Escape') {
      if (ui.getScreen() === 'playing') {
        ui.setPaused(!ui.isPaused());
      }
      return;
    }

    if (ui.getScreen() !== 'playing' || ui.isPaused()) return;

    if (ev.code === 'Space' || ev.code === 'ShiftLeft') {
      dashQueued = true;
    }
    if (ev.code === 'KeyQ' || ev.code === 'KeyE') {
      ultQueued = true;
    }
    if (sim.pendingLevelUp) {
      if (ev.code === 'Digit1') {
        sim.chooseUpgrade(0);
        ui.syncModals();
      }
      if (ev.code === 'Digit2') {
        sim.chooseUpgrade(1);
        ui.syncModals();
      }
      if (ev.code === 'Digit3') {
        sim.chooseUpgrade(2);
        ui.syncModals();
      }
    } else if (sim.pendingChestReward && ev.code === 'Enter') {
      sim.claimChestReward();
      ui.syncModals();
    }
  });

  window.addEventListener('keyup', (ev) => {
    keys.delete(ev.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    if (ui.getScreen() === 'playing' && !pausedForTest) {
      audio.setPaused(true);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      audio.setPaused(true);
    } else if (ui.getScreen() === 'playing' && !ui.isPaused()) {
      audio.setPaused(false);
    }
  });

  window.addEventListener('resize', () => {
    cyberScene.resize(window.innerWidth, window.innerHeight);
  });

  let renderElapsed = 0;
  let accumulator = 0;
  let lastFrameTs = performance.now();
  let lastPickupCount = 0;
  const workSamples: number[] = [];

  const recordWorkMs = (ms: number) => {
    workSamples.push(ms);
    if (workSamples.length > 60) workSamples.shift();
  };

  const getAvgWorkMs = () => {
    if (workSamples.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < workSamples.length; i++) sum += workSamples[i];
    return Number((sum / workSamples.length).toFixed(3));
  };

  const renderFrame = (dt: number) => {
    renderElapsed += dt;

    if (ui.getScreen() !== 'playing') {
      // Live 60FPS 3D Showcase Background on Title / CharSelect / Shop!
      heroAnim.updateShowcase(save.selectedHeroId, sim, dt, renderElapsed);
      worldRenderer.update(sim, renderElapsed);
      floor.update(dt, renderElapsed, 0, 0);
      cyberScene.updateCamera(dt, 0, 0, 0, 0, false, false);
      cyberScene.render();
      return;
    }

    // Pickup chime detection
    const curPickups = sim.player.xp + sim.stats.creditsEarned;
    if (curPickups > lastPickupCount) {
      audio.playPickup();
    }
    lastPickupCount = curPickups;

    heroAnim.update(sim, dt, renderElapsed);
    worldRenderer.update(sim, renderElapsed);
    vfxRenderer.update(sim, dt, renderElapsed);
    cyberScene.updateCamera(
      dt,
      sim.player.x,
      sim.player.z,
      sim.player.vx,
      sim.player.vz,
      sim.player.dashTimer > 0,
      sim.bulletTimeTimer > 0 || sim.ultTimeStopTimer > 0
    );
    cyberScene.render();
    ui.update(dt);
  };

  // Deterministic QA & E2E Benchmark API
  window.__NEON_DEBUG__ = {
    ready: true,
    sim,
    ui,
    setScreen(mode: ScreenMode) {
      ui.setScreen(mode);
      renderFrame(FIXED_DT);
    },
    startRun(heroId?: HeroId) {
      startNewRun(heroId ?? save.selectedHeroId);
      renderFrame(FIXED_DT);
    },
    setHero(heroId: HeroId) {
      save.selectedHeroId = heroId;
      sim.reset({ heroId, difficulty: save.selectedDifficulty, saveData: save, seed: 0x20261217 });
      worldRenderer.reset();
      vfxRenderer.reset();
      heroAnim.reset(sim);
      ui.resetRunTrackers();
      ui.setScreen('playing');
      renderFrame(FIXED_DT);
    },
    forceUpgradeCards(targetIds: string[]) {
      if (ui.getScreen() !== 'playing') {
        ui.setScreen('playing');
      }
      forceUpgradeCardsOnSim(sim, targetIds);
      ui.syncModals();
    },
    debugStepFrames(
      frames: number,
      input: SimInput = { moveX: 0, moveZ: 0 },
      autoResolveModals = true
    ) {
      if (ui.getScreen() !== 'playing') {
        ui.setScreen('playing');
      }
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) {
        if (autoResolveModals) {
          while (sim.pendingLevelUp) sim.chooseUpgrade(0);
          while (sim.pendingChestReward) sim.claimChestReward();
        }
        if (!ui.isPaused()) {
          sim.step(input, FIXED_DT);
        }
        if (autoResolveModals) {
          while (sim.pendingLevelUp) sim.chooseUpgrade(0);
          while (sim.pendingChestReward) sim.claimChestReward();
        }
        renderFrame(FIXED_DT);
      }
      const avg = (performance.now() - t0) / Math.max(1, frames);
      recordWorkMs(avg);
      return Number(avg.toFixed(3));
    },
    spawnBenchSwarm(count: number) {
      if (ui.getScreen() !== 'playing') {
        ui.setScreen('playing');
      }
      const pool: EnemyArchetypeId[] = [
        'e_crawler',
        'e_hulk',
        'e_sniper',
        'e_cube',
        'e_interceptor',
        'e_weaver',
        'e_mortar',
        'e_pulsar',
        'e_phantom',
      ];
      let spawned = 0;
      for (let i = 0; i < count; i++) {
        const arch = pool[i % pool.length];
        const ang = (i / count) * Math.PI * 2 * 7;
        const r = 4.5 + (i % 18) * 0.95;
        const e = sim.spawnEnemy(
          arch,
          sim.player.x + Math.cos(ang) * r,
          sim.player.z + Math.sin(ang) * r,
          i % 25 === 0,
          false
        );
        if (e) spawned++;
      }
      sim.rebuildSpatialHash();
      const avgWorkMs = this.debugStepFrames(30, { moveX: 0.6, moveZ: -0.4, dash: true }, true);
      return {
        spawned,
        avgWorkMs,
        drawCalls: cyberScene.renderer.info.render.calls,
      };
    },
    getDiagnostics() {
      const info = cyberScene.renderer.info;
      return {
        isWebGL2: cyberScene.renderer.capabilities.isWebGL2,
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        activeEnemies: sim.enemies.activeCount,
        avgWorkMs: getAvgWorkMs(),
      };
    },
  };

  // Render initial Title showcase frame immediately
  renderFrame(FIXED_DT);

  const tickLoop = (now: number) => {
    const rawDt = Math.min(0.1, Math.max(0.0001, (now - lastFrameTs) / 1000));
    lastFrameTs = now;

    if (!pausedForTest) {
      const t0 = performance.now();

      if (ui.getScreen() === 'playing' && !ui.isPaused()) {
        accumulator += rawDt;

        let mx = 0;
        let mz = 0;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
        if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;

        const touchVec = ui.getTouchMoveVector();
        if (Math.hypot(touchVec.x, touchVec.z) > 0.05) {
          mx = touchVec.x;
          mz = touchVec.z;
        }

        let steps = 0;
        while (accumulator >= FIXED_DT && steps < 5) {
          accumulator -= FIXED_DT;
          sim.step(
            {
              moveX: mx,
              moveZ: mz,
              dash: dashQueued,
              ultimate: ultQueued,
            },
            FIXED_DT
          );
          dashQueued = false;
          ultQueued = false;
          steps++;
        }
      }

      renderFrame(rawDt);
      recordWorkMs(performance.now() - t0);
    }

    requestAnimationFrame(tickLoop);
  };

  requestAnimationFrame(tickLoop);
}

void bootstrap();
