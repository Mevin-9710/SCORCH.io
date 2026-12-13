// SCORCH.io Unified Input Controller
// Desktop: Smooth mouse steering + hold Left-Click / Space / W for Flare Boost
// Mobile (Portrait & Landscape): Drag anywhere to steer (ghost thumb anchor only) +
//   bottom-right Flare Boost touch button + optional 2nd-finger anywhere boost.

export class InputController {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.targetAngle = 0;
    this.hasSteered = false;
    this.mouseDown = false;
    this.keyBoost = false;
    this.buttonBoost = false;
    this.secondFingerBoost = false;

    this.isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);

    // Ghost thumb anchor for mobile drag-anywhere steering (null when not touching)
    this.steerTouchId = null;
    this.boostTouchId = null;
    this.ghostAnchor = null; // { originX, originY, curX, curY }

    this._bound = {};
  }

  resetSteerForSpawn() {
    this.hasSteered = false;
  }

  syncSpawnAngle(angle) {
    if (!this.hasSteered && Number.isFinite(angle)) {
      this.targetAngle = angle;
    }
  }

  attach() {
    const onMouseMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      if (dx * dx + dy * dy > 16) {
        this.targetAngle = Math.atan2(dy, dx);
        this.hasSteered = true;
      }
    };

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      this.callbacks.onFirstGesture?.();
      if (e.target === this.canvas) {
        this.mouseDown = true;
      }
    };

    const onMouseUp = (e) => {
      if (e.button !== 0) return;
      this.mouseDown = false;
    };

    const onKeyDown = (e) => {
      this.callbacks.onFirstGesture?.();
      // Don't hijack typing inside callsign input
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Enter') {
          this.callbacks.onStartShortcut?.();
        }
        return;
      }

      if (e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        if (this.callbacks.isPlaying?.()) {
          e.preventDefault();
          this.keyBoost = true;
        } else if (e.code === 'Space') {
          e.preventDefault();
          this.callbacks.onStartShortcut?.();
        }
      } else if (e.code === 'Enter') {
        if (!this.callbacks.isPlaying?.()) {
          e.preventDefault();
          this.callbacks.onStartShortcut?.();
        }
      } else if (e.code === 'KeyT' && !e.repeat) {
        this.callbacks.onToggleTelemetry?.();
      } else if (e.code === 'KeyP' && !e.repeat) {
        this.callbacks.onToggleThumbnailPreview?.();
      } else if (e.code === 'KeyM' && !e.repeat) {
        this.callbacks.onToggleMute?.();
      } else if (e.code === 'KeyF' && !e.repeat) {
        this.callbacks.onToggleFullscreen?.();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        if (this.callbacks.isPlaying?.()) {
          this.targetAngle -= 0.45;
          this.hasSteered = true;
        }
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        if (this.callbacks.isPlaying?.()) {
          this.targetAngle += 0.45;
          this.hasSteered = true;
        }
      }
    };

    const onKeyUp = (e) => {
      if (e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        this.keyBoost = false;
      }
    };

    const onTouchStart = (e) => {
      this.isTouchDevice = true;
      this.callbacks.onFirstGesture?.();
      if (e.target !== this.canvas) return;
      e.preventDefault();

      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (this.steerTouchId === null) {
          this.steerTouchId = t.identifier;
          this.ghostAnchor = {
            originX: t.clientX,
            originY: t.clientY,
            curX: t.clientX,
            curY: t.clientY,
          };
        } else if (this.boostTouchId === null) {
          // Optional 2nd-finger anywhere boost!
          this.boostTouchId = t.identifier;
          this.secondFingerBoost = true;
        }
      }
    };

    const onTouchMove = (e) => {
      if (this.steerTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.steerTouchId && this.ghostAnchor) {
          e.preventDefault();
          this.ghostAnchor.curX = t.clientX;
          this.ghostAnchor.curY = t.clientY;
          const dx = t.clientX - this.ghostAnchor.originX;
          const dy = t.clientY - this.ghostAnchor.originY;
          const dist = Math.hypot(dx, dy);
          if (dist > 8) {
            this.targetAngle = Math.atan2(dy, dx);
            this.hasSteered = true;
            // Softly follow thumb so long drags stay effortless
            if (dist > 64) {
              const pull = (dist - 64) / dist;
              this.ghostAnchor.originX += dx * pull;
              this.ghostAnchor.originY += dy * pull;
            }
          }
        }
      }
    };

    const onTouchEnd = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.steerTouchId) {
          this.steerTouchId = null;
          this.ghostAnchor = null;
        } else if (t.identifier === this.boostTouchId) {
          this.boostTouchId = null;
          this.secondFingerBoost = false;
        }
      }
    };

    const onClearHeld = () => {
      this.clearHeld();
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onClearHeld);
    document.addEventListener('visibilitychange', onClearHeld);

    this.canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);

    this._bound = {
      onMouseMove,
      onMouseDown,
      onMouseUp,
      onKeyDown,
      onKeyUp,
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onClearHeld,
    };
  }

  detach() {
    const b = this._bound;
    window.removeEventListener('mousemove', b.onMouseMove);
    window.removeEventListener('mousedown', b.onMouseDown);
    window.removeEventListener('mouseup', b.onMouseUp);
    window.removeEventListener('keydown', b.onKeyDown);
    window.removeEventListener('keyup', b.onKeyUp);
    window.removeEventListener('blur', b.onClearHeld);
    document.removeEventListener('visibilitychange', b.onClearHeld);

    this.canvas.removeEventListener('touchstart', b.onTouchStart);
    window.removeEventListener('touchmove', b.onTouchMove);
    window.removeEventListener('touchend', b.onTouchEnd);
    window.removeEventListener('touchcancel', b.onTouchEnd);
  }

  setTouchBoostButton(active) {
    this.buttonBoost = Boolean(active);
  }

  clearHeld() {
    this.mouseDown = false;
    this.keyBoost = false;
    this.buttonBoost = false;
    this.secondFingerBoost = false;
    this.steerTouchId = null;
    this.boostTouchId = null;
    this.ghostAnchor = null;
  }

  getInput() {
    return {
      targetAngle: this.targetAngle,
      boost:
        this.mouseDown ||
        this.keyBoost ||
        this.buttonBoost ||
        this.secondFingerBoost,
    };
  }
}
