# Chrome Web Store listing

Everything needed to publish and maintain the store listing. Keep this file in sync with the extension.

## Pre-submission checklist

- [ ] `npm run verify` and `npm run test:e2e` pass; the zip comes from a GitHub Release (`dist/youtube-eq-X.Y.Z.zip`).
- [ ] Developer account registered (one-time fee) and **2-step verification** enabled on the Google account.
- [ ] Store icon: `icons/128.png` (128×128).
- [ ] 1–5 screenshots, **1280×800** or 640×400, PNG or JPEG, showing the panel in use (no third-party video thumbnails that dominate the image).
- [ ] Small promo tile **440×280** (required). Marquee 1400×560 is optional.
- [ ] Privacy policy URL: `https://github.com/josuebass09/youtube-eq/blob/main/PRIVACY.md`.
- [ ] Privacy practices tab filled in (see below).
- [ ] Listing available in English and Spanish (the store uses `extName`/`extDescription` from `_locales`, plus the detailed description below).

## Listing

- **Name:** comes from `_locales/*/messages.json` → `extName` ("Equalizer for YouTube™" / "Ecualizador para YouTube™").
  - Trademark policy: the name must not start with or imply it's made by YouTube; "… for YouTube™" is the accepted form. Don't add the YouTube logo to icons or screenshots.
- **Category:** Entertainment (alternative: Accessibility).
- **Language:** English (default), Spanish.
- **Homepage URL:** `https://github.com/josuebass09/youtube-eq`
- **Support URL:** `https://github.com/josuebass09/youtube-eq/issues`

### Detailed description — English

```
A real equalizer for YouTube and YouTube Music, with a frequency-response curve that shows what you actually hear.

• 8, 10, 15 or 31 bands (ISO frequencies), with deep bass down to 20 Hz
• Presets: Flat, Speakers, Subwoofer, Bass Boost, Voice, Loudness, Treble — and your own, synced with Chrome Sync
• Live spectrum analyzer with the real combined EQ curve
• Preamp with Auto, limiter to prevent distortion, and extra gain for quiet laptops
• Pitch shift from −12 to +12 semitones without changing speed — practise your instrument in any key
• A/B bypass to compare with and without EQ (Alt+Shift+B)
• Works in fullscreen and on music.youtube.com

Privacy first: only the "storage" permission, runs only on YouTube, no network requests, no analytics. Open source (MIT): https://github.com/josuebass09/youtube-eq

Open the panel with the toolbar icon or Alt+Shift+E.

YouTube is a trademark of Google LLC. This extension is not affiliated with or endorsed by Google or YouTube.
```

### Descripción detallada — Español

```
Un ecualizador de verdad para YouTube y YouTube Music, con una curva de respuesta que muestra lo que realmente suena.

• 8, 10, 15 o 31 bandas (frecuencias ISO), con bajos profundos hasta 20 Hz
• Presets: Flat, Parlantes, Subwoofer, Bass Boost, Voz, Loudness, Agudos, y los tuyos, sincronizados con Chrome Sync
• Analizador de espectro en vivo con la curva real del EQ
• Preamp con Auto, limitador contra la distorsión y ganancia extra para laptops con poco volumen
• Cambio de tono de −12 a +12 semitonos sin cambiar la velocidad: practica tu instrumento en cualquier tonalidad
• Bypass A/B para comparar con y sin EQ (Alt+Shift+B)
• Funciona en pantalla completa y en music.youtube.com

Privacidad primero: solo el permiso "storage", corre solo en YouTube, sin peticiones de red ni analíticas. Código abierto (MIT): https://github.com/josuebass09/youtube-eq

Abre el panel con el ícono de la barra o Alt+Shift+E.

YouTube es una marca de Google LLC. Esta extensión no está afiliada ni respaldada por Google ni YouTube.
```

## Privacy practices tab

**Single purpose:**

> Equalize, pitch-shift and limit the audio of YouTube and YouTube Music videos in the browser.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Saves the user's equalizer settings and custom presets (synced with Chrome Sync) and per-computer preferences such as output gain and panel position. |
| Host access (content scripts on `https://www.youtube.com/*`, `https://music.youtube.com/*`) | Needed to process the audio of the page's video element with the Web Audio API and to show the equalizer panel on the page. The extension does not run on any other site. |

**Remote code:** No, I am not using remote code. (All JavaScript is packaged in the extension; no `eval`, no external scripts.)

**Data usage:** check **none** of the data types. The extension does not collect or transmit user data.

Certify:

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

## Screenshots

Ideas for the 1280×800 set (take them in a clean profile, on a video you have rights to show — e.g. Blender's open movies):

1. Panel open over a music video, 15 bands, "Subwoofer" preset, spectrum moving.
2. 31-band mode with a custom curve and the orange response curve visible.
3. Pitch shifted (+2) with the reminder toast.
4. Panel in fullscreen.
5. Spanish UI.

`docs/images/panel-en.png` and `panel-es.png` are cropped panel shots used by the README.
