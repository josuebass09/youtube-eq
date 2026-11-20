# YouTube EQ

Extensión de Chrome (Manifest V3, sin build) que agrega un ecualizador a YouTube y YouTube Music.

- Modos de 8, 10, 15 y 31 bandas (ISO). Al cambiar de modo, la curva se adapta.
- Bajos hasta 20 Hz:
  - En 8/10/15 bandas, la banda más baja es low-shelf (etiqueta `↓`) y sube todo lo que está por debajo.
  - En 31 bandas hay una banda exacta en 20 Hz. Es el modo más preciso para subwoofer.
- Presets incluidos (Flat, Parlantes, Subwoofer, Bass Boost, Voz, Loudness, Agudos) y presets propios.
- Visualizador de espectro con la curva de respuesta real del EQ.
- Preamp con botón **Auto** y limitador para evitar distorsión.
- **Ganancia** (slider "Gan", de 0 a +12 dB) para cuando a la computadora le falta volumen:
  - Va antes del limitador, así los picos no saturan.
  - Se guarda por computadora: no se sincroniza con Chrome Sync.
  - "Flat" y "Auto" no la modifican.
- Bypass A/B para comparar el sonido con y sin EQ.
- **Tono** (botones ▲▼, de −12 a +12 semitonos): transpone la música de a medio tono sin cambiar la velocidad.
  - Funciona con el EQ en ON u OFF (el A/B sigue comparando solo el EQ).
  - Es por pestaña y no se guarda: al recargar vuelve al tono original. Se mantiene al pasar a otro video y aparece un aviso para recordarlo.
  - Con el tono en 0 no se procesa nada. Distinto de 0 agrega ~85 ms de retraso al audio (se nota poco en música, algo en videos hablados).

## Instalar

1. Abre `chrome://extensions` y activa el **Modo de desarrollador**.
2. Haz click en **Cargar descomprimida** y elige esta carpeta.
3. Recarga las pestañas de YouTube que ya estaban abiertas.

Si cambias el código: vuelve a `chrome://extensions`, haz click en ⟳ en la extensión y recarga la pestaña.

## Uso

| Acción | Cómo |
|---|---|
| Abrir/cerrar panel | Click en el ícono, o `Alt+Shift+E` |
| EQ ON/OFF (A/B) | Botón ON/OFF, o `Alt+Shift+B` |
| Poner una banda en 0 dB | Doble click en el slider |
| Subir/bajar el tono | ▲/▼ en la columna "Tono" (medio tono por click) |
| Volver al tono original | Doble click en el número del tono |
| Mover el panel | Arrastrar desde la barra superior |

Los atajos se cambian en `chrome://extensions/shortcuts`.

**Sobre la curva:** las bandas vecinas se suman. Por ejemplo, todas en +6 dB dan un pico real de ~9–10 dB. La curva naranja muestra lo que de verdad suena, y **Auto** baja el preamp lo justo para que no sature.

## Desarrollo

```
npm test        # tests de la lógica (node --test, sin dependencias)
npm run check   # sintaxis JS + manifest válido
npm run icons   # regenera icons/*.png
```

| Archivo | Rol |
|---|---|
| `src/bands.js` | Modos, Q, remap de curva, respuesta de los filtros (lógica pura) |
| `src/presets.js` | Presets como puntos de control |
| `src/storage.js` | `chrome.storage` con debounce y sync entre pestañas |
| `src/audio-engine.js` | Grafo Web Audio |
| `src/pitch-worklet.js` | Cambio de tono: phase vocoder + re-muestreo en un AudioWorklet |
| `src/visualizer.js` | Canvas de espectro y curva |
| `src/panel.js` | UI en Shadow DOM (sin `innerHTML` por Trusted Types) |
| `src/content.js` | Arranque, detección del video, navegación SPA, pantalla completa |
| `background.js` | Atajos y click en el ícono |
