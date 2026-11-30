# Finding: interpolator keys beyond 1.0 play on the wrong period in Babylon

Found 30 Nov 2026 by the Director edition's scripted "break the bridge" attempt `break-keys-past-one`, graded by its live referee.

**Scene** (X3D 4.0, exact tier): a looping `TimeSensor` (`cycleInterval` 3) drives a `PositionInterpolator` with
`key="0 0.5 1.5"` into `Transform.translation`.

**Result:** `T:Slide.translation` **FAR, p95 0.632 of R** (live referee; Chromium 147, X_ITE 16.6.0, Babylon.js 9.32.0).

**Why, as far as read:**
- In X3D the TimeSensor's fraction never passes 1, so the key at 1.5 is never reached. At fraction 1 the value is two-thirds of the way from the 0.5 key to the 1.5 key, and the loop restarts every 3 s.
- x3d.export scales key times by `cycleInterval`, so the glTF sampler's last input is at 4.5 s. The animation is 4.5 s long, and Babylon loops it on that period: the motion goes further and the period is wrong.

**Suggested fix in `src/behaviour-gltf.js`:** clamp keys to [0, 1] on export. Resample the segment that crosses 1 at fraction 1 (the value X3D reaches there), and drop keys beyond it.

**Not done:** this has not been run through the headless judge yet. Adding the scene to `cases/behaviour/` and judging it would make it a receipt.
