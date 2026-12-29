// ============================================================================
// BLACKSITE PROTOCOL — In-match HUD
// ============================================================================
// Builds and updates the overlay: score/timer, alive counts, kill feed, minimap
// + compass (canvas), health, weapon/ammo, gadget strip, interaction prompts,
// dynamic crosshair + hit markers, banners, scoreboard, death/spectate panel,
// drone feed chrome, toasts and the debug strip.
// ============================================================================
import { SITES, RAMPS, LEVEL_Y } from '../data/mapData.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const MAP_SCALE = 5.5; // px per metre (198x154 logical canvas = 36x28 m)
const mx = (x) => (x + 18) * MAP_SCALE;
const mz = (z) => (z + 14) * MAP_SCALE;
const REASON_TEXT = { elimination: 'ELIMINATION', time: 'TIME EXPIRED', defuse: 'DEFUSER DEFUSED', detonation: 'DEFUSER DETONATED' };

export class Hud {
  constructor(game) {
    this.game = game;
    this.visible = false; this.scoreVisible = false; this.debugVisible = false;
    this.state = null; this.deathBy = ''; this._bannerTimer = null; this._hmTimer = null;
    this._hurtPulse = 0; this._feedSig = ''; this._sbSig = ''; this._sbAt = 0; this._chipsSig = ''; this._winsSig = ''; this._dotsSig = '';
    this.els = {};

    const root = document.createElement('div');
    root.id = 'hud'; root.className = 'hidden';
    root.innerHTML = `
      <div id="fx-blind" class="fx-layer"></div>
      <div id="fx-damage" class="fx-layer"></div>
      <div class="hud-top">
        <div class="hud-topleft">
          <div class="minimap-wrap">
            <canvas id="compass-canvas"></canvas>
            <canvas id="minimap-canvas"></canvas>
            <div class="mm-floor" id="mm-floor">LVL 0 · GROUND</div>
          </div>
          <div id="debug-strip" class="hidden">
            <button type="button" data-dbg="god">F2 GOD</button>
            <button type="button" data-dbg="cam">F3 FREE CAM</button>
            <button type="button" data-dbg="bot">F4 +BOT</button>
          </div>
        </div>
        <div class="hud-topcenter">
          <div class="scoreline">
            <div class="score-team atk"><span class="team-tag">ATK</span><b id="score-atk">0</b><span class="pips" id="pips-atk"></span></div>
            <div class="timer-block"><div id="phase-label">PREPARATION</div><div id="hud-timer">0:28</div><div id="round-label">ROUND 1 · FIRST TO 4</div></div>
            <div class="score-team def"><span class="pips" id="pips-def"></span><b id="score-def">0</b><span class="team-tag">DEF</span></div>
          </div>
          <div id="defuser-banner" class="defuser-banner hidden"><span class="pulse-dot"></span><span id="defuser-banner-text"></span></div>
        </div>
        <div class="hud-topright">
          <div class="alive-line"><span class="atk" id="alive-atk">5</span><span class="alive-lbl">ALIVE</span><span class="def" id="alive-def">5</span></div>
          <div id="kill-feed"></div>
        </div>
      </div>

      <div id="banner" class="banner"><div class="banner-kicker" id="banner-kicker"></div><div class="banner-title" id="banner-title"></div><div class="banner-sub" id="banner-sub"></div></div>

      <div id="crosshair">
        <i class="ch ch-t"></i><i class="ch ch-b"></i><i class="ch ch-l"></i><i class="ch ch-r"></i><i class="ch-dot"></i>
        <div id="hitmarker"><i></i><i></i><i></i><i></i></div>
      </div>

      <div class="hud-bottomleft">
        <div class="vital" id="vital">
          <div class="op-line"><span id="hud-opname">ATLAS</span><span class="op-role" id="hud-oprole">BREACH</span><span class="op-team" id="hud-teamtag">ATK</span></div>
          <div class="hp-line"><span class="hp-num" id="hud-health">110</span><div class="hp-bar"><i id="hud-health-bar"></i></div><span class="hp-max" id="hud-health-max">/110</span></div>
          <div class="status-chips" id="status-chips"></div>
        </div>
      </div>

      <div class="hud-bottomcenter">
        <div id="hint" class="hint"></div>
        <div id="interact" class="interact hidden"><span class="key" id="interact-key">F</span><span id="interact-label"></span><div class="interact-bar"><i id="interact-bar"></i></div></div>
      </div>

      <div class="hud-bottomright">
        <div class="gadget">
          <div class="gadget-head"><span class="gadget-name" id="gadget-name">HARDLINE CHARGE</span><span class="gadget-count" id="gadget-count">×2</span></div>
          <div class="gadget-desc" id="gadget-desc"></div>
          <div class="key-row"><span><b>G</b>/<b>MMB</b> USE</span><span><b>3</b> CYCLE</span><span class="gadget-dots" id="gadget-dots"></span></div>
        </div>
        <div class="weapon">
          <div class="weapon-top"><span id="weapon-name">VK-77 CARBINE</span><span id="weapon-mode" class="mode">AUTO</span></div>
          <div class="ammo-line"><span id="ammo" class="ammo">30</span><span class="reserve"><span id="reserve">/ 120</span></span></div>
          <div class="reload-bar hidden" id="reload-bar"><i id="reload-fill"></i></div>
          <div class="slots"><span class="slot active" id="slot-1"><b>1</b> <span id="slot1-name">PRIMARY</span></span><span class="slot" id="slot-2"><b>2</b> <span id="slot2-name">SECONDARY</span></span></div>
        </div>
      </div>

      <div id="drone-ui" class="drone-ui hidden"><div class="drone-top"><span class="drone-badge" id="drone-name">RECON DRONE</span><span id="drone-darts"></span></div><div class="drone-help" id="drone-help">WASD FLY · SHIFT BOOST · MOUSE AIM · V EXIT</div></div>

      <div id="death-panel" class="death-panel hidden">
        <div class="death-kicker">SIGNAL LOST</div><div class="death-title">YOU ARE DOWN</div>
        <div id="death-by">KILLED IN ACTION</div><div id="spectate-name"></div>
        <div class="death-hint">LMB / SPACE — NEXT CAMERA</div>
      </div>

      <div id="watch-ui" class="watch-ui hidden">
        <div class="watch-head">
          <span class="watch-badge">WATCH MODE</span>
          <span id="watch-kind">MAP CAMERA</span>
          <b id="watch-title">ANNEX ORBIT</b>
          <span id="watch-count">1 / 6</span>
        </div>
        <div id="watch-sub"></div>
        <div class="watch-btns">
          <button type="button" data-watch="prev">◀ PREV</button>
          <button type="button" data-watch="pov">BOT POV</button>
          <button type="button" data-watch="cam">MAP CAM</button>
          <button type="button" data-watch="next">NEXT ▶</button>
          <button type="button" data-watch="exit" class="danger">END DEMO</button>
        </div>
        <div class="watch-help">SPACE OR CLICK — NEXT CAMERA · B — BOT POV · C — MAP CAMERA · ← → — PREV / NEXT · TAB — SCOREBOARD · ESC — PAUSE</div>
      </div>

      <div id="scoreboard" class="scoreboard hidden"><div class="sb-title">TACTICAL OVERVIEW</div><div class="sb-cols" id="sb-cols"></div></div>
      <div id="toasts" class="toasts"></div>
    `;
    (document.getElementById('ui-root') || document.body).appendChild(root);
    this.root = root;
    for (const el of root.querySelectorAll('[id]')) this.els[el.id] = el;

    // Minimap + compass canvases (logical 198x154 & 198x22 at 2x density).
    this.mm = root.querySelector('#minimap-canvas'); this.mm.width = 396; this.mm.height = 308; this.mmCtx = this.mm.getContext('2d');
    this.cp = root.querySelector('#compass-canvas'); this.cp.width = 396; this.cp.height = 44; this.cpCtx = this.cp.getContext('2d');

    root.querySelector('#debug-strip').addEventListener('click', (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      const act = b.dataset.dbg;
      if (act === 'god') game.toggleDebugGod();
      else if (act === 'cam') game.toggleFreeCam();
      else if (act === 'bot') game.debugSpawnBot();
    });

    // Watch mode camera bar (buttons blur after a click so SPACE stays a shortcut).
    root.querySelector('#watch-ui').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-watch]'); if (!b) return;
      const act = b.dataset.watch;
      b.blur();
      if (act === 'exit') this.onWatchExit?.();
      else if (act === 'prev') game.watchNext(-1);
      else if (act === 'next') game.watchNext(1);
      else if (act === 'pov') game.watchBot(1);
      else if (act === 'cam') game.watchCam(1);
    });
  }

  // ------------------------------------------------------------- visibility
  show() { this.visible = true; this.root.classList.remove('hidden'); }
  hide() {
    this.visible = false; this.root.classList.add('hidden');
    this.root.classList.remove('watch');
    this.els['watch-ui']?.classList.add('hidden');
    this.setScoreboard(false); this._hideBanner();
    if (this.els['death-panel']) this.els['death-panel'].classList.add('hidden');
    this.deathBy = ''; this._feedSig = ''; this._chipsSig = ''; this._winsSig = '';
    this.els['toasts'].innerHTML = '';
  }
  setDebugVisible(v) {
    this.debugVisible = !!v;
    this.els['debug-strip'].classList.toggle('hidden', !this.debugVisible);
  }
  setScoreboard(v) {
    this.scoreVisible = !!v;
    if (!this.visible) return;
    this.els['scoreboard'].classList.toggle('hidden', !this.scoreVisible);
    if (this.scoreVisible) { this._sbSig = ''; this._sbAt = 0; this._refreshScoreboard(true); }
  }

  // ------------------------------------------------------------------ events
  onEvents(events) {
    for (const e of events) {
      switch (e.type) {
        case 'toast': this._toast(e.text, e.kind); break;
        case 'hitmarker': this._hitmarker(e); break;
        case 'roundStart':
          this.deathBy = '';
          this._showBanner({
            kicker: `ROUND ${e.round} · ${fmtTime(e.timer)}`,
            title: e.watch || e.playerTeam === 'attack' ? 'PREPARATION PHASE' : 'FORTIFY THE SITES',
            sub: e.watch ? `BOTS ONLY · ATTACKERS STAGE OUTSIDE · TARGET SITE ${e.attackSite} — ${e.siteName}`
              : (e.playerTeam === 'attack' ? `STAGE OUTSIDE · TARGET SITE ${e.attackSite} — ${e.siteName}` : 'REINFORCE WALLS · BARRICADE DOORS · HOLD SITES A + B'),
            cls: 'info', duration: 3300,
          });
          break;
        case 'actionStart':
          this._showBanner({
            kicker: `ROUND ${this.state?.round ?? ''} · ACTION`,
            title: 'ACTION PHASE',
            sub: e.watch ? `ATTACKERS PUSH SITE ${e.attackSite} — PLANT THE DEFUSER OR ELIMINATE THE DEFENSE`
              : (e.playerTeam === 'attack' ? `BREACH SITE ${e.attackSite} — PLANT THE DEFUSER OR ELIMINATE THE DEFENSE` : 'DEFEND SITES A + B — RUN OUT THE CLOCK'),
            cls: 'info', duration: 2500,
          });
          break;
        case 'planted':
          this._showBanner({ kicker: 'DEFUSER PLANTED', title: `SITE ${e.site}`, sub: 'DETONATION IN 0:40 — DEFEND IT OR DEFUSE IT', cls: 'planted', duration: 2900 });
          break;
        case 'defused':
          this._showBanner({ kicker: 'DEFUSER DEFUSED', title: 'SITE SECURED', sub: `DEFUSED BY ${e.by}`, cls: 'win', duration: 2600 });
          break;
        case 'roundEnd': {
          const w = e.wins || { attack: 0, defend: 0 };
          this._showBanner({
            kicker: `ROUND ${e.round} · ${REASON_TEXT[e.reason] || String(e.reason).toUpperCase()}`,
            title: e.watch ? (e.winner === 'attack' ? 'ATTACKERS WIN' : 'DEFENDERS WIN') : (e.playerWon ? 'ROUND WON' : 'ROUND LOST'),
            sub: e.matchOver ? `MATCH POINT · ${w.attack} — ${w.defend}` : `ATTACKERS ${w.attack} — ${w.defend} DEFENDERS`,
            cls: e.watch ? (e.winner === 'attack' ? 'win' : 'info') : (e.playerWon ? 'win' : 'lose'), duration: 4700,
          });
          this.setScoreboard(false);
          this.els['death-panel'].classList.add('hidden');
          break;
        }
        case 'playerDied': this.deathBy = `${e.by || 'UNKNOWN'} · ${e.weapon || ''}`.trim(); break;
        case 'playerHurt': this._hurtPulse = 1; break;
        case 'stim': if (e.healed > 0) this._toast(`STIM +${Math.round(e.healed)} HP`, 'heal'); break;
        case 'defuserDropped': if (this.state) this._toast(this.state.watch ? 'DEFUSER DROPPED' : (this.state.playerTeam === 'attack' ? 'DEFUSER DROPPED — RECOVER IT' : 'DEFUSER DROPPED — FIND IT'), 'warn'); break;
        case 'pickup': if (this.state && (this.state.watch || e.team === this.state.playerTeam)) this._toast(`${e.by} HAS THE DEFUSER`, 'info'); break;
        default: break;
      }
    }
  }

  _toast(text, kind = 'info') {
    if (!text) return;
    const wrap = this.els['toasts'];
    const d = document.createElement('div'); d.className = `toast ${kind}`; d.textContent = text;
    wrap.appendChild(d);
    while (wrap.children.length > 5) wrap.removeChild(wrap.firstChild);
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 320); }, 3000);
  }

  _hitmarker(e) {
    const hm = this.els['hitmarker'];
    hm.className = 'show' + (e.headshot ? ' head' : '') + (e.kill ? ' kill' : '') + (e.shielded ? ' shielded' : '');
    clearTimeout(this._hmTimer);
    this._hmTimer = setTimeout(() => { hm.className = ''; }, e.kill ? 260 : 120);
  }

  _showBanner({ kicker, title, sub, cls = '', duration = 2600 }) {
    clearTimeout(this._bannerTimer);
    this.els['banner-kicker'].textContent = kicker || '';
    this.els['banner-title'].textContent = title || '';
    this.els['banner-sub'].textContent = sub || '';
    const b = this.els['banner']; b.className = `banner show ${cls}`;
    this._bannerTimer = setTimeout(() => { b.classList.remove('show'); }, duration);
  }
  _hideBanner() { clearTimeout(this._bannerTimer); this.els['banner'].classList.remove('show'); clearTimeout(this._hmTimer); this.els['hitmarker'].className = ''; }

  // ------------------------------------------------------------------ update
  update(state, dt = 0.016) {
    if (!state) return;
    this.state = state;
    const e = this.els;
    this._hurtPulse = Math.max(0, this._hurtPulse - dt * 2.6);

    // Screen FX overlays (the shader pass also reacts; these are HUD accents).
    e['fx-damage'].style.opacity = String(clamp((state.damageFlash ?? 0) * 0.45 + this._hurtPulse * 0.35, 0, 0.75));
    const fx = this.game.engine.screenFX || {};
    e['fx-blind'].style.opacity = String(clamp((fx.blind || 0) * 0.55, 0, 0.85));
    this.root.classList.toggle('drone', !!state.drone);
    this.root.classList.toggle('team-def', state.team === 'defend');
    this.root.classList.toggle('watch', !!state.watch);

    // Watch mode camera bar.
    e['watch-ui'].classList.toggle('hidden', !state.watch);
    if (state.watch) {
      const wi = state.watch;
      e['watch-kind'].textContent = wi.kindLabel;
      e['watch-title'].textContent = wi.title;
      e['watch-sub'].textContent = wi.sub || '';
      e['watch-count'].textContent = `${wi.index + 1} / ${wi.total}`;
    }

    // Top score / timer.
    const wins = state.wins || { attack: 0, defend: 0 };
    const wsig = `${wins.attack}-${wins.defend}-${state.winsNeeded}`;
    if (wsig !== this._winsSig) {
      this._winsSig = wsig;
      e['score-atk'].textContent = String(wins.attack); e['score-def'].textContent = String(wins.defend);
      const pips = (n) => Array.from({ length: state.winsNeeded }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
      e['pips-atk'].innerHTML = pips(wins.attack); e['pips-def'].innerHTML = pips(wins.defend);
    }
    const phaseLabel = { prep: 'PREPARATION', action: 'ACTION PHASE', planted: 'DEFUSER ARMED', roundOver: 'ROUND OVER', matchOver: 'MATCH OVER' }[state.phase] || state.phase.toUpperCase();
    e['phase-label'].textContent = phaseLabel;
    e['hud-timer'].textContent = state.phase === 'roundOver' ? '—' : fmtTime(state.timer);
    e['hud-timer'].classList.toggle('low', (state.phase === 'action' || state.phase === 'planted') && state.timer <= 10);
    e['round-label'].textContent = `ROUND ${state.round} · FIRST TO ${state.winsNeeded}`;
    e['alive-atk'].textContent = String(state.aliveCounts.attack); e['alive-def'].textContent = String(state.aliveCounts.defend);

    // Defuser strip.
    const du = state.defuser;
    const showDefBar = state.phase === 'planted' && du.state === 'planted';
    e['defuser-banner'].classList.toggle('hidden', !showDefBar);
    if (showDefBar) e['defuser-banner-text'].textContent = `DEFUSER PLANTED · SITE ${du.site} · ${fmtTime(state.timer)}`;
    const aerial = !!(state.watch && state.watch.kind === 'cam' && state.watch.cam?.kind === 'orbit');
    const mmFloor = aerial ? -1 : clamp(Math.round(state.minimap.self.y / 3.6), 0, 2);
    e['mm-floor'].textContent = aerial ? 'AERIAL VIEW' : `LVL ${mmFloor} · ${['GROUND', 'LEVEL 1', 'LEVEL 2'][mmFloor]}`;

    // Kill feed (rebuilt only when the set changes).
    const feed = state.killFeed || [];
    const sig = feed.map((k) => k.id).join(',') + `|${state.playerTeam}`;
    if (sig !== this._feedSig) {
      this._feedSig = sig;
      e['kill-feed'].innerHTML = feed.map((k) => {
        const kc = k.killerTeam === 'attack' ? 'kf-atk' : 'kf-def';
        const vc = k.victimTeam === 'attack' ? 'kf-atk' : 'kf-def';
        const me = (k.killerId === 'player' || k.victimId === 'player' || k.killer === 'YOU' || k.victim === 'YOU') ? ' me' : '';
        const killer = k.killer ? `<b class="${kc}">${k.killer}</b>` : '';
        return `<div class="kf-row k-${k.killerTeam || 'none'}${me}">${killer}<span class="kf-w">${k.weapon}${k.headshot ? ' ◉' : ''}</span><b class="${vc}">${k.victim}</b></div>`;
      }).join('');
    }

    // Crosshair.
    const browsing = state.watch || state.spectating || !state.alive || state.drone || state.freeCam || state.phase === 'roundOver' || state.phase === 'matchOver';
    const scoped = state.weapon && state.weapon.id === 'sr7' && state.adsT > 0.82;
    e['crosshair'].classList.toggle('off', !!browsing || scoped);
    if (!browsing && !scoped) {
      const gap = clamp(Math.tan((state.spreadDeg || 0.5) * Math.PI / 180) * (window.innerHeight / 2) / Math.tan((state.fov || 78) * Math.PI / 360), 2, 64);
      e['crosshair'].style.setProperty('--gap', gap.toFixed(1) + 'px');
    }

    // Vitals.
    const pct = clamp(state.health / Math.max(1, state.maxHealth), 0, 1);
    e['hud-opname'].textContent = state.opName; e['hud-oprole'].textContent = state.team === 'attack' ? 'ATTACK' : 'DEFEND';
    e['hud-teamtag'].textContent = state.team === 'attack' ? 'ATK' : 'DEF';
    e['hud-health'].textContent = String(Math.max(0, state.health));
    e['hud-health-bar'].style.width = (pct * 100).toFixed(1) + '%';
    e['hud-health-max'].textContent = '/' + state.maxHealth;
    e['vital'].classList.toggle('low', pct <= 0.35 && state.alive);
    const chips = [];
    if (state.team === 'defend') chips.push(`<span class="chip amber">FORTIFY ×${state.fortify}</span>`);
    if (state.fortify > 0 && state.team === 'defend') chips[0] = `<span class="chip amber">FORTIFY KITS ×${state.fortify}</span>`;
    if (du.carrierIsPlayer && du.state === 'carried') chips.push('<span class="chip amber">DEFUSER CARRIER</span>');
    if (du.state === 'planted' && state.team === 'defend' && du.defuseProgress > 0.01) chips.push(`<span class="chip cyan">DEFUSING ${Math.round(du.defuseProgress * 100)}%</span>`);
    if (state.weapon && state.weapon.shieldMax > 0) chips.push(`<span class="chip ${state.weapon.shieldHp <= 0 ? 'red' : 'cyan'}">SHIELD ${Math.ceil(state.weapon.shieldHp)}</span>`);
    if (state.team === 'defend' && du.state === 'planted') chips.push(`<span class="chip red">SITE ${du.site} · ${fmtTime(du.timer)}</span>`);
    if (state.god) chips.push('<span class="chip amber">GOD MODE</span>');
    if (state.freeCam) chips.push('<span class="chip amber">FREE CAM</span>');
    chips.push(`<span class="chip">SLOT ${['1', '2'][state.weapon?.slot ?? 0]}</span>`);
    const csig = chips.join('');
    if (csig !== this._chipsSig) { this._chipsSig = csig; e['status-chips'].innerHTML = csig; }

    // Hint + interaction prompt.
    e['hint'].textContent = state.hint || '';
    const int = state.interact;
    e['interact'].classList.toggle('hidden', !int);
    if (int) {
      e['interact'].classList.toggle('disabled', !!int.disabled);
      e['interact-key'].textContent = int.key || 'F';
      e['interact-label'].textContent = int.label || '';
      e['interact-bar'].style.width = int.progress == null ? '0%' : `${(clamp(int.progress, 0, 1) * 100).toFixed(1)}%`;
    }

    // Gadgets.
    const gd = state.gadget;
    if (gd) {
      e['gadget-name'].textContent = gd.name.toUpperCase() + (gd.cooldown > 0 ? ` · ${Math.ceil(gd.cooldown)}s` : '');
      e['gadget-count'].textContent = '×' + gd.count;
      e['gadget-desc'].textContent = gd.desc;
      const dsig = `${gd.id}:${gd.count}`;
      if (dsig !== this._dotsSig) {
        this._dotsSig = dsig;
        const max = Math.max(gd.count, SWITCH_PIPS(gd.id));
        let h = '';
        for (let i = 0; i < max; i++) h += `<i class="${i < gd.count ? 'on' : ''}"></i>`;
        e['gadget-dots'].innerHTML = h;
      }
    } else { e['gadget-name'].textContent = 'NO GADGET'; e['gadget-count'].textContent = ''; e['gadget-desc'].textContent = ''; e['gadget-dots'].innerHTML = ''; }

    // Weapon panel.
    const w = state.weapon;
    if (w) {
      const cur = this.game.player.weapons?.[state.weapon.slot];
      e['weapon-name'].textContent = w.name.toUpperCase();
      e['weapon-mode'].textContent = w.shieldMax > 0 ? 'MELEE' : w.mode;
      if (w.shieldMax > 0) { e['ammo'].textContent = String(Math.ceil(w.shieldHp)); e['reserve'].textContent = `/ ${w.shieldMax}`; }
      else { e['ammo'].textContent = String(w.ammo); e['reserve'].textContent = `/ ${w.reserve}`; }
      e['ammo'].classList.toggle('low', w.shieldMax > 0 ? w.shieldHp <= 90 : w.ammo <= Math.max(1, Math.ceil((cur?.def?.mag || 10) * 0.2)));
      e['reload-bar'].classList.toggle('hidden', !w.reloading);
      e['reload-fill'].style.width = w.reloading ? `${(w.reloadProgress * 100).toFixed(1)}%` : '0%';
    }
    const w1 = state.weaponSlots?.[0] || this.game.player.weapons?.[0]?.def.name || 'PRIMARY';
    const w2 = state.weaponSlots?.[1] || this.game.player.weapons?.[1]?.def.name || 'SECONDARY';
    e['slot1-name'].textContent = String(w1).toUpperCase(); e['slot2-name'].textContent = String(w2).toUpperCase();
    e['slot-1'].classList.toggle('active', w?.slot === 0); e['slot-2'].classList.toggle('active', w?.slot === 1);

    // Drone chrome.
    e['drone-ui'].classList.toggle('hidden', !state.drone);
    if (state.drone) {
      const wasp = state.drone.kind === 'wasp';
      e['drone-name'].textContent = wasp ? 'WASP DRONE' : 'RECON DRONE';
      e['drone-darts'].textContent = wasp ? `SHOCK DARTS ${state.drone.darts} / 3` : 'TARGET MARKING ONLINE';
      e['drone-help'].textContent = wasp ? 'WASD FLY · SHIFT BOOST · LMB SHOCK DART · V EXIT' : 'WASD FLY · SHIFT BOOST · LOOK AT ENEMIES TO MARK · V EXIT';
    }

    // Death / spectate panel.
    const showDeath = !state.watch && !state.alive && !state.drone && ['prep', 'action', 'planted', 'roundOver'].includes(state.phase) && state.phase !== 'roundOver';
    e['death-panel'].classList.toggle('hidden', !showDeath);
    if (showDeath) {
      e['death-by'].textContent = this.deathBy ? `KILLED BY ${this.deathBy}` : 'KILLED IN ACTION';
      e['spectate-name'].textContent = state.spectating ? `SPECTATING · ${state.spectating}` : (state.freeCam ? 'FREE CAMERA' : 'NO SQUADMATES ALIVE — SPECTATING SITE');
    }

    // Debug buttons state.
    if (this.debugVisible) {
      const btn = (k) => e['debug-strip'].querySelector(`[data-dbg="${k}"]`);
      btn('god')?.classList.toggle('on', !!state.god);
      btn('cam')?.classList.toggle('on', !!state.freeCam);
    }

    // Scoreboard (Tab held).
    if (this.scoreVisible) this._refreshScoreboard(false);
    else e['scoreboard'].classList.add('hidden');

    // Canvases.
    this._drawMinimap(state, mmFloor);
    this._drawCompass((this.game.getViewYaw ? this.game.getViewYaw() : this.game.player.lookYaw) || 0);
  }

  _refreshScoreboard(force) {
    if (!this.state) return;
    const now = performance.now();
    if (!force && now - this._sbAt < 220) return;
    this._sbAt = now;
    const sb = this.state.scoreboard; if (!sb) return;
    const sig = JSON.stringify(sb) + this.state.round;
    if (sig === this._sbSig) return;
    this._sbSig = sig;
    const table = (team, title, cls) => {
      const rows = sb[team].map((p) => `<tr class="${p.isPlayer ? 'me' : ''} ${p.alive ? '' : 'dead'}">
        <td><b>${p.opName}</b><small>${p.name}${p.isPlayer ? ' · YOU' : ''}</small></td>
        <td>${p.kills}</td><td>${p.deaths}</td><td>${p.plants}</td><td>${p.defuses}</td><td>${p.score}</td></tr>`).join('');
      return `<div><div class="sb-team ${cls}">${title}<span>${team === 'attack' ? 'ATTACKERS' : 'DEFENDERS'}</span></div>
        <table class="sb-table"><thead><tr><th>OPERATOR</th><th>K</th><th>D</th><th>P</th><th>DEF</th><th>SCORE</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    };
    this.els['sb-cols'].innerHTML = table('attack', 'ATTACK', 'atk') + table('defend', 'DEFEND', 'def');
  }

  // ----------------------------------------------------------------- canvases
  _drawCompass(yaw) {
    const c = this.cpCtx, W = 198, H = 22;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(6, 11, 16, 0.72)'; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(140, 175, 200, 0.16)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, H - 0.5); c.lineTo(W, H - 0.5); c.stroke();
    const heading = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
    const half = 82;
    const cards = ['N', 'E', 'S', 'W'];
    for (let a = 0; a < 360; a += 15) {
      let d = ((a - heading + 540) % 360) - 180;
      if (Math.abs(d) > half) continue;
      const x = W / 2 + (d / half) * (W / 2 - 8);
      const edge = 1 - Math.abs(d) / half;
      const major = a % 90 === 0;
      c.globalAlpha = 0.35 + edge * 0.65;
      c.strokeStyle = major ? '#e7f0f7' : 'rgba(160, 190, 210, 0.7)';
      c.lineWidth = major ? 1.6 : 1;
      c.beginPath(); c.moveTo(x, H - 2); c.lineTo(x, H - (major ? 9 : 5)); c.stroke();
      if (major) {
        c.fillStyle = a === 0 ? '#ffb454' : '#e7f0f7';
        c.font = '700 11px "Arial Narrow", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top';
        c.fillText(cards[a / 90], x, 1);
      }
    }
    c.globalAlpha = 1;
    c.fillStyle = '#ffb454';
    c.beginPath(); c.moveTo(W / 2, H - 0.5); c.lineTo(W / 2 - 3.5, H - 5); c.lineTo(W / 2 + 3.5, H - 5); c.closePath(); c.fill();
  }

  _drawMinimap(state, floor) {
    const c = this.mmCtx, W = 198, H = 154;
    const now = performance.now() / 1000;
    const self = state.minimap.self;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(5, 10, 15, 0.62)'; c.fillRect(0, 0, W, H);

    // Grid.
    c.strokeStyle = 'rgba(120, 170, 210, 0.07)'; c.lineWidth = 1;
    for (let x = -12; x <= 12; x += 6) { c.beginPath(); c.moveTo(mx(x), 0); c.lineTo(mx(x), H); c.stroke(); }
    for (let z = -10; z <= 10; z += 5) { c.beginPath(); c.moveTo(0, mz(z)); c.lineTo(W, mz(z)); c.stroke(); }

    // Building shell + interior tint.
    c.fillStyle = 'rgba(34, 58, 78, 0.2)';
    c.fillRect(mx(-18), mz(-14), 36 * MAP_SCALE, 28 * MAP_SCALE);
    c.strokeStyle = 'rgba(160, 200, 230, 0.5)'; c.lineWidth = 1.2;
    c.strokeRect(mx(-18) + 0.5, mz(-14) + 0.5, 36 * MAP_SCALE - 1, 28 * MAP_SCALE - 1);

    // Ramps.
    for (const r of RAMPS) {
      const z0 = Math.min(r.zBottom, r.zTop), z1 = Math.max(r.zBottom, r.zTop);
      const up = r.yLow > 0.1;
      c.fillStyle = up ? 'rgba(88, 214, 255, 0.12)' : 'rgba(255, 180, 84, 0.12)';
      c.fillRect(mx(r.xMin), mz(z0), (r.xMax - r.xMin) * MAP_SCALE, (z1 - z0) * MAP_SCALE);
      c.strokeStyle = up ? 'rgba(88, 214, 255, 0.35)' : 'rgba(255, 180, 84, 0.35)';
      c.lineWidth = 1;
      c.strokeRect(mx(r.xMin) + 0.5, mz(z0) + 0.5, (r.xMax - r.xMin) * MAP_SCALE - 1, (z1 - z0) * MAP_SCALE - 1);
    }

    // Atrium void.
    c.fillStyle = 'rgba(70, 130, 170, 0.18)'; c.fillRect(mx(-2), mz(4), 4 * MAP_SCALE, 6 * MAP_SCALE);
    c.strokeStyle = 'rgba(120, 190, 230, 0.4)'; c.lineWidth = 1; c.strokeRect(mx(-2) + 0.5, mz(4) + 0.5, 4 * MAP_SCALE - 1, 6 * MAP_SCALE - 1);

    // Bomb sites.
    for (const s of SITES) {
      const b = s.bounds;
      const other = s.level !== floor;
      c.globalAlpha = other ? 0.4 : 1;
      c.fillStyle = s.id === 'A' ? 'rgba(255, 180, 84, 0.12)' : 'rgba(88, 214, 255, 0.12)';
      c.strokeStyle = s.id === 'A' ? 'rgba(255, 180, 84, 0.7)' : 'rgba(88, 214, 255, 0.7)';
      c.lineWidth = 1.2; c.setLineDash(other ? [3, 3] : []);
      c.fillRect(mx(b.minX), mz(b.minZ), (b.maxX - b.minX) * MAP_SCALE, (b.maxZ - b.minZ) * MAP_SCALE);
      c.strokeRect(mx(b.minX) + 0.5, mz(b.minZ) + 0.5, (b.maxX - b.minX) * MAP_SCALE - 1, (b.maxZ - b.minZ) * MAP_SCALE - 1);
      c.setLineDash([]);
      c.fillStyle = s.id === 'A' ? '#ffb454' : '#58d6ff';
      c.font = '700 13px "Arial Narrow", Arial, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'top';
      c.fillText(s.id, mx(b.minX) + 4, mz(b.minZ) + 3);
      c.globalAlpha = 1;
    }

    // Gadget markers + smoke.
    for (const mk of state.minimap.markers) {
      const x = mx(mk.x), z = mz(mk.z);
      if (x < 0 || x > W || z < 0 || z > H) continue;
      if (mk.kind === 'smoke') {
        c.fillStyle = 'rgba(196, 204, 210, 0.26)'; c.strokeStyle = 'rgba(210, 220, 228, 0.4)'; c.lineWidth = 1;
        c.beginPath(); c.arc(x, z, 3.75 * MAP_SCALE, 0, Math.PI * 2); c.fill(); c.stroke();
        continue;
      }
      c.globalAlpha = Math.abs(mk.y - self.y) > 1.9 ? 0.35 : 0.9;
      const col = mk.team === 'attack' ? '#ffb454' : '#58d6ff';
      c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 1.2;
      if (mk.kind === 'barrier') { c.fillRect(x - 3, z - 3, 6, 6); }
      else if (mk.kind === 'camera') { c.beginPath(); c.arc(x, z, 2.6, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(x, z, 5, 0, Math.PI * 2); c.stroke(); }
      else if (mk.kind === 'claymore' || mk.kind === 'tripwire') { c.beginPath(); c.moveTo(x, z - 3.6); c.lineTo(x + 3.4, z + 2.6); c.lineTo(x - 3.4, z + 2.6); c.closePath(); c.fill(); }
      else if (mk.kind === 'wire') { c.beginPath(); c.moveTo(x - 4, z); c.lineTo(x + 4, z); c.stroke(); }
      else { c.fillRect(x - 2, z - 2, 4, 4); }
      c.globalAlpha = 1;
    }

    // Defuser marker.
    const dm = state.minimap.defuser;
    if (dm && dm.show) {
      const x = mx(dm.x), z = mz(dm.z);
      const pulse = 0.55 + 0.45 * Math.sin(now * (dm.state === 'planted' ? 8 : 4));
      c.fillStyle = dm.state === 'planted' ? '#ff6a4a' : '#ffe0a0';
      c.strokeStyle = dm.state === 'planted' ? '#ff6a4a' : '#ffe0a0';
      c.globalAlpha = 0.9;
      c.beginPath(); c.arc(x, z, 7 + pulse * 3, 0, Math.PI * 2); c.lineWidth = 1.2; c.stroke();
      c.save(); c.translate(x, z); c.rotate(Math.PI / 4); c.fillRect(-3, -3, 6, 6); c.restore();
      c.globalAlpha = 1;
    }

    // Agents. Watch mode shows every living bot in team colours (amber = attack, cyan = defend).
    const watchAll = !!state.watch;
    if (watchAll) {
      for (const a of state.minimap.agents) {
        const x = mx(a.x), z = mz(a.z), atk = a.team === 'attack';
        c.globalAlpha = Math.abs(a.y - self.y) > 1.9 ? 0.4 : 1;
        c.fillStyle = atk ? '#ffb454' : '#58d6ff'; c.strokeStyle = 'rgba(4, 10, 15, 0.9)'; c.lineWidth = 1;
        c.beginPath();
        if (atk) c.arc(x, z, 3, 0, Math.PI * 2);
        else { c.moveTo(x, z - 4); c.lineTo(x + 4, z); c.lineTo(x, z + 4); c.lineTo(x - 4, z); c.closePath(); }
        c.fill(); c.stroke();
        c.globalAlpha = 1;
      }
    } else {
      for (const a of state.minimap.agents) {
        if (!a.ally) continue;
        if (a.isPlayer) continue;
        const x = mx(a.x), z = mz(a.z);
        c.globalAlpha = Math.abs(a.y - self.y) > 1.9 ? 0.35 : 1;
        c.fillStyle = '#7fe0ff'; c.strokeStyle = 'rgba(4, 10, 15, 0.9)'; c.lineWidth = 1;
        c.beginPath(); c.arc(x, z, 3, 0, Math.PI * 2); c.fill(); c.stroke();
        c.globalAlpha = 1;
      }
      for (const a of state.minimap.agents) {
        if (a.ally) continue;
        const x = mx(a.x), z = mz(a.z);
        c.globalAlpha = Math.abs(a.y - self.y) > 1.9 ? 0.4 : 1;
        c.fillStyle = '#ff5a4a'; c.strokeStyle = 'rgba(4, 10, 15, 0.9)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x, z - 4); c.lineTo(x + 4, z); c.lineTo(x, z + 4); c.lineTo(x - 4, z); c.closePath(); c.fill(); c.stroke();
        c.globalAlpha = 1;
      }
    }
    if ((watchAll && self.show !== false) || (!watchAll && state.alive)) {
      const x = mx(self.x), z = mz(self.z);
      c.save(); c.translate(x, z); c.rotate(-(self.yaw || 0));
      c.fillStyle = 'rgba(255, 255, 255, 0.16)'; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 16, -Math.PI * 0.78, -Math.PI * 0.22); c.closePath(); c.fill();
      c.fillStyle = '#ffffff'; c.strokeStyle = '#ffb454'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(0, -6); c.lineTo(4.4, 4.4); c.lineTo(0, 2.2); c.lineTo(-4.4, 4.4); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }

    // Frame corner ticks.
    c.strokeStyle = 'rgba(255, 180, 84, 0.55)'; c.lineWidth = 1.4;
    const k = 9;
    for (const [cx, cy, dx, dy] of [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]]) {
      c.beginPath(); c.moveTo(cx + dx * k, cy + dy * 0.5); c.lineTo(cx + dx * 0.5, cy + dy * 0.5); c.lineTo(cx + dx * 0.5, cy + dy * k); c.stroke();
    }
  }
}

// Number of pips shown for the active gadget (cosmetic quick-read).
function SWITCH_PIPS(id) {
  const n = { hardline: 2, breach_pack: 2, wasp_drone: 2, aegis_barrier: 1, flashbang: 2, breach_satchel: 1, smoke: 2, claymore: 1, tripwire: 2, volt_battery: 2, argus_cam: 3, bio_stim: 2, bulwark_shield: 1, shock_wire: 2, impact: 2 }[id];
  return n || 2;
}
