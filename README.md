# BLACKSITE PROTOCOL

A browser-based tactical 5v5 first-person shooter inspired by Rainbow Six Siege and CS:GO, built with Three.js, a custom kinematic physics layer, procedural audio and procedurally generated assets. Solo play against bots on one three-floor destructible map — or open **Watch Demo** to let ten bots play each other while you switch between bot POVs and cameras around the map.

Everything runs in the browser: no backend, no accounts, no external asset downloads required.

**Play now:** [https://aguyzero-max.github.io/blacksite-protocol/](https://aguyzero-max.github.io/blacksite-protocol/)

Every push to `main` rebuilds and deploys the site with GitHub Actions (`.github/workflows/deploy.yml`).

---

## Quick start

Requires Node.js 18+.

```bash
npm install
npm run dev
```

Open **http://localhost:3000**.

Production build:

```bash
npm run build      # outputs to dist/
npm run preview    # serves dist/ on http://localhost:3000
```

The production build uses relative asset paths, so `dist/` works from any sub-path (including the GitHub Pages project URL above) as well as a domain root.

---

## How to play

1. **Main menu → DEPLOY.**
2. **Operator select** — pick the **ATTACK** or **DEFEND** tab, choose one of the five operators on that side, pick a primary and secondary weapon (stats and gadget descriptions update live), then **CONFIRM OPERATOR**.
3. **Deployment** — review the map and round rules, choose bot difficulty and press **DEPLOY**.
4. **Capture the mouse** — the game pauses on a READY overlay. Click **DEPLOY** (or anywhere on the overlay) to lock the pointer and start. If the browser blocks mouse capture, click again.
5. The match is **first to 4 rounds**. You keep the same side, operator and loadout for the whole match. The target site (A or B) changes randomly each round.

Press **Esc** at any time to release the mouse and pause. From the pause menu you can open Settings, the Field Manual, or abandon the match (the abandon button asks for a second click to confirm).

### Round flow

| Phase | Duration | What happens |
|---|---|---|
| Preparation | 0:28 | Attackers stage outside the south wall. Defenders have Fortify Kits: aim at a wall and hold **F** to reinforce it; place barricades and gadgets. Bots do the same. |
| Action | 2:30 | Attackers breach and push to the round's site. The player on attack carries the defuser (if you are attacking, that is you). Hold **F** on site for 3.5 s to plant. |
| Planted | 0:40 | Attack wins at detonation. Defenders hold **F** at the charge for 4.0 s to defuse, or eliminate all attackers. |
| Round end | 0:05 | Scores update; next round starts. First to 4 rounds wins the match. |

**Winning a round:** attackers win by detonation or eliminating all defenders; defenders win by defusing, eliminating all attackers, or running out the action timer before a plant. If the defuser carrier dies, the defuser drops and any attacker can pick it up with **F**.

### Watch mode (demo)

Choose **WATCH DEMO** on the main menu (step 02). Ten bots play a full first-to-4 match with no player: five attackers and five defenders. The demo starts at once — no mouse capture, no READY overlay.

- **Views:** every living bot in first-person POV (you see what that bot sees) plus six map cameras: an aerial orbit of the annex, Site A Vault, Site B Biotech Lab, the atrium lobby, the exterior staging area and the level 2 Overwatch room.
- **Switch views:** **Space** or **left click** = next view (cycles all bot POVs, then all map cameras); **right click** or **←** = previous view; **B** = next bot POV; **C** = next map camera. The bar at the bottom of the screen has the same buttons and names the current camera and bot.
- **If the bot you watch dies,** the view moves to the next living bot. If no bot is alive, it moves to the camera of the current bomb site.
- **HUD:** score, timer, alive counts, kill feed, banner, compass and the minimap stay visible. The minimap shows all living bots (amber = attackers, cyan = defenders) and all gadgets. **Tab** (hold) opens the scoreboard.
- **Pause / leave:** **Esc** pauses the demo (Settings, Field Manual, Resume or End Demo). **END DEMO** on the watch bar returns to the main menu. At match end you can pick **WATCH AGAIN** or **MAIN MENU**.
- **Difficulty:** the demo uses the bot difficulty selected in Settings (or on the Deployment screen).

### Controls

| Input | Action |
|---|---|
| **W A S D** | Move |
| **Mouse** | Look (pointer lock) |
| **Shift** / **Alt** | Sprint / walk quietly |
| **Ctrl** or **C** | Crouch (toggle) |
| **Space** | Jump |
| **Q** / **E** | Lean left / right |
| **LMB** | Fire (shield: bash; Stim Pistol: heal dart; drone/Wasp: mark or shock dart) |
| **RMB** | Aim down sights |
| **R** | Reload |
| **1 / 2 / Mouse wheel** | Primary / secondary / cycle weapons |
| **3** | Cycle gadgets |
| **G** or **MMB** | Use active gadget |
| **F** | Interact — fortify wall (defend, prep), plant, defuse, pick up defuser |
| **V** | Recon drone (any attacker) / Wasp drone feed (Kestrel) |
| **Tab** (hold) | Scoreboard |
| **Esc** | Pause and release the mouse |
| **F2 / F3 / F4** | Debug (only when debug tools are enabled in Settings): god mode / free camera / spawn bot |

**Watch mode:** **Space** or **left click** next view · **right click** or **←** previous view · **B** next bot POV · **C** next map camera · **Tab** scoreboard · **Esc** pause / end demo. No mouse capture is used.

---

## Operators

Five original operators per side. Ratings are 1–3 and map to max health, move speed and body-shot armor reduction.

### Attackers

| Operator | Role | Primary options | Gadget(s) |
|---|---|---|---|
| **ATLAS** | Breach | VK-77 Carbine, M12 Breacher | **Hardline Charge ×2** — sticks to any wall and blasts a wide hole through hard, soft or reinforced panels. **Breach Pack ×2** — soft-wall charge (drywall, glass, barricades). |
| **KESTREL** | Scout | Viper-9 SMG, VK-77 Carbine | **Wasp Drone ×2** — fast recon drone; LMB fires a shock dart that damages, stuns and marks a target. |
| **BASTION** | Anchor | Aegis Ballistic Shield, Viper-9 SMG | **Aegis Barrier ×1** — tall bulletproof deployable barricade. |
| **EMBER** | Flash | Mk.18 Ranger, SR-7 Marksman | **Flashbang ×2** — blinds enemies with line of sight. **Breach Satchel ×1** — quick soft-wall charge. |
| **VESPER** | Support | LG-60 Bulwark, VK-77 Carbine | **Smoke Canister ×2** — dense smoke screen. **Sentinel Claymore ×1** — directional proximity charge. |

### Defenders

| Operator | Role | Primary options | Gadget(s) | Fortify kits |
|---|---|---|---|---|
| **SNARE** | Trap | Viper-9 SMG, M12 Breacher | **Tripwire Mine ×2** — laser tripwire that detonates on the first enemy to cross it. | 4 |
| **SURGE** | Reinforcer | Kite-45 SMG | **Voltaic Battery ×2** — electrifies a reinforced panel; zaps intruders and destroys breaching charges. | 6 |
| **WATCH** | Intel | Kite-45 SMG, M12 Breacher | **Argus Camera ×3** — sticky camera that marks attackers in its field of view. | 4 |
| **MEND** | Medic | Kite-45 SMG | **Trauma Kit ×2** — heals you 55 HP or a nearby ally under your crosshair. Also carries a **Stim Pistol** secondary. | 4 |
| **HOLDFAST** | Anchor | M12 Breacher, Viper-9 SMG | **Bulwark Shield ×1** — heavy ballistic barricade. **Shock Wire ×2** — slows and damages enemies. **Impact Grenade ×2** — opens soft walls. | 4 |

### Weapons

VK-77 Carbine (AR), Mk.18 Ranger (AR), Viper-9 SMG (SMG), Kite-45 SMG (SMG), M12 Breacher (pump shotgun, 8 pellets), SR-7 Marksman (DMR, scoped), LG-60 Bulwark (LMG, 80-round drum), P-45 Sidearm (pistol), P-45S Whisper (suppressed pistol), Aegis Ballistic Shield (blocks frontal fire, LMB bash), Stim Pistol (healing darts). All stats live in `src/data/weapons.js`.

---

## Map — MERIDIAN ANNEX

A three-storey research annex on a 36 m × 28 m footprint with a central atrium, stairwells in both wings, hard walls, soft drywall, glass partitions and barricade-able doors.

| Site | Floor | Room | Notes |
|---|---|---|---|
| **A** | Ground (level 0) | Vault | East wing, ringed by reinforced walls — hard breach or atrium flank. |
| **B** | Level 1 | Biotech Lab | West wing, drywall core panels — soft breach from the north rooms or the west stairs. |

- **Walls:** soft (drywall) and glass open to bullets, shotguns, breach packs and impacts; hard concrete and reinforced panels need hard breaching or heavy explosives.
- **Reinforcements:** defenders turn wall panels into reinforced ones with Fortify Kits (hold **F** during preparation). Reinforced panels can be electrified by Surge.
- **Barricades:** bots place them on doors during prep; they block movement and sight until destroyed.
- **Floor holes and ramps:** at the atrium, stairwells and the north link; you can drop through open holes.
- **Minimap:** always shows allies; enemies appear briefly when marked by bots, Argus cameras, recon drones or Wasp darts.

All map geometry is data in `src/data/mapData.js`, built procedurally by `src/game/world.js`.

---

## HUD & menus

- **HUD:** health, armor/shield status, operator & role, weapon name / ammo / reserve / reload bar / slots, active gadget with count and description, round timer and phase, team scores with round pips, alive counts, kill feed, minimap with compass and floor label, dynamic crosshair with hit markers (head / kill / shield), interaction prompt with progress bar, kill banner, toasts, death/spectate panel, drone overlay.
- **Scoreboard:** hold **Tab** for both teams sorted by score (K / D / plants / defuses / score).
- **Menus:** Main menu (Deploy, Watch Demo, Field Manual, Settings) → Operator select → Deployment map; pause overlay doubles as the READY-to-capture-mouse screen. In Watch Demo the pause overlay offers Resume or End Demo, and the match-end card offers Watch Again or Main Menu.
- **Settings** (saved in browser `localStorage`): mouse sensitivity, FOV, master volume, SFX volume, graphics quality (Low / Medium / High), bot difficulty (Recruit / Veteran / Elite), debug tools toggle.
- **Field Manual:** in-game controls and round guide.

### Bot difficulty

| Difficulty | Reaction time | Aim error | Damage scale |
|---|---|---|---|
| Recruit | 0.78 s | 2.15° | 0.62× |
| Veteran | 0.52 s | 1.45° | 0.80× |
| Elite | 0.33 s | 0.95° | 0.95× |

---

## Debug tools

Enable **Settings → Debug tools** to show the debug strip under the minimap and unlock shortcuts:

| Control | Effect |
|---|---|
| **F2** / `F2 GOD` | Toggle god mode for the player (no damage taken). |
| **F3** / `F3 FREE CAM` | Detach the camera and fly freely (WASD + Space/Ctrl, mouse look). Press F3 again to return. |
| **F4** / `F4 +BOT` | Spawn an extra enemy bot (up to 5). |

HUD state, collision and navigation checks are also available in the browser console:

```js
__blacksite.game.getHudState()
__blacksite.game.getScoreboard()
__blacksite.world.navReport()   // unreachable nodes / zero-degree nodes
```

---

## Optional assets (GLB models & HDRI)

The default build is self-contained: procedural guns, barricades, textures and a RoomEnvironment IBL. Optional high-quality assets can be dropped in without touching code.

### GLB weapon / prop models

- Folder: `public/assets/models/`
- The build preloads 8 CC0 Quaternius Guns50 gun models (sourced via the [Shooter Asset Library](https://github.com/Touhid-HZ/shooter-asset-library), all CC0). A Kenney barricade doorway GLB is also included in the folder, but it is not preloaded because it references an external palette texture (`Textures/colormap.png`) that is not bundled; barricades are built procedurally.
- Files are loaded by `loadModels()` in `src/game/assets.js` using `GLTFLoader`. Missing files are skipped with a console warning and the procedural fallback is used.
- **Add a new file:**
  1. Put `mygun.glb` in `public/assets/models/`.
  2. Add `'mygun'` to `MODEL_FILES` in `src/game/assets.js`.
  3. On the weapon definition in `src/data/weapons.js`, set `glb: 'mygun'`. The viewmodel builder (`src/game/viewmodel.js`) normalizes it (points down −Z, scaled to gun length, materials brightened) and falls back to the procedural gun when absent.
- Good CC0 sources: [Quaternius](https://quaternius.com/), [Kenney](https://kenney.nl/assets), [Poly Haven models](https://polyhaven.com/models), [Shooter Asset Library](https://github.com/Touhid-HZ/shooter-asset-library).

### HDRI environment

- Place a `.hdr` file at `public/assets/hdri/env.hdr` (sRGB equirectangular, e.g. an indoor or overcast sky HDRI).
- On boot, `main.js` checks for the file and, when present, loads it with `RGBELoader` and converts it to a PMREM environment map via `engine.setOptionalHDRI()`. When absent it is skipped silently.
- Good CC0 sources: [Poly Haven HDRIs](https://polyhaven.com/hdris) (choose 2K or 1K to keep load time low).

### Replacing textures / audio

- Textures are generated in `src/game/textures.js` (`generateTextureLibrary(aniso)`); replace any entry with an image-backed `THREE.CanvasTexture` / `TextureLoader` result.
- All sound is synthesized at runtime in `src/game/audio.js` (no audio files).

---

## Multiplayer extension notes

The game is currently single-player vs bots. `src/net/multiplayer.js` documents a server-authoritative 5v5 design and includes a skeleton `MultiplayerClient`:

- **Model:** a Node.js server owns the simulation (round state machine, defuser, gadgets, damage); clients send input frames only and receive snapshots at ~20–30 Hz plus discrete events.
- **Reuse:** `src/data/*`, the pure physics helpers (`moveCharacter`, `rayAABB`, `spreadDirection`), `game.events` as the outbound event list, `gadgets.getMarkers()` for a coarse gadget snapshot.
- **Client hooks:** forward raw input from `Player._bindInput()`; add `Game.applySnapshot()` / `Game.applyEvent()`; disable `BotController` or let the server drive bots; add a "Play Online" menu entry that joins a room instead of calling `game.startMatch`.
- **Transport options:** plain WebSocket (`ws`), Socket.IO, Colyseus, or WebRTC/PeerJS for host-and-join.
- **Lag handling:** interpolate remote players, predict + reconcile local movement, server-validate plant/defuse timers and shot damage.

---

## Project structure

```
index.html                  canvas, boot overlay, module entry
src/
  main.js                   boot order, settings, pointer lock flow, match loop, debug keys
  style.css                 full UI theme (menus, HUD, overlays, modals)
  data/
    weapons.js              all weapon stats and categories
    operators.js            10 operators, ratings, loadouts, gadgets, bot names
    mapData.js              MERIDIAN ANNEX: sites, ramps, walls, props, nav graph, spawns
  game/
    engine.js               renderer, scene, lights, EffectComposer (bloom, SSAO, grade), quality presets
    assets.js               GLB / HDRI loading and gun normalization
    textures.js             procedural PBR-ish textures and sprites
    physics.js              kinematic character movement, ray tests, spatial grid, spread helpers
    world.js                procedural map build, wall panels, doors, barricades, nav graph, raycasts
    props.js                map prop meshes and collisions
    effects.js              particles, tracers, decals, explosions, flashes, smoke, glass, debris
    audio.js                procedural Web Audio synthesis + positional sound
    viewmodel.js            first-person weapon models (GLB or procedural)
    player.js               local player: input, movement, weapons, recoil, ADS, lean, drone hand-off
    bots.js                 bot AI, perception, navigation, combat, prep tasks, operator models
    gadgets.js              all attacker / defender gadgets and deployables
    game.js                 match orchestration: rounds, defuser, hitscan, damage, scoring, cameras
  ui/
    hud.js                  in-match HUD, minimap, compass, scoreboard, toasts
    menus.js                main menu, operator select, map, pause, settings, manual, match end
  net/
    multiplayer.js          multiplayer design notes + skeleton client (not wired)
public/assets/models/       optional CC0 GLB models
```

---

## Tech & assets

- [Three.js](https://threejs.org/) 0.170 — rendering, post-processing (`EffectComposer`, `UnrealBloomPass`, `SSAOPass`, custom grade pass)
- [Vite](https://vite.dev/) 6 — dev server and build
- Fonts: Barlow Condensed and Inter via `@fontsource`
- All models, textures and sounds are procedural or bundled CC0 assets; no attribution is required for CC0.

---

## Known limitations

- Single-player vs bots only; multiplayer is documented but not implemented.
- One map (MERIDIAN ANNEX).
- Bots use waypoint + line-of-sight navigation (no full navmesh), so they occasionally re-route around destroyed walls.
- No persistent progression, cosmetic unlocks or saving of match history.
- Desktop keyboard + mouse only; there are no touch controls and pointer lock is required.
- Mouse capture must be allowed by the browser for the page (some embedded or private-browsing contexts block it; the pause overlay lets you retry).
