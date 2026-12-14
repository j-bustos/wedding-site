import type { Env } from './types';
import { corsHeaders } from './lib/cors';
import { jsonError } from './lib/errors';
import { handleLookup } from './routes/lookup';
import { handleRsvp } from './routes/rsvp';
import { handleAdminExport } from './routes/admin-export';
import { handleSyncGuests } from './routes/sync-guests';
import { handleSyncSeating } from './routes/sync-seating';
import { handleSeat } from './routes/seat';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env.ALLOWED_ORIGIN);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (url.pathname === '/api/lookup' && request.method === 'POST') {
        return await handleLookup(request, env, cors);
      }
      if (url.pathname === '/api/rsvp' && request.method === 'POST') {
        return await handleRsvp(request, env, cors);
      }
      if (url.pathname === '/api/admin/export' && request.method === 'GET') {
        return await handleAdminExport(request, env);
      }
      if (url.pathname === '/api/admin/sync-guests' && request.method === 'POST') {
        return await handleSyncGuests(request, env);
      }
      if (url.pathname === '/api/admin/sync-seating' && request.method === 'POST') {
        return await handleSyncSeating(request, env);
      }
      if (url.pathname === '/api/seat' && request.method === 'GET') {
        return await handleSeat(request, env, cors);
      }
      return jsonError(404, 'Not found', 'NOT_FOUND', cors);
    } catch (err) {
      console.error('Unhandled error', err);
      return jsonError(500, 'Internal server error', 'INTERNAL_ERROR', cors);
    }
  },
};
