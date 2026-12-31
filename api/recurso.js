/* "Protected resource metadata" (RFC 9728): diz ao agente onde pedir autorização. */
import { SUPABASE_URL, CORS, origemDe } from './_config.js';

export default {
  fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    return Response.json({
      resource: origemDe(request) + '/mcp',
      resource_name: 'ResearchControl',
      authorization_servers: [SUPABASE_URL + '/auth/v1'],
      bearer_methods_supported: ['header']
    }, { headers: CORS });
  }
};
