import { SynthAudioEngine } from '../audio/synthAudio';
import { ENEMY_ARCHETYPES } from '../data/enemies';
import { HERO_LIST } from '../data/heroes';
import { getDifficultyLabel, HERO_I18N, SHOP_I18N, UI_TEXT } from '../data/i18n';
import {
  getShopUpgradeCost,
  LangId,
  purchaseShopUpgrade,
  SaveDataV1,
  saveGameData,
  SHOP_ITEMS,
  ShopItemId,
} from '../data/save';
import { BaseWeaponId, HeroId, PassiveId, UpgradeCard } from '../data/types';
import { BASE_WEAPONS, getWeaponDisplayName, SYNERGIES, SYNERGY_LIST } from '../data/weapons';
import { CyberScene } from '../render/cyberScene';
import { ModelRegistry } from '../render/modelLoader';
import { GameSim } from '../sim/gameSim';
import { PreviewBindEntry, SkillPreviewAnimator } from './skillPreview';

export type ScreenMode = 'title' | 'charselect' | 'shop' | 'playing';

export interface HudCallbacks {
  onStartRun(heroId: HeroId): void;
  onRestartRun(): void;
  onReturnToTitle(): void;
  onHeroPreviewChange(heroId: HeroId): void;
  onPauseChange(paused: boolean): void;
  onTouchDash(): void;
  onTouchUlt(): void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export class GameUiController {
  private screen: ScreenMode = 'title';
  private paused = false;
  private readonly previewAnimator: SkillPreviewAnimator;

  // Virtual floating joystick state
  private joyActive = false;
  private joyPointerId = -1;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyVecX = 0;
  private joyVecZ = 0;
  private hasUsedTouchDrag = false;

  // Dynamic modal dirty-tracking keys so we don't rebuild DOM every 60Hz frame
  private renderedLevelUpKey = '';
  private renderedChestId = -1;
  private renderedGameoverStatus = '';

  // Event banners & one-time toasts
  private bannerTimer = 0;
  private lastPerfectDodgeCount = 0;
  private lastRebootCount = 0;
  private announcedVanguard = false;
  private announcedOmega = false;
  private announcedFirewall = false;
  private announcedEncirclementWave = 0;
  private shownUltToastForRun = false;
  private ultToastTimer = 0;

  // Root containers
  private elTitle!: HTMLElement;
  private elCharSelect!: HTMLElement;
  private elShop!: HTMLElement;
  private elHud!: HTMLElement;
  private elLevelUpModal!: HTMLElement;
  private elChestModal!: HTMLElement;
  private elPauseModal!: HTMLElement;
  private elGameoverModal!: HTMLElement;

  // Cached 60Hz HUD nodes to eliminate per-frame querySelector & layout thrash
  private hudXpFill!: HTMLElement;
  private hudTimeline!: HTMLElement;
  private hudHeroName!: HTMLElement;
  private hudLvTag!: HTMLElement;
  private hudProtoTag!: HTMLElement;
  private hudHpFill!: HTMLElement;
  private hudHpText!: HTMLElement;
  private hudLoadoutRow!: HTMLElement;
  private hudClock!: HTMLElement;
  private hudKills!: HTMLElement;
  private hudCredits!: HTMLElement;
  private hudDashCd!: HTMLElement;
  private hudUltPct!: HTMLElement;
  private hudUltBtn!: HTMLElement;
  private hudBossPanel!: HTMLElement;
  private hudBossName!: HTMLElement;
  private hudBossPhase!: HTMLElement;
  private hudBossFill!: HTMLElement;
  private lastTimelineHtml = '';
  private lastLoadoutHtml = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly sim: GameSim,
    private readonly save: SaveDataV1,
    private readonly audio: SynthAudioEngine,
    private readonly cyberScene: CyberScene,
    models: ModelRegistry,
    private readonly cb: HudCallbacks
  ) {
    this.previewAnimator = new SkillPreviewAnimator(models);
    this.buildDomSkeleton();
    this.bindTouchJoystick();
    this.renderStaticScreens();
    this.setScreen('title');
  }

  get lang(): LangId {
    return this.save.lang === 'en' ? 'en' : 'zh';
  }

  getScreen(): ScreenMode {
    return this.screen;
  }

  isPaused(): boolean {
    return this.paused;
  }

  getTouchMoveVector(): { x: number; z: number } {
    return { x: this.joyVecX, z: this.joyVecZ };
  }

  resetRunTrackers(): void {
    this.paused = false;
    this.renderedLevelUpKey = '';
    this.renderedChestId = -1;
    this.renderedGameoverStatus = '';
    this.lastTimelineHtml = '';
    this.lastLoadoutHtml = '';
    this.bannerTimer = 0;
    this.lastPerfectDodgeCount = 0;
    this.lastRebootCount = 0;
    this.announcedVanguard = false;
    this.announcedOmega = false;
    this.announcedFirewall = false;
    this.announcedEncirclementWave = 0;
    this.shownUltToastForRun = false;
    this.ultToastTimer = 0;
    this.previewAnimator.stop();
    this.elLevelUpModal.classList.add('is-hidden');
    this.elChestModal.classList.add('is-hidden');
    this.elPauseModal.classList.add('is-hidden');
    this.elGameoverModal.classList.add('is-hidden');
  }

  setScreen(mode: ScreenMode): void {
    this.screen = mode;
    this.elTitle.classList.toggle('is-hidden', mode !== 'title');
    this.elCharSelect.classList.toggle('is-hidden', mode !== 'charselect');
    this.elShop.classList.toggle('is-hidden', mode !== 'shop');
    this.elHud.classList.toggle('is-hidden', mode !== 'playing');

    if (mode !== 'playing') {
      this.previewAnimator.stop();
      this.elLevelUpModal.classList.add('is-hidden');
      this.elChestModal.classList.add('is-hidden');
      this.elPauseModal.classList.add('is-hidden');
      this.elGameoverModal.classList.add('is-hidden');
      this.cyberScene.setShowcaseMode(true);
      this.renderStaticScreens();
    } else {
      this.cyberScene.setShowcaseMode(false);
    }
  }

  setPaused(paused: boolean): void {
    if (this.screen !== 'playing') return;
    if (this.sim.status !== 'running' || this.sim.pendingLevelUp || this.sim.pendingChestReward) {
      return;
    }
    this.paused = paused;
    this.audio.setPaused(paused);
    this.cb.onPauseChange(paused);
    if (paused) {
      this.renderPauseModal();
      this.elPauseModal.classList.remove('is-hidden');
    } else {
      this.elPauseModal.classList.add('is-hidden');
    }
  }

  private buildDomSkeleton(): void {
    this.root.innerHTML = `
      <section id="screen-title" class="screen-layer"></section>
      <section id="screen-charselect" class="screen-layer is-hidden"></section>
      <section id="screen-shop" class="screen-layer is-hidden"></section>

      <section id="game-hud" class="is-hidden">
        <div class="hud-top-bar">
          <div class="xp-track"><div id="hud-xp-fill" class="xp-fill"></div></div>
          <div id="hud-timeline" class="timeline-strip"></div>
        </div>

        <div class="hud-main-row">
          <div id="hud-status-card" class="hud-status-plaque">
            <div class="hud-hero-line">
              <span id="hud-hero-name" class="hud-hero-name"></span>
              <span style="display:inline-flex;gap:5px;align-items:center;">
                <span id="hud-protocol-tag" class="hud-protocol-tag"></span>
                <span id="hud-lv-tag" class="hud-lv-tag">Lv.1</span>
              </span>
            </div>
            <div class="hp-bar-outer">
              <div id="hud-hp-fill" class="hp-bar-fill"></div>
              <div id="hud-hp-text" class="hp-bar-text">100 / 100</div>
            </div>
            <div id="hud-loadout-row" class="hud-loadout-row"></div>
          </div>

          <div class="hud-right-cluster">
            <div class="hud-score-plaque">
              <div id="hud-clock" class="hud-clock">00:00</div>
              <div class="hud-sub-metrics">
                <span id="hud-kills">K 0</span>
                <span id="hud-credits" style="color:var(--gold-amber);">CR 0</span>
              </div>
            </div>
            <button id="btn-hud-mute" type="button" class="hud-icon-btn" aria-label="Mute"></button>
            <button id="btn-hud-pause" type="button" class="hud-icon-btn" aria-label="Pause">II</button>
          </div>
        </div>

        <div id="boss-hp-panel" class="boss-hp-panel is-hidden">
          <div class="boss-hp-header">
            <span id="boss-name-text"></span>
            <span id="boss-phase-tag" class="boss-phase-tag"></span>
          </div>
          <div class="boss-hp-track"><div id="boss-hp-fill" class="boss-hp-fill"></div></div>
        </div>

        <div id="cyber-banner" class="cyber-banner is-hidden"></div>
        <div id="ult-toast" class="ult-toast is-hidden"></div>

        <div id="touch-joy-zone" class="touch-joy-zone">
          <div id="touch-drag-hint" class="touch-drag-hint"></div>
          <div id="touch-joy-base" class="touch-joy-base is-hidden">
            <div id="touch-joy-knob" class="touch-joy-knob"></div>
          </div>
        </div>

        <div class="hud-action-buttons">
          <button id="btn-touch-dash" type="button" class="action-key-btn">
            <span id="lbl-touch-dash">冲刺</span>
            <span id="lbl-touch-dash-cd" class="action-key-sub">SPACE</span>
          </button>
          <button id="btn-touch-ult" type="button" class="action-key-btn">
            <span id="lbl-touch-ult">奥义</span>
            <span id="lbl-touch-ult-pct" class="action-key-sub">0%</span>
          </button>
        </div>
      </section>

      <div id="levelup-modal" class="modal-backdrop is-hidden"></div>
      <div id="chest-modal" class="modal-backdrop is-hidden"></div>
      <div id="pause-modal" class="modal-backdrop is-hidden"></div>
      <div id="gameover-modal" class="modal-backdrop is-hidden"></div>
    `;

    this.elTitle = this.root.querySelector('#screen-title')!;
    this.elCharSelect = this.root.querySelector('#screen-charselect')!;
    this.elShop = this.root.querySelector('#screen-shop')!;
    this.elHud = this.root.querySelector('#game-hud')!;
    this.elLevelUpModal = this.root.querySelector('#levelup-modal')!;
    this.elChestModal = this.root.querySelector('#chest-modal')!;
    this.elPauseModal = this.root.querySelector('#pause-modal')!;
    this.elGameoverModal = this.root.querySelector('#gameover-modal')!;

    this.hudXpFill = this.root.querySelector('#hud-xp-fill')!;
    this.hudTimeline = this.root.querySelector('#hud-timeline')!;
    this.hudHeroName = this.root.querySelector('#hud-hero-name')!;
    this.hudLvTag = this.root.querySelector('#hud-lv-tag')!;
    this.hudProtoTag = this.root.querySelector('#hud-protocol-tag')!;
    this.hudHpFill = this.root.querySelector('#hud-hp-fill')!;
    this.hudHpText = this.root.querySelector('#hud-hp-text')!;
    this.hudLoadoutRow = this.root.querySelector('#hud-loadout-row')!;
    this.hudClock = this.root.querySelector('#hud-clock')!;
    this.hudKills = this.root.querySelector('#hud-kills')!;
    this.hudCredits = this.root.querySelector('#hud-credits')!;
    this.hudDashCd = this.root.querySelector('#lbl-touch-dash-cd')!;
    this.hudUltPct = this.root.querySelector('#lbl-touch-ult-pct')!;
    this.hudUltBtn = this.root.querySelector('#btn-touch-ult')!;
    this.hudBossPanel = this.root.querySelector('#boss-hp-panel')!;
    this.hudBossName = this.root.querySelector('#boss-name-text')!;
    this.hudBossPhase = this.root.querySelector('#boss-phase-tag')!;
    this.hudBossFill = this.root.querySelector('#boss-hp-fill')!;

    this.root.querySelector('#btn-hud-mute')!.addEventListener('click', () => {
      this.toggleSfx();
    });
    this.root.querySelector('#btn-hud-pause')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setPaused(!this.paused);
    });
    this.root.querySelector('#btn-touch-dash')!.addEventListener('click', () => {
      this.cb.onTouchDash();
    });
    this.root.querySelector('#btn-touch-ult')!.addEventListener('click', () => {
      this.cb.onTouchUlt();
    });
  }

  private bindTouchJoystick(): void {
    const zone = this.root.querySelector('#touch-joy-zone') as HTMLElement;
    const base = this.root.querySelector('#touch-joy-base') as HTMLElement;
    const knob = this.root.querySelector('#touch-joy-knob') as HTMLElement;
    const hint = this.root.querySelector('#touch-drag-hint') as HTMLElement;
    const maxR = 42;

    zone.addEventListener('pointerdown', (ev) => {
      if (this.screen !== 'playing' || this.paused) return;
      this.audio.unlock();
      this.joyActive = true;
      this.joyPointerId = ev.pointerId;
      zone.setPointerCapture(ev.pointerId);
      const rect = zone.getBoundingClientRect();
      this.joyOriginX = ev.clientX;
      this.joyOriginY = ev.clientY;
      base.style.left = `${ev.clientX - rect.left}px`;
      base.style.top = `${ev.clientY - rect.top}px`;
      knob.style.transform = 'translate(0px, 0px)';
      base.classList.remove('is-hidden');

      if (!this.hasUsedTouchDrag) {
        this.hasUsedTouchDrag = true;
        hint.classList.add('is-hidden');
      }
    });

    zone.addEventListener('pointermove', (ev) => {
      if (!this.joyActive || ev.pointerId !== this.joyPointerId) return;
      const dx = ev.clientX - this.joyOriginX;
      const dy = ev.clientY - this.joyOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxR, dist);
      const nx = dist > 1e-3 ? dx / dist : 0;
      const ny = dist > 1e-3 ? dy / dist : 0;
      knob.style.transform = `translate(${nx * clamped}px, ${ny * clamped}px)`;
      const strength = Math.min(1, dist / 24);
      this.joyVecX = nx * strength;
      this.joyVecZ = ny * strength;
    });

    const release = (ev: PointerEvent) => {
      if (!this.joyActive || ev.pointerId !== this.joyPointerId) return;
      this.joyActive = false;
      this.joyPointerId = -1;
      this.joyVecX = 0;
      this.joyVecZ = 0;
      base.classList.add('is-hidden');
    };
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);
  }

  private toggleDifficulty(): void {
    this.audio.playUiClick();
    this.save.selectedDifficulty =
      this.save.selectedDifficulty === 'normal' ? 'overdrive' : 'normal';
    saveGameData(this.save);
    this.renderStaticScreens();
  }

  private toggleSfx(): void {
    const nextMuted = !this.audio.isMuted();
    this.audio.setMuted(nextMuted);
    this.save.sfxMuted = nextMuted;
    saveGameData(this.save);
    if (!nextMuted) this.audio.playUiClick();
    this.renderStaticScreens();
    if (this.paused) this.renderPauseModal();
    this.syncHudMuteIcon();
  }

  private toggleLanguage(): void {
    this.audio.playUiClick();
    this.save.lang = this.lang === 'zh' ? 'en' : 'zh';
    saveGameData(this.save);
    this.renderStaticScreens();
    if (this.paused) this.renderPauseModal();
  }

  private toggleShake(): void {
    this.audio.playUiClick();
    const next = !this.cyberScene.isScreenShakeEnabled();
    this.cyberScene.setScreenShakeEnabled(next);
    this.save.screenShake = next;
    saveGameData(this.save);
    this.renderStaticScreens();
    if (this.paused) this.renderPauseModal();
  }

  private syncHudMuteIcon(): void {
    const btn = this.root.querySelector('#btn-hud-mute');
    if (btn) {
      btn.textContent = this.audio.isMuted() ? '🔇' : '🔊';
    }
  }

  renderStaticScreens(): void {
    this.lastTimelineHtml = '';
    this.lastLoadoutHtml = '';
    this.renderTitleScreen();
    this.renderCharSelectScreen();
    this.renderShopScreen();
    this.syncHudStaticTexts();
    this.syncHudMuteIcon();
  }

  private renderTitleScreen(): void {
    const t = UI_TEXT[this.lang];
    const isOver = this.save.selectedDifficulty === 'overdrive';
    const diffLabel = getDifficultyLabel(this.lang, this.save.selectedDifficulty, false);
    const sfxText = this.audio.isMuted() ? t.sfxOff : t.sfxOn;
    const shakeText = this.cyberScene.isScreenShakeEnabled() ? t.shakeOn : t.shakeOff;

    this.elTitle.innerHTML = `
      <a
        id="hub-portal-link"
        class="hub-portal-link"
        href="https://huoliren2010.github.io/dual-realms-arcade/"
        target="_blank"
        rel="noopener noreferrer"
      >⇄ 双界游廊</a>

      <div class="title-card">
        <div>
          <div class="brand-eyebrow">SECTOR-00 // OVERCLOCK PROTOCOL</div>
          <h1 class="brand-title-cn">${t.brandCn}</h1>
          <div class="brand-title-en">${t.brandEn}</div>
          <p class="brand-tagline" style="margin-top:8px;">${t.tagline}</p>
        </div>

        <div class="title-telemetry">
          <div class="telemetry-cell">
            <span class="telemetry-label">${t.creditsLabel}</span>
            <span class="telemetry-val is-gold" data-testid="title-credits">${this.save.credits}</span>
          </div>
          <div class="telemetry-cell">
            <span class="telemetry-label">${t.bestTimeLabel}</span>
            <span class="telemetry-val">${formatClock(this.save.bestSurvivalSec)}</span>
          </div>
          <div class="telemetry-cell">
            <span class="telemetry-label">${t.victoriesLabel}</span>
            <span class="telemetry-val">${this.save.victories}</span>
          </div>
        </div>

        <div class="title-actions-stack">
          <button id="btn-title-diff" type="button" class="btn-secondary ${isOver ? 'is-overdrive' : ''}">
            ${diffLabel}
          </button>
          <button id="btn-title-start" type="button" class="btn-primary">
            ${t.btnStartSelect}
          </button>
          <button id="btn-title-shop" type="button" class="btn-secondary">
            ${t.btnShop}
          </button>
          <div class="grid-3-settings">
            <button id="btn-title-sfx" type="button" class="btn-secondary">${sfxText}</button>
            <button id="btn-title-lang" type="button" class="btn-secondary">${t.langToggle}</button>
            <button id="btn-title-shake" type="button" class="btn-secondary">${shakeText}</button>
          </div>
        </div>
      </div>
    `;

    this.elTitle.querySelector('#btn-title-diff')!.addEventListener('click', () => {
      this.toggleDifficulty();
    });
    this.elTitle.querySelector('#btn-title-start')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setScreen('charselect');
    });
    this.elTitle.querySelector('#btn-title-shop')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setScreen('shop');
    });
    this.elTitle.querySelector('#btn-title-sfx')!.addEventListener('click', () => {
      this.toggleSfx();
    });
    this.elTitle.querySelector('#btn-title-lang')!.addEventListener('click', () => {
      this.toggleLanguage();
    });
    this.elTitle.querySelector('#btn-title-shake')!.addEventListener('click', () => {
      this.toggleShake();
    });
  }

  private renderCharSelectScreen(): void {
    const t = UI_TEXT[this.lang];
    const hTexts = HERO_I18N[this.lang];
    const selectedId = this.save.selectedHeroId;
    const isOver = this.save.selectedDifficulty === 'overdrive';
    const diffShort = getDifficultyLabel(this.lang, this.save.selectedDifficulty, true);

    const tabsHtml = HERO_LIST.map((h) => {
      const ht = hTexts[h.id];
      const active = h.id === selectedId ? 'is-active' : '';
      return `<button type="button" class="char-tab-btn ${active}" data-hero-tab="${h.id}">${ht.name}</button>`;
    }).join('');

    const cardsHtml = HERO_LIST.map((h) => {
      const ht = hTexts[h.id];
      const selected = h.id === selectedId ? 'is-selected' : '';
      return `
        <article class="hero-card ${selected}" data-hero-card="${h.id}">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="hero-card-top">
              <div>
                <div class="hero-name">${ht.name}</div>
                <div class="hero-codename">${h.codeName}</div>
              </div>
              <span class="hero-role-badge">${ht.role}</span>
            </div>

            <div class="hero-stats-grid">
              <div class="hero-stat-item">
                <span class="hero-stat-label">${t.statHp}</span>
                <span class="hero-stat-val">${h.baseHp}</span>
              </div>
              <div class="hero-stat-item">
                <span class="hero-stat-label">${t.statSpeed}</span>
                <span class="hero-stat-val">${h.moveSpeed.toFixed(1)}</span>
              </div>
              <div class="hero-stat-item">
                <span class="hero-stat-label">${t.statDashCd}</span>
                <span class="hero-stat-val">${h.dashCooldown.toFixed(2)}s</span>
              </div>
              <div class="hero-stat-item">
                <span class="hero-stat-label">${t.statCrit}</span>
                <span class="hero-stat-val">${Math.round(h.critChance * 100)}%</span>
              </div>
            </div>

            <div class="hero-abilities">
              <div class="ability-row">
                <span class="ability-tag">[${t.starterWeaponLabel}]</span>
                <strong>${ht.starterName}</strong>
              </div>
              <div class="ability-row">
                <span class="ability-tag">[${t.traitLabel} · ${ht.traitName}]</span>
                <span>${ht.traitDesc}</span>
              </div>
              <div class="ability-row is-ult">
                <span class="ability-tag">[${t.ultLabel} · ${ht.ultName}]</span>
                <span>${ht.ultDesc}</span>
              </div>
            </div>
          </div>

          <button id="btn-select-hero-${h.id}" type="button" class="btn-primary" data-deploy-hero="${h.id}">
            ${t.btnDeployHero}
          </button>
        </article>
      `;
    }).join('');

    this.elCharSelect.innerHTML = `
      <div class="charselect-shell">
        <div class="section-header">
          <div>
            <h2 class="section-title">${t.charSelectTitle}</h2>
            <p class="section-sub">${t.charSelectSub}</p>
          </div>
          <div class="credits-plaque">${t.creditsLabel} ${this.save.credits}</div>
        </div>

        <div id="char-mobile-tabs" class="char-mobile-tabs">${tabsHtml}</div>

        <div class="hero-cards-grid">${cardsHtml}</div>

        <div class="charselect-footer grid-2-equal">
          <button id="btn-char-diff" type="button" class="btn-secondary ${isOver ? 'is-overdrive' : ''}">
            ${diffShort}
          </button>
          <button id="btn-char-back" type="button" class="btn-secondary">
            ${t.btnBack}
          </button>
        </div>
      </div>
    `;

    this.elCharSelect.querySelectorAll('[data-hero-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = (btn as HTMLElement).dataset.heroTab as HeroId;
        this.selectPreviewHero(hid);
      });
    });

    this.elCharSelect.querySelectorAll('[data-hero-card]').forEach((card) => {
      card.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement).closest('[data-deploy-hero]')) return;
        const hid = (card as HTMLElement).dataset.heroCard as HeroId;
        this.selectPreviewHero(hid);
      });
    });

    this.elCharSelect.querySelectorAll('[data-deploy-hero]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = (btn as HTMLElement).dataset.deployHero as HeroId;
        this.audio.playUiClick(true);
        this.save.selectedHeroId = hid;
        saveGameData(this.save);
        this.cb.onStartRun(hid);
      });
    });

    this.elCharSelect.querySelector('#btn-char-diff')!.addEventListener('click', () => {
      this.toggleDifficulty();
    });
    this.elCharSelect.querySelector('#btn-char-back')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setScreen('title');
    });
  }

  private selectPreviewHero(heroId: HeroId): void {
    if (this.save.selectedHeroId === heroId) return;
    this.audio.playUiClick();
    this.save.selectedHeroId = heroId;
    saveGameData(this.save);
    this.cb.onHeroPreviewChange(heroId);
    this.renderCharSelectScreen();
  }

  private renderShopScreen(): void {
    const t = UI_TEXT[this.lang];
    const shopTexts = SHOP_I18N[this.lang];

    const rowsHtml = SHOP_ITEMS.map((item) => {
      const lv = this.save.shopLevels[item.id] ?? 0;
      const isMax = lv >= item.maxLevel;
      const cost = getShopUpgradeCost(item.id, lv);
      const canAfford = !isMax && this.save.credits >= cost;
      const st = shopTexts[item.id];

      let pips = '';
      for (let i = 0; i < item.maxLevel; i++) {
        pips += `<span class="shop-pip ${i < lv ? 'is-filled' : ''}"></span>`;
      }

      const btnLabel = isMax
        ? t.shopMaxed
        : canAfford
          ? `${t.shopBuy} · ${cost} CR`
          : `${t.shopNeedCredits} (${cost})`;

      return `
        <div class="shop-item-row" data-shop-row="${item.id}">
          <div class="shop-item-info">
            <div class="shop-item-title-row">
              <span class="shop-item-name">${st.name}</span>
              <span class="shop-pips">${pips}</span>
              <span style="font-size:11px;color:var(--gold-amber);font-weight:700;">Lv.${lv}/${item.maxLevel}</span>
            </div>
            <div class="shop-item-desc">${st.desc}</div>
          </div>
          <button
            type="button"
            class="btn-shop-buy"
            data-testid="shop-buy-${item.id}"
            data-buy-id="${item.id}"
            ${!canAfford ? 'disabled' : ''}
          >
            ${btnLabel}
          </button>
        </div>
      `;
    }).join('');

    this.elShop.innerHTML = `
      <div class="shop-shell">
        <div class="section-header">
          <div>
            <h2 class="section-title">${t.shopTitle}</h2>
            <p class="section-sub">${t.shopSub}</p>
          </div>
          <div class="credits-plaque" data-testid="shop-credits">${t.creditsLabel} ${this.save.credits}</div>
        </div>

        <div class="shop-list">${rowsHtml}</div>

        <div class="grid-2-equal">
          <button id="btn-shop-back" type="button" class="btn-secondary">${t.btnBack}</button>
          <button id="btn-shop-deploy" type="button" class="btn-primary">${t.btnQuickDeploy}</button>
        </div>
      </div>
    `;

    this.elShop.querySelectorAll('[data-buy-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.buyId as ShopItemId;
        const res = purchaseShopUpgrade(this.save, id);
        if (res.ok) {
          this.audio.playUiClick(true);
          this.renderShopScreen();
        }
      });
    });

    this.elShop.querySelector('#btn-shop-back')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setScreen('title');
    });
    this.elShop.querySelector('#btn-shop-deploy')!.addEventListener('click', () => {
      this.audio.playUiClick(true);
      this.cb.onStartRun(this.save.selectedHeroId);
    });
  }

  private syncHudStaticTexts(): void {
    const t = UI_TEXT[this.lang];
    const hint = this.root.querySelector('#touch-drag-hint');
    if (hint) hint.textContent = t.touchDragHint;
    const dashLbl = this.root.querySelector('#lbl-touch-dash');
    if (dashLbl) dashLbl.textContent = t.dashBtn;
    const ultLbl = this.root.querySelector('#lbl-touch-ult');
    if (ultLbl) ultLbl.textContent = t.ultBtn;
  }

  showBanner(text: string, isAlert = false, duration = 2.6): void {
    const el = this.root.querySelector('#cyber-banner') as HTMLElement;
    el.textContent = text;
    el.classList.toggle('is-alert', isAlert);
    el.classList.remove('is-hidden');
    this.bannerTimer = duration;
  }

  update(dt: number): void {
    if (this.screen !== 'playing') return;

    const t = UI_TEXT[this.lang];
    const p = this.sim.player;

    // 1. Top XP bar & 10-Minute Milestone Timeline
    const xpPct = `${Math.min(100, (p.xp / Math.max(1, p.xpToNext)) * 100).toFixed(1)}%`;
    if (this.hudXpFill.style.width !== xpPct) this.hudXpFill.style.width = xpPct;

    const sec = this.sim.time;
    const milestones = [
      { at: 120, label: t.ms2m },
      { at: 300, label: t.ms5m },
      { at: 480, label: t.ms8m },
      { at: 600, label: t.ms10m },
    ];
    let activeAdded = false;
    const tlHtml = milestones
      .map((m) => {
        let cls = '';
        if (sec >= m.at) cls = 'is-passed';
        else if (!activeAdded) {
          cls = 'is-active';
          activeAdded = true;
        }
        return `<span class="tl-node ${cls}">${m.label}</span>`;
      })
      .join('<span style="opacity:0.35;">›</span>');
    if (this.lastTimelineHtml !== tlHtml) {
      this.lastTimelineHtml = tlHtml;
      this.hudTimeline.innerHTML = tlHtml;
    }

    // 2. Left Hero Status Plaque
    const heroName = HERO_I18N[this.lang][this.sim.heroId].name;
    if (this.hudHeroName.textContent !== heroName) this.hudHeroName.textContent = heroName;
    const lvStr = `Lv.${p.level}`;
    if (this.hudLvTag.textContent !== lvStr) this.hudLvTag.textContent = lvStr;

    const protoStr = getDifficultyLabel(this.lang, this.sim.difficulty, true);
    if (this.hudProtoTag.textContent !== protoStr) {
      this.hudProtoTag.textContent = protoStr;
      this.hudProtoTag.classList.toggle('is-overdrive', this.sim.difficulty === 'overdrive');
    }

    const hpPctNum = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    const hpWidth = `${hpPctNum.toFixed(1)}%`;
    if (this.hudHpFill.style.width !== hpWidth) {
      this.hudHpFill.style.width = hpWidth;
      this.hudHpFill.classList.toggle('is-low', hpPctNum <= 32);
    }
    const hpText = `HP ${Math.ceil(p.hp)} / ${p.maxHp}`;
    if (this.hudHpText.textContent !== hpText) this.hudHpText.textContent = hpText;

    // Equipped Weapons, Overclock Cores & Active Synergies
    const chips: string[] = [];
    if (this.sim.overclockCores > 0) {
      chips.push(`<span class="loadout-chip is-evolved">CORE ×${this.sim.overclockCores}</span>`);
    }
    for (const w of this.sim.weapons) {
      const wName = getWeaponDisplayName(w.id);
      chips.push(
        `<span class="loadout-chip ${w.evolved ? 'is-evolved' : ''}">${wName} ${w.evolved ? 'MAX' : `Lv.${w.level}`}</span>`
      );
    }
    for (const synId of this.sim.activeSynergies) {
      chips.push(`<span class="loadout-chip is-synergy">✦ ${SYNERGIES[synId].name}</span>`);
    }
    const chipsHtml = chips.join('');
    if (this.lastLoadoutHtml !== chipsHtml) {
      this.lastLoadoutHtml = chipsHtml;
      this.hudLoadoutRow.innerHTML = chipsHtml;
    }

    // 3. Right Clock, Kills, Credits & Action Buttons
    const clockStr = formatClock(sec);
    if (this.hudClock.textContent !== clockStr) this.hudClock.textContent = clockStr;
    const killStr = `K ${this.sim.stats.kills}`;
    if (this.hudKills.textContent !== killStr) this.hudKills.textContent = killStr;
    const credStr = `CR ${this.save.credits}`;
    if (this.hudCredits.textContent !== credStr) this.hudCredits.textContent = credStr;

    const dashStr = p.dashCooldownTimer > 0.05 ? `${p.dashCooldownTimer.toFixed(1)}s` : 'SPACE';
    if (this.hudDashCd.textContent !== dashStr) this.hudDashCd.textContent = dashStr;

    const ultPct = Math.floor(p.ultCharge);
    const ultStr = `${ultPct}%`;
    if (this.hudUltPct.textContent !== ultStr) {
      this.hudUltPct.textContent = ultStr;
      this.hudUltBtn.classList.toggle('is-ult-ready', ultPct >= 100);
    }

    // First-time Ult 100% Toast
    if (ultPct >= 100 && !this.shownUltToastForRun) {
      this.shownUltToastForRun = true;
      this.ultToastTimer = 4.2;
      const ht = HERO_I18N[this.lang][this.sim.heroId];
      const toast = this.root.querySelector('#ult-toast')!;
      toast.textContent = `${t.ultReadyToastPrefix}【${ht.ultName}】`;
      toast.classList.remove('is-hidden');
    }
    if (this.ultToastTimer > 0) {
      this.ultToastTimer -= dt;
      if (this.ultToastTimer <= 0) {
        this.root.querySelector('#ult-toast')!.classList.add('is-hidden');
      }
    }

    // 4. Active Boss HP Bar (Omega-Core or Vanguard Mid-Boss)
    let activeBoss = null;
    for (let i = 0; i < this.sim.enemies.activeIndices.length; i++) {
      const e = this.sim.enemies.items[this.sim.enemies.activeIndices[i]];
      if (e.active && (e.isBoss || e.isMidBoss)) {
        activeBoss = e;
        if (e.isBoss) break;
      }
    }
    if (activeBoss) {
      this.hudBossPanel.classList.remove('is-hidden');
      const bName = ENEMY_ARCHETYPES[activeBoss.archetype].name;
      if (this.hudBossName.textContent !== bName) this.hudBossName.textContent = bName;
      const bPhase = activeBoss.bossPhase === 2 ? t.bossPhase2 : t.bossPhase1;
      if (this.hudBossPhase.textContent !== bPhase) this.hudBossPhase.textContent = bPhase;
      const bPct = `${Math.max(0, Math.min(100, (activeBoss.hp / Math.max(1, activeBoss.maxHp)) * 100)).toFixed(1)}%`;
      if (this.hudBossFill.style.width !== bPct) this.hudBossFill.style.width = bPct;
    } else {
      this.hudBossPanel.classList.add('is-hidden');
    }

    // 5. Event Banners
    if (this.sim.stats.perfectDodges > this.lastPerfectDodgeCount) {
      this.lastPerfectDodgeCount = this.sim.stats.perfectDodges;
      this.showBanner(t.bannerPerfectDodge, false, 2.0);
    }
    if (this.sim.rebootTriggeredCount > this.lastRebootCount) {
      this.lastRebootCount = this.sim.rebootTriggeredCount;
      this.showBanner(t.bannerReboot, false, 3.2);
    }
    if (this.sim.vanguardSpawned && !this.announcedVanguard) {
      this.announcedVanguard = true;
      this.audio.playBossAlert();
      this.showBanner(t.bannerVanguard, true, 3.2);
    }
    if (this.sim.omegaSpawned && !this.announcedOmega) {
      this.announcedOmega = true;
      this.audio.playBossAlert();
      this.showBanner(t.bannerOmega, true, 3.8);
    }
    if (this.sim.firewallSurgeActive && !this.announcedFirewall) {
      this.announcedFirewall = true;
      this.showBanner(t.bannerFirewall, true, 3.2);
    }
    if (
      this.sim.encirclement.active &&
      this.sim.encirclement.waveIndex !== this.announcedEncirclementWave
    ) {
      this.announcedEncirclementWave = this.sim.encirclement.waveIndex;
      this.audio.playBossAlert();
      this.showBanner(t.bannerEncirclement, true, 3.8);
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.root.querySelector('#cyber-banner')!.classList.add('is-hidden');
      }
    }

    // 6. Modals synchronization (Level-Up 3-Choice, Holo-Cache Chest, Gameover/Victory Recap)
    this.syncModals();
  }

  syncModals(): void {
    // A. Level-up 3-choice modal
    if (this.sim.pendingLevelUp && this.sim.currentCards.length > 0) {
      const key = `${this.sim.cardRollSeq}_${this.sim.activeEvoBaseWeaponId ?? 'reg'}_${this.lang}`;
      if (this.renderedLevelUpKey !== key) {
        this.renderedLevelUpKey = key;
        this.renderLevelUpModal();
      }
      this.elLevelUpModal.classList.remove('is-hidden');
    } else if (!this.elLevelUpModal.classList.contains('is-hidden')) {
      this.renderedLevelUpKey = '';
      this.previewAnimator.stop();
      this.elLevelUpModal.classList.add('is-hidden');
    }

    // B. Pre-rolled Holo-Cache Chest modal
    if (this.sim.pendingChestReward) {
      if (this.renderedChestId !== this.sim.pendingChestReward.chestId) {
        this.renderedChestId = this.sim.pendingChestReward.chestId;
        this.renderChestModal();
      }
      this.elChestModal.classList.remove('is-hidden');
    } else if (!this.elChestModal.classList.contains('is-hidden')) {
      this.renderedChestId = -1;
      this.elChestModal.classList.add('is-hidden');
    }

    // C. Gameover / Sector Cleared Victory Recap modal
    if (this.sim.status === 'gameover' || this.sim.status === 'victory') {
      const gKey = `${this.sim.status}_${this.sim.tick}_${this.lang}`;
      if (this.renderedGameoverStatus !== gKey) {
        this.renderedGameoverStatus = gKey;
        saveGameData(this.save);
        this.renderGameoverModal();
      }
      this.elGameoverModal.classList.remove('is-hidden');
    }
  }

  private computeCardSynergyBadge(
    card: UpgradeCard
  ): { kind: 'activate' | 'component'; label: string } | null {
    for (const syn of SYNERGY_LIST) {
      if (this.sim.activeSynergies.has(syn.id)) continue;
      if (syn.exclusiveHeroId && syn.exclusiveHeroId !== this.sim.heroId) continue;

      const cardBaseWeapon =
        card.kind === 'weapon_evo'
          ? card.baseWeaponId
          : card.kind === 'weapon_new' || card.kind === 'weapon_up'
            ? (card.targetId as BaseWeaponId)
            : undefined;

      const touchesWeapon = Boolean(syn.requiredWeapon && cardBaseWeapon === syn.requiredWeapon);
      const touchesPassive = Boolean(
        card.kind === 'passive' &&
          syn.requiredPassives?.some((r) => r.id === (card.targetId as PassiveId))
      );

      if (!touchesWeapon && !touchesPassive) continue;

      // Check if selecting this card right now fulfills all requirements for syn!
      let weaponOk = true;
      if (syn.requiredWeapon) {
        const minLv = syn.requiredWeaponMinLv ?? 1;
        const slot = this.sim.weapons.find((w) => w.baseId === syn.requiredWeapon);
        const afterLv =
          cardBaseWeapon === syn.requiredWeapon
            ? card.kind === 'weapon_evo'
              ? 6
              : (card.nextLevel ?? (slot ? slot.level + 1 : 1))
            : slot
              ? slot.evolved
                ? 6
                : slot.level
              : 0;
        if (afterLv < minLv) weaponOk = false;
      }

      let passivesOk = true;
      if (syn.requiredPassives) {
        for (const req of syn.requiredPassives) {
          const cur = this.sim.passives[req.id] ?? 0;
          const afterLv =
            card.kind === 'passive' && card.targetId === req.id
              ? (card.nextLevel ?? cur + 1)
              : cur;
          if (afterLv < req.minLv) {
            passivesOk = false;
            break;
          }
        }
      }

      if (weaponOk && passivesOk) {
        return {
          kind: 'activate',
          label:
            this.lang === 'zh'
              ? `✦ 选后激活联动：【${syn.name}】`
              : `✦ Activates Synergy: [${syn.name}]`,
        };
      }

      return {
        kind: 'component',
        label:
          this.lang === 'zh'
            ? `◇ 联动组件：【${syn.name}】`
            : `◇ Synergy Component: [${syn.name}]`,
      };
    }
    return null;
  }

  private renderLevelUpModal(): void {
    const t = UI_TEXT[this.lang];
    const elig = this.sim.eligibleEvoWeapons;

    const evoTabsHtml =
      elig.length > 0
        ? `
          <div id="evo-weapon-tabs" class="evo-tabs-bar">
            <span class="evo-tabs-hint">${t.evoSwitchHint}</span>
            ${elig
              .map((baseId) => {
                const active = baseId === this.sim.activeEvoBaseWeaponId ? 'is-active' : '';
                return `<button type="button" class="evo-tab-btn ${active}" data-testid="evo-tab-${baseId}" data-evo-base="${baseId}">${BASE_WEAPONS[baseId].name}</button>`;
              })
              .join('')}
          </div>
        `
        : '';

    const cardsHtml = this.sim.currentCards
      .map((card, idx) => {
        const isEvo = card.kind === 'weapon_evo';
        const nextLv = card.nextLevel ?? (isEvo ? 6 : 1);
        const synBadge = this.computeCardSynergyBadge(card);
        const synHtml = synBadge
          ? `<div class="up-synergy-badge is-${synBadge.kind}">${synBadge.label}</div>`
          : '';
        const lockHtml =
          isEvo && card.lockedSiblingName
            ? `<div class="up-lock-notice">选择后本局锁定，永久放弃『${card.lockedSiblingName}』</div>`
            : '';
        return `
          <button
            type="button"
            class="upgrade-card ${isEvo ? 'is-evo' : ''}"
            data-testid="upgrade-card-${idx}"
            data-card-idx="${idx}"
          >
            <canvas
              class="skill-preview-canvas"
              width="384"
              height="176"
              data-preview-target="${card.targetId}"
              data-preview-level="${nextLv}"
            ></canvas>
            <div class="up-card-sub">${card.subtitle}</div>
            <div class="up-card-title">${card.title}</div>
            ${synHtml}
            <div class="up-card-desc">${card.desc}</div>
            ${lockHtml}
          </button>
        `;
      })
      .join('');

    this.elLevelUpModal.innerHTML = `
      <div class="modal-panel">
        <div>
          <h2 class="section-title">${t.levelUpTitle}</h2>
          <p class="section-sub">${t.levelUpSub}</p>
        </div>
        ${evoTabsHtml}
        <div class="upgrade-cards-grid">${cardsHtml}</div>
      </div>
    `;

    // Bind Shared Single-Context True 3D Sculta Mini-Dojo skill previews!
    const previewEntries: PreviewBindEntry[] = [];
    this.elLevelUpModal.querySelectorAll('.skill-preview-canvas').forEach((el) => {
      const c = el as HTMLCanvasElement;
      previewEntries.push({
        canvas: c,
        targetId: c.dataset.previewTarget ?? 'w_glaive',
        nextLevel: Number(c.dataset.previewLevel ?? '1') || 1,
      });
    });
    this.previewAnimator.bind(previewEntries, this.sim.heroId);

    this.elLevelUpModal.querySelectorAll('[data-evo-base]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const baseId = (btn as HTMLElement).dataset.evoBase as BaseWeaponId;
        if (this.sim.switchEvolutionWeapon(baseId)) {
          this.audio.playUiClick(true);
          this.renderedLevelUpKey = '';
          this.syncModals();
        }
      });
    });

    this.elLevelUpModal.querySelectorAll('[data-card-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.cardIdx);
        this.audio.playUiClick(true);
        this.sim.chooseUpgrade(idx);
        this.syncModals();
      });
    });
  }

  private renderChestModal(): void {
    const t = UI_TEXT[this.lang];
    const r = this.sim.pendingChestReward;
    if (!r) return;

    const cards: Array<{ rare: boolean; tag: string; title: string; desc: string }> = [
      {
        rare: true,
        tag: r.isBossChest ? 'APEX MATRIX · 核心强化' : 'RARE MODULE · 战术强化',
        title: r.title,
        desc: this.lang === 'zh' ? '预摇锁定核心武装/义体模块直升一级' : 'Pre-rolled weapon/cyberware direct rank boost',
      },
      {
        rare: false,
        tag: 'NANO REPAIR · 纳米修复',
        title: `+${r.healAmount} HP`,
        desc: this.lang === 'zh' ? '立即修复受损钛金装甲耐久' : 'Immediate hull integrity restoration',
      },
      {
        rare: false,
        tag: 'DARKNET BOUNTY · 算力赏金',
        title: `+${r.bonusCredits} CR`,
        desc: this.lang === 'zh' ? '已计入义体改装台永久信用点账户' : 'Deposited directly to permanent Cyberware account',
      },
    ];

    if (r.grantsCore) {
      cards.unshift({
        rare: true,
        tag: 'MYTHIC CORE · 神赐核心',
        title: this.lang === 'zh' ? '超频核心 ×1' : 'Overclock Core ×1',
        desc: this.lang === 'zh' ? '可将任意 Lv.5 基础武器进化为终极双分支形态！' : 'Evolves any Lv.5 base weapon into an Ultimate branch!',
      });
    }

    const cardsHtml = cards
      .map(
        (c) => `
          <div class="chest-reward-card ${c.rare ? 'is-rare-gold' : ''}">
            <div class="chest-card-tag">${c.tag}</div>
            <div class="chest-card-title">${c.title}</div>
            <div class="chest-card-desc">${c.desc}</div>
          </div>
        `
      )
      .join('');

    this.elChestModal.innerHTML = `
      <div class="modal-panel is-chest">
        <div>
          <div class="brand-eyebrow" style="color:var(--gold-amber);">HOLO-CACHE // SEALED REWARD MATRIX</div>
          <h2 class="section-title" style="color:#fff2cc;">${r.isBossChest ? t.chestBossTitle : t.chestTitle}</h2>
          <p class="section-sub">${t.chestSub}</p>
        </div>

        <div class="chest-rewards-grid">${cardsHtml}</div>

        <button id="btn-claim-chest" type="button" class="chest-claim-btn">
          ${t.chestClaimBtn}
        </button>
      </div>
    `;

    this.elChestModal.querySelector('#btn-claim-chest')!.addEventListener('click', () => {
      this.audio.playUiClick(true);
      this.sim.claimChestReward();
      saveGameData(this.save);
      this.syncModals();
    });
  }

  private renderPauseModal(): void {
    const t = UI_TEXT[this.lang];
    const sfxText = this.audio.isMuted() ? t.sfxOff : t.sfxOn;
    const shakeText = this.cyberScene.isScreenShakeEnabled() ? t.shakeOn : t.shakeOff;

    this.elPauseModal.innerHTML = `
      <div class="modal-panel is-narrow">
        <div>
          <h2 class="section-title">${t.pauseTitle}</h2>
          <p class="section-sub">${t.pauseSub}</p>
        </div>

        <div class="modal-footer-stack">
          <button id="btn-pause-resume" type="button" class="btn-primary">${t.btnResume}</button>
          <button id="btn-pause-restart" type="button" class="btn-secondary">${t.btnRestart}</button>
          <button id="btn-pause-quit" type="button" class="btn-secondary">${t.btnReturnTitle}</button>
          <div class="grid-3-settings">
            <button id="btn-pause-sfx" type="button" class="btn-secondary">${sfxText}</button>
            <button id="btn-pause-lang" type="button" class="btn-secondary">${t.langToggle}</button>
            <button id="btn-pause-shake" type="button" class="btn-secondary">${shakeText}</button>
          </div>
        </div>
      </div>
    `;

    this.elPauseModal.querySelector('#btn-pause-resume')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setPaused(false);
    });
    this.elPauseModal.querySelector('#btn-pause-restart')!.addEventListener('click', () => {
      this.audio.playUiClick(true);
      this.setPaused(false);
      this.cb.onRestartRun();
    });
    this.elPauseModal.querySelector('#btn-pause-quit')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setPaused(false);
      this.cb.onReturnToTitle();
    });
    this.elPauseModal.querySelector('#btn-pause-sfx')!.addEventListener('click', () => {
      this.toggleSfx();
    });
    this.elPauseModal.querySelector('#btn-pause-lang')!.addEventListener('click', () => {
      this.toggleLanguage();
    });
    this.elPauseModal.querySelector('#btn-pause-shake')!.addEventListener('click', () => {
      this.toggleShake();
    });
  }

  private renderGameoverModal(): void {
    const t = UI_TEXT[this.lang];
    const isWin = this.sim.status === 'victory';
    const recap = this.sim.deathRecap;

    let alertBoxHtml = '';
    let dpsList = recap?.damageBreakdown ?? [];

    if (!isWin && recap) {
      const total3sDmg = recap.recentHits.reduce((acc, h) => acc + h.amount, 0);
      alertBoxHtml = `
        <div class="recap-alert-box">
          <div class="recap-killer-line">
            <span id="recap-killer-badge" class="killer-badge">
              ${t.killedByLabel}: ${recap.killerName} (-${recap.killingBlowAmount} HP)
            </span>
            <span id="recap-recent-hits" class="recent-hits-text">
              ${t.recentHitsLabel}: ${recap.recentHits.length} hits / -${total3sDmg} HP
            </span>
          </div>
          <div id="recap-evasion-tip" class="evasion-tip-box">
            <strong>${t.evasionTipLabel}:</strong> ${recap.evasionTip}
          </div>
        </div>
      `;
    } else {
      // Build live DPS breakdown on Victory too
      let sum = 0;
      for (const v of Object.values(this.sim.damageBySource)) sum += v;
      dpsList = Object.entries(this.sim.damageBySource)
        .map(([sourceId, damage]) => ({
          sourceId,
          name: this.sim.resolveDamageSourceDisplayName(sourceId),
          damage,
          sharePercent: sum > 0 ? Number(((damage / sum) * 100).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.damage - a.damage);
    }

    const dpsRows =
      dpsList.length > 0
        ? dpsList
            .slice(0, 5)
            .map(
              (d) => `
                <div class="dps-row">
                  <div class="dps-row-head">
                    <span>${d.name}</span>
                    <span>${d.damage.toLocaleString()} (${d.sharePercent}%)</span>
                  </div>
                  <div class="dps-bar-track">
                    <div class="dps-bar-fill" style="width:${Math.max(3, d.sharePercent)}%"></div>
                  </div>
                </div>
              `
            )
            .join('')
        : `<div style="font-size:12px;color:var(--text-muted);">No combat damage recorded</div>`;

    const nextShop = recap?.nextShopItem;
    const shopGapText = nextShop
      ? nextShop.creditsNeeded === 0
        ? `${t.nextUpgradeGapLabel}: 【${SHOP_I18N[this.lang][nextShop.id as ShopItemId]?.name ?? nextShop.name}】可立即改装 (${nextShop.cost} CR)！`
        : `${t.nextUpgradeGapLabel}: 距【${SHOP_I18N[this.lang][nextShop.id as ShopItemId]?.name ?? nextShop.name}】仅差 ${nextShop.creditsNeeded} CR (${this.save.credits}/${nextShop.cost})`
      : t.allShopMaxed;

    this.elGameoverModal.innerHTML = `
      <div class="modal-panel recap-panel">
        <div>
          <div class="brand-eyebrow" style="color:${isWin ? 'var(--gold-amber)' : 'var(--crimson-alert)'};">
            ${isWin ? 'SECTOR-00 // OVERCLOCK COMPLETE' : 'NEURAL LINK // POST-MORTEM TELEMETRY'}
          </div>
          <h2 class="section-title">${isWin ? t.gameoverVictory : t.gameoverDefeat}</h2>
        </div>

        ${alertBoxHtml}

        <div class="recap-metrics-grid">
          <div class="recap-metric-card">
            <span class="telemetry-label">${t.statSurvival}</span>
            <span class="telemetry-val">${formatClock(this.sim.time)}</span>
          </div>
          <div class="recap-metric-card">
            <span class="telemetry-label">${t.statKills}</span>
            <span class="telemetry-val">${this.sim.stats.kills}</span>
          </div>
          <div class="recap-metric-card">
            <span class="telemetry-label">${t.statDodges}</span>
            <span class="telemetry-val" style="color:var(--cyan-neon);">${this.sim.stats.perfectDodges}</span>
          </div>
          <div class="recap-metric-card">
            <span class="telemetry-label">${t.statCreditsEarned}</span>
            <span class="telemetry-val is-gold">+${this.sim.stats.creditsEarned}</span>
          </div>
        </div>

        <div id="recap-dps-bars" class="dps-section">
          <div style="font-size:12px;font-weight:800;color:var(--text-muted);">${t.dpsBreakdownLabel}</div>
          ${dpsRows}
        </div>

        <div id="recap-shop-gap" class="shop-gap-banner">${shopGapText}</div>

        <div class="modal-footer-stack">
          <button id="restart-btn" type="button" class="btn-primary">${t.btnRestart}</button>
          <div class="grid-2-equal">
            <button id="btn-go-shop" type="button" class="btn-secondary">${t.btnGoShop}</button>
            <button id="btn-gameover-title" type="button" class="btn-secondary">${t.btnReturnTitle}</button>
          </div>
        </div>
      </div>
    `;

    this.elGameoverModal.querySelector('#restart-btn')!.addEventListener('click', () => {
      this.audio.playUiClick(true);
      this.cb.onRestartRun();
    });
    this.elGameoverModal.querySelector('#btn-go-shop')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.cb.onReturnToTitle();
      this.setScreen('shop');
    });
    this.elGameoverModal.querySelector('#btn-gameover-title')!.addEventListener('click', () => {
      this.audio.playUiClick();
      this.cb.onReturnToTitle();
    });
  }
}
