import type { Env } from '../types';
import { jsonError, jsonResponse } from '../lib/errors';
import { planSeating, type DbSeat, type DbTable, type SeatInput, type SeatingGuest, type TableInput } from '../lib/seating';
import { isAdmin } from './admin-export';

/**
 * POST /api/admin/sync-seating — replaces the seating chart with the sheet's
 * Seating Tables + Seating Chart tabs. Body: { dryRun, tables, seats }. Only
 * ever writes seating_tables and seat_assignments (plus the audit log row).
 */
export async function handleSyncSeating(request: Request, env: Env): Promise<Response> {
  if (!isAdmin(request, env)) return jsonError(401, 'Unauthorized');

  let body: { dryRun?: unknown; tables?: unknown; seats?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError(400, 'Invalid JSON body', 'BAD_JSON');
  }
  if (!Array.isArray(body.tables) || body.tables.length === 0) return jsonError(400, 'tables must be a non-empty array', 'MISSING_FIELDS');
  if (!Array.isArray(body.seats) || body.seats.length === 0) return jsonError(400, 'seats must be a non-empty array', 'MISSING_FIELDS');
  // Anything but an explicit false is a dry run, so a malformed call can't write.
  const dryRun = body.dryRun !== false;

  const [tables, seats, guests] = await Promise.all([
    env.DB.prepare('SELECT table_no, name, capacity, shape, x, y, notes FROM seating_tables').all<DbTable>(),
    env.DB.prepare('SELECT sheet_guest_id, display_name, household_id, table_no FROM seat_assignments').all<DbSeat>(),
    env.DB.prepare('SELECT sheet_guest_id, full_name, household_id, attending FROM guests').all<SeatingGuest>(),
  ]);
  const { diff, statements } = planSeating(
    body.tables as TableInput[],
    body.seats as SeatInput[],
    tables.results ?? [],
    seats.results ?? [],
    guests.results ?? []
  );
  if (diff.errors.length) return jsonResponse({ status: 'error', dryRun, ...diff }, 400);

  if (!dryRun) {
    const summary = Object.fromEntries(Object.entries(diff).map(([k, v]) => [k, v.length]));
    const db = env.DB;
    await db.batch([
      ...statements.map((s) => db.prepare(s.sql).bind(...s.params)),
      // household_id 0 marks an admin sync entry rather than a guest submission.
      db.prepare('INSERT INTO rsvp_log (household_id, payload, created_at) VALUES (0, ?, ?)').bind(
        JSON.stringify({ type: 'sync-seating', tables: body.tables.length, seats: body.seats.length, summary, diff }),
        new Date().toISOString()
      ),
    ]);
  }

  return jsonResponse({ status: 'ok', dryRun, tables: body.tables.length, seats: body.seats.length, ...diff });
}
