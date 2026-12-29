// ============================================================================
// BLACKSITE PROTOCOL — Menus, overlays & settings
// ============================================================================
// Main menu → operator select (Attack / Defend tabs, loadout preview) → map &
// deployment → in-match pause/resume overlay, settings + field manual modals,
// and the post-match summary.  All screens live in #menu-root.
// ============================================================================
import { OPERATORS, TEAMS, getOperatorsByTeam, defaultLoadout, operatorRatingStats } from '../data/operators.js';
import { WEAPONS } from '../data/weapons.js';
import { MAP_INFO, SITES } from '../data/mapData.js';

const STORAGE_KEY = 'blacksite_protocol_settings_v1';

export const DEFAULT_SETTINGS = {
  sensitivity: 2.4, fov: 78, masterVolume: 0.8, sfxVolume: 0.9,
  quality: 'high', difficulty: 'veteran', debug: false,
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore corrupt / unavailable storage */ }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

const SITE_BLURB = {
  A: 'Ground floor, east wing. Vault room behind reinforced walls — hard breach or an atrium flank.',
  B: 'Level 1, west wing. Biotech lab with drywall core panels — soft breach from the north rooms or the west stairs.',
};
const RATING_LABELS = { health: 'HEALTH', speed: 'SPEED', armor: 'ARMOR' };
const QUALITY_LABEL = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH' };
const DIFF_LABEL = { recruit: 'RECRUIT', veteran: 'VETERAN', elite: 'ELITE' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PAUSE_CONTROLS_PLAY = 'WASD MOVE · SHIFT SPRINT · ALT WALK · CTRL CROUCH · SPACE JUMP · Q/E LEAN · RMB ADS · LMB FIRE · R RELOAD<br>1/2/3 + WHEEL WEAPONS · G/MMB GADGET · F INTERACT · V DRONE · TAB SCOREBOARD · F2/F3/F4 DEBUG';
export const PAUSE_CONTROLS_WATCH = 'SPACE / CLICK — NEXT CAMERA · B — BOT POV · C — MAP CAMERA · ← → — PREV / NEXT<br>TAB — SCOREBOARD · ESC — PAUSE';

export class Menus {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.settings = loadSettings();
    this.difficulty = DIFF_LABEL[this.settings.difficulty] ? this.settings.difficulty : 'veteran';
    this.side = 'attack';
    this.selected = { attack: 'atlas', defend: 'snare' };
    this.loadouts = {}; // key `${side}:${opId}` -> { primary, secondary }
    this.screen = 'none';
    this.modal = null;
    this.pauseMode = null;
    this.endOpen = false;
    this.lastDeploy = null;
    this.abandonLabel = 'ABANDON MATCH';

    const root = document.createElement('div');
    root.id = 'menu-root';
    root.innerHTML = this._template();
    document.body.appendChild(root);
    this.root = root;
    this.els = {};
    for (const el of root.querySelectorAll('[id]')) this.els[el.id] = el;
    this._bind();
    this._syncSettingsUI();
    this.showScreen('menu');
  }

  // ================================================================ TEMPLATE
  _template() {
    return `
    <!-- ============================================================ MAIN MENU -->
    <div id="screen-menu" class="screen hidden">
      <div class="menu-grid">
        <div class="menu-main">
          <div class="eyebrow">TACTICAL 5v5 · THREE-STOREY ANNEX · SOLO VS BOTS</div>
          <h1 class="brand">BLACKSITE<span>PROTOCOL</span></h1>
          <p class="brand-sub">Round-based breach &amp; defend · Five operators per side · One defuser</p>
          <nav class="menu-nav">
            <button type="button" class="btn btn-primary btn-big" data-action="play"><span class="btn-num">01</span><span>DEPLOY<small>Choose side, operator &amp; loadout</small></span></button>
            <button type="button" class="btn" data-action="watch"><span class="btn-num">02</span><span>WATCH DEMO<small>Bots only · Bot POV &amp; map cameras</small></span></button>
            <button type="button" class="btn" data-action="howto"><span class="btn-num">03</span><span>FIELD MANUAL<small>Controls, round rules &amp; gadgets</small></span></button>
            <button type="button" class="btn" data-action="settings"><span class="btn-num">04</span><span>SETTINGS<small>Mouse, FOV, audio, quality &amp; debug</small></span></button>
          </nav>
          <div class="menu-foot">MERIDIAN ANNEX · SITES A + B · FIRST TO 4 ROUNDS<br>KEYBOARD + MOUSE · MOUSE CAPTURE (POINTER LOCK) REQUIRED IN MATCH</div>
        </div>
        <aside class="menu-brief panel-cut">
          <div class="brief-head">OPERATION BRIEF <span>FILE 07-M</span></div>
          <h3>MERIDIAN ANNEX</h3>
          <p>A three-floor glass-and-concrete research annex with a central atrium and two bomb sites on different floors. Attackers carry one defuser.</p>
          <ul class="brief-list">
            <li><b>ATTACK</b><span>Breach a wall, plant the defuser on Site A (Vault) or Site B (Biotech Lab), and hold it for 40 seconds.</span></li>
            <li><b>DEFEND</b><span>Reinforce, electrify and barricade during prep. Run out the clock, defuse the charge, or eliminate the assault.</span></li>
            <li><b>ROUNDS</b><span>Prep 0:28 · Action 2:30 · Plant 3.5 s · Defuse 4.0 s · Detonation 0:40 · First to 4 rounds.</span></li>
          </ul>
          <div class="brief-tags"><span>HARD / SOFT / GLASS WALLS</span><span>5v5 BOTS</span><span>3 FLOORS</span><span>2 SITES</span><span>WATCH DEMO</span></div>
        </aside>
      </div>
    </div>

    <!-- ====================================================== OPERATOR SELECT -->
    <div id="screen-operators" class="screen hidden">
      <div class="screen-head">
        <div><div class="eyebrow">STEP 01 / 02 — OPERATOR</div><h2>CHOOSE YOUR OPERATOR</h2></div>
        <div class="side-tabs">
          <button type="button" class="side-tab atk active" data-side="attack">ATTACK</button>
          <button type="button" class="side-tab def" data-side="defend">DEFEND</button>
        </div>
      </div>
      <div class="op-layout">
        <div class="op-left">
          <div class="op-roster-head"><span id="op-roster-label">ATTACKERS — 5 OPERATORS</span><span>SELECT ONE · LOADOUT PREVIEWS LIVE</span></div>
          <div class="op-cards" id="op-cards"></div>
          <div class="op-note"><b>YOUR SIDE IS LOCKED FOR THE MATCH.</b> Pick Attack or Defend above. The four remaining slots on your side — and all five on the enemy side — are filled by bots using the other operators. Loadout choices only affect your own character.</div>
        </div>
        <aside class="op-detail panel-cut" id="op-detail" style="--accent:#ffb454"></aside>
      </div>
      <div class="screen-foot">
        <button type="button" class="btn" data-action="menu-back">← BACK</button>
        <div class="foot-hint">HOLD TAB IN MATCH FOR THE SCOREBOARD · ESC PAUSES</div>
        <button type="button" class="btn btn-primary btn-big-inline" data-action="confirm-op">CONFIRM OPERATOR →</button>
      </div>
    </div>

    <!-- ============================================================ MAP / DEPLOY -->
    <div id="screen-map" class="screen hidden">
      <div class="screen-head">
        <div><div class="eyebrow">STEP 02 / 02 — DEPLOYMENT</div><h2>CONFIRM THE ASSAULT</h2></div>
        <div class="selected-op-chip" id="map-op-chip"></div>
      </div>
      <div class="map-layout">
        <section class="map-card panel-cut">
          <div class="map-visual">
            <div class="map-grid"></div>
            <div class="mv-tag">MAP 01 · THREE FLOORS · TWO BOMB SITES</div>
            <h3 id="map-name"></h3>
            <div class="mv-tag" id="map-sub" style="margin-top:6px;color:#b7c8d6;letter-spacing:.16em"></div>
            <p id="map-desc"></p>
          </div>
          <div class="map-sites" id="map-sites"></div>
        </section>
        <aside class="map-side">
          <div class="match-options panel-cut">
            <div class="opt-label">BOT DIFFICULTY</div>
            <div class="seg" id="map-difficulty">
              <button type="button" data-diff="recruit">RECRUIT</button>
              <button type="button" data-diff="veteran">VETERAN</button>
              <button type="button" data-diff="elite">ELITE</button>
            </div>
            <div class="opt-label">YOUR LOADOUT</div>
            <div id="map-loadout"></div>
            <div class="opt-label">ROUND RULES</div>
            <div class="rules-list">
              <div><b>Preparation 0:28</b> — attackers stage outside; defenders reinforce walls, barricade doors and set gadgets.</div>
              <div><b>Action 2:30</b> — plant the defuser on the round site, or stop the plant. First to 4 rounds wins.</div>
              <div><b>Plant 3.5 s · Defuse 4.0 s</b> — hold <b>F</b> on site with the defuser; defenders hold <b>F</b> at the planted charge.</div>
              <div><b>Detonation 0:40</b> — the attack wins when the timer hits zero or the defense is eliminated.</div>
              <div><b>Mouse capture</b> — deploying locks your cursor for aiming. Press <b>Esc</b> to pause and release it.</div>
            </div>
          </div>
        </aside>
      </div>
      <div class="screen-foot">
        <button type="button" class="btn" data-action="op-back">← CHANGE OPERATOR</button>
        <div class="foot-hint">DEPLOY LOCKS YOUR MOUSE · ESC RELEASES IT AND PAUSES THE MATCH</div>
        <button type="button" class="btn btn-primary btn-big-inline" data-action="start-match">DEPLOY ▸</button>
      </div>
    </div>

    <!-- ================================================================= PAUSE -->
    <div id="pause-overlay" class="overlay hidden">
      <div class="pause-card panel-cut">
        <div class="eyebrow" id="pause-kicker">OPERATION PAUSED</div>
        <h2 id="pause-title">PAUSED</h2>
        <p id="pause-sub"></p>
        <div class="pause-btns">
          <button type="button" class="btn btn-primary btn-big" id="pause-resume">RESUME</button>
          <button type="button" class="btn" data-action="pause-settings">SETTINGS</button>
          <button type="button" class="btn" data-action="pause-howto">FIELD MANUAL</button>
          <button type="button" class="btn btn-danger" id="pause-abandon" data-action="pause-abandon">ABANDON MATCH</button>
        </div>
        <div class="pause-controls" id="pause-controls">WASD MOVE · SHIFT SPRINT · ALT WALK · CTRL CROUCH · SPACE JUMP · Q/E LEAN · RMB ADS · LMB FIRE · R RELOAD<br>1/2/3 + WHEEL WEAPONS · G/MMB GADGET · F INTERACT · V DRONE · TAB SCOREBOARD · F2/F3/F4 DEBUG</div>
      </div>
    </div>

    <!-- ============================================================== SETTINGS -->
    <div id="modal-settings" class="overlay hidden">
      <div class="modal-card panel-cut">
        <div class="modal-head">
          <div><div class="eyebrow">SYSTEM</div><h3>SETTINGS</h3></div>
          <button type="button" class="modal-close" data-action="close-modal">CLOSE ✕</button>
        </div>
        <div class="set-grid">
          <div class="set-row"><label for="set-sens">MOUSE SENSITIVITY</label><output id="out-sens">2.4</output><input id="set-sens" type="range" min="0.5" max="6" step="0.1" value="2.4"></div>
          <div class="set-row"><label for="set-fov">FIELD OF VIEW</label><output id="out-fov">78°</output><input id="set-fov" type="range" min="60" max="105" step="1" value="78"></div>
          <div class="set-row"><label for="set-master">MASTER VOLUME</label><output id="out-master">80%</output><input id="set-master" type="range" min="0" max="1" step="0.01" value="0.8"></div>
          <div class="set-row"><label for="set-sfx">SFX VOLUME</label><output id="out-sfx">90%</output><input id="set-sfx" type="range" min="0" max="1" step="0.01" value="0.9"></div>
          <div class="set-sep"></div>
          <div class="set-row"><label>GRAPHICS QUALITY</label><output id="out-quality">HIGH</output>
            <div class="seg" id="set-quality" style="grid-column:1/-1">
              <button type="button" data-q="low">LOW</button><button type="button" data-q="medium">MEDIUM</button><button type="button" data-q="high">HIGH</button>
            </div>
          </div>
          <div class="set-sep"></div>
          <div class="set-row"><label>BOT DIFFICULTY</label><output id="out-diff">VETERAN</output>
            <div class="seg" id="set-difficulty" style="grid-column:1/-1">
              <button type="button" data-d="recruit">RECRUIT</button><button type="button" data-d="veteran">VETERAN</button><button type="button" data-d="elite">ELITE</button>
            </div>
          </div>
          <div class="set-sep"></div>
          <div class="set-row check"><input id="set-debug" type="checkbox"><label for="set-debug">DEBUG TOOLS (F2 GOD MODE · F3 FREE CAM · F4 SPAWN BOT)</label></div>
          <div class="set-help">Changes apply immediately and are saved in this browser. Quality switches shadows, bloom, SSAO, particles and render resolution. Difficulty applies from the next round or match.</div>
        </div>
        <div class="settings-foot"><span>LOW = FASTEST · HIGH = BLOOM + SSAO + SHADOWS</span><button type="button" class="btn btn-primary" data-action="close-modal">DONE</button></div>
      </div>
    </div>

    <!-- ========================================================= FIELD MANUAL -->
    <div id="modal-howto" class="overlay hidden">
      <div class="modal-card wide panel-cut">
        <div class="modal-head">
          <div><div class="eyebrow">FIELD MANUAL</div><h3>HOW TO PLAY</h3></div>
          <button type="button" class="modal-close" data-action="close-modal">CLOSE ✕</button>
        </div>
        <div class="howto-grid">
          <div class="howto-col">
            <h4>CONTROLS</h4>
            <div class="key-table">
              <div class="k-group"><span class="kbd">W</span><span class="kbd">A</span><span class="kbd">S</span><span class="kbd">D</span></div><div>Move</div>
              <div class="k-group"><span class="kbd">Mouse</span></div><div>Look (click <b>DEPLOY</b> to capture the cursor)</div>
              <div class="k-group"><span class="kbd">Shift</span> / <span class="kbd">Alt</span></div><div>Sprint / Walk quietly</div>
              <div class="k-group"><span class="kbd">Ctrl</span> / <span class="kbd">C</span></div><div>Crouch (toggle) — quieter and more accurate</div>
              <div class="k-group"><span class="kbd">Space</span></div><div>Jump</div>
              <div class="k-group"><span class="kbd">Q</span> / <span class="kbd">E</span></div><div>Lean left / right</div>
              <div class="k-group"><span class="kbd">LMB</span> / <span class="kbd">RMB</span></div><div>Fire / Aim down sights (shield: bash)</div>
              <div class="k-group"><span class="kbd">R</span></div><div>Reload</div>
              <div class="k-group"><span class="kbd">1</span><span class="kbd">2</span><span class="kbd">Wheel</span></div><div>Primary / secondary / cycle weapons</div>
              <div class="k-group"><span class="kbd">3</span></div><div>Cycle your gadgets</div>
              <div class="k-group"><span class="kbd">G</span> / <span class="kbd">MMB</span></div><div>Use the active gadget</div>
              <div class="k-group"><span class="kbd">F</span></div><div>Interact: fortify wall (defend prep), plant, defuse, pick up defuser</div>
              <div class="k-group"><span class="kbd">V</span></div><div>Toggle recon drone (all attackers) / Wasp drone feed (Kestrel)</div>
              <div class="k-group"><span class="kbd">Tab</span></div><div>Hold for the scoreboard</div>
              <div class="k-group"><span class="kbd">Esc</span></div><div>Pause and release the mouse</div>
            </div>
          </div>
          <div class="howto-col">
            <h4>HOW A MATCH RUNS</h4>
            <ol class="howto-steps">
              <li><b>Preparation (0:28).</b> Attackers stage outside the south wall. Defenders get Fortify Kits: look at a wall and hold <b>F</b> to reinforce it, then place barricades and gadgets. Bots do the same on their own.</li>
              <li><b>Action (2:30).</b> One attacker carries the defuser. Get inside, reach the round's site (A = Vault, ground floor; B = Biotech Lab, level 1) and hold <b>F</b> for 3.5 s to plant. If the carrier dies, the defuser drops — anyone on attack can pick it up with <b>F</b>.</li>
              <li><b>Planted (0:40).</b> Attack wins at detonation. Defenders hold <b>F</b> at the charge for 4 s to defuse, or eliminate every attacker.</li>
              <li><b>Elimination &amp; timer.</b> Losing all five players ends the round for that side. If time runs out before a plant, defenders win.</li>
              <li><b>First to 4 rounds.</b> You keep the same side, operator and loadout for the whole match. The bomb site alternates at random each round.</li>
              <li><b>Breaching.</b> Soft walls, glass and barricades open to bullets, shotguns, breach packs and impact grenades. Reinforced panels (and hard walls) need Atlas's Hardline Charge or sustained explosives. Reinforced panels can be electrified by Surge to zap intruders and destroy charges.</li>
              <li><b>Intel.</b> Allies are always on the minimap. Enemies appear for a moment when a bot, Argus camera, drone or Wasp dart marks them.</li>
              <li><b>Watch mode (demo).</b> Choose <b>WATCH DEMO</b> on the main menu to watch ten bots play with no player. <b>Space</b> or a click cycles all cameras, <b>B</b> cycles bot POVs, <b>C</b> cycles map cameras, <b>← →</b> steps back and forward, and the bar at the bottom of the screen has the same buttons. If the bot you watch dies, the view moves to the next living bot. <b>Tab</b> shows the scoreboard and <b>Esc</b> pauses or ends the demo. No mouse capture is needed.</li>
            </ol>
          </div>
        </div>
        <div class="settings-foot"><span>TIP: TURN SOUND ON — FOOTSTEPS AND GUNFIRE ARE POSITIONAL</span><button type="button" class="btn btn-primary" data-action="close-modal">GOT IT</button></div>
      </div>
    </div>

    <!-- ============================================================ MATCH END -->
    <div id="screen-matchend" class="overlay hidden">
      <div class="end-card panel-cut" id="end-card">
        <div class="eyebrow" id="end-kicker">MATCH COMPLETE · MERIDIAN ANNEX</div>
        <h2 id="end-title">VICTORY</h2>
        <div class="end-score" id="end-score"></div>
        <div class="end-sub" id="end-sub"></div>
        <div class="end-sb" id="end-sb"></div>
        <div class="end-btns">
          <button type="button" class="btn btn-primary btn-big-inline" data-action="rematch">REMATCH</button>
          <button type="button" class="btn btn-big-inline" data-action="end-to-menu">MAIN MENU</button>
        </div>
      </div>
    </div>`;
  }

  // ================================================================== BINDING
  _bind() {
    const root = this.root;
    root.addEventListener('click', (ev) => {
      const t = ev.target;
      const sideBtn = t.closest('[data-side]');
      if (sideBtn) { this.setSide(sideBtn.dataset.side); return; }
      const opCard = t.closest('.op-card');
      if (opCard) { this.selected[this.side] = opCard.dataset.op; this._renderOperators(); return; }
      const lo = t.closest('[data-lo]');
      if (lo) { this._setLoadout(lo.dataset.lo, lo.dataset.weapon); return; }
      const diffBtn = t.closest('[data-diff]');
      if (diffBtn) { this.setDifficulty(diffBtn.dataset.diff); return; }
      const qBtn = t.closest('[data-q]');
      if (qBtn) { this.settings.quality = qBtn.dataset.q; this._syncSettingsUI(); this._emitSettings(); return; }
      const dBtn = t.closest('[data-d]');
      if (dBtn) { this.settings.difficulty = dBtn.dataset.d; this.difficulty = dBtn.dataset.d; this._syncSettingsUI(); this._emitSettings(); return; }
      if (t.closest('#pause-resume')) { this.hidePause(); this.handlers.onResume?.(); return; }
      const act = t.closest('[data-action]');
      if (act) this._action(act.dataset.action);
    });
    root.addEventListener('input', (ev) => {
      const id = ev.target.id;
      const v = parseFloat(ev.target.value);
      if (id === 'set-sens') this.settings.sensitivity = Math.round(v * 10) / 10;
      else if (id === 'set-fov') this.settings.fov = Math.round(v);
      else if (id === 'set-master') this.settings.masterVolume = Math.round(v * 100) / 100;
      else if (id === 'set-sfx') this.settings.sfxVolume = Math.round(v * 100) / 100;
      else return;
      this._syncSettingsUI(); this._emitSettings();
    });
    root.addEventListener('change', (ev) => {
      if (ev.target.id === 'set-debug') { this.settings.debug = !!ev.target.checked; this._emitSettings(); }
    });
  }

  _action(action) {
    switch (action) {
      case 'play': this.showScreen('operators'); break;
      case 'watch': {
        const settings = { ...this.settings, difficulty: this.difficulty };
        this.lastDeploy = { watch: true, settings };
        this.hideMatchEnd();
        this.handlers.onWatch?.({ settings });
        break;
      }
      case 'howto': this.openHowto(); break;
      case 'settings': this.openSettings(); break;
      case 'menu-back': this.showScreen('menu'); break;
      case 'confirm-op': this.showScreen('map'); break;
      case 'op-back': this.showScreen('operators'); break;
      case 'start-match': this._deploy(); break;
      case 'close-modal': this.closeModal(); break;
      case 'pause-settings': this.openSettings(); break;
      case 'pause-howto': this.openHowto(); break;
      case 'pause-abandon': {
        // Two-step confirm so a stray click does not throw away a running match.
        const btn = this.els['pause-abandon'];
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed'); btn.textContent = 'CLICK AGAIN TO ABANDON';
          clearTimeout(this._abandonTimer);
          this._abandonTimer = setTimeout(() => this._disarmAbandon(), 3000);
          break;
        }
        this._disarmAbandon();
        this.hidePause(); this.handlers.onAbandon?.();
        break;
      }
      case 'rematch': this._rematch(); break;
      case 'end-to-menu': this.hideMatchEnd(); this.handlers.onAbandon?.(); break;
      default: break;
    }
  }

  _deploy() {
    const op = OPERATORS[this.selected[this.side]];
    const cfg = {
      side: this.side, operatorId: op.id, loadout: this.getLoadout(this.side, op),
      settings: { ...this.settings, difficulty: this.difficulty },
    };
    this.lastDeploy = cfg;
    this.handlers.onDeploy?.(cfg);
  }

  _rematch() {
    if (!this.lastDeploy) { this.hideMatchEnd(); this.showScreen('menu'); return; }
    this.hideMatchEnd();
    const cfg = { ...this.lastDeploy, settings: { ...this.settings, difficulty: this.difficulty } };
    this.lastDeploy = cfg;
    this.handlers.onDeploy?.(cfg);
  }

  // ==================================================================== SCREENS
  showScreen(name) {
    this.screen = name;
    for (const s of ['menu', 'operators', 'map']) this.els[`screen-${s}`].classList.toggle('hidden', s !== name);
    if (name === 'operators') this._renderOperators();
    else if (name === 'map') this._renderMap();
  }

  setSide(side) {
    if (side !== 'attack' && side !== 'defend') return;
    this.side = side;
    if (!this.selected[side] || OPERATORS[this.selected[side]].team !== side) {
      this.selected[side] = getOperatorsByTeam(side)[0].id;
    }
    this._renderOperators();
  }

  setDifficulty(diff) {
    if (!DIFF_LABEL[diff]) return;
    this.difficulty = diff; this.settings.difficulty = diff;
    this._syncSettingsUI();
    this._renderMap();
    this._emitSettings();
  }

  getLoadout(side, op) {
    const key = `${side}:${op.id}`;
    const saved = this.loadouts[key];
    const d = defaultLoadout(op);
    const primary = saved?.primary && op.primary.includes(saved.primary) ? saved.primary : d.primary;
    const secondary = saved?.secondary && op.secondary.includes(saved.secondary) ? saved.secondary : d.secondary;
    return { primary, secondary };
  }

  _setLoadout(kind, weaponId) {
    const op = OPERATORS[this.selected[this.side]];
    if (!op) return;
    const cur = this.getLoadout(this.side, op);
    if (kind === 'primary' && op.primary.includes(weaponId)) cur.primary = weaponId;
    if (kind === 'secondary' && op.secondary.includes(weaponId)) cur.secondary = weaponId;
    this.loadouts[`${this.side}:${op.id}`] = cur;
    this._renderOperators();
  }

  // ---------------------------------------------------------- operator screen
  _renderOperators() {
    const side = this.side;
    const team = TEAMS[side];
    const list = getOperatorsByTeam(side);
    if (!list.some((o) => o.id === this.selected[side])) this.selected[side] = list[0].id;
    const op = OPERATORS[this.selected[side]];

    this.root.querySelectorAll('.side-tab').forEach((b) => b.classList.toggle('active', b.dataset.side === side));
    this.els['op-roster-label'].textContent = `${team.label} — ${list.length} OPERATORS`;

    this.els['op-cards'].innerHTML = list.map((o, i) => {
      const total = o.ratings.health + o.ratings.speed + o.ratings.armor; // 3..9
      const pips = Array.from({ length: 9 }, (_, k) => `<i class="${k < total ? 'on' : ''}"></i>`).join('');
      const lo = this.getLoadout(side, o);
      return `<button type="button" class="op-card ${o.id === op.id ? 'selected' : ''}" data-op="${o.id}" style="--accent:${o.accent}">
        <div class="oc-top"><span>0${i + 1} · ${team.short}</span><em>${o.role}</em></div>
        <div class="oc-name">${o.name}</div>
        <div class="oc-tag">${esc(o.tagline)}</div>
        <div class="oc-foot"><span>${esc(WEAPONS[lo.primary]?.category || '')} · ${esc(WEAPONS[lo.secondary]?.category || '')}</span><span class="pips">${pips}</span></div>
      </button>`;
    }).join('');

    const lo = this.getLoadout(side, op);
    const stats = operatorRatingStats(op);
    const ratingVal = {
      health: `${stats.maxHealth} HP`,
      speed: `${Math.round(stats.speedMul * 100)}%`,
      armor: `${Math.round(stats.armorReduction * 100)}%`,
    };
    const ratingRows = ['health', 'speed', 'armor'].map((k) => {
      const n = op.ratings[k];
      return `<div class="rating-row"><span>${RATING_LABELS[k]}</span><div class="rating-bar">${[1, 2, 3].map((x) => `<i class="${x <= n ? 'on' : ''}"></i>`).join('')}</div><span class="rating-val">${ratingVal[k]}</span></div>`;
    }).join('');
    const gadgetRows = op.gadgets.map((g) => `<div class="gd-item"><div class="gd-head"><span>${esc(g.name.toUpperCase())}</span><span>×${g.count}${g.cooldown ? ` · ${g.cooldown}s` : ''}</span></div><p>${esc(g.desc)}</p></div>`).join('');
    const loRow = (kind, label, ids, current) => `<div class="lo-row"><span class="lo-label">${label}</span>${ids.map((id) => `<button type="button" class="lo-btn ${id === current ? 'active' : ''}" data-lo="${kind}" data-weapon="${id}">${esc(WEAPONS[id].name)}</button>`).join('')}</div><p class="lo-desc">${esc(WEAPONS[current]?.desc || '')}</p>`;
    const teamNote = side === 'attack'
      ? 'ATTACK · You carry the round objective: plant the defuser or eliminate the defenders.'
      : `DEFEND · Fortify Kits: <b>${op.fortify}</b>. Reinforce walls with <b>F</b> during preparation.`;

    const d = this.els['op-detail'];
    d.style.setProperty('--accent', op.accent);
    d.innerHTML = `
      <div class="od-head"><h3 class="od-name">${op.name}</h3><span class="od-role">${op.role}</span></div>
      <div class="od-tag">“${esc(op.tagline)}”</div>
      <p class="od-bio">${esc(op.bio)}</p>
      <div class="od-section">${side === 'attack' ? 'ATTACKER' : 'DEFENDER'} PROFILE</div>
      <p class="lo-desc" style="margin-top:-2px">${teamNote}</p>
      <div class="od-section">RATINGS</div>
      ${ratingRows}
      <div class="od-section">GADGETS</div>
      ${gadgetRows}
      <div class="od-section">LOADOUT</div>
      ${loRow('primary', 'PRIMARY WEAPON', op.primary, lo.primary)}
      ${loRow('secondary', 'SECONDARY WEAPON', op.secondary, lo.secondary)}`;
  }

  // --------------------------------------------------------------- map screen
  _renderMap() {
    const side = this.side;
    const op = OPERATORS[this.selected[side]];
    const lo = this.getLoadout(side, op);
    const team = TEAMS[side];

    const chip = this.els['map-op-chip'];
    chip.style.setProperty('--accent', op.accent);
    chip.innerHTML = `<em>${team.short}</em><b>${op.name}</b><em>${op.role}</em>`;

    this.els['map-name'].textContent = MAP_INFO.name;
    this.els['map-sub'].textContent = MAP_INFO.subtitle.toUpperCase();
    this.els['map-desc'].textContent = MAP_INFO.description;

    this.els['map-sites'].innerHTML = SITES.map((s) => `<div class="site-card ${s.id === 'B' ? 'b' : ''}">
      <h4>SITE ${s.id}<span>${esc(s.name)}</span></h4>
      <p>${esc(SITE_BLURB[s.id] || '')} Level ${s.level}.</p></div>`).join('');

    this.els['map-difficulty'].querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.diff === this.difficulty));

    const rows = [
      ['PRIMARY', lo.primary], ['SECONDARY', lo.secondary],
      ['GADGET' + (op.gadgets.length > 1 ? 'S' : ''), null],
    ];
    let html = rows.slice(0, 2).map(([label, wid]) => `<div class="map-loadout-row"><span>${label}</span><b>${esc(WEAPONS[wid].name)}</b><span>${esc(WEAPONS[wid].category)} · ${WEAPONS[wid].mag > 0 ? WEAPONS[wid].mag + ' rds' : 'utility'} · ${esc(WEAPONS[wid].desc)}</span></div>`).join('');
    html += op.gadgets.map((g) => `<div class="map-loadout-row"><span>GADGET</span><b>${esc(g.name)} ×${g.count}</b><span>${esc(g.desc)}</span></div>`).join('');
    this.els['map-loadout'].innerHTML = html;
  }

  // ==================================================================== PAUSE
  _disarmAbandon() {
    clearTimeout(this._abandonTimer); this._abandonTimer = null;
    const btn = this.els['pause-abandon'];
    if (btn) { btn.classList.remove('armed'); btn.textContent = this.abandonLabel || 'ABANDON MATCH'; }
  }

  showPause(title, sub, btnLabel = 'RESUME', mode = 'paused', opts = {}) {
    this.abandonLabel = opts.abandonLabel || 'ABANDON MATCH';
    this._disarmAbandon();
    this.pauseMode = mode;
    this.els['pause-kicker'].textContent = mode === 'ready' ? 'MATCH READY · MERIDIAN ANNEX' : 'OPERATION PAUSED';
    this.els['pause-title'].textContent = title;
    this.els['pause-sub'].textContent = sub || '';
    this.els['pause-resume'].textContent = btnLabel;
    this.els['pause-controls'].innerHTML = opts.controls || PAUSE_CONTROLS_PLAY;
    this.els['pause-abandon'].classList.toggle('hidden', mode === 'ready');
    this.els['pause-overlay'].classList.remove('hidden');
  }
  hidePause() { this.pauseMode = null; this._disarmAbandon(); this.els['pause-overlay'].classList.add('hidden'); }
  setPauseHint(text) { this.els['pause-sub'].textContent = text || ''; }
  isPauseOpen() { return !this.els['pause-overlay'].classList.contains('hidden'); }

  // =================================================================== MODALS
  openSettings() {
    this.modal = 'settings';
    this._syncSettingsUI();
    this.els['modal-settings'].classList.remove('hidden');
    this.els['modal-howto'].classList.add('hidden');
  }
  openHowto() {
    this.modal = 'howto';
    this.els['modal-howto'].classList.remove('hidden');
    this.els['modal-settings'].classList.add('hidden');
  }
  closeModal() {
    this.modal = null;
    this.els['modal-settings'].classList.add('hidden');
    this.els['modal-howto'].classList.add('hidden');
  }
  isModalOpen() { return !!this.modal; }

  _syncSettingsUI() {
    const s = this.settings, e = this.els;
    if (e['set-sens']) e['set-sens'].value = s.sensitivity;
    if (e['set-fov']) e['set-fov'].value = s.fov;
    if (e['set-master']) e['set-master'].value = s.masterVolume;
    if (e['set-sfx']) e['set-sfx'].value = s.sfxVolume;
    if (e['set-debug']) e['set-debug'].checked = !!s.debug;
    e['out-sens'].textContent = Number(s.sensitivity).toFixed(1);
    e['out-fov'].textContent = `${Math.round(s.fov)}°`;
    e['out-master'].textContent = `${Math.round(s.masterVolume * 100)}%`;
    e['out-sfx'].textContent = `${Math.round(s.sfxVolume * 100)}%`;
    e['out-quality'].textContent = QUALITY_LABEL[s.quality] || String(s.quality).toUpperCase();
    e['out-diff'].textContent = DIFF_LABEL[this.difficulty] || String(this.difficulty).toUpperCase();
    e['set-quality'].querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.q === s.quality));
    e['set-difficulty'].querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.d === this.difficulty));
  }

  _emitSettings() {
    this.settings.difficulty = this.difficulty;
    saveSettings(this.settings);
    this.handlers.onSettingsChanged?.({ ...this.settings });
  }

  // =============================================================== MATCH END
  showMatchEnd(result, scoreboard) {
    this.endOpen = true;
    const isWatch = !!result.watch;
    const won = isWatch ? true : !!result.playerWon;
    const card = this.els['end-card'];
    card.classList.toggle('win', won); card.classList.toggle('lose', !won);
    this.els['end-kicker'].textContent = `${isWatch ? 'DEMO COMPLETE' : 'MATCH COMPLETE'} · ${MAP_INFO.name}`;
    this.els['end-title'].textContent = isWatch ? (result.winner === 'attack' ? 'ATTACKERS WIN' : 'DEFENDERS WIN') : (won ? 'VICTORY' : 'DEFEAT');
    const w = result.wins || { attack: 0, defend: 0 };
    this.els['end-score'].textContent = `ATTACKERS ${w.attack} — ${w.defend} DEFENDERS`;
    const op = OPERATORS[this.selected[this.side]];
    const roundsTxt = `${result.rounds ?? ''}${result.rounds ? ' ROUNDS · ' : ''}${DIFF_LABEL[this.difficulty] || ''} BOTS`;
    this.els['end-sub'].textContent = isWatch ? `BOTS ONLY · ${roundsTxt}` : `${result.side === 'defend' ? 'DEFENDED' : 'ATTACKED'} AS ${op?.name || 'OPERATOR'} · ${roundsTxt}`;
    const rematchBtn = this.root.querySelector('[data-action="rematch"]');
    if (rematchBtn) rematchBtn.textContent = isWatch ? 'WATCH AGAIN' : 'REMATCH';
    const table = (team, title, cls) => {
      const rows = (scoreboard?.[team] || []).map((p) => `<tr class="${p.isPlayer ? 'me' : ''} ${p.alive ? '' : 'dead'}">
        <td><b>${esc(p.opName)}</b><small>${esc(p.name)}${p.isPlayer ? ' · YOU' : ''}</small></td>
        <td>${p.kills}</td><td>${p.deaths}</td><td>${p.plants}</td><td>${p.defuses}</td><td>${p.score}</td></tr>`).join('');
      return `<div><div class="sb-team ${cls}">${title}<span>${team === 'attack' ? 'ATTACKERS' : 'DEFENDERS'}</span></div>
        <table class="sb-table"><thead><tr><th>OPERATOR</th><th>K</th><th>D</th><th>P</th><th>DEF</th><th>SCORE</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    };
    this.els['end-sb'].innerHTML = table('attack', 'ATTACK', 'atk') + table('defend', 'DEFEND', 'def');
    this.els['screen-matchend'].classList.remove('hidden');
  }
  hideMatchEnd() { this.endOpen = false; this.els['screen-matchend'].classList.add('hidden'); }
  isMatchEndOpen() { return this.endOpen; }
}
