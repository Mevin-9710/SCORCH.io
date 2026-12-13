// SCORCH.io Ad Adapter (Phase 1 Mock / Phase 2 Poki or CrazyGames Drop-In)
// Only 2 Rewarded Ad Placements: 'revive' (1 per run) and 'skin' (Character Skins).
// Reward is granted ONLY when showRewarded(placement) resolves to true.

export class AdAdapter {
  constructor(options = {}) {
    this.onAdMuteChange = options.onAdMuteChange || (() => {});
    this.onStatusOverlay = options.onStatusOverlay || (() => {});
    this.busy = false;
  }

  /**
   * Drop-in Phase 2 hook:
   * Replace the simulated fallback below with:
   *   const granted = await window.PokiSDK.rewardedBreak();
   *   return Boolean(granted);
   */
  async showRewarded(placement) {
    if (placement !== 'revive' && placement !== 'skin') {
      return false;
    }
    if (this.busy) return false;
    this.busy = true;
    this.onAdMuteChange(true);

    try {
      // If PokiSDK is injected by the portal, use it automatically
      if (
        typeof window !== 'undefined' &&
        window.PokiSDK &&
        typeof window.PokiSDK.rewardedBreak === 'function'
      ) {
        const rewarded = await window.PokiSDK.rewardedBreak();
        return Boolean(rewarded);
      }

      // Phase 1 clean simulated rewarded callback (1.1s preview break)
      const label =
        placement === 'revive'
          ? 'Rewarded Ad · Preparing Revive...'
          : 'Rewarded Ad · Unlocking Ember Skin...';
      this.onStatusOverlay({ visible: true, label });

      const granted = await new Promise((resolve) => {
        setTimeout(() => resolve(true), 1100);
      });
      return Boolean(granted);
    } catch {
      return false;
    } finally {
      this.onStatusOverlay({ visible: false, label: '' });
      this.onAdMuteChange(false);
      this.busy = false;
    }
  }
}
