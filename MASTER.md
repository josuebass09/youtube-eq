# Design system: the hybrid console

The single source of truth for the panel's look and motion. Every colour, size, radius, shadow,
duration and easing in `styles/panel.css`, `src/visualizer.js` and `src/meters.js` comes from here.
If you need a value that isn't listed, add it here first.

## Theses (validated)

**Visual.** A miniature hybrid console, drawn from the lit VU meter and the faceplate of a studio
tape machine: dark brushed anodized aluminium, walnut side cheeks and corner screws, a
cream-faced loudness meter lit from behind above the master section, and engraved DIN legends. The
digital layer glows in cold neon:
- The fader slots are light strips running from 0 dB to the cap. They're violet when the band is
  boosted and blue when it's cut, and brighter the further the band moves.
- The EQ curve glows cyan, with a gradient fill under it.
- The spectrum and the DSEG14 readouts are cyan-to-violet segments.

The analog parts stay warm and the digital parts are cold.

**First screen.** The meter bridge reads the real YouTube audio after the EQ: the loudness needle
and its readout, plus the spectrum with the EQ curve over it. Below are the lit faders at the
preset's positions. When the video is paused, the needle rests on the left stop, the readout shows
dashes and the spectrum is dark. The strips and the curve still show the EQ.

**Interaction.** Everything moves like hardware, and the light responds to the music:
- **Needle:** VU ballistics.
- **GR LEDs:** follow the limiter.
- **PEAK LED:** holds.
- **Lamps:** filament on and off.
- **Keys:** sink 1 px when pressed.
- **Faders, light strips and curve:** move together like motorised faders when you pick a preset,
  Flat or Auto.
- **Neon:** pulses with the bass, only while audio plays.

**The one motion.** The loudness needle, driven by the audio coming out of the EQ.

**Forbidden:**
- bounce or elastic easing
- scaling on hover
- glass blur
- glow on anything that doesn't emit light
- loops that aren't driven by audio
- animating width, height, top or left
- motion without audio, except settling

**Allowed patterns:**
- brushed metal, walnut grain and screws drawn in CSS (literal realism was asked for)
- backlit meter faces
- cold neon glow, only on light sources (strips, curve, segments, readouts)
- unlit "ghost" segments
- a red PEAK LED and a row of amber GR LEDs
- spaced capital legends
- the needle, the LEDs and the light pulse moving while audio plays

## Colour

Each colour has one job.

| Token | Value | Job |
|---|---|---|
| `--c-face` | `#26272a` | faceplate (anodized aluminium) |
| `--c-face-hi` / `--c-face-lo` | `#313236` / `#202124` | faceplate light falloff, top to bottom |
| `--c-edge-hi` / `--c-edge-lo` | `#45464b` / `#111112` | chamfer catching light / shadow edge |
| `--c-groove` / `--c-bevel` | `#18181a` / `#3a3b40` | engraved separator line and its highlight |
| `--c-well` | `#050506` | fader slot (recessed) |
| `--c-glass` / `--c-glass-hi` / `--c-glass-edge` | `#04070d` / `#02050a` / `#010204` | display glass |
| `--c-legend` | `#d9d2c3` | engraved legends, key labels |
| `--c-legend-mute` | `#a39d90` | secondary legends (scale ticks, footer) |
| `--c-walnut` / `--c-walnut-hi` / `--c-walnut-dk` | `#5b3a22` / `#6b4529` / `#2e1b0e` | side cheeks |
| `--c-cream` / `--c-cream-hi` / `--c-cream-edge` | `#efe2c2` / `#fff4d8` / `#d9c393` | meter face, lit from behind |
| `--c-ink` | `#1d1b17` | meter scale, needle, labels on the face |
| `--c-red-zone` | `#b8321f` | meter scale from −8 LUFS up |
| `--c-cyan` | `#3de8ff` | **information**: readouts, spectrum base, curve halo |
| `--c-core` | `#c9f8ff` | curve core line, spectrum peak caps |
| `--c-violet` | `#a35cff` | **boost**: band above 0 dB, top of the spectrum |
| `--c-blue` | `#3f6dff` | **cut**: band below 0 dB, middle of the spectrum |
| `--c-ghost` | `#13233d` | unlit segments |
| `--c-green` / `--c-green-off` | `#6fd16a` / `#2b3a2a` | **engaged** lamp (EQ ON, limiter) |
| `--c-peak` / `--c-peak-off` | `#ff3b2f` / `#4a1612` | **overload**: PEAK LED, GR LEDs from 8 dB (lights, not text) |
| `--c-gr` / `--c-gr-off` | `#e9c46a` / `#3a2f16` | **limiting**: GR LEDs, lit / unlit |
| `--c-err` | `#ff7466` | error status text (overload family, lightened for text contrast) |
| `--c-warn` | `#e9c46a` | warning status text |
| `--c-key-hi` / `--c-key-lo` / `--c-key-edge` | `#4a4b50` / `#36373b` / `#17171a` | raised key |
| `--c-cap-hi` / `--c-cap-mid` / `--c-cap-lo` / `--c-cap-line` | `#b9b9bd` / `#8e8e93` / `#6c6c71` / `#f4f1ea` | band fader cap |
| `--c-cap-foot` | `#9a9a9f` | bottom stop of the band cap gradient |
| `--c-cap-pre` / `--c-cap-pre-hi` / `--c-cap-pre-lo` | `#4d4e53` / `#5d5e63` / `#55565b` | preamp fader cap (dark grey) |
| `--c-cap-gain` / `--c-cap-gain-hi` / `--c-cap-gain-lo` | `#b8382a` / `#d4513e` / `#c2412f` | output gain fader cap (master red) |
| `--c-screw-hi` / `--c-screw-mid` / `--c-screw-lo` / `--c-screw-slot` | `#e2e2e2` / `#8a8a8a` / `#3b3b3b` / `#2a2a2a` | screw heads |
| `--c-glass-top` / `--c-glass-hover` | `#03060c` / `#1d3142` | display glass top edge / window edge on hover |
| `--c-bezel` / `--c-vu-unlit` | `#0f0f10` / `#2a241a` | meter bezel and face/window divider / meter face before its lamp lights |

**Shading** isn't a palette colour. It's black or white at low alpha: black for shadows and wells,
white for highlights and the glass sheen. A **glow** is the emitting token's own value at alpha
(`--c-cyan`, `--c-violet`, `--c-blue`, `--c-green`, `--c-peak`).

Contrast (computed with the WCAG formula):

| Pair | Ratio |
|---|---|
| legend on face | 9.9 : 1 (8.5 on face-hi) |
| legend on key | 7.9 : 1 |
| legend-mute on face | 5.5 : 1 (4.75 on face-hi) |
| ink on cream | 13.4 : 1 (10.0 on cream-edge) |
| legend on glass (GR, PEAK) | 13.4 : 1 |
| legend-mute on glass (LUFS S, GR OFF) | 7.5 : 1 |
| cyan on glass | 13.6 : 1 |
| violet on glass | 5.3 : 1 |
| blue on glass | 4.7 : 1 |
| red zone on cream | 4.6 : 1 (5.5 on cream-hi) |
| warn on face | 8.9 : 1 |
| err on face | 5.65 : 1 |
| green lamp on face | 7.8 : 1 |

## Type

- **D-DIN** (OFL, bundled `fonts/D-DIN.ttf` and `fonts/D-DIN-Bold.ttf`, unmodified) for every
  legend. DIN 1451 is the lettering engraved on studio and broadcast gear, and it's narrow enough
  to fit 31 strips that are 24 px wide.
- **DSEG14 Classic** (OFL, bundled `fonts/DSEG14Classic-Regular.woff2`) for the large digital
  readouts: the pitch display and the mode window. Its segments are real 14-segment glyphs.
  - **The small readouts stay in D-DIN bold, in cyan:** the per-band dB strip, Pre and Gain. At
    9 px, DSEG's decimal point vanishes and "+4.5" reads as "+45".
  - **The loudness readout is D-DIN bold too** (13–24 px with the display height): its decimal
    is the point of the reading.
  - **The preset window and the name field also stay in D-DIN:** preset names have accents (é, ñ)
    that DSEG doesn't draw.
- **Fallbacks:**
  - Legends: `yteq-din, Bahnschrift, 'DIN Alternate', 'Arial Narrow', sans-serif`. Bahnschrift
    (Windows) and DIN Alternate (macOS) are DIN cuts of the same width.
  - Readouts: `yteq-seg, yteq-din, monospace`.
- **CSS family names:** `yteq-din` and `yteq-seg`. These are private names, so they can't collide
  with the page's fonts.
- **Loading:** fonts register on `document.fonts` with the FontFace API from the content script.
  `@font-face` inside a shadow root is ignored by Chrome. They load from the extension, with no
  network request.

| Token | Size | Use |
|---|---|---|
| `--fs-xs` | 9px | scale ticks, footer, meter scale numbers |
| `--fs-s` | 9.5px | band legends, dB readouts |
| `--fs-m` | 10.5px | key legends |
| `--fs-l` | 12px | mode, preset and name windows |
| `--fs-xl` | 20px | pitch display |
| `--ls-caps` | 0.12em | letter spacing on capital legends |

## Space, radii, shadows

- **Space:** base unit 4 px. `--s-1` 4px, `--s-2` 8px, `--s-3` 12px, `--s-4` 16px.
  - Cheeks are 16 px.
  - The faceplate's inner padding is 12 px.
  - Band strips are at least 24 px wide.
  - The master column is 308 px, the width of the loudness meter above it. In the meter, the cream
    face takes 62 % and the glass window the rest.
- **Panel size** (corner grip, remembered per computer, `storage.LAYOUT`):
  - Width: 1060 px by default (wider if 31 bands need it), 580 px at least. The bands get narrower,
    then scroll.
  - Height: dragging splits 55 % to the faders (`--fh` 84–140–240 px) and the rest to the display
    (`--display-h` 64–112–180 px). Compact view: only the display.
  - Under 760 px the bar tightens (`.narrow`): no EQ title, 6 px gaps, a narrower preset window.
- **Radii:** `--r-key` 2px (keys, windows), `--r-display` 3px (displays, meters), `--r-console`
  6px (outer corners).

**Shadows:**

| Token | Value |
|---|---|
| `--sh-key` | `inset 0 1px 0 rgba(255,255,255,.14), 0 2px 0 #0d0d0f` |
| `--sh-key-down` | `inset 0 1px 2px rgba(0,0,0,.5), 0 1px 0 #0d0d0f` |
| `--sh-well` | `inset 0 2px 4px rgba(0,0,0,.8), 0 1px 0 #3a3b40` |
| `--sh-cap` | `0 3px 4px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.5)` |
| `--sh-console` | `0 18px 40px rgba(0,0,0,.65), 0 4px 10px rgba(0,0,0,.5)` |
| `--glow-up` | `0 0 4px 1px rgba(61,232,255,.85), 0 0 12px 3px rgba(163,92,255,.6)` |
| `--glow-dn` | `0 0 4px 1px rgba(61,232,255,.85), 0 0 12px 3px rgba(63,109,255,.6)` |

## Motion

| Token | Value | Use |
|---|---|---|
| `--d-press` | 70ms | key sinks (ease-out) |
| `--d-release` | 110ms | key comes back (ease-out) |
| `--d-hover` | 120ms | bezel brightens (ease-out) |
| `--d-lamp-on` | 90ms | lamp lights (`--e-lamp`) |
| `--d-lamp-off` | 220ms | lamp cools (`--e-lamp`) |
| `--d-glide` | 220ms | faders, strips and curve after preset, Flat or Auto (`--e-motor`) |
| `--d-open` | 400ms | meter faces warm up when the panel opens (`--e-lamp`) |
| `--d-close` | 120ms | panel fades out (ease-in) |
| `--e-lamp` | `cubic-bezier(.25,.8,.25,1)` | filament: fast rise, slow tail |
| `--e-motor` | `cubic-bezier(.45,0,.2,1)` | motorised fader: accelerates, lands |

**Physics constants** (JS, in `src/meters.js` and `src/visualizer.js`):
- **Needle:** spring with stiffness 365 and damping 30.7 (mass 1). That's about 300 ms to the
  reading with 1.5 % overshoot. Reduced motion uses damping 38.2 (critically damped).
- **Loudness:** ITU-R BS.1770 K-weighting (a +4 dB shelf at 1682 Hz, a 38 Hz high-pass), summed
  over the channels: LUFS = −0.691 + 10·log10(z).
  - The needle shows the momentary loudness (400 ms). The scale is linear in dB from −30 to −2
    LUFS across ±48°, numbered every 6 dB from −26. A triangle marks −14 LUFS, YouTube's reference;
    the red zone starts at −8. On a face shorter than 60 px of radius, only −26, −14 and −2 are numbered.
  - The readout shows the short-term loudness (3 s) and changes 4 times a second.
- **GR LEDs:** 10, lit at 0.5, 1, 1.5, 2, 3, 4, 6, 8, 10 and 12 dB of limiter reduction; from 8 dB
  they're red. With the limiter off they stay unlit and the value reads OFF.
- **PEAK LED:** lights when a sample reaches full scale (≥ 0.999). It holds 1200 ms, then fades over
  300 ms.
- **Spectrum peak caps:** hold 600 ms, then fall at 20 dB/s.
- **Bass pulse:** an envelope follower on the 30–120 Hz energy, with a 30 ms attack and a 250 ms
  release. It only runs while audio plays.

**Reduced motion** (`prefers-reduced-motion: reduce`):
- The needle keeps showing the loudness, critically damped.
- The pulse is off and the light stays steady.
- Faders, strips, curve and lamps change without transition.
- The meter faces are lit at once.

## Components

Each interactive component has five states.

| Component | Default | Hover | Focus | Active | Disabled |
|---|---|---|---|---|---|
| Key (`button`) | raised, `--sh-key` | bezel `brightness(1.15)` | 2 px `--c-legend` outline, offset 2 px | `translateY(1px)`, `--sh-key-down` | opacity .45, no hover |
| Lamp key (ON, limiter) | key plus lamp dot | as key | as key | as key, the lamp switches | — |
| Window (`select`, name input) | recessed glass, cyan text (DSEG14 for the mode, D-DIN for the preset and the name) | glass edge lightens | outline | — | — |
| Fader | slot, strip and cap drawn, transparent `input[type=range]` on top | cap brightens | outline on the cap | cap brightens more | — |
| Fold key (compact view) | key with a window icon, `aria-pressed` | as key | as key | as key; the icon folds to a strip (no transition) | — |
| Resize grip | three engraved grooves in the bottom-right corner, 24 px hit area | grooves `brightness(1.7)` | 2 px `--c-legend` outline, inset | follows the pointer (direct manipulation, not an animation) | — |
| Loudness meter | canvas: face and window cached, needle, LEDs and readout per frame | — | — | — | — |
