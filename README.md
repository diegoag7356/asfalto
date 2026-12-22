# Asfalto

Carreras arcade online en el navegador. Cada sala genera su propio circuito a partir de una semilla; todos corren a la vez, cada uno en su pantalla, con 8 coches (humanos + bots), 3 vueltas y un tope de 5 minutos.

**Juego publicado:** https://asfalto.vercel.app

## Qué incluye

- **Circuito por semilla** (`src/track/generator.js`): polígono estrellado de 7–10 vértices → rectas y curvas de radio variable unidas con arcos tangentes → validación (radio mínimo, sin cruces, separación entre zonas, rectas acotadas, cierre limpio, ancho para adelantar, tiempo de vuelta estimado) con reintentos deterministas. Misma semilla = mismo circuito.
- **Física del coche** (`src/physics/car.js`): modelo de bicicleta con transferencia de carga, círculo de fricción, saturación suave (`tanh`), tracción trasera, freno de mano y derrape. Paso fijo de 1/120 s. Nada de giros instantáneos.
- **Carrera** (`src/game/race.js`): cuenta atrás con semáforo, muros, choques, vueltas, mejor vuelta, clasificación en vivo, recuperación si te quedas atascado o en sentido contrario, coche de enfriamiento tras la meta, tope de 5:00. Bots con la misma física (`src/game/ai.js`).
- **Online** (`src/net/`): Supabase Realtime (Broadcast + Presence) en canales públicos `asfalto:room:<CÓDIGO>`. No hay tablas ni backend propio. El anfitrión es el jugador más antiguo; simula los bots y envía la clasificación final. Los humanos envían su estado a ~8,3 Hz y los invitados interpolan las poses remotas. Si se va el anfitrión, el siguiente más antiguo toma el relevo.
- **Paisajes con miniaturas reales**: Costa nocturna, Neón bajo la lluvia, Atardecer en el desierto y Monte al anochecer, más opción aleatoria. Las miniaturas se renderizan con el propio juego al abrir la pantalla de crear sala. Cada paisaje tiene cielo, niebla, decoración, iluminación, agarre y asfalto propios.
- **Gráficos** (`src/game/`): Three.js con PBR, sombras, bloom, reflejos en asfalto mojado, lluvia, neones, cielo procedural, coches procedurales con faros y estela. Calidad Baja / Media / Alta (se guarda en el navegador; en táctil arranca en Baja).
- **Controles**: teclado (W/↑ gas, S/↓ freno y marcha atrás, A/D o ←/→ volante, Espacio freno de mano, C mirar atrás, R recolocar, Esc/P pausa, M sonido) y táctiles en móvil (volante, pedales, freno de mano, mirar atrás). Sonido sintetizado con WebAudio, silenciable.

## Cómo se juega

1. Escribe tu nombre y elige color.
2. **Juego rápido**: carrera contra 7 bots en un circuito y paisaje nuevos.
3. **Crear sala**: elige paisaje (o deja «Aleatorio»), crea la sala y pasa el código o el enlace (`?sala=XXXXX`) a tus amigos.
4. Cuando estén todos, el anfitrión pulsa **Empezar carrera**. Cuenta atrás de 3,6 s y 3 vueltas.
5. Al final: podio, tabla con tiempos totales y mejores vueltas. El anfitrión puede lanzar **Revancha** con un circuito nuevo.

## Desarrollo

```bash
npm install
npm run dev      # servidor de desarrollo en http://localhost:3000
npm test         # 32 pruebas: generador, física, formato de sala
npm run build    # build de producción en dist/
npm run preview  # sirve dist/ en http://localhost:4173
```

### Variables de entorno

Copia `.env.example` a `.env.local` y rellena:

| Variable | Uso |
| --- | --- |
| `VITE_SUPABASE_URL` | URL del proyecto Supabase (Realtime) |
| `VITE_SUPABASE_KEY` | Clave pública *publishable* de Supabase |

Sin esas variables el juego funciona en modo local (solo juego rápido); el online queda desactivado. La clave pública no da acceso a datos: solo se usan canales públicos de Realtime.

## Pruebas

- `tests/track.test.js`: determinismo, 80 semillas válidas seguidas, paisajes, proyección punto–pista.
- `tests/physics.test.js`: aceleración, frenada, estabilidad, derrape, lluvia, robustez (fuzz), carreras completas de 8 coches, tope de 5 minutos, cuenta atrás, muros y estados remotos.
- `tests/room.test.js`: códigos y semillas, normalización, paisaje aleatorio, parrilla, clasificación, formato de tiempos, presencia y relevo de anfitrión.

## Estructura

```
index.html            UI (portada, crear sala, vestíbulo, carrera, podio)
src/main.js           arranque
src/app.js            máquina de estados de la aplicación
src/styles.css        estilos
src/core/format.js    paisajes, códigos, parrilla, clasificación, tiempos
src/track/            RNG y generador de circuitos
src/physics/car.js    física del coche
src/game/             carrera, IA, render, mundo 3D, texturas, coche, audio, entrada, temas
src/net/              cliente Supabase y sala (Presence + Broadcast)
src/ui/helpers.js     utilidades DOM y mapas
tests/                pruebas Vitest
shots/                capturas del juego
```

## Capturas

| Portada | Paisajes |
| --- | --- |
| ![Portada](shots/01-menu.png) | ![Paisajes](shots/02-paisajes.png) |

| Vestíbulo | Carrera |
| --- | --- |
| ![Vestíbulo](shots/05-sala.png) | ![Carrera](shots/03-carrera.png) |

| Salida (cuenta atrás) | Podio |
| --- | --- |
| ![Salida](shots/03a-salida.png) | ![Podio](shots/04-podio.png) |

| Resultados online (anfitrión) |
| --- |
| ![Resultados online](shots/07-online-resultados.png) |

## Límites conocidos

- El anfitrión simula los bots y decide la clasificación final: si minimiza o cierra la pestaña, la carrera se congela para el resto. En una carrera online no se puede pausar.
- En el vestíbulo online no se pueden cambiar bots ni paisaje desde el móvil de un invitado: solo el anfitrión controla la configuración de la sala.
- No hay cuentas ni historial: el nombre, el color, el volumen y la calidad se guardan en el navegador.
