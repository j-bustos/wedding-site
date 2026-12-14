import type { Env } from '../types';
import { hashIp, checkRateLimit } from '../lib/ratelimit';
import { jsonResponse } from '../lib/errors';
import { searchSeats, type SeatRow } from '../lib/seating';
import type { NicknamePair } from '../lib/matching';

/**
 * GET /api/seat?q=<name> — public "find your seat" lookup, open only between
 * SEATING_OPENS_AT and SEATING_CLOSES_AT. Returns display names and table
 * names only: never guest/household IDs, sides, RSVP status or capacities.
 */
export async function handleSeat(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const headers = { ...cors, 'Cache-Control': 'no-store' };

  const now = Date.now();
  const opens = new Date(env.SEATING_OPENS_AT).getTime();
  const closes = new Date(env.SEATING_CLOSES_AT).getTime();
  // A missing or malformed var gives NaN, which fails both checks: closed.
  if (!(now >= opens && now < closes)) return jsonResponse({ status: 'closed' }, 200, headers);

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const ipHash = await hashIp(ip, env.IP_HASH_SALT);
  // High on purpose: everyone on the venue Wi-Fi shares one public IP.
  if (!(await checkRateLimit(env.DB, `seat:${ipHash}`, 300, 60 * 1000))) {
    return jsonResponse(
      { status: 'rate_limited', message: 'Lots of searches from here. Please wait a minute and try again.' },
      429,
      headers
    );
  }

  const q = new URL(request.url).searchParams.get('q') ?? '';
  const [rows, nicknames] = await env.DB.batch([
    env.DB.prepare(
      `SELECT s.sheet_guest_id, s.display_name, g.full_name, s.household_id, h.label,
              t.name AS table_name, t.shape AS table_shape
       FROM seat_assignments s
       JOIN seating_tables t ON t.table_no = s.table_no
       LEFT JOIN guests g ON g.sheet_guest_id = s.sheet_guest_id
       LEFT JOIN households h ON h.id = s.household_id`
    ),
    env.DB.prepare('SELECT nickname, formal FROM nicknames'),
  ]);

  return jsonResponse(
    searchSeats(q, (rows.results ?? []) as SeatRow[], (nicknames.results ?? []) as NicknamePair[]),
    200,
    headers
  );
}
