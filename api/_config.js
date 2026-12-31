/* Endereço e chave pública do Supabase, os mesmos do site (public/config.js).
   Nenhuma chave secreta entra aqui: o servidor age com o token de quem chamou. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const texto = readFileSync(join(process.cwd(), 'public', 'config.js'), 'utf8');
const valor = (nome) => (texto.match(new RegExp(nome + '\\s*:\\s*["\']([^"\']+)["\']')) || [])[1];

export const SUPABASE_URL = (process.env.SUPABASE_URL || valor('SUPABASE_URL')).replace(/\/$/, '');
export const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || valor('SUPABASE_ANON_KEY');

export function origemDe(request) {
  const u = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || u.host;
  const proto = request.headers.get('x-forwarded-proto') || u.protocol.replace(':', '');
  return proto + '://' + host;
}

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id'
};
