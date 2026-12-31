import './styles/main.css';
import { GAME_TITLE } from './core/constants';
import { GameController } from './game/GameController';

function showFatalError(message: string): void {
  const boot = document.getElementById('boot-screen');
  if (boot) boot.classList.add('is-hidden');
  const banner = document.createElement('div');
  banner.className = 'fatal-banner';
  banner.setAttribute('role', 'alert');
  banner.innerHTML = `<div><strong>${GAME_TITLE}</strong><p>${message}</p></div>`;
  document.body.appendChild(banner);
}

function hasWebGL2(): boolean {
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext('webgl2'));
  } catch {
    return false;
  }
}

let controller: GameController | null = null;

function mount(): void {
  const appEl = document.getElementById('app');
  const uiEl = document.getElementById('ui-root');
  if (!appEl || !uiEl) {
    showFatalError('Missing #app or #ui-root mount elements.');
    return;
  }
  if (!hasWebGL2()) {
    showFatalError('WebGL2 is required but unavailable in this browser.');
    return;
  }
  try {
    controller = new GameController(appEl, uiEl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected engine initialization error.';
    showFatalError(`Failed to initialize WebGL2 engine: ${msg}`);
  }
}

mount();

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    controller?.dispose();
    controller = null;
  });
}
