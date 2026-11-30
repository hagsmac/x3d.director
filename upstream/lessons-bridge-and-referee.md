# What the Director demo learned about the bridge and the referee (30 Nov 2026)

Rig: headless Chromium on an Apple M3, X_ITE 16.6.0, Babylon.js 9.32.0. These are observations, not judge receipts.

**Carried cleanly** (every channel AGREE in the live referee): rotations nested 28 deep (`fourier-scribe`), translation,
rotation and scale on one node (`hopf-fibration`), 641-key rotation tracks (`chaos-fan`), scale used as an on/off switch
(`life-on-a-torus`).

**Referee timing**
- A fixed 480 slices per loop is 83 ms on a 40 s loop; a 117 deg/s turn moves 10 degrees inside one. Use time, not fraction.
- Babylon's KHR_interactivity animations ignore `goToFrame`. To bring the views into phase, restart the X_ITE TimeSensor
  with `startTime` set from the wall clock.
- A fast on/off change eased over part of a frame grades NEAR from timing alone: 32 Life cells did with a 0.11 s ease,
  none with a 0.025 s one, which keeps the changes under the 95th percentile. Both engines were doing the same thing.

**Open**
- An `UnlitMaterial` with a per-face `Color` is tinted in Babylon (the glTF multiplies the two). Not yet isolated.
