SCORCH.io Painted Asset Pack (client/public/assets/)
====================================================
Everything in this folder is the shipped hand-painted Ink & Ember art. Drop-in
overrides are still supported: any file listed below that you replace is picked
up automatically through client/src/assets/assetManifest.js.

Characters (fixed 352x200 canvas, body anchored so animation never jitters)
- head_<skin>_f0/f1/f2.webp  Idle flame animation (3 frames)
- head_<skin>_boost.webp     Flare Boost face
- head_<skin>_exposed.webp   Exposed Core face (0 embers)
- portrait_<skin>.webp       Ringed portrait for the lobby carousel
- tail_<skin>.webp           Tail orb
  skins: vermilion, cobalt, jade, ink, gilded, plum

Arena props
- fuel_stone.webp, fuel_stone_1.webp, fuel_stone_2.webp
- cracked_overlay.webp  (procedural fallback overlay)
- crown.webp            (leader crown)

UI kit (ui/)
- panels, plaques, plates, nameplates, bars, toggles, frames, icons, gems,
  halo, phoenix, cauldron, comet, ring_spiked, sound_on, mute, crown, lock,
  ember_ball, flame, orb_gold, shatter, etc. Used via CSS in client/src/hud-art.css.

Effects (fx/)
- impact, flash, ring, sparks, sparkles, smoke, smoke_soft, wisp, shatter, star,
  cracked. Drawn by the renderer's pooled FX layer.

Missing files always fall back to the offscreen procedural sprites baked at
startup, so the game still runs from a bare clone.
