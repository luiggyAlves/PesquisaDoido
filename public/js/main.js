import { criarPlataforma } from './platform.js';

const cfg = window.CADERNO_CONFIG || {};
const raiz = document.getElementById('login');

function tela(html, ligar) {
  raiz.hidden = false;
  raiz.innerHTML = html;
  if (ligar) ligar();
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* quem não entrou vê a página de apresentação (o <template id="inicio">) */
function apresentar(sb) {
  document.body.classList.add('com-inicio');
  raiz.className = '';
  raiz.replaceChildren(document.getElementById('inicio').content.cloneNode(true));
  raiz.hidden = false;
  const entrar = async () => {
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } }
    });
    if (error) raiz.querySelectorAll('.ini-msg').forEach((m) => { m.textContent = 'Não consegui iniciar o login. Tente de novo.'; });
  };
  raiz.querySelectorAll('[data-entrar]').forEach((b) => b.addEventListener('click', entrar));
  const trilho = raiz.querySelector('.trilho');
  raiz.querySelectorAll('[data-rolar]').forEach((b) => b.addEventListener('click', () => {
    trilho.scrollBy({ left: Number(b.dataset.rolar) * (trilho.firstElementChild.offsetWidth + 16) });
  }));
  /* quem chega por um link como /#equipe cai na seção certa */
  const alvo = location.hash && document.getElementById(location.hash.slice(1));
  if (alvo) alvo.scrollIntoView();
}

async function iniciar() {
  if (!cfg.SUPABASE_URL || /SEU-PROJETO/.test(cfg.SUPABASE_URL) || !cfg.SUPABASE_ANON_KEY || /COLE-AQUI/.test(cfg.SUPABASE_ANON_KEY)) {
    tela('<div class="login-box"><h1>Falta configurar</h1><p class="err">Preencha SUPABASE_URL e SUPABASE_ANON_KEY em config.js. O passo a passo está no README.</p></div>');
    return;
  }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });

  const sair = async () => { await sb.auth.signOut(); location.href = location.pathname; };
  window.cadernoSair = sair;

  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    apresentar(sb);
    return;
  }

  /* só e-mails da lista de acesso (tabela allowed_emails) entram */
  const { data: ok, error: erroLista } = await sb.from('allowed_emails').select('email').limit(1);
  if (erroLista || !ok || !ok.length) {
    tela(
      '<div class="login-box"><h1>Acesso não liberado</h1>' +
      (erroLista
        ? '<p>Não consegui consultar a lista de acesso. Detalhe do erro: <strong>' + esc(erroLista.message || erroLista.code || 'desconhecido') + '</strong></p>'
        : '<p>O e-mail <strong>' + esc(session.user.email || '') + '</strong> não está na lista de acesso. Peça a quem administra o ResearchControl para liberar.</p>') +
      '<button class="btn" id="sair" type="button">Sair</button></div>',
      () => document.getElementById('sair').addEventListener('click', sair)
    );
    return;
  }

  const plataforma = criarPlataforma(sb, session.user);
  window.claude = { use: plataforma.use };

  raiz.hidden = true;
  document.body.classList.remove('sem-sessao');
  const s = document.createElement('script');
  s.src = 'js/app.js';
  document.body.appendChild(s);
}
iniciar();
