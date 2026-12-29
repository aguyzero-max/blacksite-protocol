// ============================================================================
// BLACKSITE PROTOCOL — entry point
// ============================================================================
// Boot order: settings → renderer/engine → optional GLB models → world →
// effects → audio → player → game → HUD & menus → match loop.
// ============================================================================
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import './style.css';

import { Engine } from './game/engine.js';
import { loadModels, loadOptionalHDRI } from './game/assets.js';
import { World } from './game/world.js';
import { Effects } from './game/effects.js';
import { AudioEngine } from './game/audio.js';
import { Player } from './game/player.js';
import { Game } from './game/game.js';
import { Hud } from './ui/hud.js';
import { Menus, loadSettings, saveSettings, PAUSE_CONTROLS_WATCH } from './ui/menus.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game-canvas');
const boot = $('boot');
const bootStatus = $('boot-status');
const bootBar = $('boot-bar');

function setBoot(text, frac) {
  if (bootStatus) bootStatus.textContent = text;
  if (bootBar) bootBar.style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
}
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function start() {
  const settings = loadSettings();

  // ------------------------------------------------------------------ engine
  setBoot('STARTING RENDERER', 0.05);
  const engine = new Engine(canvas);
  engine.applyQuality(settings.quality || 'high');

  // ------------------------------------------------------------ optional GLBs
  setBoot('LOADING ASSETS', 0.12);
  const glbs = await loadModels((frac) => setBoot(`LOADING ASSETS · ${Math.round(frac * 100)}%`, 0.12 + frac * 0.33));

  // Optional HDRI: skipped quietly when public/assets/hdri/env.hdr is absent.
  const hdriUrl = `${import.meta.env.BASE_URL || '/'}assets/hdri/env.hdr`;
  fetch(hdriUrl, { method: 'HEAD' })
    .then((r) => {
      if (!r.ok) return null;
      // Dev servers answer unknown paths with index.html (200); only load a real .hdr.
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const len = parseInt(r.headers.get('content-length') || '0', 10);
      if (ct.includes('text/html') || ct.includes('javascript') || (len > 0 && len < 1024)) return null;
      return loadOptionalHDRI(engine.renderer);
    })
    .then((tex) => { if (tex) engine.setOptionalHDRI(tex); })
    .catch(() => { /* optional */ });

  // ------------------------------------------------------------------- world
  setBoot('BUILDING MERIDIAN ANNEX', 0.5);
  await nextFrame();
  const world = new World(engine.scene, glbs, { aniso: engine.maxAniso });
  engine.attachWorld(world);
  await nextFrame();

  // ---------------------------------------------------- effects / audio / player
  setBoot('CALIBRATING SYSTEMS', 0.82);
  const effects = new Effects(engine.scene, world);
  const audio = new AudioEngine(engine.camera, engine.scene);
  audio.setVolumes(settings.masterVolume ?? 0.8, settings.sfxVolume ?? 0.9);
  const player = new Player({ camera: engine.camera, engine, world, audio, effects, glbs, canvas, actions: {} });
  const game = new Game({ engine, world, effects, audio, player, glbs, canvas, settings });

  // ------------------------------------------------------------------ UI
  setBoot('LOADING INTERFACE', 0.94);
  const hud = new Hud(game);
  hud.setDebugVisible(!!settings.debug);

  // ------------------------------------------------------------------ state
  let active = false;       // a match is running (between deploy and match end / abandon)
  let pauseMode = 'ready';  // 'ready' | 'paused'
  let locked = false;

  const pauseHintRetry = 'MOUSE CAPTURE WAS BLOCKED. CLICK RESUME AGAIN. IF IT STILL FAILS, ALLOW POINTER LOCK FOR THIS PAGE AND RETRY.';

  function isLocked() { return document.pointerLockElement === canvas; }

  function requestLock() {
    try {
      const res = canvas.requestPointerLock();
      if (res && typeof res.catch === 'function') res.catch(() => onLockError());
    } catch { onLockError(); }
  }

  function showPauseCard(title, sub, btn, mode) {
    pauseMode = mode;
    menus.showPause(title, sub, btn, mode);
  }

  function onLockError() {
    if (!active || game.watchMode || game.phase === 'matchOver' || game.phase === 'menu') return;
    game.setPaused(true);
    if (pauseMode === 'ready') showPauseCard('READY TO DEPLOY', pauseHintRetry, 'DEPLOY', 'ready');
    else showPauseCard('PAUSED', pauseHintRetry, 'RESUME', 'paused');
  }

  document.addEventListener('pointerlockchange', () => {
    const nowLocked = isLocked();
    const was = locked;
    locked = nowLocked;
    if (nowLocked) {
      if (!active || game.watchMode) return;
      if (menus.isModalOpen()) menus.closeModal();
      menus.hidePause();
      game.setPaused(false);
      menus.setPauseHint('');
      audio.unlock();
    } else if (was) {
      // Released by the player (Esc) during a live round → pause.
      if (active && !game.watchMode && game.phase !== 'matchOver' && game.phase !== 'menu' && !game.paused) {
        game.setPaused(true);
        showPauseCard('PAUSED', 'Mouse released. Resume to capture the cursor and continue the round.', 'RESUME', 'paused');
      }
    }
  });
  document.addEventListener('pointerlockerror', onLockError);

  // ------------------------------------------------------------------ deploy
  function abandonToMenu() {
    active = false;
    if (isLocked()) document.exitPointerLock?.();
    game.endMatchToMenu();
    hud.hide();
    menus.hidePause();
    menus.hideMatchEnd();
    menus.showScreen('menu');
  }

  // WATCH DEMO pause card (no pointer lock is used in watch mode).
  function pauseWatch() {
    if (!active || !game.watchMode || game.phase === 'matchOver') return;
    game.setPaused(true);
    menus.showPause('PAUSED', 'The demo is paused. Resume to keep watching, or end the demo to return to the main menu.', 'RESUME', 'paused', {
      abandonLabel: 'END DEMO', controls: PAUSE_CONTROLS_WATCH,
    });
  }

  function resumeWatch() {
    if (!game.watchMode) return;
    menus.hidePause();
    game.setPaused(false);
  }

  function deploy(cfg) {
    audio.unlock();
    menus.closeModal();
    menus.hideMatchEnd();
    menus.hidePause();
    hud.hide();
    if (cfg.watch) {
      // Bots-only demo: the match starts at once and the mouse stays free.
      if (isLocked()) document.exitPointerLock?.();
      game.startMatch({ watch: true, settings: cfg.settings });
      hud.show();
      menus.showScreen('none');
      active = true;
      return;
    }
    game.startMatch(cfg);
    hud.show();
    menus.showScreen('none');
    active = true;
    game.setPaused(true);
    showPauseCard('READY TO DEPLOY', cfg.side === 'attack'
      ? 'You are attacking. Stage outside, breach the annex and plant the defuser on the marked site. Click DEPLOY to capture your mouse. ESC releases it and pauses the match.'
      : 'You are defending. Fortify walls with F during preparation, barricade doors and hold both sites. Click DEPLOY to capture your mouse. ESC releases it and pauses the match.',
      'DEPLOY', 'ready');
    requestLock();
  }

  function handleMatchEnd(e) {
    active = false;
    if (isLocked()) document.exitPointerLock?.();
    hud.hide();
    menus.hidePause();
    menus.showMatchEnd({ ...e, side: game.playerTeam, rounds: game.roundNumber }, game.getScoreboard());
  }

  document.addEventListener('mousedown', () => audio.unlock(), { passive: true });

  // ------------------------------------------------------------------ menus
  const menus = new Menus({
    onDeploy: (cfg) => deploy(cfg),
    onWatch: (cfg) => deploy({ watch: true, settings: cfg.settings }),
    onResume: () => {
      if (!active) return;
      if (menus.isModalOpen()) menus.closeModal();
      if (game.watchMode) { resumeWatch(); return; }
      requestLock();
    },
    onAbandon: () => abandonToMenu(),
    onSettingsChanged: (s) => applySettings(s),
  });
  hud.onWatchExit = () => abandonToMenu();

  // Watch mode: click the view for next camera, right-click for previous.
  canvas.addEventListener('mousedown', (ev) => {
    if (!active || !game.watchMode || game.paused || menus.isModalOpen() || menus.isPauseOpen() || menus.isMatchEndOpen()) return;
    if (ev.button === 0) game.watchNext(1);
    else if (ev.button === 2) game.watchNext(-1);
  });

  // Pause overlay background click = resume / capture mouse (menus DOM now exists).
  $('pause-overlay').addEventListener('click', (ev) => {
    if (ev.target !== ev.currentTarget || menus.isModalOpen() || game.watchMode) return;
    requestLock();
  });

  let lastQuality = settings.quality;
  function applySettings(s) {
    saveSettings(s);
    game.applySettings(s);
    audio.setVolumes(s.masterVolume ?? 0.8, s.sfxVolume ?? 0.9);
    hud.setDebugVisible(!!s.debug);
    if (s.quality && s.quality !== lastQuality) { lastQuality = s.quality; engine.applyQuality(s.quality); }
    if (player.inputEnabled) player.clearInputs?.();
  }

  // ------------------------------------------------------------- global keys
  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'Tab') {
      if (active && hud.visible && !menus.isModalOpen()) { ev.preventDefault(); hud.setScoreboard(true); }
      return;
    }
    if (ev.code === 'Escape') {
      if (menus.isModalOpen()) { ev.preventDefault(); menus.closeModal(); return; }
      if (active && game.watchMode) {
        ev.preventDefault();
        if (menus.isPauseOpen()) resumeWatch(); else pauseWatch();
      }
      return;
    }
    if (active && game.watchMode) {
      // Watch mode shortcuts: no pointer lock, mouse stays free for the HUD bar.
      if (menus.isModalOpen() || menus.isPauseOpen() || menus.isMatchEndOpen() || ev.repeat) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (ev.code === 'Space' || ev.code === 'ArrowRight' || ev.code === 'KeyD') { ev.preventDefault(); game.watchNext(1); }
      else if (ev.code === 'ArrowLeft' || ev.code === 'KeyA') { ev.preventDefault(); game.watchNext(-1); }
      else if (ev.code === 'KeyB') { ev.preventDefault(); game.watchBot(1); }
      else if (ev.code === 'KeyC') { ev.preventDefault(); game.watchCam(1); }
      return;
    }
    if (!settings.debug || !active || menus.isModalOpen()) return;
    if (ev.code === 'F2') { ev.preventDefault(); game.toggleDebugGod(); }
    else if (ev.code === 'F3') { ev.preventDefault(); game.toggleFreeCam(); }
    else if (ev.code === 'F4') { ev.preventDefault(); game.debugSpawnBot(); }
  });
  window.addEventListener('keyup', (ev) => {
    if (ev.code === 'Tab') { ev.preventDefault?.(); hud.setScoreboard(false); }
  });
  window.addEventListener('blur', () => hud.setScoreboard(false));

  // ------------------------------------------------------------------- loop
  let last = performance.now();
  let bootHidden = false;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.05) dt = 0.05;

    game.update(dt);
    const state = game.getHudState();
    if (hud.visible && state) hud.update(state, dt);
    const events = game.drainEvents();
    if (events.length) {
      if (hud.visible) hud.onEvents(events);
      for (const e of events) if (e.type === 'matchEnd') handleMatchEnd(e);
    }

    // Age effects (tracers, sparks, smoke, debris, flashes, rings) and animate map indicators.
    if (!game.paused) effects.update(dt, engine.camera);
    world.update(dt, performance.now() / 1000);
    engine.updateLightPool(currentFocus());
    engine.render(dt);

    if (!bootHidden) {
      bootHidden = true;
      setBoot('READY', 1);
      if (boot) { boot.classList.add('gone'); setTimeout(() => boot.remove(), 450); }
    }
  }

  function currentFocus() {
    if (game.phase === 'menu' || game.phase === 'matchOver') return camera_focus();
    if (game.watchMode) return camera_focus();
    const p = game.player.body.pos;
    return { x: p.x, y: p.y + 1.6, z: p.z };
  }
  function camera_focus() { const c = engine.camera.position; return { x: c.x, y: c.y, z: c.z }; }

  // ------------------------------------------------------------------ debug
  window.__blacksite = { game, hud, menus, engine, world, player, audio, effects };
  window.__game = game;

  requestAnimationFrame(frame);
}

start().catch((err) => {
  console.error('[blacksite] boot failed', err);
  setBoot('BOOT FAILED — ' + (err && err.message ? err.message : String(err)), 0);
  if (boot) boot.classList.add('error');
});
