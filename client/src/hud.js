// SCORCH.io Safe-Zone-Compliant HUD, Start Overlay, Skin Carousel, Death/Revive Card & Thumbnail Preview
// Top-Left 90 x 80 px hard dead zone is kept 100% empty at all times (Poki safe zone).
// Zero backdrop-filter / backdrop-blur over active Canvas2D viewport.

import { SKINS } from '../../shared/constants.js';

const STORAGE_UNLOCKED_KEY = 'scorch_unlocked_skins_v1';
const STORAGE_SKIN_KEY = 'scorch_selected_skin_v1';
const STORAGE_NAME_KEY = 'scorch_callsign_v1';

export class ScorchHUD {
  constructor(parentEl, assets, callbacks = {}) {
    this.parentEl = parentEl;
    this.assets = assets;
    this.callbacks = callbacks;

    this.state = 'title'; // 'title' | 'playing' | 'gameover'
    this.unlockedSkins = this._loadUnlockedSkins();
    this.selectedSkinIndex = this._loadSelectedSkinIndex();
    this.muted = Boolean(callbacks.initialMuted);

    this.reviveAvailable = false;
    this.reviveLength = 3;
    this.lastLeaderboardHtml = '';
    this.lastLength = -1;
    this.lastBoostDisabled = null;

    this.root = null;
    this.els = {};
  }

  _loadUnlockedSkins() {
    const base = new Set(SKINS.filter((s) => !s.rewarded).map((s) => s.id));
    try {
      const raw = localStorage.getItem(STORAGE_UNLOCKED_KEY);
      if (raw) {
        for (const id of JSON.parse(raw)) base.add(id);
      }
    } catch {
      // ignore
    }
    return base;
  }

  _saveUnlockedSkins() {
    try {
      localStorage.setItem(
        STORAGE_UNLOCKED_KEY,
        JSON.stringify(Array.from(this.unlockedSkins))
      );
    } catch {
      // ignore
    }
  }

  _loadSelectedSkinIndex() {
    try {
      const saved = localStorage.getItem(STORAGE_SKIN_KEY);
      const idx = SKINS.findIndex((s) => s.id === saved);
      if (idx >= 0 && this.unlockedSkins.has(SKINS[idx].id)) return idx;
    } catch {
      // ignore
    }
    return 0;
  }

  getSelectedSkin() {
    return SKINS[this.selectedSkinIndex] || SKINS[0];
  }

  getPlayableSkinId() {
    const s = this.getSelectedSkin();
    return this.unlockedSkins.has(s.id) ? s.id : SKINS[0].id;
  }

  getPlayerName() {
    const val = (this.els.nameInput?.value || '').trim();
    return val || 'Wanderer';
  }

  mount() {
    const root = document.createElement('div');
    root.className = 'fixed inset-0 z-20 pointer-events-none select-none';
    root.style.fontFamily = "'DM Sans', sans-serif";

    let savedName = '';
    try {
      savedName = localStorage.getItem(STORAGE_NAME_KEY) || '';
    } catch {
      // ignore
    }

    root.innerHTML = `
      <!-- Top-Right Lobby Controls (only shown in title/gameover) -->
      <div data-lobby-audio="true" class="fixed top-4 right-4 z-30 flex items-center gap-2 pointer-events-auto">
        <button type="button" data-fullscreen-btn="lobby" aria-label="Toggle fullscreen" aria-pressed="false" title="Fullscreen [F]" class="sc-mini-round sc-fs-btn" style="width:42px;height:42px"></button>
        <button type="button" data-mute-btn="lobby" aria-label="Toggle audio" class="sc-mini-round" style="width:42px;height:42px"></button>
      </div>

      <!-- START / LOBBY OVERLAY -->
      <section data-screen="title" class="sc-title-screen fixed inset-0 z-25 flex flex-col items-center justify-center pointer-events-none">
        <div class="sc-title-veil"></div>
        <div class="sc-brazier" aria-hidden="true"></div>

        <div class="sc-card sc-title-card pointer-events-auto">
          <div class="sc-emblem">
            <span class="sc-halo" aria-hidden="true"></span>
            <span class="sc-phoenix" aria-hidden="true"></span>
          </div>
          <h1 class="sc-logo">SCORCH<span>.io</span></h1>
          <p class="sc-tagline">Tactical Ink &amp; Ember Survival</p>

          <div class="sc-carousel">
            <button type="button" data-skin-prev="true" aria-label="Previous ember skin" class="sc-round"></button>

            <div class="sc-portrait-wrap">
              <span class="sc-portrait-ring" aria-hidden="true"></span>
              <span class="sc-portrait-veil" aria-hidden="true"></span>
              <canvas data-skin-preview="true" width="220" height="220" aria-label="Selected ember skin"></canvas>
              <span data-skin-lock="true" class="sc-lock-badge hidden" aria-hidden="true"></span>
            </div>

            <button type="button" data-skin-next="true" aria-label="Next ember skin" class="sc-round is-next"></button>
          </div>

          <div class="sc-skin-meta">
            <span data-skin-name="true" class="sc-skin-name">Vermilion</span>
            <span data-skin-tag="true" class="sc-skin-tag"></span>
          </div>

          <label for="scorch-callsign" class="sr-only">Callsign</label>
          <input id="scorch-callsign" data-callsign="true" type="text" maxlength="14" value="${savedName.replace(/"/g, '&quot;')}" placeholder="Callsign (optional)" autocomplete="off" class="sc-nameplate" />

          <button type="button" data-start="true" data-play-btn="true" class="sc-btn sc-btn-primary">PLAY</button>
          <button type="button" data-unlock-skin-btn="true" class="sc-btn sc-btn-gold hidden">UNLOCK SKIN (WATCH AD)</button>
        </div>

        <p class="sc-hint">Mouse / Drag Steer · Click / Space / W Flare Boost · Sever Enemy Tails</p>
      </section>

      <!-- IN-GAME HUD (Top-Left 90x80 px strictly empty!) -->
      <div data-screen="playing" class="hidden fixed inset-0 pointer-events-none">
        <aside class="sc-leaderboard" aria-label="Leaderboard">
          <div class="sc-lb-head">
            <span class="sc-lb-title">LEADERBOARD</span>
            <div class="sc-lb-actions">
              <button type="button" data-fullscreen-btn="hud" tabIndex="-1" aria-label="Toggle fullscreen" aria-pressed="false" title="Fullscreen [F]" class="sc-mini-round sc-fs-btn"></button>
              <button type="button" data-mute-btn="hud" tabIndex="-1" aria-label="Toggle audio" class="sc-mini-round"></button>
            </div>
          </div>
          <ol data-leaderboard-list="true" class="sc-lb-list"></ol>
        </aside>

        <div class="fixed left-4 z-20 pointer-events-none" style="bottom: max(1rem, env(safe-area-inset-bottom, 1rem));">
          <div data-length-box="true" class="sc-emberbox">
            <span class="sc-ember-icon" aria-hidden="true"></span>
            <div>
              <div class="sc-label">EMBERS</div>
              <div class="sc-length-row">
                <span data-length-val="true" class="sc-length-val">3</span>
                <span data-length-alert="true" class="sc-length-alert"></span>
              </div>
            </div>
          </div>
        </div>

        <div data-mobile-boost-wrap="true" class="hidden fixed right-5 z-20 pointer-events-auto" style="bottom: max(1.25rem, env(safe-area-inset-bottom, 1.25rem));">
          <button type="button" data-mobile-boost="true" aria-label="Flare Boost" class="sc-flare">
            <span class="sc-flare-icon" aria-hidden="true"></span>
            <span class="sc-flare-label">FLARE</span>
          </button>
        </div>
      </div>

      <!-- DEATH / REVIVE OVERLAY -->
      <section data-screen="gameover" class="hidden fixed inset-0 z-30 flex items-center justify-center px-3 pointer-events-none">
        <div class="sc-card sc-card-death text-center pointer-events-auto">
          <div class="sc-death-head">
            <span class="sc-death-badge" aria-hidden="true"></span>
            <h2 class="sc-death-title">SNUFFED OUT</h2>
          </div>
          <p data-death-reason="true" class="sc-death-reason">Eliminated in the scroll</p>

          <div class="sc-stats">
            <div class="sc-stat-peak">
              <span class="sc-stat-icon" aria-hidden="true"></span>
              <div class="sc-stat-label">PEAK LENGTH</div>
              <div data-stat-peak="true" class="sc-stat-val">3</div>
            </div>
            <div class="sc-stat-bites">
              <span class="sc-stat-icon" aria-hidden="true"></span>
              <div class="sc-stat-label">BITES LANDED</div>
              <div data-stat-bites="true" class="sc-stat-val">0</div>
            </div>
            <div class="sc-stat-rank">
              <span class="sc-stat-icon" aria-hidden="true"></span>
              <div class="sc-stat-label">RANK REACHED</div>
              <div data-stat-rank="true" class="sc-stat-val sc-rank-val">#1</div>
            </div>
          </div>

          <div class="sc-death-actions">
            <button type="button" data-revive-btn="true" class="sc-btn sc-btn-primary sc-btn-revive hidden">
              REVIVE (50% LENGTH)
            </button>

            <button type="button" data-start="true" data-play-again-btn="true" class="sc-btn sc-btn-red">
              PLAY AGAIN
            </button>
          </div>
        </div>
      </section>

      <!-- THUMBNAIL VALIDATION HELPER ('P' KEY) -->
      <div data-thumb-modal="true" class="hidden fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 pointer-events-auto">
        <div class="sc-modal p-4 text-center">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="sc-modal-tab">Thumbnail Preview (300 × 170)</span>
            <div class="flex items-center gap-2">
              <button type="button" data-thumb-gray="true" aria-pressed="false" class="sc-toggle">
                <span>Grayscale</span>
                <span class="sc-toggle-pill" aria-hidden="true"></span>
              </button>
              <button type="button" data-thumb-close="true" class="sc-modal-btn">Close [P]</button>
            </div>
          </div>
          <canvas data-thumb-canvas="true" width="300" height="170" class="block h-[170px] w-[300px] rounded border border-[#4D4238]"></canvas>
        </div>
      </div>

      <!-- SIMULATED REWARDED AD BREAK OVERLAY -->
      <div data-ad-overlay="true" class="hidden fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 pointer-events-auto">
        <div class="sc-modal px-6 py-5 text-center">
          <div data-ad-label="true" class="text-sm font-semibold text-[#F5EFE6]">Rewarded Ad...</div>
        </div>
      </div>
    `;

    this.parentEl.appendChild(root);
    this.root = root;

    this.els = {
      lobbyAudioWrap: root.querySelector('[data-lobby-audio]'),
      titleScreen: root.querySelector('[data-screen="title"]'),
      playingScreen: root.querySelector('[data-screen="playing"]'),
      gameoverScreen: root.querySelector('[data-screen="gameover"]'),
      muteBtns: root.querySelectorAll('[data-mute-btn]'),
      fullscreenBtns: root.querySelectorAll('[data-fullscreen-btn]'),
      skinPrev: root.querySelector('[data-skin-prev]'),
      skinNext: root.querySelector('[data-skin-next]'),
      skinPreview: root.querySelector('[data-skin-preview]'),
      skinName: root.querySelector('[data-skin-name]'),
      skinTag: root.querySelector('[data-skin-tag]'),
      skinLock: root.querySelector('[data-skin-lock]'),
      nameInput: root.querySelector('[data-callsign]'),
      playBtn: root.querySelector('[data-play-btn]'),
      unlockSkinBtn: root.querySelector('[data-unlock-skin-btn]'),
      leaderboardList: root.querySelector('[data-leaderboard-list]'),
      lengthBox: root.querySelector('[data-length-box]'),
      lengthVal: root.querySelector('[data-length-val]'),
      lengthAlert: root.querySelector('[data-length-alert]'),
      mobileBoostWrap: root.querySelector('[data-mobile-boost-wrap]'),
      mobileBoostBtn: root.querySelector('[data-mobile-boost]'),
      deathReason: root.querySelector('[data-death-reason]'),
      statPeak: root.querySelector('[data-stat-peak]'),
      statBites: root.querySelector('[data-stat-bites]'),
      statRank: root.querySelector('[data-stat-rank]'),
      reviveBtn: root.querySelector('[data-revive-btn]'),
      playAgainBtn: root.querySelector('[data-play-again-btn]'),
      thumbModal: root.querySelector('[data-thumb-modal]'),
      thumbCanvas: root.querySelector('[data-thumb-canvas]'),
      thumbGrayBtn: root.querySelector('[data-thumb-gray]'),
      thumbCloseBtn: root.querySelector('[data-thumb-close]'),
      adOverlay: root.querySelector('[data-ad-overlay]'),
      adLabel: root.querySelector('[data-ad-label]'),
    };

    this._bindEvents();
    this._renderSkinCarousel();
    this.updateTouchVisibility();
    this._syncFullscreenState();
  }

  isFullscreenSupported() {
    const el = document.documentElement;
    return Boolean(
      document.fullscreenEnabled ||
        document.webkitFullscreenEnabled ||
        el.requestFullscreen ||
        el.webkitRequestFullscreen
    );
  }

  isFullscreen() {
    return Boolean(
      document.fullscreenElement || document.webkitFullscreenElement
    );
  }

  async toggleFullscreen() {
    if (!this.isFullscreenSupported()) return;
    try {
      if (this.isFullscreen()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else {
        const el = document.documentElement;
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection (e.g., restricted iframe or missing gesture)
    } finally {
      this._syncFullscreenState();
    }
  }

  _syncFullscreenState() {
    const supported = this.isFullscreenSupported();
    const active = this.isFullscreen();
    this.els.fullscreenBtns?.forEach((btn) => {
      btn.classList.toggle('hidden', !supported);
      btn.classList.toggle('is-fullscreen', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.title = active ? 'Exit Fullscreen [F]' : 'Fullscreen [F]';
    });
  }

  _bindEvents() {
    this.els.muteBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.blur();
        this.callbacks.onToggleMute?.();
      });
    });

    this.els.fullscreenBtns.forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.blur();
        this.callbacks.onToggleFullscreen?.();
      });
    });

    this._onFullscreenChange = () => this._syncFullscreenState();
    document.addEventListener('fullscreenchange', this._onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this._onFullscreenChange);

    this.els.skinPrev.addEventListener('click', () => {
      this.selectedSkinIndex = (this.selectedSkinIndex - 1 + SKINS.length) % SKINS.length;
      this._onSkinChanged();
    });

    this.els.skinNext.addEventListener('click', () => {
      this.selectedSkinIndex = (this.selectedSkinIndex + 1) % SKINS.length;
      this._onSkinChanged();
    });

    this.els.nameInput.addEventListener('input', () => {
      try {
        localStorage.setItem(STORAGE_NAME_KEY, this.els.nameInput.value.trim());
      } catch {
        // ignore
      }
    });

    this.els.playBtn.addEventListener('click', () => {
      this.els.playBtn.blur();
      this.callbacks.onPlay?.();
    });

    this.els.unlockSkinBtn.addEventListener('click', async () => {
      const skin = this.getSelectedSkin();
      this.els.unlockSkinBtn.disabled = true;
      const ok = await this.callbacks.onUnlockSkin?.(skin.id);
      this.els.unlockSkinBtn.disabled = false;
      if (ok) {
        this.unlockedSkins.add(skin.id);
        this._saveUnlockedSkins();
        this._onSkinChanged();
      }
    });

    this.els.reviveBtn.addEventListener('click', async () => {
      this.els.reviveBtn.disabled = true;
      const ok = await this.callbacks.onRevive?.();
      this.els.reviveBtn.disabled = false;
      if (!ok) {
        this.els.reviveBtn.blur();
      }
    });

    this.els.playAgainBtn.addEventListener('click', () => {
      this.els.playAgainBtn.blur();
      this.callbacks.onPlay?.();
    });

    // Mobile Flare Boost button
    const boostBtn = this.els.mobileBoostBtn;
    const startBoost = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onMobileBoost?.(true);
    };
    const endBoost = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onMobileBoost?.(false);
    };
    boostBtn.addEventListener('touchstart', startBoost, { passive: false });
    boostBtn.addEventListener('touchend', endBoost, { passive: false });
    boostBtn.addEventListener('touchcancel', endBoost, { passive: false });
    boostBtn.addEventListener('pointerdown', startBoost);
    boostBtn.addEventListener('pointerup', endBoost);
    boostBtn.addEventListener('pointercancel', endBoost);
    boostBtn.addEventListener('pointerleave', endBoost);

    // Thumbnail preview controls
    this.els.thumbGrayBtn.addEventListener('click', () => {
      this.callbacks.onToggleThumbnailGrayscale?.();
    });
    this.els.thumbCloseBtn.addEventListener('click', () => {
      this.callbacks.onCloseThumbnailPreview?.();
    });
  }

  _onSkinChanged() {
    const skin = this.getSelectedSkin();
    if (this.unlockedSkins.has(skin.id)) {
      try {
        localStorage.setItem(STORAGE_SKIN_KEY, skin.id);
      } catch {
        // ignore
      }
      this.callbacks.onSkinSelect?.(skin.id);
    }
    this._renderSkinCarousel();
  }

  _renderSkinCarousel() {
    const skin = this.getSelectedSkin();
    const isUnlocked = this.unlockedSkins.has(skin.id);

    this.els.skinName.textContent = skin.name;
    this.els.skinTag.textContent = skin.rewarded
      ? isUnlocked
        ? 'Unlocked'
        : 'Rewarded'
      : '';
    this.els.skinLock.classList.remove('hidden');
    this.els.skinLock.classList.toggle('is-unlocked', isUnlocked);

    this.els.playBtn.classList.toggle('hidden', !isUnlocked);
    this.els.unlockSkinBtn.classList.toggle('hidden', isUnlocked);

    const canvas = this.els.skinPreview;
    if (!canvas || !this.assets.ready) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const portrait = this.assets.portraits?.[skin.id];

    if (portrait) {
      const maxH = canvas.height - 6;
      const maxW = canvas.width - 10;
      const k = Math.min(maxW / portrait.width, maxH / portrait.height);
      const w = portrait.width * k;
      const h = portrait.height * k;
      ctx.save();
      if (!isUnlocked) ctx.filter = 'grayscale(1) brightness(0.72)';
      ctx.drawImage(portrait, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      ctx.restore();
      return;
    }

    // Procedural fallback: head + three taper orbs
    const cy = canvas.height * 0.5;
    ctx.strokeStyle = skin.outline;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(40, cy);
    ctx.lineTo(150, cy);
    ctx.stroke();

    ctx.strokeStyle = skin.isInkBlack ? '#E8E0D2' : skin.cord;
    ctx.lineWidth = 3;
    ctx.stroke();

    const orbSprite = this.assets.tailOrbs[skin.id];
    const orbPositions = [
      { x: 50, r: 11 },
      { x: 86, r: 14 },
      { x: 124, r: 17 },
    ];
    for (const o of orbPositions) {
      if (orbSprite) {
        const dr = o.r * 1.5;
        ctx.drawImage(orbSprite, o.x - dr, cy - dr, dr * 2, dr * 2);
      }
    }

    const headSprite = this.assets.heads[skin.id];
    if (headSprite) {
      const hr = 30;
      ctx.drawImage(headSprite, 164 - hr, cy - hr, hr * 2, hr * 2);
    }
  }

  refreshSkinPreview() {
    this._renderSkinCarousel();
  }

  updateTouchVisibility() {
    const isLandscapePhone =
      window.innerWidth <= 960 && window.innerHeight <= 560;
    const isTouchOrNarrow =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      window.innerWidth <= 820 ||
      isLandscapePhone;
    this.els.mobileBoostWrap?.classList.toggle('hidden', !isTouchOrNarrow);
  }

  setState(nextState) {
    this.state = nextState;
    document.body.dataset.state = nextState;

    this.els.titleScreen.classList.toggle('hidden', nextState !== 'title');
    this.els.playingScreen.classList.toggle('hidden', nextState !== 'playing');
    this.els.gameoverScreen.classList.toggle('hidden', nextState !== 'gameover');
    this.els.lobbyAudioWrap.classList.toggle('hidden', nextState === 'playing');
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.els.muteBtns.forEach((btn) => {
      btn.classList.toggle('is-muted', this.muted);
      btn.setAttribute('aria-pressed', this.muted ? 'true' : 'false');
      btn.title = this.muted ? 'Unmute' : 'Mute';
    });
  }

  setAdOverlay({ visible, label }) {
    this.els.adOverlay.classList.toggle('hidden', !visible);
    if (label) this.els.adLabel.textContent = label;
  }

  showDeathSummary(deathMsg) {
    const summary = deathMsg.summary || {};
    const causeMap = {
      exposed_core: 'Shattered while Exposed Core (0 Embers)',
      head_to_head: 'Overpowered in a Head-to-Head Clash',
      border: 'Crossed the Outer Scroll Border',
    };

    this.els.deathReason.textContent =
      causeMap[deathMsg.cause] || 'Eliminated in the scroll';
    this.els.statPeak.textContent = String(Math.round(summary.peakLength ?? 3));
    this.els.statBites.textContent = String(Math.round(summary.bitesLanded ?? 0));
    this.els.statRank.textContent = `#${Math.round(summary.bestRank ?? 1)}`;

    this.reviveAvailable = Boolean(deathMsg.reviveAvailable);
    this.reviveLength = Math.max(3, Math.round(deathMsg.reviveLength ?? 3));

    if (this.reviveAvailable) {
      this.els.reviveBtn.textContent = `REVIVE (50% LENGTH · ${this.reviveLength})`;
      this.els.reviveBtn.classList.remove('hidden');
    } else {
      this.els.reviveBtn.classList.add('hidden');
    }

    this.setState('gameover');
  }

  updatePlayingHUD(state) {
    if (this.state !== 'playing' || !state) return;

    // Find local player length
    let myLen = null;
    if (state.me) {
      for (let i = 0; i < state.players.length; i++) {
        if (state.players[i].id === state.me) {
          myLen = state.players[i].l;
          break;
        }
      }
    }

    if (myLen !== null && myLen !== this.lastLength) {
      this.lastLength = myLen;
      this.els.lengthVal.textContent = String(myLen);

      const exposed = myLen === 0;
      const lastSpark = myLen === 1;
      this.els.lengthBox.classList.toggle('is-exposed', exposed);
      this.els.lengthBox.classList.toggle('is-lastspark', lastSpark);

      if (exposed) {
        this.els.lengthAlert.textContent = 'EXPOSED CORE';
        this.els.lengthAlert.style.color = '#ff8177';
      } else if (lastSpark) {
        this.els.lengthAlert.textContent = 'LAST SPARK';
        this.els.lengthAlert.style.color = '#f2c547';
      } else {
        this.els.lengthAlert.textContent = '';
      }

      // Dim mobile boost button automatically at 0 embers
      const boostDisabled = myLen === 0;
      if (boostDisabled !== this.lastBoostDisabled) {
        this.lastBoostDisabled = boostDisabled;
        this.els.mobileBoostBtn.style.opacity = boostDisabled ? '0.35' : '1';
      }
    }

    // Responsive Leaderboard (throttled to 4 Hz for zero Chromebook DOM churn):
    // Top 5 + your row on mobile portrait, Top 8 + your row on desktop/landscape
    const now = performance.now();
    if (this.lastLeaderboardAt && now - this.lastLeaderboardAt < 250) {
      return;
    }
    this.lastLeaderboardAt = now;

    const isMobilePortrait =
      window.innerWidth < 640 && window.innerHeight > window.innerWidth;
    const maxRows = isMobilePortrait ? 5 : 8;
    const rows = (state.leaderboard || []).slice(0, maxRows);
    const meInTop = rows.some((r) => r.id === state.me);

    let html = '';
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const isMe = r.id === state.me;
      html += `<li${isMe ? ' class="is-me"' : ''} style="${isMe ? 'font-weight:800;color:#ffd782' : 'color:#eadfce'}">
        <span class="sc-lb-name"><span class="sc-lb-rank">${r.rk}.</span>${
          r.rk === 1 ? '<span class="sc-lb-crown"></span>' : ''
        }${this._escape(r.n)}</span>
        <span class="sc-lb-len">${r.l}</span>
      </li>`;
    }

    if (!meInTop && state.myRow) {
      const mr = state.myRow;
      html += `<li class="is-me" style="margin-top:4px;padding-top:4px;border-top:1px solid rgba(217,165,60,0.28);font-weight:800;color:#ffd782">
        <span class="sc-lb-name"><span class="sc-lb-rank" style="color:#c7a652">${mr.rk}.</span>${this._escape(mr.n)}</span>
        <span class="sc-lb-len">${mr.l}</span>
      </li>`;
    }

    if (html !== this.lastLeaderboardHtml) {
      this.lastLeaderboardHtml = html;
      this.els.leaderboardList.innerHTML = html;
    }
  }

  setThumbnailPreview(visible, grayscale) {
    this.els.thumbModal.classList.toggle('hidden', !visible);
    this.els.thumbGrayBtn.classList.toggle('is-on', Boolean(grayscale));
    this.els.thumbGrayBtn.setAttribute('aria-pressed', grayscale ? 'true' : 'false');
    return this.els.thumbCanvas;
  }

  _escape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  destroy() {
    if (this._onFullscreenChange) {
      document.removeEventListener('fullscreenchange', this._onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', this._onFullscreenChange);
    }
    if (this.root && this.root.parentNode) {
      this.root.parentNode.removeChild(this.root);
    }
  }
}
