/* Tela de consentimento do OAuth: o agente mandou a pessoa para cá com ?authorization_id=... */
const cfg = window.CADERNO_CONFIG || {};
const caixa = document.getElementById('conteudo');

function el(tag, attrs, filhos) {
  const e = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => (k === 'onclick' ? e.addEventListener('click', v) : e.setAttribute(k, v)));
  (filhos || []).forEach((f) => e.append(f));
  return e;
}
const mostra = (...filhos) => caixa.replaceChildren(...filhos);
const erro = (texto) => mostra(el('p', { class: 'erro' }, [texto]), el('p', {}, [el('a', { href: './' }, ['Ir para o ResearchControl'])]));

async function iniciar() {
  const id = new URLSearchParams(location.search).get('authorization_id') || sessionStorage.getItem('autorizacao');
  if (!id) { erro('Abra esta página a partir do seu agente de IA, ao conectar o ResearchControl.'); return; }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });
  const { data: { session } } = await sb.auth.getSession();

  if (!session) {
    mostra(
      el('h1', {}, ['Entre para autorizar o agente']),
      el('div', { class: 'acoes' }, [el('button', { class: 'principal', type: 'button', onclick: async () => {
        sessionStorage.setItem('autorizacao', id);
        const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/autorizar', queryParams: { prompt: 'select_account' } } });
        if (error) erro('Não consegui iniciar o login.');
      } }, ['Entrar com Google'])])
    );
    return;
  }
  sessionStorage.removeItem('autorizacao');

  const lista = await sb.from('allowed_emails').select('email').limit(1);
  if (lista.error || !lista.data.length) { erro('O e-mail ' + (session.user.email || '') + ' não tem acesso ao ResearchControl.'); return; }

  async function auth(caminho, corpo) {
    const r = await fetch(cfg.SUPABASE_URL + '/auth/v1/oauth/authorizations/' + encodeURIComponent(id) + caminho, {
      method: corpo ? 'POST' : 'GET',
      headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    if (!r.ok) throw new Error('auth ' + r.status);
    return r.json();
  }
  const voltar = (url) => { if (/^\s*(javascript|data|vbscript):/i.test(url)) throw new Error('endereço'); location.assign(url); };

  let pedido;
  try { pedido = await auth(''); } catch (e) { erro('Esse pedido de autorização expirou ou não existe. Conecte de novo pelo agente.'); return; }
  if (pedido.redirect_url) { voltar(pedido.redirect_url); return; } /* já autorizado antes */

  const pref = await sb.from('preferencias').select('agentes').eq('user_id', session.user.id);
  if (pref.error) { erro('O banco ainda não está preparado para agentes (seção 11 do schema.sql).'); return; }
  const ligado = !!(pref.data[0] && pref.data[0].agentes);

  let destino = pedido.redirect_uri || '';
  try { const u = new URL(destino); destino = u.host || u.protocol; } catch (e) {}
  const st = el('p', { class: 'erro', role: 'alert' });

  async function decidir(aprovar) {
    caixa.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      if (aprovar && !ligado) {
        const { error } = await sb.from('preferencias').upsert({ user_id: session.user.id, agentes: true }, { onConflict: 'user_id' });
        if (error) throw error;
      }
      voltar((await auth('/consent', { action: aprovar ? 'approve' : 'deny' })).redirect_url);
    } catch (e) {
      st.textContent = 'Não consegui concluir. Conecte de novo pelo agente.';
      caixa.querySelectorAll('button').forEach((b) => (b.disabled = false));
    }
  }

  mostra(
    el('h1', {}, ['“' + ((pedido.client && pedido.client.name) || 'Um aplicativo') + '” quer usar sua conta']),
    el('p', {}, ['Ele vai poder ler, criar e editar o que você vê nos seus projetos e nos compartilhados com você. Não apaga, não convida e não abre PDFs nem anexos.']),
    el('p', { class: 'menor' }, ['Conta: ' + session.user.email + '. A resposta vai para: ' + destino + '. Autorize só se foi você quem começou esta conexão.']),
    ...(ligado ? [] : [el('p', {}, ['Os agentes estão desligados na sua conta. Autorizar aqui também liga a opção, que você pode desligar em Conta.'])]),
    el('div', { class: 'acoes' }, [
      el('button', { class: 'principal', type: 'button', onclick: () => decidir(true) }, [ligado ? 'Autorizar' : 'Liberar agentes e autorizar']),
      el('button', { type: 'button', onclick: () => decidir(false) }, ['Recusar'])
    ]),
    st
  );
}
iniciar().catch(() => erro('Não consegui carregar a página. Tente de novo.'));
