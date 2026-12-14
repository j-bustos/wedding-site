import { normalizeName } from './normalize';
import { levenshtein, type NicknamePair } from './matching';
import type { Statement } from './sync';

const SHAPES = new Set(['Sweetheart', 'Long', 'Round']);
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

export interface TableInput {
  table_no: unknown;
  name: unknown;
  capacity: unknown;
  shape: unknown;
  x: unknown;
  y: unknown;
  notes: unknown;
}

export interface SeatInput {
  sheet_guest_id: unknown;
  display_name: unknown;
  household_id: unknown;
  table_no: unknown;
}

export interface DbTable {
  table_no: number;
  name: string;
  capacity: number | null;
  shape: string;
  x: number;
  y: number;
  notes: string | null;
}

export interface DbSeat {
  sheet_guest_id: string;
  display_name: string;
  household_id: number;
  table_no: number;
}

/** The guests columns the seating sync reads. Never written. */
export interface SeatingGuest {
  sheet_guest_id: string | null;
  full_name: string;
  household_id: number;
  attending: number | null;
}

export interface SeatingDiff {
  tablesChanged: { tableNo: number; name: string; change: string }[];
  seatsAdded: { sheetGuestId: string; name: string; table: string }[];
  seatsMoved: { sheetGuestId: string; name: string; from: string; to: string }[];
  seatsRemoved: { sheetGuestId: string; name: string; table: string }[];
  renamed: { sheetGuestId: string; from: string; to: string }[];
  overCapacity: { table: string; capacity: number; seated: number }[];
  attendingWithoutSeat: { sheetGuestId: string | null; name: string }[];
  errors: string[];
}

const num = (v: unknown) => (v === '' || v === null || v === undefined ? NaN : Number(v));

/**
 * Validates the push and plans a full replace of both seating tables. Pure:
 * returns the diff against what D1 holds now and the SQL to run as one batch.
 * Any error means no statements.
 */
export function planSeating(
  tablesIn: TableInput[],
  seatsIn: SeatInput[],
  dbTables: DbTable[],
  dbSeats: DbSeat[],
  guests: SeatingGuest[]
): { diff: SeatingDiff; statements: Statement[] } {
  const diff: SeatingDiff = {
    tablesChanged: [], seatsAdded: [], seatsMoved: [], seatsRemoved: [], renamed: [],
    overCapacity: [], attendingWithoutSeat: [], errors: [],
  };
  const errors = diff.errors;

  const tables: DbTable[] = tablesIn.map((t, i) => {
    const row: DbTable = {
      table_no: num(t.table_no),
      name: clean(t.name),
      capacity: t.capacity === '' || t.capacity === null || t.capacity === undefined ? null : num(t.capacity),
      shape: clean(t.shape),
      x: num(t.x),
      y: num(t.y),
      notes: clean(t.notes) || null,
    };
    const where = `table row ${i + 2} (${row.name || clean(t.table_no) || '?'})`;
    if (!Number.isInteger(row.table_no)) errors.push(`${where}: Table # is not a whole number`);
    if (!row.name) errors.push(`${where}: Table Name is blank`);
    if (!SHAPES.has(row.shape)) errors.push(`${where}: Shape "${row.shape}" must be Sweetheart, Long or Round`);
    if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) errors.push(`${where}: X and Y must be numbers`);
    if (row.capacity !== null && !(Number.isInteger(row.capacity) && row.capacity > 0)) errors.push(`${where}: Capacity is not a positive whole number`);
    return row;
  });
  const tableByNo = new Map<number, DbTable>();
  for (const t of tables) {
    if (tableByNo.has(t.table_no)) errors.push(`Table # ${t.table_no} appears more than once`);
    tableByNo.set(t.table_no, t);
  }
  const tableNames = new Set<string>();
  for (const t of tables) {
    if (tableNames.has(t.name)) errors.push(`Table Name "${t.name}" appears more than once`);
    tableNames.add(t.name);
  }

  const guestBySid = new Map(guests.filter((g) => g.sheet_guest_id).map((g) => [g.sheet_guest_id as string, g]));
  const unknown: string[] = [];
  const seen = new Set<string>();
  const seats: DbSeat[] = seatsIn.map((s, i) => {
    const hh = clean(s.household_id);
    const row: DbSeat = {
      sheet_guest_id: clean(s.sheet_guest_id),
      display_name: clean(s.display_name),
      household_id: /^HH\d+$/.test(hh) ? Number(hh.slice(2)) : NaN,
      table_no: num(s.table_no),
    };
    const where = `seat row ${i + 2} (${row.sheet_guest_id || '?'} ${row.display_name})`;
    if (!row.sheet_guest_id) errors.push(`${where}: Guest Key is blank`);
    else if (seen.has(row.sheet_guest_id)) errors.push(`${where}: duplicate Guest Key ${row.sheet_guest_id}`);
    seen.add(row.sheet_guest_id);
    if (!row.display_name) errors.push(`${where}: Guest Name is blank`);
    if (Number.isNaN(row.household_id)) errors.push(`${where}: Household ID "${hh}" must look like HH067`);
    if (!tableByNo.has(row.table_no)) errors.push(`${where}: Table # ${clean(s.table_no)} is not on the Seating Tables tab`);
    const guest = guestBySid.get(row.sheet_guest_id);
    if (row.sheet_guest_id && !guest) unknown.push(row.sheet_guest_id);
    // Lookup groups by household, so it has to agree with the guest list.
    if (guest && !Number.isNaN(row.household_id) && guest.household_id !== row.household_id) {
      errors.push(`${where}: Household ID is ${hh} but the site has this guest in HH${String(guest.household_id).padStart(3, '0')}`);
    }
    return row;
  });
  if (unknown.length) errors.push(`Guest Keys not in the site's guest list: ${unknown.join(', ')}`);
  if (errors.length) return { diff, statements: [] };

  // Diff against D1.
  const oldTables = new Map(dbTables.map((t) => [t.table_no, t]));
  const nameOf = (m: Map<number, DbTable>, no: number) => m.get(no)?.name ?? `#${no}`;
  for (const t of tables) {
    const old = oldTables.get(t.table_no);
    if (!old) { diff.tablesChanged.push({ tableNo: t.table_no, name: t.name, change: 'added' }); continue; }
    const fields = (['name', 'capacity', 'shape', 'x', 'y', 'notes'] as const)
      .filter((k) => old[k] !== t[k])
      .map((k) => `${k} ${JSON.stringify(old[k])} -> ${JSON.stringify(t[k])}`);
    if (fields.length) diff.tablesChanged.push({ tableNo: t.table_no, name: t.name, change: fields.join('; ') });
  }
  for (const t of dbTables) if (!tableByNo.has(t.table_no)) diff.tablesChanged.push({ tableNo: t.table_no, name: t.name, change: 'removed' });

  const oldSeats = new Map(dbSeats.map((s) => [s.sheet_guest_id, s]));
  for (const s of seats) {
    const old = oldSeats.get(s.sheet_guest_id);
    const table = nameOf(tableByNo, s.table_no);
    if (!old) { diff.seatsAdded.push({ sheetGuestId: s.sheet_guest_id, name: s.display_name, table }); continue; }
    if (old.table_no !== s.table_no) {
      diff.seatsMoved.push({ sheetGuestId: s.sheet_guest_id, name: s.display_name, from: nameOf(oldTables, old.table_no), to: table });
    }
    if (old.display_name !== s.display_name) diff.renamed.push({ sheetGuestId: s.sheet_guest_id, from: old.display_name, to: s.display_name });
  }
  for (const s of dbSeats) {
    if (!seen.has(s.sheet_guest_id)) diff.seatsRemoved.push({ sheetGuestId: s.sheet_guest_id, name: s.display_name, table: nameOf(oldTables, s.table_no) });
  }

  // Warnings: never block a push.
  for (const t of tables) {
    const seated = seats.filter((s) => s.table_no === t.table_no).length;
    if (t.capacity !== null && seated > t.capacity) diff.overCapacity.push({ table: t.name, capacity: t.capacity, seated });
  }
  for (const g of guests) {
    if (g.attending === 1 && !(g.sheet_guest_id && seen.has(g.sheet_guest_id))) {
      diff.attendingWithoutSeat.push({ sheetGuestId: g.sheet_guest_id, name: g.full_name });
    }
  }

  const statements: Statement[] = [
    { sql: 'DELETE FROM seat_assignments', params: [] },
    { sql: 'DELETE FROM seating_tables', params: [] },
    ...tables.map((t) => ({
      sql: 'INSERT INTO seating_tables (table_no, name, capacity, shape, x, y, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [t.table_no, t.name, t.capacity, t.shape, t.x, t.y, t.notes],
    })),
    ...seats.map((s) => ({
      sql: 'INSERT INTO seat_assignments (sheet_guest_id, display_name, household_id, table_no) VALUES (?, ?, ?, ?)',
      params: [s.sheet_guest_id, s.display_name, s.household_id, s.table_no],
    })),
  ];
  return { diff, statements };
}

/** One seated guest as the public lookup reads it. */
export interface SeatRow {
  sheet_guest_id: string;
  display_name: string;
  full_name: string | null;
  household_id: number;
  label: string | null;
  table_name: string;
  table_shape: string;
}

export interface SeatTable {
  name: string;
  number: number;
  tablemates: string[];
}

export interface SeatHousehold {
  label: string;
  members: { name: string; table: string }[];
  tables: SeatTable[];
}

export type SeatResult =
  | { status: 'found'; households: SeatHousehold[] }
  | { status: 'none' }
  | { status: 'too_many' };

export const MAX_HOUSEHOLDS = 8;

const tokens = (s: string | null) => (s ? normalizeName(s).split(' ').filter(Boolean) : []);
const bySid = (a: SeatRow, b: SeatRow) => a.sheet_guest_id.localeCompare(b.sheet_guest_id, 'en', { numeric: true });

/**
 * Nickname alternates for one typed token, two hops deep so siblings that
 * share a formal name also match: "lupe" -> guadalupe -> "lupita".
 */
function nicknameAlternates(token: string, pairs: NicknamePair[]): Set<string> {
  const formals = new Set(pairs.filter((p) => p.nickname === token).map((p) => p.formal));
  formals.add(token);
  const alts = new Set(formals);
  for (const p of pairs) if (formals.has(p.formal)) alts.add(p.nickname);
  alts.delete(token);
  return alts;
}

/**
 * Finds seated households by name. Every typed token has to match some token
 * of the guest's sheet name or invited name: as a prefix, through a nickname,
 * or, only when nothing matched that way, within one typo (tokens of 4+
 * letters). Results bring in the whole household, so a "Guest of X" seat
 * comes back when someone types X.
 */
export function searchSeats(query: string, rows: SeatRow[], pairs: NicknamePair[]): SeatResult {
  const typed = tokens(query);
  // Too short to narrow anything down: ask for more of the name.
  if (typed.join('').replace(/[^\p{L}]/gu, '').length < 2) return { status: 'too_many' };

  const candidates = rows.map((r) => ({ row: r, toks: [...tokens(r.display_name), ...tokens(r.full_name)] }));
  const alts = typed.map((t) => nicknameAlternates(t, pairs));
  const exactish = candidates.filter((c) => typed.every((t, i) => c.toks.some((k) => k.startsWith(t) || alts[i].has(k))));
  const matched = exactish.length
    ? exactish
    : candidates.filter((c) => typed.every((t) => c.toks.some((k) => t.length >= 4 && levenshtein(k, t) <= 1)));

  const householdIds = [...new Set(matched.map((c) => c.row.household_id))];
  if (householdIds.length === 0) return { status: 'none' };
  if (householdIds.length > MAX_HOUSEHOLDS) return { status: 'too_many' };

  const households = householdIds.map((hh) => {
    const members = rows.filter((r) => r.household_id === hh).sort(bySid);
    const tableNames = [...new Set(members.map((m) => m.table_name))];
    return {
      label: members[0].label ?? members[0].display_name,
      members: members.map((m) => ({ name: m.display_name, table: m.table_name })),
      tables: tableNames.map((name) => ({
        name,
        number: Number(name.match(/\d+/)?.[0] ?? 0),
        tablemates: members.find((m) => m.table_name === name)?.table_shape === 'Sweetheart'
          ? []
          : rows.filter((r) => r.table_name === name && r.household_id !== hh).map((r) => r.display_name).sort((a, b) => a.localeCompare(b)),
      })),
    };
  });
  return { status: 'found', households };
}
