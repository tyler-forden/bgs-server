// Board Game Sandbox — shared engine.
//
// Plain ES-module JavaScript with no build step and no dependencies. The same
// file runs in three places:
//   - the Node local-dev server (local/server.js)
//   - the Cloudflare Worker / Durable Object (worker/)
//   - the end-to-end test (indirectly, through the local server)
//
// THE MODEL (design corrections, Tyler 14 Dec 2026 — see ../component-scope.md,
// "Generic movements; the agent interprets"):
//
//   - The engine knows ONLY generic components (pieces, supplies, zones/grids,
//     counters, markers) and generic movements. There are no per-game
//     definitions, no state machines, no turn enforcement and no win logic
//     anywhere in this file — ever.
//   - A "game" is a table SETUP: a script of generic setup events (add a grid,
//     add two supplies, …) applied when a table is created. The setup says
//     what is on the table, never how a game works.
//   - Anyone at the table can move anything (freedom of play). The ledger
//     records who did it. Interpretation — whose turn it effectively is,
//     whether a move won a game, what the bookkeeping should be — belongs to
//     the players and the AI GM, who reads the ledger and records rulings as
//     `annotation` actions in the same ledger.
//   - Identity is just a username, unique per table. Seats are plain table
//     furniture declared by a setup; claiming one gives movements an author.
//     Seating is TABLE ADMIN, not a turn: a claim is recorded as a standalone
//     single-action admin entry in the ledger and never opens or closes a
//     turn entry.
//   - A table may optionally be GM-RUN (chosen at creation, with a named GM
//     username and a free-text game brief — the rules context a GM agent is
//     handed). On a GM table, a non-GM player's movements collect into a
//     PENDING turn entry that only that player and the GM can see; the
//     public state does not change until the GM approves the entry (its
//     actions then fold into the public state as a normal ledger entry) or
//     rejects it (with an explanatory annotation, visible to player + GM
//     only). Only seated players may move pieces on a GM table, and only
//     the player named by the generic `current_turn` marker — which the GM
//     sets to pass play — may submit movements. The GM's own movements and
//     annotations are rulings and land immediately. Two protections keep
//     those rulings durable: while a submitted turn awaits approval, play
//     is with the GM and no other player may move or submit at all; and
//     undo on a GM table is the GM's alone, so a player cannot revert a
//     ruling (or an approved turn) and resurrect an earlier marker. None
//     of this is game logic: approval is a generic entry status, the
//     marker stays opaque, and open (non-GM) tables keep the free
//     behaviour exactly.
//
// PERSISTENCE — "ledger + current state", NOT full event sourcing:
//
//   - The table's CURRENT STATE is a first-class stored object, updated
//     incrementally as each movement is appended, persisted alongside the
//     ledger, and served directly on reads. Reads NEVER fold/replay the log.
//   - The LEDGER is a list of PER-TURN entries (see below). It exists for
//     history, catch-up ("actions since N"), replay-for-humans, per-turn
//     verification by the AI GM, and undo — not as the read path for state.
//
// THE LEDGER — entries are PER TURN, not one flat entry per movement:
//
//   entry = {
//     seq,          // entry index in the ledger
//     actor,        // the username whose turn this entry records (or the GM,
//                   // or "setup" for the setup script's entry)
//     prevState,    // SNAPSHOT of the table state as it was when this entry
//                   // opened — stored, not derived
//     actions,      // the generic movements that actor carried out this turn
//     openedAt, closedAt, closedBy, open
//   }
//
//   - During a turn, movements apply to the current state LIVE (others can
//     watch) while being collected into the currently open entry.
//   - An action from a different actor than the open entry's closes that
//     entry and opens a new one for them. `end_turn` (an API control, not a
//     movement) closes the open entry without opening the next — the next
//     action opens it, with prevState = the state at that moment.
//   - GM bookkeeping between rounds is just a GM entry of the same shape.
//   - The current-turn marker (markers.current_turn) is a generic marker set
//     by players/GM; it effectively points at whose entry is open. The engine
//     stores it and NEVER interprets it.
//   - Because every entry carries its prevState, an entry is a self-contained
//     unit for the GM to interpret/verify, a per-turn diff for replay, and
//     the natural UNDO unit: reverting an entry = restore its prevState and
//     drop the entry.

// ---------------------------------------------------------------------------
// The generic movement vocabulary — the whole language of the sandbox
// ---------------------------------------------------------------------------

export const EVENT_TYPES = new Set([
  'component_added', // { component } — a board, grid, zone, supply or counter appears
  'piece_spawned', //   { fromSupply?, piece?, pieceId?, to } — a piece appears
  'piece_moved', //     { pieceId, to } — engine records "from" into the action
  'piece_removed', //   { pieceId } — engine records "from" into the action
  'counter_changed', // { counterId, delta } or { counterId, value }
  'marker_set', //      { key, value } — generic key/value table marker; the
  //                      engine stores it and NEVER interprets it
  'annotation', //      { text } — a free-text ruling/note by a username; this
  //                      is how the AI GM records what movements mean
  'seat_claimed', //    { seat, username } — identity bookkeeping only
]);

const COMPONENT_KINDS = new Set(['board', 'grid', 'zone', 'supply', 'counter']);

// Movement types that physically change the table. On a GM-run table these
// require the actor to hold a claimed seat (see appendAction).
const SEAT_GATED_TYPES = new Set([
  'piece_spawned',
  'piece_moved',
  'piece_removed',
  'counter_changed',
]);

// Table configuration, chosen at creation and held on the runtime — it is
// NOT part of the game state and no movement can change it. `gm` tables are
// GM-run; `gmUsername` names the approver; `brief` is the free-text rules
// context (which game, house rules, GM duties) served back on state reads.
function normaliseConfig(config) {
  if (!config || !config.gm) return { gm: false, gmUsername: null, brief: null };
  return {
    gm: true,
    gmUsername: config.gmUsername || null,
    brief: typeof config.brief === 'string' && config.brief ? config.brief : null,
  };
}

function holdsSeat(state, username) {
  return Object.values(state.seats).some((s) => s.username === username);
}

// ---------------------------------------------------------------------------
// Setup validation — a setup is data: { id, name, seats?, events: [...] }
// where events are generic movements (the setup script).
// ---------------------------------------------------------------------------

export function validateSetup(setup) {
  const errors = [];
  if (!setup || typeof setup !== 'object') return ['setup must be an object'];
  if (!setup.id) errors.push('missing "id"');
  if (!setup.name) errors.push('missing "name"');
  if (setup.seats != null) {
    if (!Array.isArray(setup.seats)) {
      errors.push('"seats" must be an array of { id, label }');
    } else {
      const seen = new Set();
      for (const s of setup.seats) {
        if (!s.id) errors.push('every seat needs an "id"');
        if (seen.has(s.id)) errors.push(`duplicate seat id "${s.id}"`);
        seen.add(s.id);
      }
    }
  }
  if (!Array.isArray(setup.events)) {
    errors.push('"events" must be an array of generic setup movements');
    return errors;
  }
  // Validate the script by dry-running it against a scratch state.
  const scratch = createEmptyState(setup, 'validate');
  setup.events.forEach((ev, i) => {
    if (!ev || !EVENT_TYPES.has(ev.type)) {
      errors.push(`setup event ${i}: unknown type "${ev && ev.type}"`);
      return;
    }
    const res = applyEvent(scratch, {
      type: ev.type,
      actor: 'setup',
      payload: structuredClone(ev.payload || {}),
    });
    if (!res.ok) errors.push(`setup event ${i} (${ev.type}): ${res.error}`);
  });
  return errors;
}

// ---------------------------------------------------------------------------
// State — the first-class current state of a table
// ---------------------------------------------------------------------------

export function createEmptyState(setup, tableId) {
  const seats = {};
  for (const s of setup.seats || []) {
    seats[s.id] = { id: s.id, label: s.label || s.id, username: null };
  }
  return {
    tableId,
    setupId: setup.id,
    setupName: setup.name,
    seats, //        seatId -> { id, label, username|null }
    components: {}, // componentId -> component (+ runtime: supply.remaining, counter.value)
    pieces: {}, //     pieceId -> { ...prototype fields, id, label, kind, fromSupply, location }
    markers: {}, //    key -> value (opaque to the engine)
    pieceSeq: 0, //    counter for generated piece ids
    eventCount: 0, //  total movements applied (== number of actions in the ledger)
  };
}

const fail = (error) => ({ ok: false, error });

function describeLocation(state, loc) {
  const comp = state.components[loc.component];
  const name = comp ? comp.label || comp.id : loc.component;
  if (comp && comp.kind === 'grid' && Number.isInteger(loc.cell)) {
    return `${name} cell ${loc.cell + 1}`;
  }
  return name;
}

// Structural check only: the target exists and can physically hold a piece.
// Occupancy, ownership and "is this a legal move" are NOT checked — ever.
function checkLocation(state, loc) {
  if (!loc || typeof loc !== 'object' || !loc.component) {
    return 'location needs a "component"';
  }
  const comp = state.components[loc.component];
  if (!comp) return `unknown component "${loc.component}"`;
  if (comp.kind === 'supply' || comp.kind === 'counter' || comp.kind === 'board') {
    return `pieces cannot be placed in a ${comp.kind} ("${comp.id}")`;
  }
  if (comp.kind === 'grid') {
    if (!Number.isInteger(loc.cell) || loc.cell < 0 || loc.cell >= comp.rows * comp.cols) {
      return `cell ${loc.cell} is out of range for grid "${comp.id}"`;
    }
  }
  return null;
}

// Applies ONE generic movement to `state` (mutating it). Returns { ok, text? }
// or { ok: false, error }. May enrich `event.payload` (resolved pieceId,
// "from" locations) so the stored ledger action is self-contained for the
// GM's interpretation. This is the only function that changes state.
export function applyEvent(state, event) {
  const type = event.type;
  const payload = event.payload || (event.payload = {});
  const actor = event.actor || 'someone';

  // --- component_added ------------------------------------------------------
  if (type === 'component_added') {
    const c = payload.component;
    if (!c || !c.id) return fail('component_added needs a component with an "id"');
    if (!COMPONENT_KINDS.has(c.kind)) {
      return fail(`unknown component kind "${c.kind}" (board | grid | zone | supply | counter)`);
    }
    if (c.kind === 'board') {
      // A board is a display surface other components are placed on (each
      // placed component carries its own `at: { x, y, w, h }`, in board
      // units). The engine records the surface's size and nothing more:
      // placement is presentation data — no movement targets a board and
      // no rule ever reads the geometry back.
      if (
        typeof c.width !== 'number' || typeof c.height !== 'number' ||
        !(c.width > 0) || !(c.height > 0)
      ) {
        return fail(`board "${c.id}" needs positive numeric "width" and "height" (in board units)`);
      }
    }
    if (state.components[c.id]) return fail(`component "${c.id}" already exists`);
    const comp = { ...c, label: c.label || c.id };
    if (c.kind === 'grid') {
      if (!Number.isInteger(c.rows) || !Number.isInteger(c.cols) || c.rows < 1 || c.cols < 1) {
        return fail(`grid "${c.id}" needs positive integer "rows" and "cols"`);
      }
    }
    if (c.kind === 'supply') {
      if (c.pieces != null) {
        // A STACK supply: a pile of DISTINCT prototypes (a deck of cards is
        // the obvious shape). `piece` remains the display prototype — the
        // deck's back, shown in the supply row — while spawning draws the
        // top prototype off `pieces`. The engine never looks inside the
        // prototypes; it just deals them in order.
        if (!Array.isArray(c.pieces) || c.pieces.length === 0) {
          return fail(`supply "${c.id}" has a "pieces" stack that is not a non-empty array`);
        }
        for (const p of c.pieces) {
          if (!p || !p.label) {
            return fail(`supply "${c.id}": every prototype in the "pieces" stack needs a "label"`);
          }
        }
        if (!c.piece || !c.piece.label) {
          return fail(`supply "${c.id}" needs a "piece" with a "label" (the stack's display/back prototype)`);
        }
        comp.remaining = c.pieces.length;
      } else {
        if (!c.piece || !c.piece.label) return fail(`supply "${c.id}" needs a "piece" with a "label"`);
        if (!Number.isInteger(c.count) || c.count < 1) {
          return fail(`supply "${c.id}" needs a positive integer "count"`);
        }
        comp.remaining = c.count;
      }
    }
    if (c.kind === 'counter') {
      comp.value = typeof c.value === 'number' ? c.value : 0;
    }
    state.components[c.id] = comp;
    state.eventCount++;
    return { ok: true, text: `added ${c.kind} "${comp.label}"` };
  }

  // --- piece_spawned ----------------------------------------------------------
  if (type === 'piece_spawned') {
    let proto;
    let fromSupply = null;
    if (payload.fromSupply) {
      const sup = state.components[payload.fromSupply];
      if (!sup || sup.kind !== 'supply') {
        return fail(`unknown supply "${payload.fromSupply}"`);
      }
      if (sup.remaining <= 0) return fail(`supply "${sup.id}" is empty`);
      if (Array.isArray(sup.pieces)) {
        // Stack supply: deal the top prototype (the stack's last element).
        proto = sup.pieces[sup.pieces.length - 1];
      } else {
        proto = sup.piece;
      }
      fromSupply = sup.id;
    } else if (payload.piece && payload.piece.label) {
      proto = payload.piece;
    } else {
      return fail('piece_spawned needs "fromSupply" or a "piece" with a "label"');
    }
    const locErr = checkLocation(state, payload.to);
    if (locErr) return fail(locErr);
    const pieceId = payload.pieceId || `p${state.pieceSeq + 1}`;
    if (state.pieces[pieceId]) return fail(`piece "${pieceId}" already exists`);
    // Keep generated-id numbering monotonic even when ids arrive explicitly
    // (e.g. folding a recorded action), so state folds deterministically.
    const m = /^p(\d+)$/.exec(pieceId);
    if (m) state.pieceSeq = Math.max(state.pieceSeq, Number(m[1]));
    if (fromSupply) {
      const sup = state.components[fromSupply];
      if (Array.isArray(sup.pieces)) {
        sup.pieces.pop();
        sup.remaining = sup.pieces.length;
      } else {
        sup.remaining--;
      }
    }
    // The spawned piece carries the prototype's fields as its own: the
    // prototype is data (label, kind, plus any asset spec — image, colour —
    // and any other fields a setup declared, e.g. a card's bonus/points/
    // cost). The engine copies them opaquely and never interprets them;
    // they exist so the renderer (and the GM) can see what the piece is.
    state.pieces[pieceId] = {
      ...structuredClone(proto),
      id: pieceId,
      label: proto.label,
      kind: proto.kind || null,
      fromSupply,
      location: payload.to,
    };
    payload.pieceId = pieceId; // enrich: the ledger names the piece it created
    state.eventCount++;
    return {
      ok: true,
      text: `${actor} spawned ${proto.label} → ${describeLocation(state, payload.to)}`,
    };
  }

  // --- piece_moved --------------------------------------------------------------
  if (type === 'piece_moved') {
    const piece = state.pieces[payload.pieceId];
    if (!piece) return fail(`unknown piece "${payload.pieceId}"`);
    const locErr = checkLocation(state, payload.to);
    if (locErr) return fail(locErr);
    const from = piece.location;
    payload.from = from; // enrich: the ledger records where it came from
    piece.location = payload.to;
    state.eventCount++;
    return {
      ok: true,
      text: `${actor} moved ${piece.label} from ${describeLocation(state, from)} to ${describeLocation(state, payload.to)}`,
    };
  }

  // --- piece_removed ------------------------------------------------------------
  if (type === 'piece_removed') {
    const piece = state.pieces[payload.pieceId];
    if (!piece) return fail(`unknown piece "${payload.pieceId}"`);
    payload.from = piece.location; // enrich
    if (piece.fromSupply && state.components[piece.fromSupply]) {
      const sup = state.components[piece.fromSupply];
      if (Array.isArray(sup.pieces)) {
        // Stack supply: the piece goes back on top of the stack. Its own
        // fields (minus the runtime bookkeeping) ARE its prototype.
        const { id, fromSupply, location, ...proto } = piece;
        sup.pieces.push(proto);
        sup.remaining = sup.pieces.length;
      } else {
        sup.remaining++;
      }
    }
    delete state.pieces[piece.id];
    state.eventCount++;
    return {
      ok: true,
      text: `${actor} removed ${piece.label} from ${describeLocation(state, payload.from)}`,
    };
  }

  // --- counter_changed ------------------------------------------------------------
  if (type === 'counter_changed') {
    const comp = state.components[payload.counterId];
    if (!comp || comp.kind !== 'counter') {
      return fail(`unknown counter "${payload.counterId}"`);
    }
    let next;
    if (typeof payload.value === 'number') next = payload.value;
    else if (typeof payload.delta === 'number') next = comp.value + payload.delta;
    else return fail('counter_changed needs a numeric "delta" or "value"');
    // A counter's declared min/max are physical properties of the component
    // (like a score track ending), so the value is clamped into them.
    if (typeof comp.min === 'number') next = Math.max(comp.min, next);
    if (typeof comp.max === 'number') next = Math.min(comp.max, next);
    const was = comp.value;
    comp.value = next;
    state.eventCount++;
    return {
      ok: true,
      text:
        typeof payload.value === 'number'
          ? `${actor} set counter "${comp.label}" to ${next} (was ${was})`
          : `${actor} changed counter "${comp.label}" by ${payload.delta > 0 ? '+' : ''}${payload.delta} → ${next}`,
    };
  }

  // --- marker_set -------------------------------------------------------------------
  if (type === 'marker_set') {
    if (typeof payload.key !== 'string' || !payload.key) {
      return fail('marker_set needs a string "key"');
    }
    if (!('value' in payload)) return fail('marker_set needs a "value"');
    state.markers[payload.key] = payload.value;
    state.eventCount++;
    return {
      ok: true,
      text: `${actor} set marker ${payload.key} = ${JSON.stringify(payload.value)}`,
    };
  }

  // --- annotation ---------------------------------------------------------------------
  if (type === 'annotation') {
    if (typeof payload.text !== 'string' || !payload.text.trim()) {
      return fail('annotation needs a non-empty "text"');
    }
    state.eventCount++;
    // The annotation text IS the log text — a ruling/note in the author's words.
    return { ok: true, text: payload.text };
  }

  // --- seat_claimed ---------------------------------------------------------------------
  if (type === 'seat_claimed') {
    const { seat, username } = payload;
    if (!username) return fail('seat_claimed needs a username');
    if (!state.seats[seat]) return fail(`unknown seat "${seat}"`);
    if (state.seats[seat].username) {
      return fail(`seat ${seat} is already claimed by ${state.seats[seat].username}`);
    }
    const holder = Object.values(state.seats).find((s) => s.username === username);
    if (holder) {
      return fail(`username "${username}" already holds seat ${holder.id} at this table`);
    }
    state.seats[seat].username = username;
    state.eventCount++;
    return { ok: true, text: `${username} claimed seat ${seat} (${state.seats[seat].label})` };
  }

  return fail(`unknown event type "${type}"`);
}

// ---------------------------------------------------------------------------
// Runtime: stored current state + per-turn ledger + idempotency keys
// ---------------------------------------------------------------------------

function newEntry(runtime, actor, at) {
  return {
    seq: runtime.entries.length,
    actor,
    prevState: structuredClone(runtime.state), // snapshot at the moment the turn opens
    actions: [],
    openedAt: at,
    closedAt: null,
    closedBy: null,
    open: true,
  };
}

function closeEntry(runtime, entry, actor, at) {
  entry.closedAt = at;
  entry.closedBy = actor;
  entry.open = false;
  if (runtime.openEntry === entry) runtime.openEntry = null;
}

// Creates a runtime for a new table: an empty current state with the setup
// script applied. The setup movements form the ledger's first entry (actor
// "setup"), closed immediately — the script is a completed turn of setup.
export function createRuntime(setup, tableId, config) {
  const runtime = {
    setup,
    config: normaliseConfig(config),
    state: createEmptyState(setup, tableId),
    entries: [],
    openEntry: null,
    pending: [], // GM tables: pending/rejected turn entries (not public)
    nextPendingSeq: 1,
    pendingVersion: 0, // bumped on any pending mutation (poll change signal)
    idem: {},
    nextActionSeq: 0,
  };
  for (const ev of setup.events || []) {
    const r = appendAction(runtime, { type: ev.type, actor: 'setup', payload: ev.payload || {} });
    if (!r.ok) throw new Error(`setup "${setup.id}" failed at "${ev.type}": ${r.error}`);
  }
  if (runtime.openEntry) closeEntry(runtime, runtime.openEntry, 'setup', Date.now());
  return runtime;
}

// Restores a runtime from persisted parts. The stored CURRENT STATE is used
// as-is — restoring never replays the ledger.
export function restoreRuntime(setup, saved) {
  const entries = saved.entries || [];
  return {
    setup,
    // Tables persisted before GM tables existed have no config/pending —
    // they restore as open tables with nothing pending.
    config: normaliseConfig(saved.config),
    state: saved.state,
    entries,
    openEntry: entries.find((e) => e.open) || null,
    pending: saved.pending || [],
    nextPendingSeq: saved.nextPendingSeq || 1,
    pendingVersion: saved.pendingVersion || 0,
    idem: saved.idem || {},
    nextActionSeq: saved.nextActionSeq || 0,
  };
}

// Appends a seat claim as a standalone ADMIN entry: a single-action ledger
// entry, opened and closed in the same instant, which never opens or closes
// a turn entry and never disturbs the currently open one. Seating is table
// admin on every table (open or GM-run) — it is how a username becomes a
// player, not a move in a game.
function appendAdminAction(runtime, input, key, at) {
  const actor = input.actor;
  const action = {
    seq: runtime.nextActionSeq,
    entrySeq: runtime.entries.length,
    id: key || `evt-${runtime.nextActionSeq}`,
    key,
    type: input.type,
    actor,
    payload: structuredClone(input.payload || {}),
    at,
  };
  const draft = structuredClone(runtime.state);
  const res = applyEvent(draft, action);
  if (!res.ok) return { ok: false, error: res.error };
  action.text = res.text;
  const entry = {
    seq: runtime.entries.length,
    actor,
    prevState: structuredClone(runtime.state),
    actions: [action],
    openedAt: at,
    closedAt: at,
    closedBy: actor,
    open: false,
    admin: true,
  };
  runtime.entries.push(entry);
  runtime.state = draft;
  runtime.nextActionSeq++;
  if (key) runtime.idem[key] = { actionSeq: action.seq, entrySeq: entry.seq };
  return { ok: true, seq: action.seq, entrySeq: entry.seq, admin: true };
}

// Appends a movement to the actor's PENDING turn entry on a GM-run table.
// The movement is validated against the pending turn's own draft state (its
// prevState plus the actions it already holds — the same fold the GM will
// verify), and the PUBLIC state is not touched: nothing here is visible to
// anyone but the actor and the GM until the GM approves the entry. Pending
// actions carry no public seq yet — they are stamped with global seqs only
// when approval folds them into the public ledger.
function appendPendingAction(runtime, input, key, at) {
  const actor = input.actor;
  let pending = runtime.pending.find((p) => p.actor === actor && p.status === 'pending');
  if (pending && !pending.open) {
    return fail(
      'your previous turn is still waiting for GM approval — you cannot add movements until the GM approves or rejects it'
    );
  }
  let created = false;
  if (!pending) {
    pending = {
      id: `pending-${runtime.nextPendingSeq++}`,
      actor,
      prevState: structuredClone(runtime.state),
      actions: [],
      openedAt: at,
      closedAt: null,
      closedBy: null,
      open: true,
      status: 'pending',
    };
    runtime.pending.push(pending);
    created = true;
  }
  const draft = replayEntry(pending);
  const action = {
    seq: null,
    entrySeq: null,
    pendingId: pending.id,
    id: key || `evt-${pending.id}-${pending.actions.length}`,
    key,
    type: input.type,
    actor,
    payload: structuredClone(input.payload || {}),
    at,
  };
  const res = applyEvent(draft, action);
  if (!res.ok) {
    if (created) {
      runtime.pending.splice(runtime.pending.indexOf(pending), 1);
      runtime.nextPendingSeq--;
    }
    return { ok: false, error: res.error };
  }
  action.text = res.text;
  pending.actions.push(action);
  runtime.pendingVersion++;
  if (key) runtime.idem[key] = { pendingId: pending.id, actionIndex: pending.actions.length - 1 };
  return { ok: true, pending: true, pendingId: pending.id, seq: null, entrySeq: null };
}

// Appends one generic movement. Input: { type, actor, payload, idempotencyKey, at? }.
//
// On an open table (and for the GM on a GM table) the movement is applied to
// the current state live, and collected into the open ledger entry: if no
// entry is open, or the open entry belongs to a different actor, the open
// entry is closed and a new entry opens for this actor (its prevState is the
// state before this movement). Seat claims are admin entries (above), and
// non-GM movements on a GM table go to a pending entry (above). Returns
// { ok, seq (global action seq), entrySeq, duplicate } — or, for a pending
// append, { ok, pending: true, pendingId } — or { ok:false, error }.
// A repeated idempotencyKey returns the original result without re-applying.
export function appendAction(runtime, input) {
  const key = input.idempotencyKey || null;
  if (key && runtime.idem[key]) {
    const rec = runtime.idem[key];
    if (rec.actionSeq != null) {
      return { ok: true, duplicate: true, seq: rec.actionSeq, entrySeq: rec.entrySeq };
    }
    if (rec.pendingId) {
      return { ok: true, duplicate: true, pending: true, pendingId: rec.pendingId, seq: null, entrySeq: null };
    }
  }
  if (!EVENT_TYPES.has(input.type)) {
    return fail(`unknown event type "${input.type}"`);
  }
  if (!input.actor) return fail('an action needs an "actor" (a username)');
  const actor = input.actor;
  const at = input.at || Date.now();

  // Seating is table admin, never a turn — on every table.
  if (input.type === 'seat_claimed') {
    return appendAdminAction(runtime, input, key, at);
  }

  // GM-run table, non-GM actor: gate, then collect into a pending turn.
  const cfg = runtime.config;
  if (cfg && cfg.gm && actor !== cfg.gmUsername && actor !== 'setup') {
    if (SEAT_GATED_TYPES.has(input.type) && !holdsSeat(runtime.state, actor)) {
      return fail(`"${actor}" holds no seat at this table — claim a seat before moving pieces`);
    }
    // While a submitted turn is waiting for the GM, play is WITH the GM:
    // no other player may start drafting movements, whatever the turn
    // marker currently says. (The marker alone is not a sufficient gate —
    // it is data, and a stale or reverted marker must not be able to open
    // a second front while a ruling is outstanding. The pending turn's own
    // actor is handled inside appendPendingAction, with its own message.)
    const awaiting = runtime.pending.find(
      (p) => p.status === 'pending' && !p.open && p.actor !== actor
    );
    if (awaiting) {
      return fail(
        `${awaiting.actor}'s turn is waiting for GM approval — no movements until the GM approves or rejects it`
      );
    }
    const current = runtime.state.markers.current_turn;
    if (!current) {
      return fail('the GM has not passed play to anyone yet — no movements until the GM sets whose turn it is');
    }
    if (current !== actor) {
      return fail(`not your turn — the GM has passed play to ${current}`);
    }
    return appendPendingAction(runtime, input, key, at);
  }

  // Entry bookkeeping — rolled back if the movement itself is rejected, so a
  // failed movement never opens or closes a turn.
  const prevOpen = runtime.openEntry;
  const prevOpenFields = prevOpen
    ? { closedAt: prevOpen.closedAt, closedBy: prevOpen.closedBy, open: prevOpen.open }
    : null;
  let entry = prevOpen;
  let openedNew = false;
  if (!entry || entry.actor !== actor) {
    if (entry) closeEntry(runtime, entry, actor, at);
    entry = newEntry(runtime, actor, at);
    runtime.entries.push(entry);
    runtime.openEntry = entry;
    openedNew = true;
  }

  const action = {
    seq: runtime.nextActionSeq,
    entrySeq: entry.seq,
    id: key || `evt-${runtime.nextActionSeq}`,
    key,
    type: input.type,
    actor,
    payload: structuredClone(input.payload || {}),
    at,
  };
  const draft = structuredClone(runtime.state);
  const res = applyEvent(draft, action);
  if (!res.ok) {
    if (openedNew) {
      runtime.entries.pop();
      runtime.openEntry = prevOpen;
    }
    if (prevOpen && prevOpenFields) Object.assign(prevOpen, prevOpenFields);
    return { ok: false, error: res.error };
  }
  action.text = res.text;
  entry.actions.push(action);
  runtime.state = draft;
  runtime.nextActionSeq++;
  if (key) runtime.idem[key] = { actionSeq: action.seq, entrySeq: entry.seq };
  return { ok: true, seq: action.seq, entrySeq: entry.seq };
}

// end_turn — an API control, not a movement: closes the open entry (if any).
// The next action opens the next entry. Idempotent per idempotencyKey.
// On a GM-run table, a non-GM player's end_turn instead SUBMITS their
// pending turn: the pending entry closes to further movements and waits for
// the GM's approval or rejection.
export function endTurn(runtime, input = {}) {
  const key = input.idempotencyKey || null;
  if (key && runtime.idem[key]) {
    const rec = runtime.idem[key];
    if (rec.endTurn != null) {
      return { ok: true, duplicate: true, closedEntrySeq: rec.endTurn, closedPendingId: null };
    }
    if (rec.endTurnPending) {
      return { ok: true, duplicate: true, closedEntrySeq: null, closedPendingId: rec.endTurnPending };
    }
  }
  const cfg = runtime.config;
  if (cfg && cfg.gm && input.actor && input.actor !== cfg.gmUsername) {
    const pending = runtime.pending.find(
      (p) => p.actor === input.actor && p.status === 'pending' && p.open
    );
    if (!pending) return { ok: true, closedEntrySeq: null, closedPendingId: null };
    // Submitting is a movement of play too: while another player's turn is
    // waiting for the GM, this draft cannot be submitted either (it could
    // only have been drafted before that turn landed — e.g. play was
    // passed on mid-draft). The draft itself is kept, untouched.
    const awaiting = runtime.pending.find(
      (p) => p.status === 'pending' && !p.open && p.actor !== input.actor
    );
    if (awaiting) {
      return fail(
        `${awaiting.actor}'s turn is waiting for GM approval — your turn cannot be submitted until the GM approves or rejects it`
      );
    }
    pending.open = false;
    pending.closedAt = input.at || Date.now();
    pending.closedBy = input.actor;
    runtime.pendingVersion++;
    if (key) runtime.idem[key] = { endTurnPending: pending.id };
    return { ok: true, closedEntrySeq: null, closedPendingId: pending.id };
  }
  const entry = runtime.openEntry;
  if (!entry) return { ok: true, closedEntrySeq: null, closedPendingId: null };
  closeEntry(runtime, entry, input.actor || null, input.at || Date.now());
  if (key) runtime.idem[key] = { endTurn: entry.seq };
  return { ok: true, closedEntrySeq: entry.seq, closedPendingId: null };
}

// approve_turn — a GM control (API operation, not a movement): the named
// pending entry becomes public. Its actions are re-applied onto the CURRENT
// public state (GM rulings may have landed since the turn was submitted;
// if an action no longer applies, approval fails and the entry stays
// pending) and stamped with global seqs, and the entry joins the public
// ledger as a normal closed entry — the per-turn unit everyone can see,
// verify and replay. Only the table's GM may approve.
export function approveTurn(runtime, input = {}) {
  const idemKey = input.idempotencyKey || null;
  if (idemKey && runtime.idem[idemKey] && runtime.idem[idemKey].approveTurn != null) {
    return {
      ok: true,
      duplicate: true,
      approvedEntrySeq: runtime.idem[idemKey].approveTurn,
      approvedPendingId: runtime.idem[idemKey].approvedPendingId,
    };
  }
  const cfg = runtime.config;
  if (!cfg || !cfg.gm) return fail('this table is not GM-run — there are no pending turns to approve');
  if (!input.actor) return fail('approve_turn needs the GM\'s username as "actor"');
  if (input.actor !== cfg.gmUsername) {
    return fail(`only the GM (${cfg.gmUsername}) can approve turns at this table`);
  }
  const idx = runtime.pending.findIndex((p) => p.id === input.pendingId && p.status === 'pending');
  if (idx < 0) return fail(`no pending turn "${input.pendingId}" awaiting approval`);
  const pending = runtime.pending[idx];
  const at = input.at || Date.now();

  const draft = structuredClone(runtime.state);
  const actions = [];
  for (const pa of pending.actions) {
    const action = structuredClone(pa);
    delete action.pendingId;
    action.seq = runtime.nextActionSeq + actions.length;
    const res = applyEvent(draft, action);
    if (!res.ok) {
      return fail(`cannot approve ${pending.id}: "${pa.type}" no longer applies — ${res.error}`);
    }
    action.text = res.text;
    actions.push(action);
  }
  // The only public entry that can be open on a GM table is the GM's own;
  // close it first so the approved entry lands as the next clean segment.
  if (runtime.openEntry) closeEntry(runtime, runtime.openEntry, input.actor, at);
  const entry = {
    seq: runtime.entries.length,
    actor: pending.actor,
    prevState: structuredClone(runtime.state),
    actions,
    openedAt: pending.openedAt,
    closedAt: at,
    closedBy: input.actor,
    open: false,
    approvedFrom: pending.id,
  };
  for (const a of actions) a.entrySeq = entry.seq;
  runtime.entries.push(entry);
  runtime.state = draft;
  runtime.nextActionSeq += actions.length;
  for (const a of actions) {
    if (a.key != null) runtime.idem[a.key] = { actionSeq: a.seq, entrySeq: entry.seq };
  }
  runtime.pending.splice(idx, 1);
  runtime.pendingVersion++;
  if (idemKey) runtime.idem[idemKey] = { approveTurn: entry.seq, approvedPendingId: pending.id };
  return { ok: true, approvedEntrySeq: entry.seq, approvedPendingId: pending.id };
}

// reject_turn — a GM control: the named pending entry is marked rejected
// and stays visible to its actor and the GM only; it never enters the
// public ledger or state. A reason is required, recorded as an annotation
// action inside the rejected entry itself (the existing annotation
// mechanism) so the player can see what to fix exactly where they see the
// rejected turn.
export function rejectTurn(runtime, input = {}) {
  const idemKey = input.idempotencyKey || null;
  if (idemKey && runtime.idem[idemKey] && runtime.idem[idemKey].rejectTurn) {
    return { ok: true, duplicate: true, rejectedPendingId: runtime.idem[idemKey].rejectTurn };
  }
  const cfg = runtime.config;
  if (!cfg || !cfg.gm) return fail('this table is not GM-run — there are no pending turns to reject');
  if (!input.actor) return fail('reject_turn needs the GM\'s username as "actor"');
  if (input.actor !== cfg.gmUsername) {
    return fail(`only the GM (${cfg.gmUsername}) can reject turns at this table`);
  }
  if (typeof input.text !== 'string' || !input.text.trim()) {
    return fail('reject_turn needs a "text" explaining why — the player needs to know what to fix');
  }
  const pending = runtime.pending.find((p) => p.id === input.pendingId && p.status === 'pending');
  if (!pending) return fail(`no pending turn "${input.pendingId}" awaiting approval`);
  const at = input.at || Date.now();
  pending.status = 'rejected';
  pending.open = false;
  pending.closedAt = at;
  pending.closedBy = input.actor;
  pending.rejection = { by: input.actor, text: input.text, at };
  pending.actions.push({
    seq: null,
    entrySeq: null,
    pendingId: pending.id,
    id: `evt-${pending.id}-rejection`,
    key: null,
    type: 'annotation',
    actor: input.actor,
    payload: { text: input.text },
    at,
    text: input.text,
  });
  runtime.pendingVersion++;
  if (idemKey) runtime.idem[idemKey] = { rejectTurn: pending.id };
  return { ok: true, rejectedPendingId: pending.id };
}

// Reverts the most recent ledger entry (the open one if there is one, else
// the last closed one): the current state becomes that entry's prevState and
// the entry is dropped. This is the per-turn undo the prevState snapshots
// exist for. The table setup entry cannot be undone.
//
// On a GM-run table undo is the GM's alone. A GM's entries are rulings —
// approvals, annotations, pass-play markers — and an approved turn is a
// published fact of the game; if any player could revert the latest entry,
// a player could silently un-publish a ruling and resurrect the previous
// turn marker (state, ledger and marker all restore from the entry's
// prevState). Open tables keep the free behaviour: anyone may undo, as
// with every other movement there.
export function undoLastEntry(runtime, input = {}) {
  const cfg = runtime.config;
  if (cfg && cfg.gm) {
    if (!input.actor) {
      return fail('undo at a GM-run table needs the GM\'s username as "actor"');
    }
    if (input.actor !== cfg.gmUsername) {
      return fail(
        `only the GM (${cfg.gmUsername}) can undo at this table — GM rulings and approved turns stand unless the GM reverts them`
      );
    }
  }
  const target = runtime.openEntry || runtime.entries[runtime.entries.length - 1];
  if (!target) return fail('nothing to undo — the ledger is empty');
  if (target.actor === 'setup' && runtime.entries.length === 1) {
    return fail('the table setup cannot be undone');
  }
  runtime.entries.splice(runtime.entries.indexOf(target), 1);
  runtime.state = structuredClone(target.prevState);
  runtime.openEntry = null;
  runtime.nextActionSeq = runtime.entries.reduce((n, e) => n + e.actions.length, 0);
  // Rebuild the idempotency map from the surviving actions (end_turn records
  // are dropped — re-ending a turn after an undo is a fresh operation).
  // Pending entries (GM tables) are not undoable and keep their records.
  runtime.idem = {};
  for (const e of runtime.entries) {
    for (const a of e.actions) {
      if (a.key != null) runtime.idem[a.key] = { actionSeq: a.seq, entrySeq: e.seq };
    }
  }
  for (const p of runtime.pending || []) {
    p.actions.forEach((a, i) => {
      if (a.key != null) runtime.idem[a.key] = { pendingId: p.id, actionIndex: i };
    });
  }
  return { ok: true, revertedEntrySeq: target.seq };
}

// Folds one entry's actions over its prevState, returning the state that
// entry produced. The GM/verifier's basic check: for the final entry this
// must reproduce the table's stored current state exactly, and for any other
// entry it must reproduce the NEXT entry's prevState.
export function replayEntry(entry) {
  const state = structuredClone(entry.prevState);
  for (const action of entry.actions) {
    const res = applyEvent(state, structuredClone(action));
    if (!res.ok) {
      throw new Error(`replay of entry ${entry.seq} failed at action ${action.seq}: ${res.error}`);
    }
  }
  return state;
}

// Rebuilds current state by folding every entry in a ledger from empty
// state. Provided for importing/verifying a table from its ledger alone —
// it is NOT how state is read in normal operation (the stored current state
// is), and entry boundaries after end_turn calls may regroup, though the
// resulting state is identical.
export function foldLog(setup, tableId, entries) {
  const runtime = {
    setup,
    config: { gm: false, gmUsername: null, brief: null },
    state: createEmptyState(setup, tableId),
    entries: [],
    openEntry: null,
    pending: [],
    nextPendingSeq: 1,
    pendingVersion: 0,
    idem: {},
    nextActionSeq: 0,
  };
  for (const entry of entries) {
    for (const action of entry.actions) {
      const r = appendAction(runtime, {
        type: action.type,
        actor: action.actor,
        payload: action.payload,
        at: action.at,
        idempotencyKey: action.key,
      });
      if (!r.ok) throw new Error(`fold failed at action ${action.seq}: ${r.error}`);
    }
    if (runtime.openEntry && !entry.open) {
      closeEntry(runtime, runtime.openEntry, entry.closedBy, entry.closedAt || Date.now());
    }
  }
  return runtime;
}

// ---------------------------------------------------------------------------
// Read models — light reshapings of stored data, never folds of the ledger
// ---------------------------------------------------------------------------

// The pending entries a given reader may see: their own, plus every
// pending/rejected entry if the reader is the table's GM. Everyone else —
// including anonymous reads — sees none: pending turns and their effects
// are not part of the public table until approved.
export function visiblePending(runtime, asUser = null) {
  if (!asUser) return [];
  const cfg = runtime.config || {};
  return (runtime.pending || []).filter(
    (p) => p.actor === asUser || (cfg.gm && asUser === cfg.gmUsername)
  );
}

// The state summary the front end renders from: the stored current state,
// plus ledger bookkeeping (entry count, which entry is open). `asUser` is
// the requesting username: on a GM table the summary also carries the table
// config (GM mode, GM username, the game brief) and the pending entries
// visible to that reader (see visiblePending). The public state itself is
// identical for every reader — pending effects are never in it.
export function summarize(runtime, asUser = null) {
  const state = runtime.state;
  const open = runtime.openEntry;
  const cfg = runtime.config || { gm: false, gmUsername: null, brief: null };
  return {
    tableId: state.tableId,
    setupId: state.setupId,
    setupName: state.setupName,
    seats: Object.values(state.seats),
    components: Object.values(state.components),
    pieces: state.pieces,
    markers: state.markers,
    eventCount: state.eventCount,
    pieceSeq: state.pieceSeq,
    gmMode: !!cfg.gm,
    gmUsername: cfg.gm ? cfg.gmUsername : null,
    brief: cfg.gm ? cfg.brief : null,
    pending: visiblePending(runtime, asUser),
    ledger: {
      entryCount: runtime.entries.length,
      actionCount: runtime.nextActionSeq,
      openEntry: open
        ? { seq: open.seq, actor: open.actor, actionCount: open.actions.length }
        : null,
    },
  };
}

// All actions in the ledger, flattened in seq order (each carries its
// entrySeq). Backs the "actions since N" polling feed.
export function allActions(runtime) {
  return runtime.entries.flatMap((e) => e.actions);
}
