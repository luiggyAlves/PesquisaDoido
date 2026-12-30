/* Junta duas edições feitas a partir da mesma versão (como o "merge" do Git),
   para que uma pessoa não apague o que a outra escreveu. */
(function (raiz) {
  'use strict';
  var TEXTOS = { texto: 1, caderno: 1, nota: 1, resultado: 1, objetivo: 1, parametros: 1, pergunta: 1 };

  function partes(s) { return (s || '').match(/\s+|[^\s]+/g) || []; }

  /* trechos de "a" que "b" trocou: [{ini, fim, novo}] (algoritmo de Myers) */
  function diferencas(a, b) {
    var ini = 0, fa = a.length, fb = b.length;
    while (ini < fa && ini < fb && a[ini] === b[ini]) ini++;
    while (fa > ini && fb > ini && a[fa - 1] === b[fb - 1]) { fa--; fb--; }
    var x = a.slice(ini, fa), y = b.slice(ini, fb), n = x.length, m = y.length;
    if (!n && !m) return [];
    var inteiro = [{ ini: ini, fim: fa, novo: y }];
    if (!n || !m) return inteiro;
    var max = Math.min(n + m, 3000), v = {}, rastro = [], d, k, i, j, achou = false;
    v[1] = 0;
    for (d = 0; d <= max && !achou; d++) {
      var copia = {};
      for (k = -d; k <= d; k += 2) {
        i = (k === -d || (k !== d && v[k - 1] < v[k + 1])) ? v[k + 1] : v[k - 1] + 1;
        j = i - k;
        while (i < n && j < m && x[i] === y[j]) { i++; j++; }
        v[k] = copia[k] = i;
        if (i >= n && j >= m) { achou = true; break; }
      }
      rastro.push(copia);
    }
    if (!achou) return inteiro; /* mudou quase tudo: trata como um trecho só */
    /* caminho de volta, anotando os pares iguais */
    var iguais = [];
    i = n; j = m;
    for (d = rastro.length - 1; d > 0; d--) {
      var ant = rastro[d - 1];
      k = i - j;
      var kAnt = (k === -d || (k !== d && ant[k - 1] < ant[k + 1])) ? k + 1 : k - 1;
      var iAnt = ant[kAnt], jAnt = iAnt - kAnt;
      var meioI = kAnt === k + 1 ? iAnt : iAnt + 1;
      while (i > meioI) { i--; j--; iguais.push([i, j]); }
      i = iAnt; j = jAnt;
    }
    while (i > 0 && j > 0) { i--; j--; iguais.push([i, j]); }
    iguais.reverse();
    iguais.push([n, m]);
    var saida = [], pi = 0, pj = 0;
    iguais.forEach(function (p) {
      if (p[0] > pi || p[1] > pj) saida.push({ ini: ini + pi, fim: ini + p[0], novo: y.slice(pj, p[1]) });
      pi = p[0] + 1; pj = p[1] + 1;
    });
    return saida;
  }

  function aplica(base, ini, fim, trechos) {
    var out = [], p = ini;
    trechos.forEach(function (t) { out = out.concat(base.slice(p, t.ini), t.novo); p = t.fim; });
    return out.concat(base.slice(p, fim)).join('');
  }

  /* devolve {texto, conflito}; no mesmo trecho, guarda as duas versões */
  function texto(base, meu, deles) {
    base = base || ''; meu = meu || ''; deles = deles || '';
    if (meu === deles || base === deles) return { texto: meu, conflito: false };
    if (base === meu) return { texto: deles, conflito: false };
    var b = partes(base);
    var todos = diferencas(b, partes(meu)).map(function (t) { t.meu = true; return t; })
      .concat(diferencas(b, partes(deles)))
      .sort(function (p, q) { return p.ini - q.ini || p.fim - q.fim; });
    var out = '', p = 0, conflito = false, i = 0;
    while (i < todos.length) {
      var ini = todos[i].ini, fim = todos[i].fim, grupo = [todos[i]];
      for (i++; i < todos.length && (todos[i].ini < fim || todos[i].ini === ini); i++) {
        grupo.push(todos[i]); fim = Math.max(fim, todos[i].fim);
      }
      var meus = grupo.filter(function (t) { return t.meu; }), seus = grupo.filter(function (t) { return !t.meu; });
      var trecho;
      if (!seus.length) trecho = aplica(b, ini, fim, meus);
      else if (!meus.length) trecho = aplica(b, ini, fim, seus);
      else {
        var m = aplica(b, ini, fim, meus), s = aplica(b, ini, fim, seus);
        if (m === s || m.indexOf(s) === 0) trecho = m;
        else if (s.indexOf(m) === 0) trecho = s;
        else { conflito = true; trecho = s + (/\s$/.test(s) || /^\s/.test(m) || !s || !m ? '' : ' ') + m; }
      }
      out += b.slice(p, ini).join('') + trecho;
      p = fim;
    }
    return { texto: out + b.slice(p).join(''), conflito: conflito };
  }

  /* comparação que ignora a ordem das chaves (o banco devolve em outra ordem) */
  function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (!v || typeof v !== 'object') return v;
    var o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = canon(v[k]); }); return o;
  }
  function igual(a, b) { return JSON.stringify(canon(a)) === JSON.stringify(canon(b)); }

  /* anexos: soma o que cada lado acrescentou e tira o que cada lado removeu */
  function listas(base, meu, deles) {
    var ids = function (l) { var o = {}; (l || []).forEach(function (x) { o[x.id] = 1; }); return o; };
    var nb = ids(base), nm = ids(meu), nd = ids(deles);
    return (deles || []).filter(function (x) { return !(nb[x.id] && !nm[x.id]); })
      .concat((meu || []).filter(function (x) { return !nb[x.id] && !nd[x.id]; }));
  }

  /* campo a campo: vale o lado que mudou; se os dois mudaram, junta texto e anexos */
  function registro(base, meu, deles) {
    var out = {}, conflito = false, chaves = {};
    [base, meu, deles].forEach(function (o) { Object.keys(o || {}).forEach(function (k) { chaves[k] = 1; }); });
    Object.keys(chaves).forEach(function (k) {
      var b = base[k], m = meu[k], d = deles[k], v;
      if (igual(m, b)) v = d;
      else if (igual(d, b) || igual(m, d)) v = m;
      else if (TEXTOS[k] && typeof m === 'string' && typeof d === 'string') {
        var r = texto(b, m, d); v = r.texto; conflito = conflito || r.conflito;
      } else if (k === 'anexos') v = listas(b, m, d);
      else v = m;
      if (v !== undefined) out[k] = v;
    });
    return { dados: out, conflito: conflito };
  }

  raiz.cadernoJuntar = { texto: texto, registro: registro, igual: igual };
})(typeof window !== 'undefined' ? window : globalThis);
