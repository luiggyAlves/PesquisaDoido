import { criarPlataforma } from './platform.js';

const cfg = window.CADERNO_CONFIG || {};
const raiz = document.getElementById('login');
const DRV_TOK = 'caderno-drive-token';

function tela(html, ligar) {
  raiz.hidden = false;
  raiz.innerHTML = html;
  if (ligar) ligar();
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function iniciar() {
  if (!cfg.SUPABASE_URL || /SEU-PROJETO/.test(cfg.SUPABASE_URL) || !cfg.SUPABASE_ANON_KEY || /COLE-AQUI/.test(cfg.SUPABASE_ANON_KEY)) {
    tela('<div class="login-box"><h1>Falta configurar</h1><p class="err">Preencha SUPABASE_URL e SUPABASE_ANON_KEY em config.js. O passo a passo está no README.</p></div>');
    return;
  }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });

  /* o token do Google só vem no retorno do login; guardamos na sessão do navegador */
  sb.auth.onAuthStateChange((_ev, s) => {
    if (s && s.provider_token) { try { sessionStorage.setItem(DRV_TOK, s.provider_token); } catch (e) {} }
  });
  const sair = async () => { try { sessionStorage.removeItem(DRV_TOK); } catch (e) {} await sb.auth.signOut(); location.href = location.pathname; };
  window.cadernoSair = sair;

  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    tela(
      '<div class="login-box"><h1>Caderno de pesquisa</h1>' +
      '<p>Leituras, experimentos, tarefas, ideias e escrita de cada projeto, guardados na sua conta.</p>' +
      '<button class="btn primary" id="entrar" type="button">Entrar com Google</button>' +
      '<p id="login-msg"></p></div>',
      () => {
        document.getElementById('entrar').addEventListener('click', async () => {
          const { error } = await sb.auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo: location.origin + location.pathname,
              scopes: 'https://www.googleapis.com/auth/drive.file',
              queryParams: { prompt: 'select_account' }
            }
          });
          if (error) document.getElementById('login-msg').textContent = 'Não consegui iniciar o login. Tente de novo.';
        });
      }
    );
    return;
  }

  /* só e-mails da lista de acesso (tabela allowed_emails) entram */
  const { data: ok, error: erroLista } = await sb.from('allowed_emails').select('email').limit(1);
  if (erroLista || !ok || !ok.length) {
    tela(
      '<div class="login-box"><h1>Acesso não liberado</h1>' +
      (erroLista
        ? '<p>Não consegui consultar a lista de acesso. Detalhe do erro: <strong>' + esc(erroLista.message || erroLista.code || 'desconhecido') + '</strong></p>'
        : '<p>O e-mail <strong>' + esc(session.user.email || '') + '</strong> não está na lista de acesso. Peça a quem administra o caderno para liberar.</p>') +
      '<button class="btn" id="sair" type="button">Sair</button></div>',
      () => document.getElementById('sair').addEventListener('click', sair)
    );
    return;
  }

  const plataforma = criarPlataforma(sb, session.user, {
    getDriveToken: () => { try { return sessionStorage.getItem(DRV_TOK); } catch (e) { return null; } }
  });
  window.claude = { use: plataforma.use };

  raiz.hidden = true;
  document.body.classList.remove('sem-sessao');
  const s = document.createElement('script');
  s.src = 'js/app.js';
  document.body.appendChild(s);
}
iniciar();
