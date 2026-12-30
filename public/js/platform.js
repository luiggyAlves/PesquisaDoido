/* Camada que dá ao caderno o mesmo contrato que ele tinha dentro do Claude
   (window.claude.use('db' | 'user' | 'assets' | 'downloads' | 'mcp')),
   agora sobre o Supabase e o Google Drive. */

const BUCKET = 'arquivos';

export function criarPlataforma(sb, usuario, opcoes = {}) {
  const uid = usuario.id;
  const getDriveToken = opcoes.getDriveToken || (() => null);
  const f0 = (opcoes.fetch || window.fetch).bind(window);

  /* ---------- db: um documento por item, na tabela public.docs ---------- */
  const db = {
    collection() {
      /* cópia local do que está no banco; cada gravação ou exclusão feita aqui
         entra nela na hora, sem esperar o aviso do Realtime (que não chega nas
         exclusões, por causa do filtro por usuário) */
      const mapa = new Map();
      const enviadas = new Map(); /* id -> horários das gravações feitas aqui */
      const ultima = new Map();   /* id -> horário da mais recente; null se apagado */
      /* aviso atrasado de uma gravação nossa que já foi substituída ou apagada */
      const atrasado = (r) => {
        const t = Date.parse(r.updated_at);
        return enviadas.has(r.id) && enviadas.get(r.id).has(t) && ultima.get(r.id) !== t;
      };
      /* muda a cópia local e devolve como desfazer, caso o banco recuse */
      function mudar(id, valor, quando) {
        const tinha = mapa.has(id), antes = mapa.get(id), quandoAntes = ultima.get(id);
        if (valor === undefined) mapa.delete(id); else mapa.set(id, valor);
        ultima.set(id, quando);
        return () => {
          if (ultima.get(id) !== quando) return; /* já houve outra mudança depois */
          if (tinha) mapa.set(id, antes); else mapa.delete(id);
          ultima.set(id, quandoAntes);
        };
      }
      return {
        doc(id) {
          return {
            async set(obj) {
              const agora = new Date();
              if (!enviadas.has(id)) enviadas.set(id, new Set());
              enviadas.get(id).add(agora.getTime());
              const desfazer = mudar(id, obj, agora.getTime());
              const { error } = await sb.from('docs').upsert({
                user_id: uid, id, data: obj, updated_at: agora.toISOString()
              });
              if (error) { desfazer(); throw error; }
            },
            async delete() {
              const desfazer = mudar(id, undefined, null);
              const { error } = await sb.from('docs').delete().eq('user_id', uid).eq('id', id);
              if (error) { desfazer(); throw error; }
            }
          };
        },
        onSnapshot(cb, errCb) {
          let canal = null, vivo = true;
          const emitir = () => cb({
            docs: [...mapa].map(([id, d]) => ({ id, data: () => d, exists: true })),
            metadata: { fromCache: false }
          });
          (async () => {
            try {
              for (let de = 0; ; de += 1000) {
                const { data, error } = await sb.from('docs').select('id,data').eq('user_id', uid).range(de, de + 999);
                if (error) throw error;
                data.forEach(r => mapa.set(r.id, r.data));
                if (data.length < 1000) break;
              }
              if (!vivo) return;
              emitir();
              canal = sb.channel('docs-' + uid)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'user_id=eq.' + uid }, (p) => {
                  if (p.eventType === 'DELETE') {
                    if (!p.old || p.old.user_id !== uid) return;
                    mapa.delete(p.old.id);
                  } else if (p.new && p.new.user_id === uid && !atrasado(p.new)) {
                    mapa.set(p.new.id, p.new.data);
                  }
                  emitir();
                })
                .subscribe();
            } catch (e) { if (errCb) errCb(e); }
          })();
          return () => { vivo = false; if (canal) sb.removeChannel(canal); };
        }
      };
    }
  };

  /* ---------- assets: PDFs e anexos no Storage (bucket privado) ---------- */
  const urls = new Map();
  function novoId() {
    return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/-/g, '');
  }
  const assets = {
    async upload(arquivo, o = {}) {
      const id = novoId();
      const { error } = await sb.storage.from(BUCKET).upload(uid + '/' + id, arquivo, {
        contentType: o.type || arquivo.type || 'application/octet-stream', upsert: false
      });
      if (error) {
        const st = Number(error.statusCode || error.status);
        throw { code: st === 413 ? 'too_large' : st === 429 ? 'rate_limited' : 'quota_or_state', detail: error };
      }
      return { id, sizeBytes: arquivo.size };
    },
    async delete(id) {
      urls.delete(id);
      const { error } = await sb.storage.from(BUCKET).remove([uid + '/' + id]);
      if (error) throw error;
      return { deleted: true };
    }
  };
  async function blobUrl(id) {
    const c = urls.get(id);
    if (c && c.ate > Date.now()) return c.url;
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(uid + '/' + id, 3600);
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
    async profiles(ids) {
      const nome = meta.full_name || meta.name || (usuario.email || '').split('@')[0] || '';
      const o = {}; (ids || []).forEach(i => { o[i] = { name: nome }; });
      return o;
    }
  };

  /* ---------- mcp: o backup no Drive usa a API do Google com o token do login ---------- */
  function erroDrive(status) {
    return { code: status === 401 ? 'needs_reauth' : status === 403 ? 'blocked_by_policy' : 'upstream_error' };
  }
  async function drive(caminho, init = {}) {
    const tok = getDriveToken();
    if (!tok) throw { code: 'needs_reauth' };
    const r = await f0('https://www.googleapis.com' + caminho, {
      ...init, headers: { Authorization: 'Bearer ' + tok, ...(init.headers || {}) }
    });
    if (!r.ok) throw erroDrive(r.status);
    return r;
  }
  function traduzConsulta(q) {
    return q.replace(/\btitle\b/g, 'name').replace(/parentId\s*=\s*'([^']+)'/g, "'$1' in parents");
  }
  const ferramentas = {
    async search_files(i) {
      const p = new URLSearchParams({
        q: traduzConsulta(i.query || ''), pageSize: String(i.pageSize || 10),
        fields: 'files(id,name,mimeType,modifiedTime)', spaces: 'drive'
      });
      if (i.orderBy) p.set('orderBy', i.orderBy);
      const r = await drive('/drive/v3/files?' + p);
      return { payload: await r.json() };
    },
    async create_file(i) {
      const meta = { name: i.title };
      if (i.parentId) meta.parents = [i.parentId];
      if (i.mimeType) meta.mimeType = i.mimeType;
      if (i.textContent == null) {
        const r = await drive('/drive/v3/files?fields=id,name', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta)
        });
        return { payload: await r.json() };
      }
      const limite = 'caderno' + Date.now();
      const corpo = '--' + limite + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
        '\r\n--' + limite + '\r\nContent-Type: ' + (i.contentMimeType || 'text/plain') + '; charset=UTF-8\r\n\r\n' + i.textContent +
        '\r\n--' + limite + '--';
      const r = await drive('/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
        method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + limite }, body: corpo
      });
      return { payload: await r.json() };
    },
    async download_file_content(i) {
      const r = await drive('/drive/v3/files/' + encodeURIComponent(i.fileId) + '?alt=media');
      return { payload: { content: await r.text() } };
    }
  };
  const mcp = {
    async callTool(servidor, ferramenta, entrada) {
      if (servidor !== 'Google Drive' || !ferramentas[ferramenta]) throw { code: 'not_in_manifest' };
      return ferramentas[ferramenta](entrada || {});
    }
  };

  const modulos = { db, user, assets, downloads, mcp };
  return { use: async (nome) => modulos[nome] || null, blobUrl };
}
