// SCORCH.io Client Entry Point & Lifecycle Orchestrator

import './hud-art.css';
import { AssetStore } from './assets/assetManifest.js';
import { ScorchAudio } from './audio.js';
import { AdAdapter } from './adAdapter.js';
import { TelemetryTracker } from './telemetry.js';
import { InputController } from './input.js';
import { NetClient } from './netClient.js';
import { ScorchRenderer } from './renderer.js';
import { ScorchHUD } from './hud.js';

export function mountScorchClient(containerEl) {
  const canvas = document.createElement('canvas');
  canvas.className = 'fixed inset-0 h-full w-full block touch-none';
  canvas.setAttribute('data-testid', 'scorch-canvas');
  containerEl.appendChild(canvas);

  const assets = new AssetStore();
  const audio = new ScorchAudio();
  const telemetry = new TelemetryTracker();
  telemetry.mount(containerEl);

  const renderer = new ScorchRenderer(canvas, assets);

  let hud = null;
  let net = null;
  let input = null;
  let rafId = 0;
  let destroyed = false;
  let lastFrameMs = performance.now();
  let lastLocalLength = null;
  let thumbVisible = false;
  let thumbGrayscale = false;
  let autostartPending =
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const adAdapter = new AdAdapter({
    onAdMuteChange: (muted) => audio.setAdMute(muted),
    onStatusOverlay: (status) => hud?.setAdOverlay(status),
  });

  const handlePlay = () => {
    audio.unlock();
    const name = hud.getPlayerName();
    const skinId = hud.getPlayableSkinId();
    input.clearHeld();
    input.resetSteerForSpawn();
    lastLocalLength = 3;
    hud.lastLength = -1;
    telemetry.startRun();
    hud.setState('playing');
    net.sendJoin(name, skinId);
  };

  const toggleThumbnailPreview = () => {
    thumbVisible = !thumbVisible;
    if (thumbVisible) {
      const target = hud.setThumbnailPreview(true, thumbGrayscale);
      renderer.captureThumbnailTo(target, thumbGrayscale);
      renderer.setThumbnailMode(true, thumbGrayscale);
    } else {
      renderer.setThumbnailMode(false, thumbGrayscale);
      hud.setThumbnailPreview(false, thumbGrayscale);
    }
  };

  hud = new ScorchHUD(containerEl, assets, {
    initialMuted: audio.isMuted(),
    onPlay: handlePlay,
    onSkinSelect: (skinId) => net?.sendSkinSelect(skinId),
    onUnlockSkin: async () => {
      audio.unlock();
      return adAdapter.showRewarded('skin');
    },
    onRevive: async () => {
      audio.unlock();
      const granted = await adAdapter.showRewarded('revive');
      if (granted) {
        input.clearHeld();
        telemetry.recordRevive();
        net.sendReviveRequest();
        return true;
      }
      return false;
    },
    onToggleMute: () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      hud.setMuted(audio.isMuted());
    },
    onToggleFullscreen: () => {
      hud.toggleFullscreen();
    },
    onMobileBoost: (active) => {
      audio.unlock();
      input?.setTouchBoostButton(active);
    },
    onToggleThumbnailGrayscale: () => {
      thumbGrayscale = !thumbGrayscale;
      const target = hud.setThumbnailPreview(true, thumbGrayscale);
      renderer.captureThumbnailTo(target, thumbGrayscale);
    },
    onCloseThumbnailPreview: () => {
      if (thumbVisible) toggleThumbnailPreview();
    },
  });
  hud.mount();

  input = new InputController(canvas, {
    onFirstGesture: () => audio.unlock(),
    isPlaying: () => hud.state === 'playing',
    onStartShortcut: () => {
      if (hud.state === 'title' || hud.state === 'gameover') {
        handlePlay();
      }
    },
    onToggleTelemetry: () => telemetry.toggle(),
    onToggleThumbnailPreview: () => toggleThumbnailPreview(),
    onToggleMute: () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      hud.setMuted(audio.isMuted());
    },
    onToggleFullscreen: () => {
      hud.toggleFullscreen();
    },
  });
  input.attach();

  net = new NetClient({
    onWelcome: (msg) => {
      if (msg.arena) {
        renderer.setArenaSize(msg.arena.w, msg.arena.h);
      }
      if (autostartPending) {
        autostartPending = false;
        handlePlay();
      }
    },
    onConnectionChange: (connected) => {
      if (connected && autostartPending && net.offlineMode) {
        autostartPending = false;
        handlePlay();
      }
    },
    onSnapshot: (snap, rttMs) => {
      telemetry.recordNetwork(rttMs, snap.tp, snap.pp);

      // Process discrete VFX & 7-cue audio events
      if (Array.isArray(snap.ev)) {
        for (let i = 0; i < snap.ev.length; i++) {
          const ev = snap.ev[i];
          renderer.handleWorldEvent(ev, snap.me);
          handleAudioAndTelemetryEvent(ev, snap.me);
        }
      }

      // Check local player vulnerability transitions for Cue 6 (Last-Spark / Exposed Core alert)
      if (snap.me && Array.isArray(snap.pl)) {
        const me = snap.pl.find((p) => p.id === snap.me);
        if (me) {
          if (
            lastLocalLength !== null &&
            me.l < lastLocalLength &&
            (me.l === 1 || me.l === 0)
          ) {
            audio.playLowEmberAlert(me.l);
          }
          lastLocalLength = me.l;
        }
      }
    },
    onDeath: (deathMsg) => {
      audio.setBoostSound(false);
      audio.playHeadClash(true);
      telemetry.recordDeath(deathMsg.summary);
      hud.showDeathSummary(deathMsg);
    },
    onRevived: (msg) => {
      lastLocalLength = msg.tailLength;
      hud.lastLength = -1;
      hud.setState('playing');
    },
  });

  function handleAudioAndTelemetryEvent(ev, localId) {
    const isMe = (id) => Boolean(localId && id === localId);
    switch (ev.type) {
      case 'pickup_collect':
        if (isMe(ev.playerId)) {
          audio.playPickup(ev.kind === 'loot');
        }
        break;
      case 'bite_slash':
        if (isMe(ev.attackerId)) {
          audio.playBiteSlash();
          telemetry.recordBite(ev.severedCount);
        } else if (isMe(ev.victimId)) {
          audio.playBiteSlash();
        }
        break;
      case 'loot_reveal':
        // Rapid pentatonic chain pop synced to each orb reveal
        if (hud.state === 'playing') {
          audio.playChainPop(ev.chainIndex || 0, ev.chainTotal || 1);
        }
        break;
      case 'bite_denied':
        if (isMe(ev.attackerId)) {
          audio.playDeniedBounce();
        }
        break;
      case 'head_clash':
        if (isMe(ev.playerA) || isMe(ev.playerB) || isMe(ev.winnerId) || isMe(ev.loserId)) {
          audio.playHeadClash(ev.kind !== 'bounce');
        }
        break;
    }
  }

  const handleResize = () => {
    const rect = containerEl.getBoundingClientRect();
    renderer.resize(rect.width || window.innerWidth, rect.height || window.innerHeight);
    hud.updateTouchVisibility();
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(containerEl);
  window.addEventListener('resize', handleResize);
  handleResize();

  // Initialize pre-baked offscreen sprites & optional user assets, then connect
  assets.init().then(() => {
    hud.refreshSkinPreview();
    if (!destroyed) {
      net.connect();
    }
  });

  // Main 60 FPS Render & Input Loop (strictly decoupled from React)
  const frame = (nowMs) => {
    if (destroyed) return;
    const rawFrameMs = nowMs - lastFrameMs;
    lastFrameMs = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawFrameMs / 1000));

    const state = net.getInterpolatedState();

    // Send input only when actively playing
    let localBoosting = false;
    if (hud.state === 'playing' && state && state.me) {
      const me = state.players.find((p) => p.id === state.me);
      if (me) {
        input.syncSpawnAngle(me.a);
      }
      const cmd = input.getInput();
      net.sendInput(cmd.targetAngle, cmd.boost);

      localBoosting = Boolean(me && me.bs);
      audio.setBoostSound(localBoosting);
    } else {
      audio.setBoostSound(false);
    }

    renderer.updateEffects(dt);
    renderer.render(state, dt, hud.state === 'playing' ? input.ghostAnchor : null);
    hud.updatePlayingHUD(state);

    telemetry.recordFrame(rawFrameMs, localBoosting, dt, renderer.activeParticleCount);

    rafId = requestAnimationFrame(frame);
  };
  rafId = requestAnimationFrame(frame);

  return () => {
    destroyed = true;
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    window.removeEventListener('resize', handleResize);
    audio.setBoostSound(false);
    input.detach();
    net.destroy();
    hud.destroy();
    telemetry.destroy();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  };
}
