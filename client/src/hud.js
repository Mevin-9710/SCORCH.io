// SCORCH.io Safe-Zone-Compliant HUD, Start Overlay, Skin Carousel, Death/Revive Card & Thumbnail Preview
// Top-Left 90 x 80 px hard dead zone is kept 100% empty at all times (Poki safe zone).
// Zero backdrop-filter / backdrop-blur over active Canvas2D viewport.

import { SKINS } from '../../shared/constants.js';

const STORAGE_UNLOCKED_KEY = 'scorch_unlocked_skins_v1';
const STORAGE_SKIN_KEY = 'scorch_selected_skin_v1';
const STORAGE_NAME_KEY = 'scorch_callsign_v1';

const MUTE_ICON_ON = `<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const MUTE_ICON_OFF = `<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;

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
      <!-- Top-Right Lobby Mute Button (only shown in title/gameover; in-game mute sits inside leaderboard header) -->
      <div data-lobby-audio="true" class="fixed top-4 right-4 z-30 pointer-events-auto">
        <button type="button" data-mute-btn="lobby" aria-label="Toggle audio" class="flex h-11 w-11 items-center justify-center rounded-md border border-[#5B4F44] bg-[#1C1714]/90 text-[#F2E9DC] shadow-md hover:bg-[#2B231E] transition-colors cursor-pointer">
          ${this.muted ? MUTE_ICON_OFF : MUTE_ICON_ON}
        </button>
      </div>

      <!-- START / LOBBY OVERLAY -->
      <section data-screen="title" class="fixed inset-0 z-25 flex flex-col items-center justify-center px-4 pb-10 pt-20 pointer-events-none">
        <div class="w-full max-w-[390px] rounded-lg border border-[#4E4339] bg-[#191512]/90 px-6 py-6 text-center shadow-2xl pointer-events-auto">
          <!-- Custom Brushed-Ink Inline SVG Title Emblem -->
          <div class="mb-4 flex justify-center">
            <svg viewBox="0 0 320 76" class="h-16 w-auto" role="img" aria-label="SCORCH.io">
              <defs>
                <filter id="inkEdge" x="-5%" y="-5%" width="110%" height="110%">
                  <feDropShadow dx="0" dy="2" stdDeviation="0" flood-color="#0C0907" flood-opacity="0.9"/>
                </filter>
              </defs>
              <!-- Vermilion wax seal accent behind .io -->
              <rect x="234" y="16" width="54" height="34" rx="4" fill="#C8372D" stroke="#0F0C0A" stroke-width="2.5"/>
              <text x="128" y="48" text-anchor="middle" font-family="'Cinzel', serif" font-weight="800" font-size="40" letter-spacing="3" fill="#F5EFE6" stroke="#110D0B" stroke-width="3.5" paint-order="stroke fill" filter="url(#inkEdge)">SCORCH</text>
              <text x="261" y="40" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-weight="700" font-size="20" fill="#FFF4DC">.io</text>
              <!-- Calligraphic brush underline -->
              <path d="M 32 62 Q 160 55 288 62" fill="none" stroke="#D9822B" stroke-width="2.6" stroke-linecap="round"/>
            </svg>
          </div>

          <!-- Ember Skin Carousel -->
          <div class="mb-4 flex items-center justify-between gap-3 rounded-md border border-[#3B332C] bg-[#221C18] px-3 py-3">
            <button type="button" data-skin-prev="true" aria-label="Previous ember skin" class="flex h-11 w-11 shrink-0 items-center justify-center rounded border border-[#4D4238] bg-[#181411] text-[#F5EFE6] hover:bg-[#2F2721] transition-colors cursor-pointer">
              <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"/></svg>
            </button>

            <div class="flex flex-1 flex-col items-center">
              <canvas data-skin-preview="true" width="176" height="58" class="h-[58px] w-[176px]"></canvas>
              <div class="mt-1 flex items-center gap-2 text-xs text-[#D4C9BA]">
                <span data-skin-name="true" class="font-semibold text-[#F5EFE6]">Vermilion</span>
                <span data-skin-tag="true" class="text-[#E6B233]"></span>
              </div>
            </div>

            <button type="button" data-skin-next="true" aria-label="Next ember skin" class="flex h-11 w-11 shrink-0 items-center justify-center rounded border border-[#4D4238] bg-[#181411] text-[#F5EFE6] hover:bg-[#2F2721] transition-colors cursor-pointer">
              <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>

          <!-- Optional Callsign -->
          <div class="mb-4">
            <label for="scorch-callsign" class="sr-only">Callsign</label>
            <input id="scorch-callsign" data-callsign="true" type="text" maxlength="14" value="${savedName.replace(/"/g, '&quot;')}" placeholder="Callsign (optional)" autocomplete="off" class="w-full rounded-md border border-[#4A4036] bg-[#14100E] px-3.5 py-2.5 text-center text-sm font-medium text-[#F5EFE6] placeholder-[#8E8274] focus:border-[#D9822B] focus:outline-none" />
          </div>

          <!-- Primary CTA: Either PLAY or UNLOCK SKIN (AD) when a locked rewarded skin is highlighted -->
          <button type="button" data-start="true" data-play-btn="true" class="w-full rounded-md border border-[#24120F] bg-[#C8372D] px-6 py-3.5 text-base font-bold tracking-wider text-[#FFF8F0] shadow-lg hover:bg-[#D94338] active:translate-y-px transition-all cursor-pointer whitespace-nowrap">
            PLAY
          </button>

          <button type="button" data-unlock-skin-btn="true" class="hidden w-full rounded-md border border-[#3B2B0A] bg-[#C9911A] px-6 py-3.5 text-sm font-bold tracking-wide text-[#171109] shadow-lg hover:bg-[#DDA327] active:translate-y-px transition-all cursor-pointer whitespace-nowrap">
            UNLOCK SKIN (WATCH AD)
          </button>
        </div>

        <!-- Single flat borderless control hint in bottom safe margin -->
        <p class="fixed bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-medium text-[#1E1813]/85">
          Mouse / Drag Steer · Click / Space / W Flare Boost · Sever Enemy Tails
        </p>
      </section>

      <!-- IN-GAME HUD (Top-Left 90x80 px strictly empty!) -->
      <div data-screen="playing" class="hidden fixed inset-0 pointer-events-none">
        <!-- Top-Right Compact Translucent Dark-Backed Leaderboard + Integrated Mute -->
        <aside class="fixed top-3 right-3 z-20 w-[196px] sm:w-[224px] rounded-md border border-[#4B4036] bg-[#181411]/86 px-3 py-2.5 text-[#F2E9DC] shadow-lg pointer-events-auto" aria-label="Leaderboard">
          <div class="mb-1.5 flex items-center justify-between border-b border-[#383029] pb-1.5">
            <span class="text-[11px] font-bold tracking-wider text-[#E6B233]">LEADERBOARD</span>
            <button type="button" data-mute-btn="hud" tabIndex="-1" aria-label="Toggle audio" class="flex h-7 w-7 items-center justify-center rounded border border-[#4A3F35] bg-[#241E19] text-[#F2E9DC] hover:bg-[#352C25] transition-colors cursor-pointer">
              ${this.muted ? MUTE_ICON_OFF : MUTE_ICON_ON}
            </button>
          </div>
          <ol data-leaderboard-list="true" class="space-y-1 text-xs tabular-nums"></ol>
        </aside>

        <!-- Bottom-Left Permanent Bold Player Ember Length Counter (respects mobile safe margin) -->
        <div class="fixed left-4 z-20 pointer-events-none" style="bottom: max(1rem, env(safe-area-inset-bottom, 1rem));">
          <div data-length-box="true" class="flex items-center gap-3 rounded-md border border-[#4D4238] bg-[#181411]/88 px-4 py-2.5 shadow-lg transition-transform duration-150">
            <svg viewBox="0 0 24 24" class="h-6 w-6 shrink-0" aria-hidden="true">
              <circle cx="12" cy="12" r="9.5" fill="#C8372D" stroke="#0F0B09" stroke-width="2"/>
              <circle cx="10.5" cy="10.5" r="4" fill="#FFE8BC"/>
            </svg>
            <div class="leading-none">
              <div class="text-[10px] font-semibold tracking-wider text-[#B6AA9A]">EMBERS</div>
              <div class="mt-0.5 flex items-baseline gap-2">
                <span data-length-val="true" class="text-2xl font-bold text-[#F5EFE6] tabular-nums" style="font-family: 'JetBrains Mono', monospace;">3</span>
                <span data-length-alert="true" class="hidden text-[11px] font-bold tracking-wide"></span>
              </div>
            </div>
          </div>
        </div>

        <!-- Bottom-Right Mobile Flare Boost Touch Button (hidden on desktop pointer devices) -->
        <div data-mobile-boost-wrap="true" class="hidden fixed right-5 z-20 pointer-events-auto" style="bottom: max(1.25rem, env(safe-area-inset-bottom, 1.25rem));">
          <button type="button" data-mobile-boost="true" aria-label="Flare Boost" class="flex h-[74px] w-[74px] flex-col items-center justify-center rounded-full border-2 border-[#E6B233]/80 bg-[#1B1512]/72 text-[#FFF3D9] shadow-lg active:scale-95 transition-all touch-none cursor-pointer">
            <svg viewBox="0 0 24 24" class="h-6 w-6" fill="#F26A3D" stroke="#18120E" stroke-width="1.5" aria-hidden="true">
              <path d="M12 2c2.8 4 6 6.8 6 11a6 6 0 1 1-12 0c0-2.6 1.5-5.3 3-7 .3 1.7 1.2 2.7 2.2 3.1C11 6.5 11.4 4.2 12 2z"/>
            </svg>
            <span class="mt-0.5 text-[10px] font-bold tracking-wider">FLARE</span>
          </button>
        </div>
      </div>

      <!-- DEATH / REVIVE OVERLAY -->
      <section data-screen="gameover" class="hidden fixed inset-0 z-30 flex items-center justify-center px-4 pointer-events-none">
        <div class="w-full max-w-[368px] rounded-lg border border-[#52463B] bg-[#191512]/94 px-6 py-6 text-center shadow-2xl pointer-events-auto">
          <h2 class="text-2xl font-bold tracking-wide text-[#F5EFE6]" style="font-family: 'Cinzel', serif;">SNUFFED OUT</h2>
          <p data-death-reason="true" class="mt-1 text-xs font-medium text-[#BFB3A2]">Eliminated in the scroll</p>

          <div class="my-5 grid grid-cols-3 gap-2 border-y border-[#362E27] py-4 tabular-nums">
            <div>
              <div class="text-[10px] font-semibold tracking-wider text-[#9E9181]">PEAK LENGTH</div>
              <div data-stat-peak="true" class="mt-1 text-xl font-bold text-[#F5EFE6]" style="font-family: 'JetBrains Mono', monospace;">3</div>
            </div>
            <div>
              <div class="text-[10px] font-semibold tracking-wider text-[#9E9181]">BITES LANDED</div>
              <div data-stat-bites="true" class="mt-1 text-xl font-bold text-[#F5EFE6]" style="font-family: 'JetBrains Mono', monospace;">0</div>
            </div>
            <div>
              <div class="text-[10px] font-semibold tracking-wider text-[#9E9181]">RANK REACHED</div>
              <div data-stat-rank="true" class="mt-1 text-xl font-bold text-[#E6B233]" style="font-family: 'JetBrains Mono', monospace;">#1</div>
            </div>
          </div>

          <div class="space-y-2.5">
            <button type="button" data-revive-btn="true" class="hidden w-full rounded-md border border-[#3E2C08] bg-[#D99B26] px-5 py-3 text-sm font-bold tracking-wide text-[#171108] shadow-md hover:bg-[#E7AA32] active:translate-y-px transition-all cursor-pointer whitespace-nowrap">
              REVIVE (50% LENGTH)
            </button>

            <button type="button" data-start="true" data-play-again-btn="true" class="w-full rounded-md border border-[#24120F] bg-[#C8372D] px-5 py-3 text-sm font-bold tracking-wider text-[#FFF8F0] shadow-md hover:bg-[#DA4439] active:translate-y-px transition-all cursor-pointer whitespace-nowrap">
              PLAY AGAIN
            </button>
          </div>
        </div>
      </section>

      <!-- THUMBNAIL VALIDATION HELPER ('P' KEY) -->
      <div data-thumb-modal="true" class="hidden fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 pointer-events-auto">
        <div class="rounded-lg border border-[#5B4F44] bg-[#1A1613] p-4 text-center shadow-2xl">
          <div class="mb-2 flex items-center justify-between gap-4 text-xs">
            <span class="font-semibold text-[#E6B233]">Thumbnail Preview (300 × 170)</span>
            <div class="flex items-center gap-2">
              <button type="button" data-thumb-gray="true" class="rounded border border-[#4D4238] bg-[#29221D] px-2.5 py-1 text-[11px] font-medium text-[#F5EFE6] hover:bg-[#3A3029] cursor-pointer">
                Grayscale: Off
              </button>
              <button type="button" data-thumb-close="true" class="rounded border border-[#4D4238] bg-[#29221D] px-2.5 py-1 text-[11px] font-medium text-[#F5EFE6] hover:bg-[#3A3029] cursor-pointer">
                Close [P]
              </button>
            </div>
          </div>
          <canvas data-thumb-canvas="true" width="300" height="170" class="block h-[170px] w-[300px] rounded border border-[#4D4238]"></canvas>
        </div>
      </div>

      <!-- SIMULATED REWARDED AD BREAK OVERLAY -->
      <div data-ad-overlay="true" class="hidden fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 pointer-events-auto">
        <div class="rounded-lg border border-[#5B4F44] bg-[#1A1613] px-6 py-5 text-center shadow-2xl">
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
      skinPrev: root.querySelector('[data-skin-prev]'),
      skinNext: root.querySelector('[data-skin-next]'),
      skinPreview: root.querySelector('[data-skin-preview]'),
      skinName: root.querySelector('[data-skin-name]'),
      skinTag: root.querySelector('[data-skin-tag]'),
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
  }

  _bindEvents() {
    this.els.muteBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.blur();
        this.callbacks.onToggleMute?.();
      });
    });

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
        ? '· Unlocked'
        : '· Rewarded'
      : '';

    this.els.playBtn.classList.toggle('hidden', !isUnlocked);
    this.els.unlockSkinBtn.classList.toggle('hidden', isUnlocked);

    // Paint live miniature Ink-and-Ember preview (head + 3 tail orbs)
    const canvas = this.els.skinPreview;
    if (!canvas || !this.assets.ready) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const cy = canvas.height * 0.5;
    // Cord
    ctx.strokeStyle = skin.outline;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(34, cy);
    ctx.lineTo(132, cy);
    ctx.stroke();

    ctx.strokeStyle = skin.isInkBlack ? '#E8E0D2' : skin.cord;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 3 tapering tail orbs
    const orbSprite = this.assets.tailOrbs[skin.id];
    const orbPositions = [
      { x: 34, r: 10 },
      { x: 64, r: 12 },
      { x: 96, r: 14 },
    ];
    for (const o of orbPositions) {
      if (orbSprite) {
        const dr = o.r * 1.3;
        ctx.drawImage(orbSprite, o.x - dr, cy - dr, dr * 2, dr * 2);
      }
    }

    // Head sprite facing right
    const headSprite = this.assets.heads[skin.id];
    if (headSprite) {
      const hr = 24;
      ctx.drawImage(headSprite, 134 - hr, cy - hr, hr * 2, hr * 2);
    }
  }

  refreshSkinPreview() {
    this._renderSkinCarousel();
  }

  updateTouchVisibility() {
    const isTouchOrNarrow =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      window.innerWidth <= 820;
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
    const icon = this.muted ? MUTE_ICON_OFF : MUTE_ICON_ON;
    this.els.muteBtns.forEach((btn) => {
      btn.innerHTML = icon;
      btn.setAttribute('aria-pressed', this.muted ? 'true' : 'false');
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

      if (myLen === 0) {
        this.els.lengthAlert.textContent = 'EXPOSED CORE';
        this.els.lengthAlert.className = 'text-[11px] font-bold tracking-wide text-[#FF6B61]';
        this.els.lengthBox.classList.add('border-[#D93B30]', 'animate-pulse');
      } else if (myLen === 1) {
        this.els.lengthAlert.textContent = 'LAST SPARK';
        this.els.lengthAlert.className = 'text-[11px] font-bold tracking-wide text-[#F2C547]';
        this.els.lengthBox.classList.add('border-[#D99B26]', 'animate-pulse');
        this.els.lengthBox.classList.remove('border-[#D93B30]');
      } else {
        this.els.lengthAlert.className = 'hidden';
        this.els.lengthBox.classList.remove(
          'border-[#D93B30]',
          'border-[#D99B26]',
          'animate-pulse'
        );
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
      const crown = r.rk === 1 ? '👑 ' : '';
      html += `<li class="flex items-center justify-between gap-2 ${
        isMe ? 'font-bold text-[#F2C547]' : 'text-[#E8DFD2]'
      }">
        <span class="truncate"><span class="inline-block w-5 text-[#9C8F7F]">${r.rk}.</span>${crown}${this._escape(r.n)}</span>
        <span class="shrink-0 font-semibold">${r.l}</span>
      </li>`;
    }

    if (!meInTop && state.myRow) {
      const mr = state.myRow;
      html += `<li class="mt-1 flex items-center justify-between gap-2 border-t border-[#3B322A] pt-1 font-bold text-[#F2C547]">
        <span class="truncate"><span class="inline-block w-5 text-[#C7A652]">${mr.rk}.</span>${this._escape(mr.n)}</span>
        <span class="shrink-0 font-semibold">${mr.l}</span>
      </li>`;
    }

    if (html !== this.lastLeaderboardHtml) {
      this.lastLeaderboardHtml = html;
      this.els.leaderboardList.innerHTML = html;
    }
  }

  setThumbnailPreview(visible, grayscale) {
    this.els.thumbModal.classList.toggle('hidden', !visible);
    this.els.thumbGrayBtn.textContent = `Grayscale: ${grayscale ? 'On' : 'Off'}`;
    return this.els.thumbCanvas;
  }

  _escape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  destroy() {
    if (this.root && this.root.parentNode) {
      this.root.parentNode.removeChild(this.root);
    }
  }
}
