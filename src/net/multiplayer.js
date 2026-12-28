// ============================================================================
// BLACKSITE PROTOCOL — Multiplayer extension notes (NOT wired up yet)
// ============================================================================
// The single-player build runs a fully authoritative local simulation inside
// `Game` (src/game/game.js).  Every state change is funnelled through a small
// number of methods, so turning this into a networked game means putting a
// server between the input layer and those methods.  Nothing in this file is
// imported by the game; it is a map for extending the project.
//
// ----------------------------------------------------------------------------
// 1. TOPOLOGY — who is authoritative?
// ----------------------------------------------------------------------------
// Recommended (5v5, server-authoritative):
//   * A Node.js server owns a headless simulation of the map, the round state
//     machine, the defuser and all gadgets.  Reuse src/data/* and the pure
//     helpers in src/game/physics.js on the server.
//   * Clients send INPUT frames only (keys, look delta, buttons), never
//     positions or damage.
//   * The server broadcasts snapshots at 20–30 Hz; clients interpolate remote
//     players and predict their own movement with the same moveCharacter()
//     helper that Player already uses.
//
// Simpler (listen-host / peer relay, good for a prototype):
//   * One player's browser acts as host and runs Game; others send inputs and
//     receive snapshots.  Use WebRTC data channels or a relay WebSocket.
//
// Transport options (all work from Vite with a tiny separate Node process):
//   * WebSocket (`ws`) with JSON or ArrayBuffer frames — fewest dependencies.
//   * Socket.IO — rooms, reconnect and acknowledgements come built in.
//   * Colyseus — schema-based room state sync; maps closely to Game state.
//   * WebRTC (PeerJS) — lowest latency for a host-and-join party.
//
// ----------------------------------------------------------------------------
// 2. WHAT TO SYNC
// ----------------------------------------------------------------------------
// Client → server (per input tick, ~30–60 Hz):
//   { seq, keysDown, justPressed[], yaw, pitch, wheel, buttons:{fire,ads,use,interact} }
//   Keyboard/mouse listeners already live in Player._bindInput(); add a hook
//   there that forwards raw input to the network layer when NET.connected.
//
// Server → clients:
//   * Lobby/room: side, operatorId, loadout per player; map seed.
//   * Round events: roundStart, actionStart, planted, defused, roundEnd,
//     matchEnd (Game already pushes these to `game.events`).
//   * Snapshots: for every agent { id, team, opId, alive, health, x, y, z, yaw,
//     pitch, weapon, ammo, state flags }; defuser state; gadget entity list
//     (reuse `gadgets.getMarkers()` for a coarse view and add ids).
//   * Discrete effects: shots fired (origin + direction + weapon), explosions,
//     flashes, smoke spawns, panel destroyed/reinforced, barricade placed.
//     Call the same Effect/Audio functions on clients (src/game/effects.js,
//     src/game/audio.js) so visuals and positional sound match.
//
// ----------------------------------------------------------------------------
// 3. WHERE TO HOOK IN THIS CODEBASE
// ----------------------------------------------------------------------------
//   * Player: replace local `fireShot`, `useGadget`, `onJump`, movement
//     integration with "send input, await server" for remote players.  Keep
//     local prediction for your own movement and viewmodel.
//   * Game: add `applySnapshot(snapshot)` that sets remote agents' positions,
//     health and alive flags, and `applyEvent(ev)` that routes server events
//     into the existing `game.events` queue and HUD.
//   * BotController: bots are already separate objects (`game.bots`).  In a
//     networked match, either disable bots or let the server drive them as
//     ordinary AI agents — remote clients need no bot code at all.
//   * World: map reset/destruction must be deterministic.  `world.raycast`
//     and `world.damagePanel` are deterministic given the same inputs; seed
//     randomness (debris, spread) with a shared round seed so clients agree.
//   * HUD/Menus: add a "PLAY ONLINE" entry that collects a room code and sends
//     { side, operatorId, loadout } instead of calling `game.startMatch`.
//
// ----------------------------------------------------------------------------
// 4. MINIMAL MESSAGE FORMAT (example)
// ----------------------------------------------------------------------------
//   { t: 'join', room, side, operatorId, loadout }
//   { t: 'start', seed, players:[{ id, team, operatorId, loadout }] }
//   { t: 'input', seq, keys:[...], yaw, pitch, btns }
//   { t: 'snap', tick, agents:[...], defuser:{...}, gadgets:[...] }
//   { t: 'event', e:{ type:'planted', site:'A' } }
//
// ----------------------------------------------------------------------------
// 5. LAG / FAIRNESS CHECKLIST
// ----------------------------------------------------------------------------
//   [ ] Interpolate remote players 100–150 ms behind the latest snapshot.
//   [ ] Reconcile local movement against server position (snap if error > 0.35 m).
//   [ ] Server validates plant/defuse hold timers using ROUND_CONFIG values.
//   [ ] Rate-limit gadget use and shots; clamp look pitch on the server.
//   [ ] Re-send full state on reconnect / before each round (roundStart).
//   [ ] Never trust client-reported damage or kills — the server resolves hits.
// ============================================================================

export const NET_DEFAULTS = {
  enabled: false,          // flip to true once a server is connected
  serverUrl: 'ws://localhost:2567',
  room: 'meridian-1',
  snapshotRateHz: 20,
  inputRateHz: 60,
  interpolationMs: 120,
};

/**
 * Skeleton client showing the intended lifecycle.  It intentionally does not
 * open sockets yet — see the notes above before enabling it.
 */
export class MultiplayerClient {
  constructor(opts = {}) {
    this.opts = { ...NET_DEFAULTS, ...opts };
    this.socket = null;
    this.connected = false;
    this.localId = null;
    this.ping = 0;
  }

  connect() {
    // Example: const ws = new WebSocket(this.opts.serverUrl);
    // ws.onmessage = (m) => this._onMessage(JSON.parse(m.data));
    // ws.onopen = () => { this.connected = true; ws.send(JSON.stringify({ t:'join', room:this.opts.room })); };
    return Promise.resolve(false);
  }

  sendInput(_inputFrame) { /* throttle to inputRateHz, drop stale frames */ }
  _onMessage(_msg) { /* dispatch: lobby | start | snap | event | pong */ }
  disconnect() { this.socket?.close?.(); this.connected = false; }
}
