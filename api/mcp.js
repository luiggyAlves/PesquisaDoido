/* Servidor MCP (Streamable HTTP, sem estado) em /mcp.
   Cada chamada chega com o token OAuth que a pessoa autorizou; o banco é consultado
   com esse mesmo token, então valem as regras de acesso de supabase/schema.sql. */
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { SUPABASE_URL, CORS, origemDe } from './_config.js';
import { criarServidor } from './_ferramentas.js';

const chaves = createRemoteJWKSet(new URL(SUPABASE_URL + '/auth/v1/.well-known/jwks.json'));
const mcp = createMcpHandler(({ authInfo }) => criarServidor(authInfo));

async function identificar(request) {
  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  const { payload } = await jwtVerify(m[1], chaves, { issuer: SUPABASE_URL + '/auth/v1', audience: 'authenticated' });
  /* só tokens de aplicativo autorizado (OAuth): são eles que o banco limita */
  if (!payload.client_id || !payload.sub) throw new Error('token sem client_id');
  return { token: m[1], clientId: payload.client_id, scopes: [], expiresAt: payload.exp, extra: { uid: payload.sub, email: String(payload.email || '').toLowerCase() } };
}

function negar(request, motivo) {
  const meta = origemDe(request) + '/.well-known/oauth-protected-resource';
  return Response.json({ error: motivo || 'unauthorized' }, {
    status: 401,
    headers: { ...CORS, 'WWW-Authenticate': 'Bearer ' + (motivo ? 'error="' + motivo + '", ' : '') + 'resource_metadata="' + meta + '"' }
  });
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    let quem;
    try { quem = await identificar(request); } catch (e) { return negar(request, 'invalid_token'); }
    if (!quem) return negar(request);
    const resposta = await mcp.fetch(request, { authInfo: quem });
    const cabecalhos = new Headers(resposta.headers);
    Object.entries(CORS).forEach(([k, v]) => cabecalhos.set(k, v));
    return new Response(resposta.body, { status: resposta.status, headers: cabecalhos });
  }
};
