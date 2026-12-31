<div align="center">

<img src="icons/128.png" width="128" height="128" alt="">

# Ecualizador para YouTube™

**Un ecualizador paramétrico de verdad, cambio de tono y limitador para YouTube y YouTube Music.**
Hasta 31 bandas, curva de respuesta real, sin rastreo, sin peticiones de red, sin build.

[![CI](https://github.com/josuebass09/youtube-eq/actions/workflows/ci.yml/badge.svg)](https://github.com/josuebass09/youtube-eq/actions/workflows/ci.yml)
[![CodeQL](https://github.com/josuebass09/youtube-eq/actions/workflows/codeql.yml/badge.svg)](https://github.com/josuebass09/youtube-eq/actions/workflows/codeql.yml)
[![Última versión](https://img.shields.io/github/v/release/josuebass09/youtube-eq?sort=semver)](https://github.com/josuebass09/youtube-eq/releases/latest)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-v3-4285F4?logo=googlechrome&logoColor=white)
[![PRs bienvenidos](https://img.shields.io/badge/PRs-bienvenidos-brightgreen.svg)](CONTRIBUTING.md)

[Instalar](#instalar) · [Funciones](#funciones) · [Uso](#uso) · [Contribuir](#contribuir) · [Roadmap](ROADMAP.md) · [English](README.md)

<img src="docs/images/panel-es.png" alt="El panel del ecualizador sobre un video de YouTube: un panel de consola de estudio con 15 faders iluminados en el preset Subwoofer, la curva de respuesta luminosa sobre el espectro, preamp, ganancia, tono y limitador" width="860">

</div>

## Funciones

- **8, 10, 15 o 31 bandas** (frecuencias ISO). Al cambiar de modo, la curva se adapta.
- **Bajos hasta 20 Hz.** En 8/10/15 bandas la banda más baja es low-shelf (etiqueta `↓`) y sube todo lo que está por debajo; en 31 bandas hay una banda exacta en 20 Hz, el modo más preciso para subwoofer.
- **Lo que ves es lo que suena.** La curva luminosa es la respuesta combinada de todos los filtros (las bandas vecinas se suman), dibujada sobre un analizador de espectro en vivo.
- **Un panel de consola de estudio:** faders que se iluminan (violeta al subir, azul al bajar), displays de segmentos y un espectro que late con los bajos. Cambia su tamaño desde cualquier borde o esquina, o pliégalo para ver solo el espectro. Respeta la opción de *reducir movimiento* de tu sistema.
- **Tres temas:** consola de estudio, Holo 3D y cassette deck de los 80. Elígelo con la tecla ⚙ del panel; cambia al instante y te sigue a tus otras computadoras (también en las *Opciones* de la extensión).
- **Presets:** Flat, Parlantes, Subwoofer, Bass Boost, Voz, Loudness, Agudos, y los tuyos, sincronizados entre tus computadoras con Chrome Sync. Puedes exportarlos a un archivo `.json` e importarlos en otro lado.
- **Preamp con Auto** (lo baja lo justo para que la curva no pase de 0 dB) y **limitador** contra la distorsión.
- **Ganancia** (0 a +12 dB) para cuando a la computadora le falta volumen. Va antes del limitador y se guarda por computadora.
- **Tono** en semitonos (−12 a +12) sin cambiar la velocidad: phase vocoder con phase locking en un `AudioWorklet`. Ideal para practicar un instrumento en otra tonalidad.
- **Bypass A/B** para comparar con y sin EQ, con crossfade sin clicks.
- Funciona en **youtube.com** y **music.youtube.com**, en pantalla completa y al navegar entre videos.
- Interfaz en **español, inglés, francés y portugués de Brasil** (se aceptan más idiomas: [es una excelente primera contribución](CONTRIBUTING.md#translations)).

<p align="center">
  <img src="docs/images/theme-holo.png" alt="El tema Holo 3D: una consola de grafito con teclas en relieve, faders de bloque y un espectro de prismas de cristal en perspectiva" width="420">
  <img src="docs/images/theme-deck.png" alt="El tema cassette deck: negro mate con una franja de aluminio, un display fluorescente verde azulado y un espectro de LEDs verdes" width="420">
</p>

### Privacidad

La extensión solo pide el permiso `storage` y solo corre en YouTube. **No hace peticiones de red**, no tiene analíticas y nunca lee lo que ves. Detalles en [PRIVACY.md](PRIVACY.md).

## Instalar

**Chrome Web Store:** próximamente.

**Desde un release (recomendado por ahora):**

1. Descarga `youtube-eq-<versión>.zip` del [último release](https://github.com/josuebass09/youtube-eq/releases/latest) y descomprímelo.
2. Abre `chrome://extensions` y activa el **Modo de desarrollador** (arriba a la derecha).
3. Haz click en **Cargar descomprimida** y elige la carpeta descomprimida.
4. Recarga las pestañas de YouTube que ya estaban abiertas.

**Desde el código:** clona el repo y carga la carpeta del repositorio de la misma forma. Funciona en Chrome 124+ y navegadores basados en Chromium (Edge, Brave, Opera, Vivaldi).

## Uso

| Acción | Cómo |
|---|---|
| Abrir/cerrar panel | Click en el ícono, o <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> |
| EQ ON/OFF (A/B) | Botón ON/OFF, o <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> |
| Poner una banda en 0 dB | Doble click en el slider |
| Subir/bajar el tono | ▲/▼ en la columna "Tono" (medio tono por click) |
| Volver al tono original | Doble click en el número del tono |
| Adherir el panel a la página, o hacerlo flotar | El icono de página en la barra superior, junto a ⚙ |
| Mover el panel (flotante) | Arrastrar desde la barra superior |

Los atajos se cambian en `chrome://extensions/shortcuts`.

**Sobre la curva:** las bandas vecinas se suman. Por ejemplo, todas en +6 dB dan un pico real de ~9–10 dB. La curva muestra lo que de verdad suena, y **Auto** baja el preamp lo justo para que no sature.

**Sobre el tono:** es por pestaña y no se guarda (al recargar vuelve al original). Se mantiene al pasar a otro video y aparece un aviso para recordarlo. Con el tono en 0 no se procesa nada; distinto de 0 agrega ~85 ms de retraso al audio (se nota poco en música, algo en videos hablados).

## Cómo funciona

Content scripts en JavaScript puro, sin framework ni bundler. El audio del `<video>` de YouTube pasa por un grafo de Web Audio:

```
video → [tono] ─┬─ preamp → N × BiquadFilter → wet ─┐
                └──────────── dry ──────────────────┴→ mezcla → ganancia → limitador → analizador → parlantes
```

En [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) está el mapa de módulos, el grafo de audio, el estado y el almacenamiento, y el DSP del cambio de tono.

## Desarrollo

Requisitos: Node.js 22+ y Chrome.

```bash
git clone https://github.com/josuebass09/youtube-eq.git
cd youtube-eq
npm install
npm run verify     # check + lint + tests + build
```

| Comando | Qué hace |
|---|---|
| `npm test` | Tests unitarios (`node --test`): filtros, presets, storage, DSP del tono, traducciones, reglas del manifest |
| `npm run test:e2e` | Carga la extensión en Chrome for Testing y usa el panel real (sin internet, contra una página falsa de YouTube) |
| `npm run lint` | ESLint |
| `npm run check` | Sintaxis de todos los JS y JSON válidos |
| `npm run build` | Crea `dist/youtube-eq-<versión>.zip` para la Chrome Web Store |
| `npm run icons` | Regenera `icons/*.png` |
| `npm run screenshots` | Regenera las capturas de la Chrome Web Store en `docs/images/store/` |
| `npm run promo` | Regenera las imágenes promocionales de la Chrome Web Store (440×280 y 1400×560) en `docs/images/store/` |

Si cambias el código: en `chrome://extensions` haz click en ⟳ en la extensión y recarga la pestaña de YouTube.

## Contribuir

Toda contribución suma: reportes de bugs, presets que suenan bien, traducciones, documentación, mejoras de DSP.

- Empieza por [CONTRIBUTING.md](CONTRIBUTING.md) (issues y PRs en español o inglés).
- Busca issues [`good first issue`](https://github.com/josuebass09/youtube-eq/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) y [`help wanted`](https://github.com/josuebass09/youtube-eq/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).
- Preguntas y presets compartidos van en [Discussions](https://github.com/josuebass09/youtube-eq/discussions).
- Hacia dónde va el proyecto: [ROADMAP.md](ROADMAP.md).

Respeta el [Código de Conducta](CODE_OF_CONDUCT.md). Problemas de seguridad: ver [SECURITY.md](SECURITY.md).

## Licencia

[MIT](LICENSE) © josuebass09 y colaboradores.

Tipografías incluidas, bajo la SIL Open Font License 1.1: [D-DIN](https://www.datto.com/fonts/d-din) de Datto y [DSEG](https://www.keshikan.net/fonts.html) de keshikan. Sus licencias están en [fonts/](fonts/).

---

<sub>YouTube es una marca de Google LLC. Este proyecto no está afiliado, respaldado ni patrocinado por Google ni YouTube.</sub>
