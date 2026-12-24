# Design system: the hybrid console

The single source of truth for the panel's look and motion. Every colour, size, radius, shadow,
duration and easing in `styles/panel.css`, `styles/theme-*.css`, `src/visualizer.js` and the options
page comes from here. If you need a value that isn't listed, add it here first.

The sections below describe the default theme, the studio console. The other themes keep its
layout, sizes and motion, and change colours and materials: see [Themes](#themes).

## Theses (validated)

**Visual.** A miniature hybrid console, drawn from the faceplate of a studio tape machine: dark
brushed anodized aluminium, walnut side cheeks and corner screws, and engraved DIN legends. The
digital layer glows in cold neon:
- The fader slots are light strips running from 0 dB to the cap. They're violet when the band is
  boosted and blue when it's cut, and brighter the further the band moves.
- The EQ curve glows cyan, with a gradient fill under it.
- The spectrum and the DSEG14 readouts are cyan-to-violet segments.

The analog parts stay warm and the digital parts are cold.

**First screen.** The display bridge reads the real YouTube audio after the EQ: the spectrum, with
the EQ curve over it, across the whole console. Below are the lit faders at the preset's positions.
When the video is paused, the spectrum is dark. The strips and the curve still show the EQ.

**Interaction.** Everything moves like hardware, and the light responds to the music:
- **Lamps:** filament on and off.
- **Keys:** sink 1 px when pressed.
- **Faders, light strips and curve:** move together like motorised faders when you pick a preset,
  Flat or Auto.
- **Neon:** pulses with the bass, only while audio plays.

**The one motion.** The spectrum and the neon pulse, driven by the audio coming out of the EQ.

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
- cold neon glow, only on light sources (strips, curve, segments, readouts)
- unlit "ghost" segments
- spaced capital legends
- the spectrum and the light pulse moving while audio plays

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
| `--c-cyan` | `#3de8ff` | **information**: readouts, spectrum base, curve halo |
| `--c-core` | `#c9f8ff` | curve core line, spectrum peak caps |
| `--c-violet` | `#a35cff` | **boost**: band above 0 dB, top of the spectrum |
| `--c-blue` | `#3f6dff` | **cut**: band below 0 dB, middle of the spectrum |
| `--c-ghost` | `#13233d` | unlit segments |
| `--c-green` / `--c-green-off` | `#6fd16a` / `#2b3a2a` | **engaged** lamp (EQ ON, limiter) |
| `--c-err` | `#ff7466` | error status text |
| `--c-warn` | `#e9c46a` | warning status text |
| `--c-key-hi` / `--c-key-lo` / `--c-key-edge` | `#4a4b50` / `#36373b` / `#17171a` | raised key |
| `--c-cap-hi` / `--c-cap-mid` / `--c-cap-lo` / `--c-cap-line` | `#b9b9bd` / `#8e8e93` / `#6c6c71` / `#f4f1ea` | band fader cap |
| `--c-cap-foot` | `#9a9a9f` | bottom stop of the band cap gradient |
| `--c-cap-pre` / `--c-cap-pre-hi` / `--c-cap-pre-lo` | `#4d4e53` / `#5d5e63` / `#55565b` | preamp fader cap (dark grey) |
| `--c-cap-gain` / `--c-cap-gain-hi` / `--c-cap-gain-lo` | `#b8382a` / `#d4513e` / `#c2412f` | output gain fader cap (master red) |
| `--c-screw-hi` / `--c-screw-mid` / `--c-screw-lo` / `--c-screw-slot` | `#e2e2e2` / `#8a8a8a` / `#3b3b3b` / `#2a2a2a` | screw heads |
| `--c-glass-top` / `--c-glass-hover` | `#03060c` / `#1d3142` | display glass top edge / window edge on hover |

**Shading** isn't a palette colour. It's black or white at low alpha: black for shadows and wells,
white for highlights and the glass sheen. A **glow** is the emitting token's own value at alpha
(`--c-cyan`, `--c-violet`, `--c-blue`, `--c-green`).

Contrast (computed with the WCAG formula):

| Pair | Ratio |
|---|---|
| legend on face | 9.9 : 1 (8.5 on face-hi) |
| legend on key | 7.9 : 1 |
| legend-mute on face | 5.5 : 1 (4.75 on face-hi) |
| cyan on glass | 13.6 : 1 |
| violet on glass | 5.3 : 1 |
| blue on glass | 4.7 : 1 |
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
| `--fs-xs` | 9px | scale ticks, footer |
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
  - The master column (Pre, Gain, pitch and its keys) is 308 px, 236 px on a tiny panel.
- **Panel size** (remembered per computer, `storage.LAYOUT`):
  - Every side and corner resizes the panel. Dragging the left or top side keeps the opposite side in
    place. The grip in the bottom-right corner is the visible handle and also takes the arrow keys;
    double-clicking it restores the original size.
  - Width: 1060 px by default (wider if 31 bands need it), 460 px at least, never wider than the
    window. The bands get narrower, then scroll.
  - Height: dragging splits 55 % to the faders (`--fh` 84–140–240 px) and the rest to the display
    (`--display-h` 64–112–180 px). Compact view: only the display. A window too short for the
    chosen height shortens the panel the same way; the chosen size comes back when the window grows.
  - Responsive steps, by the panel's own width: under 760 px the bar tightens (`.narrow`: no EQ
    title, 6 px gaps, a narrower preset window); under 600 px (`.tiny`) the preset window and its
    keys wrap to a second row and the master column narrows to 236 px, its keys wrapping too.
- **Radii:** `--r-key` 2px (keys, windows), `--r-display` 3px (displays), `--r-console`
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
| `--d-close` | 120ms | panel fades out (ease-in) |
| `--e-lamp` | `cubic-bezier(.25,.8,.25,1)` | filament: fast rise, slow tail |
| `--e-motor` | `cubic-bezier(.45,0,.2,1)` | motorised fader: accelerates, lands |

**Physics constants** (JS, in `src/visualizer.js`):
- **Spectrum peak caps:** hold 600 ms, then fall at 20 dB/s.
- **Bass pulse:** an envelope follower on the 30–120 Hz energy, with a 30 ms attack and a 250 ms
  release. It only runs while audio plays.

**Reduced motion** (`prefers-reduced-motion: reduce`):
- The pulse is off and the light stays steady.
- Faders, strips, curve and lamps change without transition.

## Themes

A theme is a set of overrides on `.panel[data-theme='<id>']`, in `styles/theme-<id>.css`:
- **Tokens:** the same custom properties as the console. The names keep the console's roles: `--c-cyan` is
  *information*, `--c-violet` is *boost*, `--c-blue` is *cut* and `--c-green` is *engaged*, whatever
  colour the theme gives them.
- **Materials:** overrides for the components whose material changes (cheeks, face, bar, keys,
  fader parts, display).
- **The spectrum:** the canvas reads `--viz-*` from the panel when the theme changes (`readPalette` in
  `src/visualizer.js`): its colours, the bar colours at the bottom, middle and top, `--viz-bar-zones`
  (`smooth` gradient or `hard` LED zones at 60 % and 85 %), `--viz-bar-shape` (`segments` or
  `blocks`), and the segment size `--viz-seg` / `--viz-gap`.
- **What stays the same:** the layout, the sizes, the motion timings and reduced motion. Themes
  never move things around, so switching is instant and nothing breaks.

The theme is chosen with the ⚙ key in the panel's bar, which opens a menu under the bar with a swatch
per theme: the theme applies in the same click, and the menu stays open to compare. It's saved in
`chrome.storage.sync` (`theme`), so other open YouTube tabs and computers follow. The options page
(`options/`) offers the same choice, with miniatures built from the same stylesheets. A swatch carries
`data-theme`: theme tokens are defined on `[data-theme='<id>']` too, so it shows that theme's colours
inside any panel.

| Theme | Id | Thesis | Spectrum |
|---|---|---|---|
| Studio console (default) | `console` | The theses above: brushed aluminium, walnut, cream legends, cold neon. | Cyan→blue→violet segments, 3/2 px |
| Holo 3D | `holo` | A 3D console: a graphite slab 6 px thick, lit from the top left, with bevelled edges and rounded graphite rails. Keycaps stand 4 px off the face (stacked 1 px shadows) and sink 3 px; fader caps are blocks, a light 6 px top face over a darker front, standing 3 px off the slot; the slots are 8 px deep trenches and the strips glowing tubes. The display is sunk into a chamfered frame. The title is extruded. Aqua for information, magenta for boost, indigo for cut, mint for what's engaged. The slab rises into place, tilted back 16°, in 280 ms when it appears (not with reduced motion). | Prisms in perspective (`blocks`): the eye above the display's centre, 1.5 display heights up; each back face is its front moved 5 % toward it, so the top and the side facing the centre show. Sides darkened 55 %, tops lightened 40 % (+35 % with the bass pulse), fronts indigo→aqua→magenta. Empty bars are glass columns, the bars reflect on a floor strip, peaks are floating slabs and the curve is a ribbon with depth |
| Cassette deck | `deck` | An 80s cassette deck: matte black plastic under a brushed aluminium top strip with black legends, aluminium side trims, a fluorescent (VFD) display in blue-green, red LEDs, black piano keys with 2 px travel, black plastic caps, strips as LED columns. Boost is amber, cut is blue. | LED ladder: green, amber from 60 %, red from 85 %, 2/2 px |

**Holo 3D colours:** face `#1f232c`/`#2a303b`/`#171a21`, legend `#e4e9f2`, legend-mute `#9aa4b6`,
title `#c4f4ff` extruded in `#3a8aa6`/`#2c6880`/`#1d4757`, information (aqua) `#4fd8ff`, core
`#e6fbff`, boost (magenta) `#ff4fd8`, cut (indigo) `#7a78ff`, engaged (mint) `#3dffa8`, keycaps
`#3b4250`→`#2a2f3a` with sides `#12151b`/`#0e1015`/`#0b0c10`, fader caps `#dde3ee`/`#b9c1cf` on top
and `#7b8494`/`#59616f` in front, gain cap `#ff8db0`/`#d8336a`/`#9c1f4a`, spectrum ghost `#1b2540`.

**Cassette deck colours:** face `#151517`/`#1c1c1f`/`#0f0f11`, legend `#e9e9e6`, legend-mute
`#9a9c9f`, VFD `#5ef2d0`, core `#dcfff5`, boost (amber) `#ffb340`, cut `#2fb4ff`, engaged LED
`#ff3b2f`, aluminium `#e1e3e6`/`#b7babf`/`#8d9096` with ink `#141517`, status on aluminium: warning
`#4a2e00`, error `#701008`, ok `#123f0e`. Spectrum LEDs: green `rgb(61,255,110)`, amber
`rgb(255,194,61)`, red `rgb(255,59,47)`, unlit `#0c2a1e`.

Contrast (WCAG formula; the aluminium strip checked against its darker middle, `#a3a6ab`):

| Pair | Ratio |
|---|---|
| Holo legend on face | 12.9 : 1 |
| Holo legend-mute on face / on its lighter top | 6.3 / 5.3 : 1 |
| Holo legend on a keycap | 8.3 : 1 |
| Holo information on glass | 12.0 : 1 |
| Deck legend on face | 15.0 : 1 |
| Deck legend-mute on face | 6.6 : 1 |
| Deck ink on aluminium | 7.5 : 1 |
| Deck warning / error / ok on aluminium | 5.1 / 4.9 / 4.9 : 1 |
| Deck VFD on glass | 14.5 : 1 |

**Adding a theme:** add its id to `THEMES` in `src/storage.js` (and in `tools/screenshots.js`),
write `styles/theme-<id>.css`, list it in `web_accessible_resources`, add a card to
`options/options.html` with its `theme<Name>` and `theme<Name>Desc` strings in every language, and
document it here. `tests/manifest.test.js` checks that the pieces match.

## Components

Each interactive component has five states.

| Component | Default | Hover | Focus | Active | Disabled |
|---|---|---|---|---|---|
| Key (`button`) | raised, `--sh-key` | bezel `brightness(1.15)` | 2 px `--c-legend` outline, offset 2 px | `translateY(1px)`, `--sh-key-down` | opacity .45, no hover |
| Lamp key (ON, limiter) | key plus lamp dot | as key | as key | as key, the lamp switches | — |
| Window (`select`, name input) | recessed glass, cyan text (DSEG14 for the mode, D-DIN for the preset and the name) | glass edge lightens | outline | — | — |
| Fader | slot, strip and cap drawn, transparent `input[type=range]` on top (named "1 kHz", `aria-valuetext` "+3 dB", vertical) | cap brightens | outline on the cap | cap brightens more | — |
| Gear key | key with a drawn gear (SVG, `currentColor`), `aria-expanded` | as key | as key | as key; lit `--c-cyan` while the menu is open | — |
| Theme menu | under the bar, right-aligned, face gradient, `--c-bevel` border; tiles of 88 px with a 78×36 swatch (`role="radio"`) | tile border `--c-bevel` | 2 px `--c-legend` outline | checked: text and border `--c-cyan`; arrows move and apply, Escape closes the menu only | — |
| Fold key (compact view) | key with a chevron ▲, `aria-pressed`; folded: chevron ▼ in `--c-cyan`, tooltip says unfold | as key | as key | as key; the chevron flips (no transition) | — |
| Resize grip | three engraved grooves in the bottom-right corner, 24 px hit area | grooves `brightness(1.7)` | 2 px `--c-legend` outline, inset | follows the pointer (direct manipulation, not an animation) | — |
| Resize edge (each side and corner) | invisible 6 px strip / 12 px corner, resize cursor | cursor only | — (the grip is the keyboard handle) | follows the pointer | — |
