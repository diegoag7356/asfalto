// Arranque de Asfalto.
import '@fontsource/bebas-neue/index.css';
import '@fontsource-variable/inter/index.css';
import './styles.css';
import { App } from './app.js';

function boot() {
  const app = new App();
  window.__asfalto = app;
  try {
    app.init();
  } catch (e) {
    console.error(e);
    const fatal = document.getElementById('fatal');
    if (fatal) {
      fatal.classList.remove('hidden');
      fatal.textContent = 'No se pudo iniciar el juego (WebGL no disponible). Prueba con otro navegador o activa la aceleración gráfica.';
    }
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
