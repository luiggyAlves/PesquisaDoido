/* Camada que dá ao caderno o mesmo contrato que ele tinha dentro do Claude
   (window.claude.use('db' | 'user' | 'assets' | 'downloads' | 'equipe' | 'convites' | 'agentes')),
   agora sobre o Supabase. */

const BUCKET = 'arquivos';

export function criarPlataforma(sb, usuario, opcoes = {}) {
  const uid = usuario.id;
  const f0 = (opcoes.fetch || window.fetch).bind(window);

  const email = (usuario.email || '').toLowerCase();
  const COLS = 'user_id,id,data,criado_por,autor,liberados,versao';
  const INTERVALO = opcoes.intervalo || 15000;

  /* ---------- db: um documento por item, na tabela public.docs ----------
     Cada gravação confere a versão do registro (transação otimista). Se outra
     pessoa gravou antes, as duas mudanças são juntadas e a gravação se repete. */
  const J = () => window.cadernoJuntar;
  const linhas = new Map();    /* id -> o que o banco tem */
  const pendentes = new Map(); /* id -> gravação daqui ainda em andamento */
  const meus = new Map();      /* id -> {dados, v}: a última coisa que este navegador gravou */
  const filas = new Map();     /* id -> gravações do mesmo item, uma por vez */
  let membros = [];
  let avisar = () => {};       /* entrega o estado atual ao app */
  let aoJuntar = () => {};
  let mexidos = new Set();     /* itens gravados durante uma conferência */

  const limpa = (o) => { const r = {}; Object.keys(o).forEach(k => { if (k.charAt(0) !== '_' && o[k] !== undefined) r[k] = o[k]; }); return r; };

  function guardar(l) {
    const antes = linhas.get(l.id);
    if (antes && antes.v >= l.versao) return false;
    const hist = antes ? antes.hist : new Map();
    hist.set(l.versao, l.data);
    if (hist.size > 8) hist.delete(hist.keys().next().value);
    linhas.set(l.id, { dados: l.data, dono: l.user_id, por: l.criado_por, autor: l.autor, lib: l.liberados || [], v: l.versao, hist });
    return true;
  }
  function donoDoProjeto(projeto) {
    const r = linhas.get(projeto) || pendentes.get(projeto);
    return r ? r.dono : uid;
  }
  async function buscar(id) {
    const { data, error } = await sb.from('docs').select(COLS).in('id', [id]);
    if (error) throw error;
    return data[0] || null;
  }
  function naFila(id, fn) {
    const p = (filas.get(id) || Promise.resolve()).catch(() => {}).then(fn);
    filas.set(id, p);
    return p;
  }

  async function gravar(id, meu, vBase) {
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const r = linhas.get(id);
      if (!r) {
        const dono = meu.kind === 'projeto' ? uid : donoDoProjeto(meu.proj);
        const { data, error } = await sb.from('docs').insert({ user_id: dono, id, data: meu }).select(COLS);
        if (!error) { guardar(data[0]); meus.set(id, { dados: meu, v: data[0].versao }); return; }
        if (error.code !== '23505') throw error.code === '42501' ? { code: 'sem_permissao' } : error;
        const existe = await buscar(id); /* outra pessoa criou o mesmo item primeiro */
        if (!existe) throw { code: 'sem_permissao' };
        guardar(existe);
        continue;
      }
      const u = meus.get(id);
      let base = u && u.v > (vBase || 0) ? u.dados : r.hist.get(vBase);
      if (!base && !vBase && meu.kind === 'escrita') base = { texto: '' };
      let enviar = meu;
      if (base && !J().igual(base, r.dados)) {
        const j = J().registro(base, meu, r.dados);
        enviar = j.dados;
        if (j.conflito) aoJuntar();
      }
      const { data, error } = await sb.from('docs').update({ data: enviar })
        .eq('user_id', r.dono).eq('id', id).eq('versao', r.v).select(COLS);
      if (error) throw error.code === '42501' ? { code: 'sem_permissao' } : error;
      if (data.length) { guardar(data[0]); meus.set(id, { dados: meu, v: data[0].versao }); return; }
      /* nada gravado: mudou, foi apagado ou não há permissão */
      const atual = await buscar(id);
      if (!atual) { linhas.delete(id); throw { code: 'apagado' }; }
      if (atual.versao === r.v) throw { code: 'sem_permissao' };
      guardar(atual);
    }
    throw { code: 'ocupado' };
  }

  async function gravarComEstado(id, dados, meta, fn) {
    mexidos.add(id);
    const p = pendentes.get(id) || Object.assign({ n: 0 }, meta);
    p.dados = dados; p.n++;
    pendentes.set(id, p);
    try { await naFila(id, fn); }
    finally {
      mexidos.add(id);
      if (--p.n === 0 && pendentes.get(id) === p) pendentes.delete(id);
      avisar();
    }
  }

  let conferindo = null;
  function sincronizar() {
    if (!conferindo) conferindo = conferir().finally(() => { conferindo = null; });
    return conferindo;
  }
  async function paginas(consulta) {
    const tudo = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await consulta().range(de, de + 999);
      if (error) throw error;
      tudo.push(...data);
      if (data.length < 1000) return tudo;
    }
  }
  async function conferir() {
    mexidos = new Set();
    let mudou = false;
    const vistos = await paginas(() => sb.from('docs').select('id,versao').order('id'));
    const faltam = vistos.filter(x => !linhas.has(x.id) || linhas.get(x.id).v < x.versao).map(x => x.id);
    for (let i = 0; i < faltam.length; i += 100) {
      const { data, error } = await sb.from('docs').select(COLS).in('id', faltam.slice(i, i + 100));
      if (error) throw error;
      data.forEach(l => { if (guardar(l)) mudou = true; });
    }
    const ids = new Set(vistos.map(x => x.id));
    [...linhas.keys()].forEach(id => {
      if (!ids.has(id) && !mexidos.has(id) && !pendentes.has(id)) { linhas.delete(id); meus.delete(id); mudou = true; }
    });
    const m = await sb.from('membros').select('dono,projeto,email,papel').order('criado_em');
    if (m.error) throw m.error;
    if (!J().igual(m.data, membros)) { membros = m.data; mudou = true; }
    if (mudou) avisar();
  }

  const db = {
    collection() {
      return {
        doc(id) {
          return {
            async set(obj) {
              const meu = limpa(obj), r = linhas.get(id);
              const meta = r || pendentes.get(id) || { dono: meu.kind === 'projeto' ? uid : donoDoProjeto(meu.proj), por: uid, autor: email, lib: [] };
              await gravarComEstado(id, meu, { dono: meta.dono, por: meta.por, autor: meta.autor, lib: meta.lib }, () => gravar(id, meu, obj._v));
            },
            async delete() {
              const r = linhas.get(id) || pendentes.get(id);
              if (!r) return;
              await gravarComEstado(id, null, { dono: r.dono, por: r.por, autor: r.autor, lib: r.lib }, async () => {
                const l = linhas.get(id);
                if (!l) return;
                const { data, error } = await sb.from('docs').delete().eq('user_id', l.dono).eq('id', id).select('id');
                if (error) throw error;
                if (!data.length && await buscar(id)) throw { code: 'sem_permissao' };
                linhas.delete(id); meus.delete(id);
              });
            },
            /* quem criou (ou o dono do projeto) libera a edição para outros e-mails */
            async liberar(lista) {
              const l = linhas.get(id);
              if (!l) throw { code: 'apagado' };
              await naFila(id, async () => {
                const { data, error } = await sb.from('docs').update({ liberados: lista })
                  .eq('user_id', l.dono).eq('id', id).select(COLS);
                if (error || !data.length) throw { code: 'sem_permissao' };
                guardar(data[0]);
              });
              avisar();
            }
          };
        },
        onSnapshot(cb, errCb) {
          let canal = null, relogio = null, vivo = true;
          const emitir = () => {
            const docs = [];
            new Set([...linhas.keys(), ...pendentes.keys()]).forEach(id => {
              const p = pendentes.get(id), r = linhas.get(id);
              if (p && p.dados === null) return;
              const m = r || p, dados = p ? p.dados : r.dados;
              const extra = { _dono: m.dono, _por: m.por, _autor: m.autor, _lib: m.lib, _v: r ? r.v : 0 };
              docs.push({ id, data: () => Object.assign({}, dados, extra), exists: true });
            });
            cb({ docs, membros: membros.slice(), metadata: { fromCache: false } });
          };
          const conferirSe = () => { if (vivo && document.visibilityState !== 'hidden') sincronizar().catch(() => {}); };
          (async () => {
            try {
              avisar = emitir;
              await sincronizar();
              if (!vivo) return;
              emitir();
              /* sem filtro: o RLS só entrega o que esta pessoa pode ver */
              canal = sb.channel('docs-' + uid)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, (p) => {
                  if (p.eventType === 'DELETE' || !p.new) return;
                  if (!p.new.data) conferirSe();
                  else if (guardar(p.new)) { mexidos.add(p.new.id); emitir(); }
                })
                .subscribe();
              /* exclusões e saídas de projeto não geram aviso: conferir de tempos em tempos */
              relogio = setInterval(conferirSe, INTERVALO);
              window.addEventListener('focus', conferirSe);
              document.addEventListener('visibilitychange', conferirSe);
            } catch (e) { if (errCb) errCb(e); }
          })();
          return () => {
            vivo = false; clearInterval(relogio);
            window.removeEventListener('focus', conferirSe);
            document.removeEventListener('visibilitychange', conferirSe);
            if (canal) sb.removeChannel(canal);
          };
        }
      };
    },
    aoJuntar(fn) { aoJuntar = fn; }
  };

  /* ---------- membros: convites de cada projeto ---------- */
  const erroConvite = (e) => ({ code: e.code === 'P0001' ? 'limite' : e.code === '23505' ? 'repetido' : e.code === '23514' ? 'email' : 'sem_permissao' });
  async function depois(consulta, erro) {
    const { error } = await consulta;
    if (error) throw erro(error);
    if (conferindo) await conferindo.catch(() => {});
    await sincronizar();
  }
  const equipe = {
    convidar: (projeto, para, papel) => depois(sb.from('membros').insert({ projeto, email: para.trim().toLowerCase(), papel }), erroConvite),
    mudar: (projeto, para, papel) => depois(sb.from('membros').update({ papel }).eq('dono', uid).eq('projeto', projeto).eq('email', para), erroConvite),
    remover: (dono, projeto, para) => depois(sb.from('membros').delete().eq('dono', dono).eq('projeto', projeto).eq('email', para), erroConvite)
  };

  /* ---------- convites para o app (só administrador; o banco é quem garante) ---------- */
  const convites = {
    async souAdmin() {
      try { const { data, error } = await sb.rpc('is_admin'); return !error && data === true; } catch (e) { return false; }
    },
    async listar() {
      const { data, error } = await sb.from('allowed_emails').select('email,admin').order('email');
      if (error) throw error;
      return data;
    },
    async convidar(para) {
      const { error } = await sb.from('allowed_emails').insert({ email: para.trim().toLowerCase() });
      if (error) throw erroConvite(error);
    },
    async remover(para) {
      const { data, error } = await sb.from('allowed_emails').delete().eq('email', para).select('email');
      if (error || !data.length) throw { code: 'sem_permissao' };
    }
  };

  /* ---------- agentes de IA (MCP): a chave de cada pessoa e os aplicativos autorizados ---------- */
  async function auth(caminho, metodo) {
    const cfg = window.CADERNO_CONFIG;
    const { data } = await sb.auth.getSession();
    const r = await f0(cfg.SUPABASE_URL + '/auth/v1' + caminho, { method: metodo || 'GET', headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + data.session.access_token } });
    if (!r.ok) throw new Error('auth ' + r.status);
    return r.status === 204 ? null : r.json();
  }
  const agentes = {
    /* null: o banco ainda não tem a tabela, então a opção não aparece */
    async ligado() {
      const { data, error } = await sb.from('preferencias').select('agentes').eq('user_id', uid);
      return error ? null : !!(data[0] && data[0].agentes);
    },
    async definir(valor) {
      const { error } = await sb.from('preferencias').upsert({ user_id: uid, agentes: !!valor }, { onConflict: 'user_id' });
      if (error) throw error;
    },
    async conexoes() {
      try { return (await auth('/user/oauth/grants')) || []; } catch (e) { return []; }
    },
    desconectar: (id) => auth('/user/oauth/grants?client_id=' + encodeURIComponent(id), 'DELETE')
  };

  /* ---------- assets: PDFs e anexos no Storage (bucket privado) ----------
     Caminho: <quem enviou>/<id>. A tabela arquivos diz a qual projeto pertence. */
  const urls = new Map(), caminhos = new Map();
  function novoId() {
    return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/-/g, '');
  }
  async function caminho(id) {
    if (!caminhos.has(id)) {
      const { data, error } = await sb.from('arquivos').select('enviado_por').eq('id', id);
      if (error) throw error;
      if (!data.length) return uid + '/' + id;
      caminhos.set(id, data[0].enviado_por + '/' + id);
    }
    return caminhos.get(id);
  }
  const assets = {
    async upload(arquivo, o = {}) {
      const id = novoId(), onde = uid + '/' + id;
      const { error } = await sb.storage.from(BUCKET).upload(onde, arquivo, {
        contentType: o.type || arquivo.type || 'application/octet-stream', upsert: false
      });
      if (error) {
        const st = Number(error.statusCode || error.status);
        throw { code: st === 413 ? 'too_large' : st === 429 ? 'rate_limited' : 'quota_or_state', detail: error };
      }
      const reg = await sb.from('arquivos').insert({ id, dono: donoDoProjeto(o.projeto), projeto: o.projeto, item: o.item });
      if (reg.error) {
        await sb.storage.from(BUCKET).remove([onde]);
        throw { code: 'sem_permissao', detail: reg.error };
      }
      caminhos.set(id, onde);
      return { id, sizeBytes: arquivo.size };
    },
    async delete(id) {
      urls.delete(id);
      const { data, error } = await sb.storage.from(BUCKET).remove([await caminho(id)]);
      if (error) throw error;
      const reg = await sb.from('arquivos').delete().eq('id', id).select('id');
      if (reg.error) throw reg.error;
      if (!(data && data.length) && !reg.data.length && caminhos.has(id)) throw { code: 'sem_permissao' };
      caminhos.delete(id);
      return { deleted: true };
    }
  };
  async function blobUrl(id) {
    const c = urls.get(id);
    if (c && c.ate > Date.now()) return c.url;
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(await caminho(id), 3600);
    if (error || !data) throw error || new Error('sem url');
    urls.set(id, { url: data.signedUrl, ate: Date.now() + 50 * 60 * 1000 });
    return data.signedUrl;
  }
  /* o app pede '/_blob/<id>'; aqui isso vira um endereço assinado do Storage */
  window.fetch = async (u, o) => {
    if (typeof u === 'string' && u.indexOf('/_blob/') === 0) return f0(await blobUrl(u.slice(7)), o);
    return f0(u, o);
  };
  window.blobUrl = blobUrl;

  /* ---------- downloads: baixa o arquivo no navegador ---------- */
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return { saved: true };
    }
  };

  /* ---------- user ---------- */
  const meta = usuario.user_metadata || {};
  const user = {
    async id() { return uid; },
    async email() { return email; },
    async profiles(ids) {
      const nome = meta.full_name || meta.name || (usuario.email || '').split('@')[0] || '';
      const o = {}; (ids || []).forEach(i => { o[i] = { name: nome }; });
      return o;
    }
  };

  const modulos = { db, user, assets, downloads, equipe, convites, agentes };
  return { use: async (nome) => modulos[nome] || null, blobUrl };
}
