// SCORCH.io Playtest Telemetry Tracker & Hidden 'T'-Toggle Overlay
// Tracks run stats, death cause breakdown, live FPS, worst frame time, RTT ping,
// peak concurrent pickups (vs 250 cap), and active particles with one-click Copy JSON.

export class TelemetryTracker {
  constructor() {
    this.visible = false;

    // Session aggregates
    this.runsCompleted = 0;
    this.deathCauses = {
      exposed_core: 0,
      head_to_head: 0,
      border: 0,
    };
    this.revivesUsed = 0;

    // Active / latest run stats
    this.runStartMs = 0;
    this.runDurationSec = 0;
    this.timeToFirstBiteSec = null;
    this.bitesLanded = 0;
    this.severedTotal = 0;
    this.boostTimeSec = 0;
    this.inRun = false;

    // Performance & network metrics
    this.fps = 60;
    this.frameCount = 0;
    this.fpsWindowStart = performance.now();
    this.worstFrameMs = 0;
    this.rttMs = 0;
    this.currentPickups = 0;
    this.peakConcurrentPickups = 0;
    this.activeParticles = 0;

    // DOM elements
    this.panel = null;
    this.bodyEl = null;
    this.copyBtn = null;
    this.lastRenderAt = 0;
  }

  mount(parentEl) {
    const panel = document.createElement('aside');
    panel.className =
      'fixed bottom-4 right-4 z-50 hidden w-72 rounded-md border border-[#5B4F44] bg-[#1A1613]/95 p-3 text-xs text-[#EAE2D6] shadow-xl pointer-events-auto';
    panel.style.fontFamily = "'JetBrains Mono', monospace";
    panel.setAttribute('aria-label', 'Playtest telemetry panel');

    panel.innerHTML = `
      <div class="mb-2 flex items-center justify-between border-b border-[#3A322B] pb-1.5">
        <span class="font-semibold text-[#F2C547]">Playtest Telemetry [T]</span>
        <button type="button" data-copy-json="true" class="rounded bg-[#322B25] px-2 py-0.5 text-[11px] font-medium text-[#F5EFE6] hover:bg-[#463C34] transition-colors cursor-pointer">
          Copy JSON
        </button>
      </div>
      <div data-telemetry-body="true" class="space-y-1 text-[11px] leading-relaxed tabular-nums"></div>
    `;

    parentEl.appendChild(panel);
    this.panel = panel;
    this.bodyEl = panel.querySelector('[data-telemetry-body]');
    this.copyBtn = panel.querySelector('[data-copy-json]');

    this.copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.copyJson();
    });
  }

  destroy() {
    if (this.panel && this.panel.parentNode) {
      this.panel.parentNode.removeChild(this.panel);
    }
    this.panel = null;
  }

  toggle() {
    this.visible = !this.visible;
    if (this.panel) {
      this.panel.classList.toggle('hidden', !this.visible);
    }
    if (this.visible) this._render(true);
  }

  startRun() {
    this.inRun = true;
    this.runStartMs = performance.now();
    this.runDurationSec = 0;
    this.timeToFirstBiteSec = null;
    this.bitesLanded = 0;
    this.severedTotal = 0;
    this.boostTimeSec = 0;
    this.worstFrameMs = 0;
  }

  recordBite(severedCount) {
    if (!this.inRun) return;
    if (this.timeToFirstBiteSec === null) {
      this.timeToFirstBiteSec = (performance.now() - this.runStartMs) / 1000;
    }
    this.bitesLanded += 1;
    this.severedTotal += severedCount || 0;
  }

  recordRevive() {
    this.revivesUsed += 1;
  }

  recordDeath(summary) {
    this.inRun = false;
    this.runsCompleted += 1;
    if (summary && summary.cause && this.deathCauses[summary.cause] !== undefined) {
      this.deathCauses[summary.cause] += 1;
    }
    if (summary && typeof summary.runDuration === 'number') {
      this.runDurationSec = summary.runDuration;
    }
    if (summary && typeof summary.bitesLanded === 'number') {
      this.bitesLanded = summary.bitesLanded;
    }
    if (summary && summary.timeToFirstBite !== null && summary.timeToFirstBite !== undefined) {
      this.timeToFirstBiteSec = summary.timeToFirstBite;
    }
  }

  recordFrame(frameMs, isBoosting, dtSec, activeParticles) {
    this.frameCount++;
    if (frameMs > this.worstFrameMs && frameMs < 500) {
      this.worstFrameMs = frameMs;
    }
    this.activeParticles = activeParticles;

    if (this.inRun) {
      this.runDurationSec = (performance.now() - this.runStartMs) / 1000;
      if (isBoosting) this.boostTimeSec += dtSec;
    }

    const now = performance.now();
    if (now - this.fpsWindowStart >= 500) {
      this.fps = Math.round((this.frameCount * 1000) / (now - this.fpsWindowStart));
      this.frameCount = 0;
      this.fpsWindowStart = now;
    }

    if (this.visible && now - this.lastRenderAt >= 200) {
      this._render(false);
    }
  }

  recordNetwork(rttMs, currentPickups, peakPickups) {
    if (typeof rttMs === 'number' && Number.isFinite(rttMs)) {
      this.rttMs = Math.round(rttMs);
    }
    if (typeof currentPickups === 'number') {
      this.currentPickups = currentPickups;
    }
    if (typeof peakPickups === 'number') {
      this.peakConcurrentPickups = Math.max(this.peakConcurrentPickups, peakPickups);
    }
  }

  toJSON() {
    const avgSevered =
      this.bitesLanded > 0 ? +(this.severedTotal / this.bitesLanded).toFixed(2) : 0;
    const boostPct =
      this.runDurationSec > 0
        ? +Math.min(100, (this.boostTimeSec / this.runDurationSec) * 100).toFixed(1)
        : 0;

    return {
      runDurationSec: +this.runDurationSec.toFixed(1),
      timeToFirstBiteSec:
        this.timeToFirstBiteSec !== null
          ? +this.timeToFirstBiteSec.toFixed(2)
          : null,
      bitesLanded: this.bitesLanded,
      avgSeveredTailSize: avgSevered,
      boostUsagePct: boostPct,
      revivesUsed: this.revivesUsed,
      runsCompleted: this.runsCompleted,
      deathCauses: { ...this.deathCauses },
      liveFps: this.fps,
      worstFrameMs: +this.worstFrameMs.toFixed(1),
      rttPingMs: this.rttMs,
      currentPickups: this.currentPickups,
      peakConcurrentPickups: this.peakConcurrentPickups,
      pickupCap: 250,
      activeParticles: this.activeParticles,
    };
  }

  async copyJson() {
    const text = JSON.stringify(this.toJSON(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      if (this.copyBtn) {
        this.copyBtn.textContent = 'Copied!';
        setTimeout(() => {
          if (this.copyBtn) this.copyBtn.textContent = 'Copy JSON';
        }, 1200);
      }
    } catch {
      if (this.copyBtn) {
        this.copyBtn.textContent = 'Logged';
        console.log('[SCORCH Telemetry]', text);
        setTimeout(() => {
          if (this.copyBtn) this.copyBtn.textContent = 'Copy JSON';
        }, 1200);
      }
    }
  }

  _render(force) {
    if (!this.bodyEl || (!this.visible && !force)) return;
    this.lastRenderAt = performance.now();
    const d = this.toJSON();
    this.bodyEl.innerHTML = `
      <div class="flex justify-between"><span>FPS / Worst</span><span>${d.liveFps} / ${d.worstFrameMs}ms</span></div>
      <div class="flex justify-between"><span>RTT Ping</span><span>${d.rttPingMs} ms</span></div>
      <div class="flex justify-between"><span>Pickups (Peak/Cap)</span><span>${d.currentPickups} (${d.peakConcurrentPickups}/250)</span></div>
      <div class="flex justify-between"><span>Active Particles</span><span>${d.activeParticles}</span></div>
      <div class="my-1 border-t border-[#3A322B]"></div>
      <div class="flex justify-between"><span>Run Duration</span><span>${d.runDurationSec}s</span></div>
      <div class="flex justify-between"><span>First Bite</span><span>${d.timeToFirstBiteSec !== null ? d.timeToFirstBiteSec + 's' : '—'}</span></div>
      <div class="flex justify-between"><span>Bites / Avg Cut</span><span>${d.bitesLanded} / ${d.avgSeveredTailSize}</span></div>
      <div class="flex justify-between"><span>Boost Usage</span><span>${d.boostUsagePct}%</span></div>
      <div class="flex justify-between"><span>Revives Used</span><span>${d.revivesUsed}</span></div>
      <div class="flex justify-between"><span>Deaths (Exp/H2H/Bdr)</span><span>${d.deathCauses.exposed_core}/${d.deathCauses.head_to_head}/${d.deathCauses.border}</span></div>
    `;
  }
}
