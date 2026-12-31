(function(){
'use strict';
/* ---------- esquema das seções ---------- */
var STATUS_LEIT=[['para-ler','Para ler'],['lendo','Lendo'],['lido','Lido']];
var STATUS_EXP=[['planejado','Planejado'],['rodando','Rodando'],['concluido','Concluído'],['falhou','Falhou']];
var STATUS_TAR=[['afazer','A fazer'],['fazendo','Fazendo'],['feito','Feito']];
var CAT_TAR=[['leitura','Leitura'],['experimento','Experimento'],['escrita','Escrita'],['outro','Outro']];
var TIPO_IDEIA=[['hipotese','Hipótese'],['experimento','Experimento'],['escrita','Escrita'],['outro','Outro']];
var WIP=3;
var SCHEMA={
  leitura:{singular:'leitura',fields:[
    {k:'titulo',l:'Título do artigo',t:'text',req:1},
    {k:'autores',l:'Autores e ano',t:'text',half:1},
    {k:'link',l:'Link ou DOI',t:'text',half:1},
    {k:'status',l:'Status',t:'select',o:STATUS_LEIT,half:1,def:'para-ler'},
    {k:'relevancia',l:'Relevância (1 a 5)',t:'select',o:[['0','—'],['1','1'],['2','2'],['3','3'],['4','4'],['5','5']],half:1,def:'0'},
    {k:'nota',l:'O que isso muda no meu projeto?',t:'area'},
    {k:'tags',l:'Tags (separadas por vírgula)',t:'text'}]},
  experimento:{singular:'experimento',fields:[
    {k:'titulo',l:'Nome do experimento',t:'text',req:1},
    {k:'data',l:'Data',t:'date',half:1,def:'hoje'},
    {k:'status',l:'Status',t:'select',o:STATUS_EXP,half:1,def:'planejado'},
    {k:'objetivo',l:'Objetivo',t:'area'},
    {k:'dados',l:'Dados e versão',t:'text'},
    {k:'parametros',l:'Parâmetros e configuração',t:'area'},
    {k:'metricas',l:'Métricas',t:'text'},
    {k:'resultado',l:'Resultado e conclusão',t:'area'},
    {k:'tags',l:'Tags (separadas por vírgula)',t:'text'}]},
  tarefa:{singular:'tarefa',fields:[
    {k:'titulo',l:'Tarefa',t:'text',req:1},
    {k:'categoria',l:'Categoria',t:'select',o:CAT_TAR,half:1,def:'outro'},
    {k:'prazo',l:'Prazo',t:'date',half:1},
    {k:'status',l:'Coluna',t:'select',o:STATUS_TAR,def:'afazer'}]},
  projeto:{singular:'projeto',fields:[
    {k:'nome',l:'Nome do projeto',t:'text',req:1},
    {k:'pergunta',l:'Pergunta central: o que ele quer responder?',t:'area'}]},
  escrita:{singular:'seção',fields:[
    {k:'titulo',l:'Nome da seção',t:'text',req:1}]},
  ideia:{singular:'ideia',fields:[
    {k:'texto',l:'Ideia',t:'area',req:1},
    {k:'tipo',l:'Tipo',t:'select',o:TIPO_IDEIA,def:'hipotese'},
    {k:'artigo',l:'Artigo relacionado (da seção Leitura)',t:'select',o:function(){
      return [['','Nenhum']].concat(ofKind('leitura').sort(function(a,b){return (b.criado||0)-(a.criado||0)}).map(function(x){return [x.id,x.titulo.length>80?x.titulo.slice(0,80)+'…':x.titulo]}));
    }}]}
};
var TABS=[['leitura','Leitura'],['experimento','Experimentos'],['tarefa','Tarefas'],['ideia','Ideias'],['escrita','Escrita']];
var SECOES=[['perguntas','Perguntas de pesquisa'],['resumo','Resumo'],['introducao','Introdução'],['relacionados','Trabalhos relacionados'],['metodologia','Metodologia'],['resultados','Resultados'],['discussao','Discussão'],['conclusao','Conclusão'],['referencias','Referências']];
var STATUS_ESC=[['rascunho','Rascunho'],['revisando','Revisando'],['pronto','Pronto']];

/* ---------- utilidades ---------- */
function h(tag,attrs,kids){
  var e=document.createElement(tag);
  if(attrs)for(var k in attrs){var v=attrs[k];if(v==null||v===false)continue;
    if(k==='class')e.className=v;else if(k.slice(0,2)==='on')e.addEventListener(k.slice(2),v);else if(v===true)e.setAttribute(k,'');
    else if((k==='href'||k==='src')&&typeof v==='string'&&v.indexOf('/_blob/')===0&&window.blobUrl){(function(el,attr,id){window.blobUrl(id).then(function(u){el.setAttribute(attr,u)}).catch(function(){})})(e,k,v.slice(7))}
    else e.setAttribute(k,v);}
  (kids||[]).forEach(function(c){if(c==null||c===false)return;e.appendChild(typeof c==='string'?document.createTextNode(c):c);});
  return e;
}
function $(id){return document.getElementById(id)}
function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,7)}
function label(list,v){for(var i=0;i<list.length;i++)if(list[i][0]===v)return list[i][1];return v||''}
function slug(s){return (s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)}
function fmtDate(s){if(!s)return '';var p=s.split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:s}
function toast(msg){var t=h('div',{class:'toast',role:'status'},[msg]);document.body.appendChild(t);setTimeout(function(){t.remove()},2600)}
function safeLink(s){return /^https?:\/\//i.test(s||'')?s:null}

/* ---------- armazenamento ---------- */
var items=[];            /* todos os registros, com campo kind */
var col=null;            /* coleção privada, quando o banco está disponível */
var assetsApi=null;      /* armazenamento de arquivos (PDFs), quando disponível */
var mode='conectando';   /* conectando | nuvem | local */
var LS='caderno-pesquisa-v1';
var eu={id:'',email:''}; /* quem está usando */
var membros=[];          /* convites dos projetos que vejo: {dono,projeto,email,papel} */
var equipeApi=null;
var leitorAtualizar=null; /* o leitor de PDF aberto redesenha quando chegam mudanças */
function loadLocal(){try{var r=localStorage.getItem(LS);if(r)items=JSON.parse(r)||[]}catch(e){items=[]}}
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify(items))}catch(e){}}
function find(id){for(var i=0;i<items.length;i++)if(items[i].id===id)return items[i];return null}
function clean(o){var r={};for(var k in o)if(o[k]!==undefined)r[k]=o[k];return r}
async function put(obj){
  obj=clean(obj);
  var i=items.findIndex(function(x){return x.id===obj.id});
  if(i>=0)items[i]=obj;else items.push(obj);
  render();
  if(mode==='nuvem'){
    try{await col.doc(obj.id).set(obj)}catch(e){toast(erroSalvar(e))}
  }else saveLocal();
}
function erroSalvar(e){
  var c=e&&e.code;
  if(c==='sem_permissao')return 'Você não tem permissão para alterar isso.';
  if(c==='apagado')return 'Esse item foi apagado por outra pessoa.';
  if(c==='ocupado')return 'Muita gente gravando ao mesmo tempo. Tente de novo.';
  if(e&&e.code==='23514')return 'Esse item passou do tamanho máximo (1 MB).';
  return 'Não consegui salvar na nuvem. Tente de novo.';
}
async function del(id){
  var gone=find(id);
  if(gone&&gone.pdf&&assetsApi){try{await assetsApi.delete(gone.pdf)}catch(e){}}
  if(gone&&gone.kind==='leitura')await dropAnnots(id);
  if(gone&&gone.anexos&&assetsApi){
    for(var ai=0;ai<gone.anexos.length;ai++){if(gone.anexos[ai].asset){try{await assetsApi.delete(gone.anexos[ai].asset)}catch(e){}}}
  }
  items=items.filter(function(x){return x.id!==id});
  render();
  if(mode==='nuvem'){try{await col.doc(id).delete()}catch(e){toast(e&&e.code==='sem_permissao'?'Você não tem permissão para apagar isso.':'Não consegui apagar na nuvem.')}}
  else saveLocal();
}
/* projetos: cada registro de trabalho carrega o campo proj; registros antigos, sem proj, formam o projeto "legacy" */
var curProj=null;
function isWork(x){return x.kind!=='projeto'&&x.kind!=='meta'}
function projOf(x){return x.proj||'legacy'}
function projects(){
  var ps=items.filter(function(x){return x.kind==='projeto'});
  var has=ps.some(function(p){return p.id==='legacy'});
  if(!has&&items.some(function(x){return isWork(x)&&!x.proj})){
    var m=find('meta')||{};
    ps=ps.concat([{id:'legacy',kind:'projeto',nome:m.nome||'Projeto anterior',pergunta:m.pergunta||'',criado:0}]);
  }
  return ps;
}
function projById(id){return projects().filter(function(p){return p.id===id})[0]||null}
function ofKind(k){return items.filter(function(x){return x.kind===k&&projOf(x)===curProj})}
function countsFor(pid){
  var it=items.filter(function(x){return isWork(x)&&projOf(x)===pid}),t0=today();
  function n(k,f){return it.filter(function(x){return x.kind===k&&(!f||f(x))}).length}
  return {ler:n('leitura'),exp:n('experimento'),
    fazendo:n('tarefa',function(x){return x.status==='fazendo'}),
    atras:n('tarefa',function(x){return x.prazo&&x.prazo<t0&&x.status!=='feito'}),
    ideias:n('ideia'),total:it.length};
}

/* ---------- quem pode o quê (o banco confere de novo; aqui só escondemos o que não vale) ---------- */
function donoDoProj(pid){var p=projById(pid);return p&&p._dono||eu.id}
function papelDe(pid){
  if(mode!=='nuvem')return 'dono';
  var p=projById(pid);
  if(!p||!p._dono||p._dono===eu.id)return 'dono';
  var m=membros.filter(function(x){return x.dono===p._dono&&x.projeto===pid&&x.email===eu.email})[0];
  return m?m.papel:'leitor';
}
function podeCriar(pid){return papelDe(pid||curProj)!=='leitor'}
function souCriador(it){return !it._por||it._por===eu.id}
function liberado(it){return (it._lib||[]).indexOf(eu.email)>=0}
function projDoItem(it){return it.kind==='projeto'?it.id:projOf(it)}
function podeApagar(it){
  var papel=papelDe(projDoItem(it));
  if(papel==='dono')return true;
  if(papel!=='editor'||it.kind==='projeto')return false;
  if(souCriador(it)||liberado(it))return true;
  if(it.kind==='anotacao'){var l=find(it.leitura);return !!l&&(souCriador(l)||liberado(l))}
  return false;
}
/* o texto da aba Escrita é de todos os editores */
function podeEditar(it){return podeApagar(it)||(it.kind==='escrita'&&papelDe(projOf(it))==='editor')}
function podeLiberar(it){return mode==='nuvem'&&(papelDe(projOf(it))==='dono'||(papelDe(projOf(it))==='editor'&&souCriador(it)))}
function equipeDe(pid){var d=donoDoProj(pid);return membros.filter(function(m){return m.projeto===pid&&m.dono===d})}
function nomeAutor(it){
  if(!it._autor||!equipeDe(projDoItem(it)).length)return '';
  return it._por===eu.id?'por você':'por '+it._autor.split('@')[0];
}
var NOME_PAPEL={dono:'dono',editor:'editor',leitor:'leitor'};

/* ---------- conta ---------- */
var conta={ok:false,nome:''};
function paintConta(){
  var b=$('conta');if(!b)return;
  b.textContent='';
  var nome=conta.nome||(conta.ok?'Minha conta':'Sem conta');
  b.appendChild(h('span',{class:'av'},[nome.charAt(0).toUpperCase()]));
  b.appendChild(h('span',null,[nome]));
}
function semMeta(o){var r={};for(var k in o)if(k.charAt(0)!=='_')r[k]=o[k];return r}
function openConta(){
  var ov=h('div',{class:'ov'});
  function close(){ov.remove();document.removeEventListener('keydown',onKey)}
  function onKey(e){if(e.key==='Escape')close()}
  document.addEventListener('keydown',onKey);
  var st=h('p',{class:'conta-st',role:'status'});
  function aviso(t,erro){st.textContent=t;st.className='conta-st'+(erro?' err':'')}
  var bB=h('button',{class:'btn primary',type:'button'},['Baixar backup']);
  bB.addEventListener('click',async function(){
    try{
      var dl=await window.claude.use('downloads');
      var d=new Date(),p=function(n){return String(n).padStart(2,'0')};
      var arq='caderno-'+today()+'-'+p(d.getHours())+p(d.getMinutes())+'.json';
      flushEsc();
      await dl.save({filename:arq,data:JSON.stringify({app:'caderno-pesquisa',versao:1,exportado:d.toISOString(),itens:items.filter(function(x){return !x._dono||x._dono===eu.id}).map(semMeta)})});
      aviso('Backup baixado: '+arq+'. PDFs e anexos não vão no arquivo.');
    }catch(e){aviso('Não consegui baixar o backup.',true)}
  });
  var bI=h('button',{class:'btn',type:'button'},['Importar arquivo de backup']);
  bI.addEventListener('click',function(){
    var inp=h('input',{type:'file',accept:'.json,application/json',style:'display:none'});
    inp.addEventListener('change',async function(){
      var f=inp.files&&inp.files[0];inp.remove();if(!f)return;
      try{
        var o=JSON.parse(await f.text());
        if(!o||!Array.isArray(o.itens))throw new Error('formato');
        var novos=o.itens.filter(function(x){return x&&x.id&&x.kind&&!find(x.id)});
        for(var i=0;i<novos.length;i++){await put(novos[i])}
        aviso(novos.length?(novos.length+' itens importados. PDFs e anexos n\u00e3o v\u00eam no arquivo.'):'Nada a importar: tudo do arquivo j\u00e1 est\u00e1 aqui.');
      }catch(e){aviso('Esse arquivo n\u00e3o \u00e9 um backup do caderno.',true)}
    });
    document.body.appendChild(inp);inp.click();
  });
  var botoes=h('div',{style:'display:flex;gap:8px;flex-wrap:wrap'},[bB,bI]);
  window.claude.use('convites').then(async function(api){
    if(api&&await api.souAdmin())botoes.appendChild(h('button',{class:'btn',type:'button',onclick:function(){close();openConvites(api)}},['Convidar pessoas']));
  });
  var ia=h('div',{style:'display:grid;gap:8px'});
  window.claude.use('agentes').then(function(api){if(api)blocoAgentes(ia,api)});
  var nome=conta.nome||(conta.ok?'Minha conta':'Sem conta');
  var m=h('div',{class:'modal',role:'dialog','aria-modal':'true','aria-label':'Conta'},[
    h('h2',null,['Conta']),
    h('div',{style:'display:flex;gap:10px;align-items:center'},[h('span',{class:'av'},[nome.charAt(0).toUpperCase()]),h('strong',null,[nome])]),
    h('p',{class:'meta',style:'margin:0'},[conta.ok?'Seus projetos, leituras, PDFs e anotações ficam salvos nesta conta e aparecem em qualquer dispositivo em que você entrar com ela. Cada pessoa vê os próprios projetos e os que foram compartilhados com ela.':'Você não está com uma conta conectada, então os dados ficam só neste navegador. Entre com a sua conta para salvar na conta.']),
    botoes,
    st,
    ia,
    h('div',{class:'mf'},[window.cadernoSair?h('button',{class:'btn ghost',type:'button',onclick:function(){window.cadernoSair()}},['Sair da conta']):h('span'),h('button',{class:'btn ghost',type:'button',onclick:close},['Fechar'])])]);
  ov.addEventListener('mousedown',function(e){if(e.target===ov)close()});
  ov.appendChild(m);document.body.appendChild(ov);
}
async function initStore(){
  loadLocal();
  var db=null,user=null,id=null;
  try{
    if(window.claude&&window.claude.use){
      db=await window.claude.use('db');
      user=await window.claude.use('user');
      id=user?await user.id():null;
      conta.ok=!!id;
      if(id){eu.id=id;eu.email=await user.email()}
      equipeApi=await window.claude.use('equipe');
      db.aoJuntar(function(){toast('Vocês mexeram no mesmo trecho: as duas versões foram mantidas.')});
      if(id){try{var ps=await user.profiles([id]);conta.nome=(ps&&ps[id]&&ps[id].name)||''}catch(e){}}
    }
  }catch(e){}
  if(!db||!id){mode='local';paintSync();render();return}
  col=db.collection('data/users/'+id);
  var timer=setTimeout(function(){if(mode==='conectando'){paintSync('lento')}},10000);
  var first=true;
  col.onSnapshot(function(snap){
    clearTimeout(timer);
    var cloud=snap.docs.map(function(d){var o=d.data()||{};o.id=d.id;return o});
    if(first&&!snap.metadata.fromCache){
      first=false;
      /* leva para a nuvem o que existia só neste navegador, uma única vez */
      var have={};cloud.forEach(function(c){have[c.id]=1});
      var pend=items.filter(function(x){return !have[x.id]});
      if(pend.length&&cloud.length===0){
        pend.forEach(function(x){col.doc(x.id).set(clean(x)).catch(function(){})});
        cloud=cloud.concat(pend);
        try{localStorage.removeItem(LS)}catch(e){}
      }
    }
    items=cloud;membros=snap.membros||[];mode='nuvem';paintSync();render();
    sincronizarEscrita();
    if(leitorAtualizar)leitorAtualizar();
  },function(){clearTimeout(timer);mode='local';paintSync();render()});
}
function paintSync(state){
  paintConta();
  var s=$('sync');if(!s)return;s.classList.remove('warn');
  if(mode==='nuvem')s.textContent='salvo na sua conta';
  else if(mode==='local'){s.textContent='salvo só neste navegador';s.classList.add('warn')}
  else if(state==='lento'){s.textContent='sem resposta, dados podem estar desatualizados';s.classList.add('warn')}
  else s.textContent='conectando…';
}

/* ---------- estado da interface ---------- */
var tab='leitura';
var filtro={leitura:'todos',experimento:'todos',ideia:'todos'};
var busca={leitura:'',experimento:'',ideia:''};
var showArch=false;
var HASHRE=/^p-([a-z0-9]+)-(leitura|experimento|escrita|tarefa|ideia)$/;
function parseHash(){var m=HASHRE.exec(location.hash.slice(1));return m?{p:m[1],t:m[2]}:null}
function setHash(){try{history.replaceState(null,'',curProj?'#p-'+curProj+'-'+tab:location.pathname+location.search)}catch(e){}}
function navTo(pid,t){
  curProj=pid;if(t)tab=t;
  filtro={leitura:'todos',experimento:'todos',ideia:'todos'};busca={leitura:'',experimento:'',ideia:''};
  setHash();try{window.scrollTo(0,0)}catch(e){}render();
}
var h0=parseHash();if(h0){curProj=h0.p;tab=h0.t}

/* ---------- formulário em janela ---------- */
function openForm(kind,item,preset){
  var sc=SCHEMA[kind];var isNew=!item;
  var data=Object.assign({},item||{});
  if(isNew){sc.fields.forEach(function(f){if(f.def!==undefined)data[f.k]=f.def==='hoje'?today():f.def});Object.assign(data,preset||{})}
  var ov=h('div',{class:'ov'});
  var form=h('form',{class:'modal',role:'dialog','aria-modal':'true','aria-label':(isNew?'Novo registro de ':'Editar ')+sc.singular});
  form.appendChild(h('h2',null,[(isNew?(kind==='experimento'||kind==='projeto'?'Novo ':'Nova '):'Editar ')+sc.singular]));
  var inputs={};var row=null;
  sc.fields.forEach(function(f){
    var inp;
    if(f.t==='area')inp=h('textarea',{id:'f-'+f.k});
    else if(f.t==='select'){inp=h('select',{id:'f-'+f.k},(typeof f.o==='function'?f.o():f.o).map(function(o){return h('option',{value:o[0]},[o[1]])}))}
    else inp=h('input',{id:'f-'+f.k,type:f.t});
    inp.value=data[f.k]!=null?data[f.k]:'';
    inputs[f.k]=inp;
    var box=h('div',{class:'fld'},[h('label',{for:'f-'+f.k},[f.l]),inp]);
    if(f.half){
      if(!row){row=h('div',{class:'two'});form.appendChild(row)}
      row.appendChild(box);
      if(row.children.length===2)row=null;
    }else{row=null;form.appendChild(box)}
  });
  var pdfInp=null;
  if(kind==='leitura'&&assetsApi){
    pdfInp=h('input',{id:'f-pdf',type:'file',accept:'application/pdf,.pdf'});
    form.appendChild(h('div',{class:'fld'},[h('label',{for:'f-pdf'},['Arquivo PDF (até 32 MB)']),pdfInp,
      item&&item.pdf?h('div',{style:'font-size:13px;color:var(--ink2)'},['PDF atual: '+(item.pdfNome||'artigo.pdf')+'. Escolher outro arquivo substitui o atual e apaga as anotações feitas nele.']):null]));
  }
  if(kind==='leitura'){
    var tituloTocado=!!(item&&item.titulo);
    inputs.titulo.addEventListener('input',function(){tituloTocado=true});
    var aviso=h('div',{style:'font-size:13px;color:var(--ink2)'});
    form.appendChild(aviso);
    var aplicar=function(m,fonte){
      if(m.titulo&&(!tituloTocado||!inputs.titulo.value.trim())){inputs.titulo.value=m.titulo;tituloTocado=false}
      if(m.autores&&!inputs.autores.value.trim())inputs.autores.value=m.autores;
      if(m.link&&!inputs.link.value.trim())inputs.link.value=m.link;
      aviso.textContent=m.titulo?('Título e dados preenchidos '+fonte+'. Confira antes de salvar.'):'Não consegui descobrir o título. Preencha à mão.';
    };
    if(pdfInp)pdfInp.addEventListener('change',async function(){
      var f=pdfInp.files&&pdfInp.files[0];if(!f)return;
      aviso.textContent='Lendo o título do PDF…';
      aplicar(await lerMetaPdf(f),'a partir do PDF');
    });
    inputs.link.addEventListener('change',async function(){
      var d=achaDoi(inputs.link.value);
      if(!d||inputs.titulo.value.trim())return;
      aviso.textContent='Buscando o título pelo DOI…';
      var m=await crossref(d);
      if(m&&m.titulo)aplicar(m,'a partir do DOI');else aviso.textContent='Não consegui buscar esse DOI. Preencha o título à mão.';
    });
  }
  function close(){ov.remove();document.removeEventListener('keydown',onKey)}
  function onKey(e){if(e.key==='Escape')close()}
  document.addEventListener('keydown',onKey);
  var actions=h('div',{class:'mf'},[
    h('button',{type:'button',class:'btn ghost',onclick:close},['Cancelar']),
    h('button',{type:'submit',class:'btn primary'},['Salvar'])]);
  form.appendChild(actions);
  form.addEventListener('submit',async function(e){
    e.preventDefault();
    var out=Object.assign({},item||{},{id:item?item.id:uid(),kind:kind});
    if(kind!=='projeto'&&isNew)out.proj=curProj;
    var ok=true;
    sc.fields.forEach(function(f){var v=inputs[f.k].value.trim();if(f.req&&!v){ok=false;inputs[f.k].focus()}out[f.k]=v});
    if(!ok)return;
    var file=pdfInp&&pdfInp.files&&pdfInp.files[0];
    if(file){
      var sb=form.querySelector('button[type=submit]');sb.disabled=true;sb.textContent='Enviando PDF…';
      try{
        var oldPdf=out.pdf;
        Object.assign(out,await uploadPdf(file,out.proj||projOf(out),out.id));
        if(oldPdf){try{await assetsApi.delete(oldPdf)}catch(e2){}await dropAnnots(out.id)}
      }catch(err){sb.disabled=false;sb.textContent='Salvar';toast(uploadMsg(err));return}
    }
    if(kind==='experimento'&&isNew){out.num=ofKind('experimento').reduce(function(m,x){return Math.max(m,x.num||0)},0)+1}
    if(kind==='tarefa'&&!out.ordem)out.ordem=Date.now();
    if(kind==='leitura'||kind==='experimento'||kind==='ideia'||kind==='projeto'||kind==='escrita'){if(isNew)out.criado=Date.now()}
    close();await put(out);
    if(kind==='projeto'&&isNew)navTo(out.id,'leitura');
  });
  ov.addEventListener('mousedown',function(e){if(e.target===ov)close()});
  ov.appendChild(form);document.body.appendChild(ov);
  var first=form.querySelector('input,textarea,select');if(first)first.focus();
}
function confirmDel(id,what){
  var ov=h('div',{class:'ov'});
  var m=h('div',{class:'modal',role:'alertdialog','aria-modal':'true'},[
    h('h2',null,['Apagar '+what+'?']),
    h('p',{style:'margin:0;color:var(--ink2)'},['Isso não pode ser desfeito.'+(find(id)&&find(id).pdf?' O PDF anexado também será apagado.':'')]),
    h('div',{class:'mf'},[
      h('button',{class:'btn ghost',type:'button',onclick:function(){ov.remove()}},['Cancelar']),
      h('button',{class:'btn primary',type:'button',style:'background:var(--warn);border-color:var(--warn);color:#fff',onclick:function(){ov.remove();del(id)}},['Apagar'])])]);
  ov.appendChild(m);document.body.appendChild(ov);m.querySelector('.btn').focus();
}

/* ---------- seções ---------- */
function toolbar(kind,statusList,addText){
  var bar=h('div',{class:'bar'});
  var s=h('input',{type:'search',placeholder:'Buscar…','aria-label':'Buscar','value':busca[kind]||''});
  s.addEventListener('input',function(){busca[kind]=s.value;renderList(kind)});
  bar.appendChild(s);
  if(statusList){
    var chips=h('div',{class:'chips'});
    [['todos','Todos']].concat(statusList).forEach(function(o){
      var n=ofKind(kind).filter(function(x){return o[0]==='todos'||(o[0]==='com-pdf'?!!x.pdf:(kind==='ideia'?x.tipo:x.status)===o[0])}).length;
      chips.appendChild(h('button',{type:'button',class:'chip','aria-pressed':String(filtro[kind]===o[0]),onclick:function(){filtro[kind]=o[0];render()}},[o[1]+' ('+n+')']));
    });
    bar.appendChild(chips);
  }
  if(podeCriar()){
    if(kind==='leitura'&&assetsApi)bar.appendChild(h('button',{class:'btn',type:'button',onclick:function(){pickPdf(importFiles,true)}},['Importar PDFs']));
    bar.appendChild(h('button',{class:'btn primary',type:'button',onclick:function(){openForm(kind)}},[addText]));
  }
  return bar;
}
function matches(it,q,fields){
  if(!q)return true;q=q.toLowerCase();
  return fields.some(function(f){return (it[f]||'').toLowerCase().indexOf(q)>=0});
}
function tagsLine(it){return it.tags?it.tags.split(',').map(function(t){return '#'+t.trim()}).filter(function(t){return t.length>1}).join(' '):''}
function actsFor(kind,it,extra){
  var a=h('div',{class:'acts'},extra||[]);
  if(podeEditar(it))a.appendChild(h('button',{class:'btn small',type:'button',onclick:function(){openForm(kind,it)}},['Editar']));
  if((kind==='leitura'||kind==='experimento')&&podeLiberar(it)&&equipeDe(projOf(it)).some(function(m){return m.papel==='editor'}))
    a.appendChild(h('button',{class:'btn small ghost',type:'button',onclick:function(){openLiberar(it)}},[(it._lib||[]).length?'Liberado para '+it._lib.length:'Liberar edição']));
  if(podeApagar(it))a.appendChild(h('button',{class:'btn small ghost',type:'button',onclick:function(){confirmDel(it.id,SCHEMA[kind].singular)}},['Apagar']));
  return a;
}
function empty(t,p){return h('div',{class:'empty'},[h('h3',null,[t]),h('p',null,[p])])}

function renderLeitura(list){
  var rows=ofKind('leitura').filter(function(x){return (filtro.leitura==='todos'||x.status===filtro.leitura||(filtro.leitura==='com-pdf'&&x.pdf))&&matches(x,busca.leitura,['titulo','autores','nota','tags'])})
    .sort(function(a,b){return (b.criado||0)-(a.criado||0)});
  if(!rows.length){list.appendChild(ofKind('leitura').length?empty('Nada por aqui','Nenhuma leitura com esse filtro.'):empty('Nenhuma leitura ainda','Registre um artigo, anexe o PDF para ler aqui mesmo e escreva em uma linha o que ele muda no seu projeto. Você também pode arrastar PDFs para esta tela.'));return}
  rows.forEach(function(x){
    var lk=safeLink(x.link);
    var rel=parseInt(x.relevancia,10)||0;
    var c=h('article',{class:'item'},[
      h('h3',null,[x.titulo]),
      h('div',{class:'meta'},[
        h('span',{class:'badge st-'+x.status},[label(STATUS_LEIT,x.status)]),
        x.autores?h('span',null,[x.autores]):null,
        rel?h('span',{class:'dots','aria-label':'Relevância '+rel+' de 5'},['●'.repeat(rel)+'○'.repeat(5-rel)]):null,
        tagsLine(x)?h('span',null,[tagsLine(x)]):null,
        nomeAutor(x)?h('span',null,[nomeAutor(x)]):null]),
      x.nota?h('div',null,[h('span',{class:'lbl'},['O que muda no meu projeto']),h('p',null,[x.nota])]):null,
      lk?h('a',{href:lk,target:'_blank',rel:'noopener noreferrer'},[lk.replace(/^https?:\/\//,'').slice(0,70)]):(x.link?h('span',{class:'meta'},[x.link]):null),
      ideiasLigadas(x),
      pdfRow(x),
      actsFor('leitura',x,x.status!=='lido'&&podeEditar(x)?[h('button',{class:'btn small',type:'button',onclick:function(){put(Object.assign({},x,{status:x.status==='para-ler'?'lendo':'lido'}))}},[x.status==='para-ler'?'Começar a ler':'Marcar como lido'])]:[])]);
    list.appendChild(c);
  });
}
function ideiasLigadas(x){
  var is=ofKind('ideia').filter(function(i){return i.artigo===x.id});
  var kids=[];
  if(is.length){
    kids.push(h('span',{class:'lbl'},['Ideias ligadas']));
    is.forEach(function(i){kids.push(h('p',null,['• '+(i.texto.length>140?i.texto.slice(0,140)+'…':i.texto)]))});
  }
  if(podeCriar())kids.push(h('div',{class:'acts'},[h('button',{class:'btn small ghost',type:'button',onclick:function(){openForm('ideia',null,{artigo:x.id})}},['Nova ideia sobre este artigo'])]));
  return h('div',null,kids);
}
function folderName(x){return (x.data||today())+'_exp'+String(x.num||0).padStart(2,'0')+'_'+(slug(x.titulo)||'sem-nome')}
function renderExp(list){
  var rows=ofKind('experimento').filter(function(x){return (filtro.experimento==='todos'||x.status===filtro.experimento)&&matches(x,busca.experimento,['titulo','objetivo','dados','parametros','metricas','resultado','tags'])})
    .sort(function(a,b){return (b.num||0)-(a.num||0)});
  if(!rows.length){list.appendChild(ofKind('experimento').length?empty('Nada por aqui','Nenhum experimento com esse filtro.'):empty('Nenhum experimento ainda','Registre também os que falharam. Eles evitam retrabalho e viram material para os métodos.'));return}
  rows.forEach(function(x){
    var fields=[['Objetivo',x.objetivo],['Dados',x.dados],['Parâmetros',x.parametros],['Métricas',x.metricas],['Resultado',x.resultado]].filter(function(p){return p[1]});
    var fn=folderName(x);
    list.appendChild(h('article',{class:'item'},[
      h('h3',null,['exp'+String(x.num||0).padStart(2,'0')+' · '+x.titulo]),
      h('div',{class:'meta'},[
        h('span',{class:'badge st-'+x.status},[label(STATUS_EXP,x.status)]),
        h('span',null,[fmtDate(x.data)]),
        tagsLine(x)?h('span',null,[tagsLine(x)]):null,
        nomeAutor(x)?h('span',null,[nomeAutor(x)]):null]),
      fields.length?h('div',{class:'exp-grid'},fields.map(function(p){return h('div',null,[h('span',{class:'lbl'},[p[0]]),h('p',null,[p[1]])])})):null,
      h('div',{class:'meta'},[h('span',null,['pasta sugerida']),h('span',{class:'folder'},[fn]),
        h('button',{class:'btn small ghost',type:'button',onclick:function(){
          try{navigator.clipboard.writeText(fn).then(function(){toast('Nome copiado')},function(){toast('Não consegui copiar')})}catch(e){toast('Não consegui copiar')}
        }},['Copiar'])]),
      anexosBlock(x),
      actsFor('experimento',x)]));
  });
}
function renderTar(list){
  list.className='';
  var board=h('div',{class:'board'});
  var all=ofKind('tarefa').sort(function(a,b){return (a.ordem||0)-(b.ordem||0)});
  var t0=today();
  STATUS_TAR.forEach(function(st,ci){
    var col=h('section',{class:'col','aria-label':st[1]});
    var ts=all.filter(function(x)  {return x.status===st[0]});
    var head=h('h3',null,[h('span',null,[st[1]+' ('+ts.length+')'])]);
    if(st[0]==='fazendo'&&ts.length>WIP)head.appendChild(h('span',{class:'lim'},['acima do limite de '+WIP]));
    col.appendChild(head);
    var l=h('div',{class:'list'});
    ts.forEach(function(x){
      var atras=x.prazo&&x.prazo<t0&&x.status!=='feito';
      var mexe=podeEditar(x);
      var card=h('div',{class:'card',draggable:mexe?'true':null},[
        h('div',{class:'t'},[x.titulo]),
        h('div',{class:'meta',style:'font:12px var(--mono);color:var(--ink2);display:flex;gap:8px;flex-wrap:wrap'},[
          h('span',{class:'badge'},[label(CAT_TAR,x.categoria)]),
          x.prazo?h('span',{class:atras?'over':''},[(atras?'atrasada · ':'até ')+fmtDate(x.prazo)]):null,
          nomeAutor(x)?h('span',null,[nomeAutor(x)]):null]),
        h('div',{class:'acts',style:'display:flex;gap:4px;flex-wrap:wrap'},[
          mexe&&ci>0?h('button',{class:'btn small ghost',type:'button','aria-label':'Mover para '+STATUS_TAR[ci-1][1],onclick:function(){move(x,STATUS_TAR[ci-1][0])}},['←']):null,
          mexe&&ci<2?h('button',{class:'btn small ghost',type:'button','aria-label':'Mover para '+STATUS_TAR[ci+1][1],onclick:function(){move(x,STATUS_TAR[ci+1][0])}},['→']):null,
          mexe?h('button',{class:'btn small ghost',type:'button',onclick:function(){openForm('tarefa',x)}},['Editar']):null,
          podeApagar(x)?h('button',{class:'btn small ghost',type:'button',onclick:function(){confirmDel(x.id,'tarefa')}},['Apagar']):null])]);
      card.addEventListener('dragstart',function(e){e.dataTransfer.setData('text/plain',x.id);e.dataTransfer.effectAllowed='move'});
      l.appendChild(card);
    });
    if(!ts.length)l.appendChild(h('div',{style:'color:var(--ink2);font-size:13px;padding:6px 2px'},['vazio']));
    col.appendChild(l);
    col.addEventListener('dragover',function(e){e.preventDefault();col.classList.add('drop')});
    col.addEventListener('dragleave',function(){col.classList.remove('drop')});
    col.addEventListener('drop',function(e){e.preventDefault();col.classList.remove('drop');var it=find(e.dataTransfer.getData('text/plain'));if(it&&it.status!==st[0]){if(podeEditar(it))move(it,st[0]);else toast('Só quem criou a tarefa (ou o dono do projeto) pode movê-la.')}});
    board.appendChild(col);
  });
  list.appendChild(board);
}
function move(x,st){put(Object.assign({},x,{status:st}))}
function renderIdeias(list){
  list.className='ideas';
  var rows=ofKind('ideia').filter(function(x){return (filtro.ideia==='todos'||x.tipo===filtro.ideia)&&matches(x,busca.ideia,['texto'])})
    .sort(function(a,b){return (b.criado||0)-(a.criado||0)});
  if(!rows.length){list.className='list';list.appendChild(ofKind('ideia').length?empty('Nada por aqui','Nenhuma ideia desse tipo.'):empty('Nenhuma ideia ainda','Anote antes de esquecer. Depois você transforma em tarefa ou experimento.'));return}
  rows.forEach(function(x){
    var btns=[];
    if(!x.convertida&&podeEditar(x)){
      btns.push(h('button',{class:'btn small',type:'button',onclick:function(){
        put({id:uid(),proj:curProj,kind:'tarefa',titulo:x.texto.split('\n')[0].slice(0,140),categoria:x.tipo==='hipotese'?'outro':x.tipo,prazo:'',status:'afazer',ordem:Date.now()});
        put(Object.assign({},x,{convertida:'tarefa'}));toast('Tarefa criada em A fazer');
      }},['Virar tarefa']));
      btns.push(h('button',{class:'btn small',type:'button',onclick:function(){
        var n=ofKind('experimento').reduce(function(m,y){return Math.max(m,y.num||0)},0)+1;
        put({id:uid(),proj:curProj,kind:'experimento',num:n,titulo:x.texto.split('\n')[0].slice(0,120),data:today(),status:'planejado',objetivo:x.texto,criado:Date.now()});
        put(Object.assign({},x,{convertida:'experimento'}));toast('Experimento planejado criado');
      }},['Virar experimento']));
    }
    if(podeEditar(x))btns.push(h('button',{class:'btn small',type:'button',onclick:function(){openForm('ideia',x)}},['Editar']));
    if(podeApagar(x))btns.push(h('button',{class:'btn small',type:'button',onclick:function(){confirmDel(x.id,'ideia')}},['Apagar']));
    list.appendChild(h('article',{class:'idea'},[
      h('div',{class:'tp'},[label(TIPO_IDEIA,x.tipo)]),
      nomeAutor(x)?h('div',{class:'done'},[nomeAutor(x)]):null,
      h('p',null,[x.texto]),
      (function(){
        var a=x.artigo?find(x.artigo):null;
        if(!a||a.kind!=='leitura')return null;
        return h('div',{class:'done'},['Artigo: ',h('button',{class:'btn small ghost',type:'button',title:'Ver na seção Leitura',onclick:function(){busca.leitura=a.titulo;filtro.leitura='todos';tab='leitura';setHash();render()}},[a.titulo.length>80?a.titulo.slice(0,80)+'…':a.titulo])]);
      })(),
      x.convertida?h('div',{class:'done'},['já virou '+x.convertida]):null,
      h('div',{class:'acts',style:'display:flex;gap:6px;flex-wrap:wrap'},btns)]));
  });
}

/* ---------- desenho geral ---------- */
function renderList(kind){
  var old=document.getElementById('lista');if(!old)return;
  var fresh=h('div',{id:'lista',class:'list'});
  if(kind==='leitura')renderLeitura(fresh);else if(kind==='experimento')renderExp(fresh);else if(kind==='ideia')renderIdeias(fresh);
  old.replaceWith(fresh);
}
function renderPulse(){
  var tar=ofKind('tarefa'),fazendo=tar.filter(function(x){return x.status==='fazendo'}).length;
  var atras=tar.filter(function(x){return x.prazo&&x.prazo<today()&&x.status!=='feito'}).length;
  var rod=ofKind('experimento').filter(function(x){return x.status==='rodando'}).length;
  var ler=ofKind('leitura').filter(function(x){return x.status==='para-ler'}).length;
  var p=$('pulse');p.textContent='';
  function it(n,t,cls){var s=h('span',{class:cls||''},[h('b',null,[String(n)]),' '+t]);p.appendChild(s)}
  it(fazendo,'em andamento',fazendo>WIP?'over':'');
  it(atras,'atrasadas',atras?'over':'');
  it(rod,'experimentos rodando');
  it(ler,'para ler');
}
function renderTabs(){
  var t=$('tabs');t.textContent='';
  TABS.forEach(function(x){
    var n=x[0]==='escrita'?ofKind('escrita').filter(function(y){return (y.texto||'').trim()}).length:ofKind(x[0]).length;
    var b=h('button',{class:'tab',role:'tab',type:'button','aria-selected':String(tab===x[0]),onclick:function(){tab=x[0];setHash();render()}},[x[1],h('span',{class:'n'},[String(n)])]);
    t.appendChild(b);
  });
}
function pl(n,um,varios){return n+' '+(n===1?um:varios)}
function confirmAction(titulo,texto,botao,fn){
  var ov=h('div',{class:'ov'});
  var m=h('div',{class:'modal',role:'alertdialog','aria-modal':'true'},[
    h('h2',null,[titulo]),
    h('p',{style:'margin:0;color:var(--ink2)'},[texto]),
    h('div',{class:'mf'},[
      h('button',{class:'btn ghost',type:'button',onclick:function(){ov.remove()}},['Cancelar']),
      h('button',{class:'btn primary',type:'button',style:'background:var(--warn);border-color:var(--warn);color:#fff',onclick:function(){ov.remove();fn()}},[botao])])]);
  ov.appendChild(m);document.body.appendChild(ov);m.querySelector('.btn').focus();
}
function confirmDelProj(id){
  var p=projById(id);if(!p)return;
  var c=countsFor(id);
  confirmAction('Apagar o projeto “'+(p.nome||'sem nome')+'”?',
    c.total?('Tudo dentro dele será apagado: '+pl(c.ler,'leitura','leituras')+' (com os PDFs anexados), '+pl(c.exp,'experimento','experimentos')+', tarefas e '+pl(c.ideias,'ideia','ideias')+'. Isso não pode ser desfeito.'+(equipeDe(id).length?' Os colaboradores perdem o acesso.':'')):'O projeto está vazio. Isso não pode ser desfeito.',
    'Apagar projeto',async function(){
      var mine=items.filter(function(x){return isWork(x)&&projOf(x)===id});
      for(var i=0;i<mine.length;i++){await del(mine[i].id)}
      if(find(id))await del(id);
      if(curProj===id)navTo(null);else render();
      toast('Projeto apagado');
    });
}
function projCard(p){
  var c=countsFor(p.id);
  var stats=[h('span',null,[pl(c.ler,'leitura','leituras')]),h('span',null,[pl(c.exp,'experimento','experimentos')]),h('span',null,[c.fazendo+' em andamento'])];
  if(c.atras)stats.push(h('span',{class:'over'},[pl(c.atras,'atrasada','atrasadas')]));
  stats.push(h('span',null,[pl(c.ideias,'ideia','ideias')]));
  var papel=papelDe(p.id),n=equipeDe(p.id).length;
  if(papel!=='dono')stats.push(h('span',{class:'badge'},['de '+(p._autor||'').split('@')[0]+' · '+NOME_PAPEL[papel]]));
  else if(n)stats.push(h('span',{class:'badge'},[pl(n,'colaborador','colaboradores')]));
  var card=h('article',{class:'item proj',tabindex:'0',role:'link','aria-label':'Abrir projeto '+(p.nome||'sem nome')},[
    h('h3',null,[p.nome||'Projeto sem nome']),
    h('div',{class:'meta'},stats),
    h('div',{class:'acts'},papel==='dono'?[
      h('button',{class:'btn small',type:'button',onclick:function(){openForm('projeto',p)}},['Editar']),
      mode==='nuvem'?h('button',{class:'btn small ghost',type:'button',onclick:function(){openEquipe(p.id)}},['Compartilhar']):null,
      h('button',{class:'btn small ghost',type:'button',onclick:function(){put(Object.assign({},p,{arquivado:!p.arquivado}))}},[p.arquivado?'Reativar':'Arquivar']),
      h('button',{class:'btn small ghost',type:'button',onclick:function(){confirmDelProj(p.id)}},['Apagar'])
    ]:[h('button',{class:'btn small ghost',type:'button',onclick:function(){confirmSair(p.id)}},['Sair do projeto'])])]);
  card.addEventListener('click',function(e){if(e.target.closest('button,a'))return;navTo(p.id,'leitura')});
  card.addEventListener('keydown',function(e){if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();navTo(p.id,'leitura')}});
  return card;
}
function renderHome(v){
  var ps=projects().sort(function(a,b){return (b.criado||0)-(a.criado||0)});
  var ativos=ps.filter(function(p){return !p.arquivado}),arq=ps.filter(function(p){return p.arquivado});
  v.appendChild(h('div',{class:'bar'},[
    h('span',{style:'flex:1'}),
    h('button',{class:'btn primary',type:'button',onclick:function(){openForm('projeto')}},['Novo projeto'])]));
  if(!ps.length){
    v.appendChild(mode==='conectando'?empty('Carregando seus projetos…','Só um instante.'):empty('Nenhum projeto ainda','Crie o primeiro com um nome e a pergunta que ele quer responder.'));
    return;
  }
  if(ativos.length){var g=h('div',{class:'projs'});ativos.forEach(function(p){g.appendChild(projCard(p))});v.appendChild(g)}
  else v.appendChild(empty('Todos os projetos estão arquivados','Reative um deles ou crie um novo.'));
  if(arq.length){
    v.appendChild(h('div',{class:'bar'},[h('button',{type:'button',class:'chip','aria-pressed':String(showArch),onclick:function(){showArch=!showArch;render()}},['Arquivados ('+arq.length+')'])]));
    if(showArch){var g2=h('div',{class:'projs'});arq.forEach(function(p){g2.appendChild(projCard(p))});v.appendChild(g2)}
  }
}
function render(){
  var ae=document.activeElement;
  if(ae&&ae.classList&&ae.classList.contains('esc-ta')&&!ae.readOnly&&tab==='escrita'&&curProj&&projById(curProj)&&podeCriar()&&document.body.contains(ae))return;
  flushEsc();
  var v=$('view');
  var p=curProj?projById(curProj):null;
  var loading=false;
  if(curProj&&!p){
    if(mode==='conectando')loading=true;else{curProj=null;setHash()}
  }
  var home=!curProj;
  $('voltar').hidden=home;$('home-t').hidden=!home;
  if(home||loading)$('compart').hidden=true;
  $('nome').hidden=home||loading;$('pergunta').hidden=home||loading;
  $('pulse').hidden=home||loading;$('tabs').hidden=home||loading;
  if(loading){$('voltar').hidden=false;v.textContent='';v.appendChild(empty('Abrindo o projeto…','Só um instante.'));return}
  $('compart').hidden=home||loading||mode!=='nuvem';
  if(home){v.textContent='';renderHome(v);return}
  var dono=papelDe(curProj)==='dono';
  $('compart').textContent=dono?'Compartilhar':'Colaboradores · você é '+NOME_PAPEL[papelDe(curProj)];
  $('nome').readOnly=!dono;$('pergunta').readOnly=!dono;
  if(!(ae&&(ae.id==='nome'||ae.id==='pergunta'))){$('nome').value=p.nome||'';$('pergunta').value=p.pergunta||''}
  renderTabs();renderPulse();
  var keepSearch=ae&&ae.type==='search'&&v.contains(ae);
  v.textContent='';
  if(tab==='leitura')v.appendChild(toolbar('leitura',STATUS_LEIT.concat([['com-pdf','Com PDF']]),'Nova leitura'));
  else if(tab==='experimento')v.appendChild(toolbar('experimento',STATUS_EXP,'Novo experimento'));
  else if(tab==='ideia')v.appendChild(toolbar('ideia',TIPO_IDEIA,'Nova ideia'));
  else if(tab==='escrita'){
    v.appendChild(h('div',{class:'bar'},[h('span',{style:'color:var(--ink2);font-size:14px;flex:1'},['Escreva cada parte do artigo. O texto é salvo enquanto você digita.']),
      podeCriar()?h('button',{class:'btn',type:'button',onclick:function(){openForm('escrita')}},['Nova seção']):null,
      h('button',{class:'btn',type:'button',onclick:copiarEscrita},['Copiar tudo'])]));
  }else{
    var bar=h('div',{class:'bar'},[h('span',{style:'color:var(--ink2);font-size:14px;flex:1'},['Arraste os cartões ou use as setas. Mantenha no máximo '+WIP+' em “Fazendo”.']),
      podeCriar()?h('button',{class:'btn primary',type:'button',onclick:function(){openForm('tarefa')}},['Nova tarefa']):null]);
    v.appendChild(bar);
  }
  var list=h('div',{id:'lista',class:'list'});v.appendChild(list);
  if(tab==='leitura')renderLeitura(list);else if(tab==='experimento')renderExp(list);else if(tab==='escrita')renderEscrita(list);else if(tab==='tarefa')renderTar(list);else renderIdeias(list);
  if(keepSearch){var s=v.querySelector('input[type=search]');if(s){s.focus();var l=s.value.length;s.setSelectionRange(l,l)}}
}

/* ---------- escrita: seções do artigo ---------- */
var escSel='introducao',escTimer=null,escPend=null,escEd=null;
function palavras(t){var m=(t||'').trim().match(/\S+/g);return m?m.length:0}
function secoes(){
  var docs=ofKind('escrita'),out=[];
  SECOES.forEach(function(d){
    var doc=docs.filter(function(x){return x.chave===d[0]})[0];
    out.push(doc||{id:'esc'+curProj+d[0],kind:'escrita',proj:curProj,chave:d[0],titulo:d[1],texto:'',status:'rascunho',virtual:1});
  });
  docs.filter(function(x){return !x.chave}).sort(function(a,b){return (a.criado||0)-(b.criado||0)}).forEach(function(x){out.push(x)});
  return out;
}
async function persistSilent(o){
  o=clean(o);delete o.virtual;
  var i=items.findIndex(function(x){return x.id===o.id});
  if(i>=0)items[i]=o;else items.push(o);
  if(mode==='nuvem'){try{await col.doc(o.id).set(o)}catch(e){toast(erroSalvar(e))}}
  else saveLocal();
}
function flushEsc(){
  if(!escPend)return;
  clearTimeout(escTimer);var o=escPend;escPend=null;if(escEd)escEd.enviado=o.texto;persistSilent(o);
}
/* o que outra pessoa escreveu entra na caixa aberta, sem perder o que está sendo digitado */
function sincronizarEscrita(){
  var e=escEd;
  if(!e||!e.ta.isConnected||tab!=='escrita')return;
  var doc=secoes().filter(function(x){return (x.chave||x.id)===e.sec})[0];
  if(!doc)return;
  var s=doc.texto||'';
  if(s===e.base)return;
  if(s===e.enviado){e.base=s;return}
  var r=window.cadernoJuntar.texto(e.enviado!=null?e.enviado:e.base,e.ta.value,s);
  var antes=e.ta.value,ini=e.ta.selectionStart,fim=e.ta.selectionEnd;
  e.base=s;e.enviado=null;
  if(r.texto!==antes){
    var ajusta=function(p){
      var i=0;while(i<antes.length&&i<r.texto.length&&antes[i]===r.texto[i])i++;
      return p<=i?p:Math.max(i,p+r.texto.length-antes.length);
    };
    e.ta.value=r.texto;e.ta.setSelectionRange(ajusta(ini),ajusta(fim));
  }
  e.atualizar(doc,r.texto);
  if(r.conflito)toast('Vocês mexeram no mesmo trecho: as duas versões foram mantidas.');
}
function copiarEscrita(){
  flushEsc();
  var txt=secoes().filter(function(x){return (x.texto||'').trim()}).map(function(x){return x.titulo+'\n\n'+x.texto.trim()}).join('\n\n\n');
  if(!txt){toast('Ainda não há texto para copiar');return}
  try{navigator.clipboard.writeText(txt).then(function(){toast('Texto copiado')},function(){toast('Não consegui copiar')})}catch(e){toast('Não consegui copiar')}
}
function renderEscrita(list){
  list.className='';
  var ss=secoes();
  var cur=ss.filter(function(x){return (x.chave||x.id)===escSel})[0]||ss[1];
  escSel=cur.chave||cur.id;
  var nav=h('nav',{class:'esc-nav','aria-label':'Seções'});
  ss.forEach(function(x){
    var w=palavras(x.texto);
    nav.appendChild(h('button',{type:'button',class:'esc-i','aria-current':(x.chave||x.id)===escSel?'true':null,onclick:function(){flushEsc();escSel=x.chave||x.id;render()}},[
      h('span',{class:'esc-s'},[x.status==='pronto'?'●':x.status==='revisando'?'◐':'○']),
      h('span',{class:'esc-n'},[x.titulo]),
      h('span',{class:'esc-w'},[w?String(w):''])]));
  });
  var cnt=h('span',{class:'meta'},[pl(palavras(cur.texto),'palavra','palavras')]);
  var ta=h('textarea',{class:'esc-ta','aria-label':cur.titulo,placeholder:'Escreva aqui a seção “'+cur.titulo+'”.',spellcheck:'true'});
  ta.value=cur.texto||'';
  var escreve=podeCriar();
  if(!escreve)ta.readOnly=true;
  var saved=h('span',{class:'meta'},['']);
  function agendar(){
    saved.textContent='Salvando…';
    escPend=cur;clearTimeout(escTimer);
    escTimer=setTimeout(function(){var o=escPend;escPend=null;if(o){if(escEd)escEd.enviado=o.texto;persistSilent(o).then(function(){saved.textContent='Salvo'})}},700);
  }
  escEd={ta:ta,sec:escSel,base:cur.texto||'',enviado:null,atualizar:function(doc,texto){
    cur=Object.assign({},doc,{texto:texto});
    cnt.textContent=pl(palavras(texto),'palavra','palavras');
    if(texto!==(doc.texto||''))agendar();
    else if(escPend){clearTimeout(escTimer);escPend=null;saved.textContent='Salvo'}
  }};
  ta.addEventListener('input',function(){
    if(!escreve)return;
    cur=Object.assign({},cur,{texto:ta.value,atualizado:Date.now()});
    cnt.textContent=pl(palavras(ta.value),'palavra','palavras');
    agendar();
  });
  var head=h('div',{class:'esc-h'},[
    h('h2',null,[cur.titulo]),
    h('div',{class:'chips'},STATUS_ESC.map(function(o){return h('button',{type:'button',class:'chip','aria-pressed':String((cur.status||'rascunho')===o[0]),disabled:!escreve,onclick:function(){flushEsc();put(Object.assign({},cur,{status:o[0],virtual:undefined}))}},[o[1]])}))]);
  var foot=h('div',{class:'esc-f'},[cnt,saved,h('span',{class:'sp'}),
    cur.virtual?null:(!cur.chave&&podeApagar(cur)?h('button',{class:'btn small',type:'button',onclick:function(){confirmDel(cur.id,'seção')}},['Apagar seção']):null)]);
  list.appendChild(h('div',{class:'esc'},[nav,h('div',{class:'esc-ed'},[head,ta,foot])]));
}


/* ---------- experimentos: arquivos e links vinculados ---------- */
var EXT_TYPE={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',mp4:'video/mp4',webm:'video/webm',pdf:'application/pdf',
  csv:'text/csv',md:'text/markdown',json:'application/json',ipynb:'application/json',js:'text/javascript',css:'text/css',
  txt:'text/plain',log:'text/plain',tsv:'text/plain',py:'text/plain',r:'text/plain',sh:'text/plain',sql:'text/plain',yaml:'text/plain',yml:'text/plain',toml:'text/plain',ini:'text/plain',cfg:'text/plain',tex:'text/plain',bib:'text/plain'};
function typeFor(f){var m=/\.([a-z0-9]+)$/i.exec(f.name||'');return m?(EXT_TYPE[m[1].toLowerCase()]||null):null}
function fmtSize(b){if(!b)return '';return b<1024?b+' B':b<1048576?Math.round(b/1024)+' KB':(b/1048576).toFixed(1)+' MB'}
function pickAny(cb){
  var inp=h('input',{type:'file',multiple:true,style:'display:none'});
  inp.addEventListener('change',function(){var f=Array.prototype.slice.call(inp.files||[]);inp.remove();if(f.length)cb(f)});
  document.body.appendChild(inp);inp.click();
}
var MAX_ENC=24*1048576;   /* o texto base64 fica 1/3 maior e o limite do armazenamento é 32 MB */
var DL_EXT=['gif','png','jpg','jpeg','webp','mp4','webm','txt','json','md','docx','pptx','epub','csv','ttf','html','svg','pdf','xlsx','zip','fig','ics','mp3','m4a','tif','tiff','otf','woff2','psd','ai','sketch','step','stp','stl','3mf'];
var CRC_T=null;
function crc32(u8){
  if(!CRC_T){CRC_T=new Uint32Array(256);for(var n=0;n<256;n++){var c=n;for(var k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;CRC_T[n]=c>>>0}}
  var c2=0xFFFFFFFF;for(var i=0;i<u8.length;i++)c2=CRC_T[(c2^u8[i])&255]^(c2>>>8);
  return (c2^0xFFFFFFFF)>>>0;
}
/* zip sem compressão, com um único arquivo dentro */
function makeZip(name,u8){
  var nm=new TextEncoder().encode(name),crc=crc32(u8),n=u8.length,d=new Date();
  var time=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1);
  var date=((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
  var lh=30+nm.length,cd=46+nm.length,out=new Uint8Array(lh+n+cd+22),v=new DataView(out.buffer),p=0;
  v.setUint32(p,0x04034b50,true);v.setUint16(p+4,20,true);v.setUint16(p+6,0x0800,true);v.setUint16(p+8,0,true);
  v.setUint16(p+10,time,true);v.setUint16(p+12,date,true);v.setUint32(p+14,crc,true);v.setUint32(p+18,n,true);v.setUint32(p+22,n,true);
  v.setUint16(p+26,nm.length,true);v.setUint16(p+28,0,true);
  out.set(nm,30);out.set(u8,lh);
  p=lh+n;
  v.setUint32(p,0x02014b50,true);v.setUint16(p+4,20,true);v.setUint16(p+6,20,true);v.setUint16(p+8,0x0800,true);v.setUint16(p+10,0,true);
  v.setUint16(p+12,time,true);v.setUint16(p+14,date,true);v.setUint32(p+16,crc,true);v.setUint32(p+20,n,true);v.setUint32(p+24,n,true);
  v.setUint16(p+28,nm.length,true);v.setUint16(p+30,0,true);v.setUint16(p+32,0,true);v.setUint16(p+34,0,true);v.setUint16(p+36,0,true);
  v.setUint32(p+38,0,true);v.setUint32(p+42,0,true);
  out.set(nm,p+46);
  var e=p+cd;
  v.setUint32(e,0x06054b50,true);v.setUint16(e+4,0,true);v.setUint16(e+6,0,true);v.setUint16(e+8,1,true);v.setUint16(e+10,1,true);
  v.setUint32(e+12,cd,true);v.setUint32(e+16,lh+n,true);v.setUint16(e+20,0,true);
  return out;
}
function toBase64(file){
  return new Promise(function(res,rej){
    var fr=new FileReader();
    fr.onload=function(){res(String(fr.result).split(',')[1]||'')};
    fr.onerror=function(){rej(fr.error)};
    fr.readAsDataURL(file);
  });
}
/* tipos que a plataforma não guarda direto são guardados como texto base64 e restaurados no download */
async function uploadEncoded(file,x){
  var b64=await toBase64(file);
  return assetsApi.upload(new Blob([b64],{type:'text/plain'}),{type:'text/plain',projeto:projOf(x),item:x.id});
}
/* o backup tem tudo do caderno sem criptografia: ele nunca é enviado para a conta */
async function ehBackup(f){
  try{return /^\uFEFF?\s*\{\s*"app"\s*:\s*"caderno-pesquisa"/.test(await f.slice(0,200).text())}catch(e){return false}
}
async function attachFiles(x,files){
  if(!assetsApi)return;
  var novos=[],erros=[],cods=0;
  for(var i=0;i<files.length;i++){
    var f=files[i],ct=typeFor(f),rec=null;
    toast('Enviando '+(i+1)+' de '+files.length+'…');
    if(!f.size){erros.push(f.name+': arquivo vazio');continue}
    if(await ehBackup(f)){erros.push(f.name+': é um backup do caderno e não é enviado. Guarde no seu computador');continue}
    try{
      if(ct&&f.size<=32*1048576){
        try{
          var up=await assetsApi.upload(f,{type:ct,projeto:projOf(x),item:x.id});
          rec={id:uid(),tipo:'arquivo',nome:f.name,asset:up.id,bytes:up.sizeBytes,ctype:up.contentType||ct};
        }catch(err){
          /* texto que não está em UTF-8 cai no armazenamento codificado */
          if(!(err&&err.code==='invalid_request'))throw err;
        }
      }
      if(!rec){
        if(f.size>MAX_ENC){erros.push(f.name+': passa de '+(MAX_ENC/1048576)+' MB, use “Adicionar link”');continue}
        var up2=await uploadEncoded(f,x);
        rec={id:uid(),tipo:'arquivo',nome:f.name,asset:up2.id,bytes:f.size,ctype:'application/octet-stream',cod:'b64'};cods++;
      }
      novos.push(rec);
    }catch(err2){erros.push(f.name+': '+uploadMsg(err2).replace('PDF','arquivo'))}
  }
  if(novos.length){var c=find(x.id)||x;await put(Object.assign({},c,{anexos:(c.anexos||[]).concat(novos)}))}
  if(erros.length)toast(erros[0]+(erros.length>1?' (e mais '+(erros.length-1)+')':''));
  else toast(pl(novos.length,'arquivo anexado','arquivos anexados')+(cods?'. Para abrir, use Baixar.':''));
}
async function downloadAnexo(a){
  toast('Preparando o arquivo…');
  try{
    var dl=window.claude&&window.claude.use?await window.claude.use('downloads'):null;
    if(!dl){toast('O download não está disponível aqui.');return}
    var res=await fetch('/_blob/'+a.asset);if(!res.ok)throw new Error('http '+res.status);
    var bin=atob((await res.text()).replace(/\s+/g,''));
    var u8=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
    var ext=((/\.([a-z0-9]+)$/i.exec(a.nome||'')||[])[1]||'').toLowerCase();
    var name=a.nome||'arquivo',data=u8;
    if(DL_EXT.indexOf(ext)<0){data=makeZip(name,u8);name=name+'.zip'}
    await dl.save({filename:name,data:data});
    toast(name!==a.nome?'Salvo como '+name+'. Extraia o zip para obter o original.':'Arquivo salvo');
  }catch(e){
    if(e&&e.code==='declined')return;
    toast('Não consegui baixar o arquivo.');
  }
}
function openLinkForm(x){
  var ov=h('div',{class:'ov'});
  var u=h('input',{id:'lk-url',type:'text',placeholder:'https://…',inputmode:'url'}),n=h('input',{id:'lk-nome',type:'text',placeholder:'Opcional: nome para exibir'});
  var form=h('form',{class:'modal',role:'dialog','aria-modal':'true','aria-label':'Adicionar link'},[
    h('h2',null,['Adicionar link']),
    h('div',{class:'fld'},[h('label',{for:'lk-url'},['Endereço']),u]),
    h('div',{class:'fld'},[h('label',{for:'lk-nome'},['Nome']),n]),
    h('p',{style:'margin:0;color:var(--ink2);font-size:13px'},['Serve para Drive, GitHub, Weights & Biases, Colab, pastas do cluster com endereço web e arquivos grandes demais para enviar (o limite é 24 MB).']),
    h('div',{class:'mf'},[h('button',{type:'button',class:'btn ghost',onclick:function(){ov.remove()}},['Cancelar']),h('button',{type:'submit',class:'btn primary'},['Adicionar'])])]);
  form.addEventListener('submit',async function(e){
    e.preventDefault();
    var v=u.value.trim();if(v&&!/^[a-z][a-z0-9+.-]*:/i.test(v))v='https://'+v;
    if(!/^https?:\/\/[^\s]+$/i.test(v)){toast('Digite um endereço http ou https válido');u.focus();return}
    var c=find(x.id)||x;
    ov.remove();
    await put(Object.assign({},c,{anexos:(c.anexos||[]).concat([{id:uid(),tipo:'link',nome:n.value.trim(),url:v}])}));
  });
  ov.appendChild(form);document.body.appendChild(ov);u.focus();
  function onKey(e){if(e.key==='Escape'){ov.remove();document.removeEventListener('keydown',onKey)}}
  document.addEventListener('keydown',onKey);
}
function removeAnexo(x,a){
  function go(){
    var c=find(x.id);if(!c)return;
    return put(Object.assign({},c,{anexos:(c.anexos||[]).filter(function(y){return y.id!==a.id})}));
  }
  if(a.tipo==='link'){go();return}
  confirmAction('Remover o arquivo?','“'+a.nome+'” será apagado. Isso não pode ser desfeito.','Remover',async function(){
    try{if(assetsApi)await assetsApi.delete(a.asset)}catch(e){toast('Não consegui apagar o arquivo.');return}
    go();
  });
}
function anexosBlock(x){
  var l=x.anexos||[];
  var box=h('div',{class:'anx'});
  if(l.length)box.appendChild(h('span',{class:'lbl',style:'font:11px var(--mono);text-transform:uppercase;letter-spacing:.06em;color:var(--ink2)'},['Arquivos e links']));
  l.forEach(function(a){
    var row=h('div',{class:'anx-i'});
    if(a.tipo==='link'){
      var hr=safeLink(a.url);
      var shown=a.nome||(a.url||'').replace(/^https?:\/\//i,'').slice(0,70);
      row.appendChild(h('span',{class:'anx-ic'},['link']));
      row.appendChild(hr?h('a',{href:hr,target:'_blank',rel:'noopener noreferrer'},[shown]):h('span',null,[shown]));
    }else{
      var href='/_blob/'+a.asset;
      if(a.cod){
        row.appendChild(h('span',{class:'anx-ic'},[((/\.([a-z0-9]+)$/i.exec(a.nome||'')||[])[1]||'arquivo').toLowerCase()]));
        row.appendChild(h('span',null,[a.nome||'arquivo']));
        if(a.bytes)row.appendChild(h('span',{class:'sz'},[fmtSize(a.bytes)]));
        row.appendChild(h('button',{class:'btn small',type:'button',onclick:function(){downloadAnexo(a)}},['Baixar']));
        if(podeEditar(x))row.appendChild(h('button',{class:'btn small ghost',type:'button','aria-label':'Remover '+(a.nome||'anexo'),onclick:function(){removeAnexo(x,a)}},['Remover']));
        box.appendChild(row);return;
      }
      if(/^image\//.test(a.ctype||'')){row.appendChild(h('a',{href:href,target:'_blank',rel:'noopener noreferrer','aria-label':'Abrir '+a.nome},[h('img',{src:href,alt:a.nome,loading:'lazy'})]))}
      row.appendChild(h('span',{class:'anx-ic'},[((/\.([a-z0-9]+)$/i.exec(a.nome||'')||[])[1]||'arquivo').toLowerCase()]));
      row.appendChild(h('a',{href:href,target:'_blank',rel:'noopener noreferrer'},[a.nome||'arquivo']));
      if(a.bytes)row.appendChild(h('span',{class:'sz'},[fmtSize(a.bytes)]));
    }
    if(podeEditar(x))row.appendChild(h('button',{class:'btn small ghost',type:'button','aria-label':'Remover '+(a.nome||'anexo'),onclick:function(){removeAnexo(x,a)}},['Remover']));
    box.appendChild(row);
  });
  var acts=h('div',{class:'acts',style:'display:flex;gap:6px;flex-wrap:wrap'},[
    assetsApi?h('button',{class:'btn small',type:'button',onclick:function(){pickAny(function(f){attachFiles(x,f)})}},['Anexar arquivo']):null,
    h('button',{class:'btn small',type:'button',onclick:function(){openLinkForm(x)}},['Adicionar link'])]);
  if(podeEditar(x))box.appendChild(acts);
  return box;
}

/* ---------- PDFs: anexar, importar e ler ---------- */
function isPdf(f){return /\.pdf$/i.test(f.name||'')||f.type==='application/pdf'}
function uploadMsg(err){
  var c=err&&err.code;
  if(c==='too_large')return 'O PDF passa de 32 MB.';
  if(c==='quota_or_state')return 'O armazenamento está cheio.';
  if(c==='sem_permissao')return 'Você não tem permissão para enviar arquivos neste item.';
  if(c==='unsupported_type')return 'Esse arquivo não é um PDF válido.';
  if(c==='rate_limited')return 'Muitos envios seguidos. Espere um pouco.';
  return 'Não consegui enviar o PDF.';
}
/* título, autores e DOI de um PDF, como o Mendeley: metadados, texto da primeira página e Crossref */
function achaDoi(t){var m=/10\.\d{4,9}\/[^\s"<>]+/.exec(t||'');return m?m[0].replace(/[.,;:)\]]+$/,''):null}
function nomeAutores(lista){
  var fam=(lista||[]).map(function(a){return a.family||a.name||''}).filter(Boolean);
  return !fam.length?'':fam.length===1?fam[0]:fam.length===2?fam[0]+' e '+fam[1]:fam[0]+' et al.';
}
async function crossref(doi){
  try{
    var ctl=new AbortController(),tm=setTimeout(function(){ctl.abort()},6000);
    var r=await fetch('https://api.crossref.org/works/'+encodeURIComponent(doi),{signal:ctl.signal});clearTimeout(tm);
    if(!r.ok)return null;
    var w=(await r.json()).message||{};
    var titulo=((w.title&&w.title[0])||'').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
    var ano=((w.issued&&w.issued['date-parts']&&w.issued['date-parts'][0])||[])[0];
    var au=nomeAutores(w.author);
    return {titulo:titulo,autores:au?au+(ano?', '+ano:''):(ano?String(ano):''),link:'https://doi.org/'+doi};
  }catch(e){return null}
}
async function lerMetaPdf(file){
  var lib=window.pdfjsLib,out={titulo:'',autores:'',link:''};
  if(!lib)return out;
  try{
    lib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    var pdf=await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
    var md=null;try{md=await pdf.getMetadata()}catch(e){}
    var info=(md&&md.info)||{};
    var pg=await pdf.getPage(1),vp=pg.getViewport({scale:1}),tc=await pg.getTextContent();
    var its=tc.items.filter(function(i){return i.str&&i.str.trim()});
    var plano=its.map(function(i){return i.str}).join(' ');
    var norm=function(s){return (s||'').toLowerCase().replace(/[^a-z0-9]+/g,'')};
    var ruim=function(t){return t.length<12||t.length>300||/\.(pdf|docx?|tex|indd)$/i.test(t)||/^(untitled|microsoft word)/i.test(t)};
    var mt=(info.Title||'').trim();
    if(md&&md.metadata&&md.metadata.get){try{var dt=md.metadata.get('dc:title');if(dt&&String(dt).trim().length>mt.length)mt=String(dt).trim()}catch(e){}}
    var tit=(!ruim(mt)&&norm(plano).indexOf(norm(mt).slice(0,30))>=0)?mt:'';
    if(!tit){
      var topo=its.filter(function(i){return i.transform[5]>vp.height*0.3&&i.str.trim().length>=3});
      var maxH=0;topo.forEach(function(i){var hh=Math.abs(i.transform[3]);if(hh>maxH)maxH=hh});
      var big=its.filter(function(i){return i.transform[5]>vp.height*0.3&&Math.abs(i.transform[3])>=maxH-0.6});
      big.sort(function(a,b){var ka=Math.round(a.transform[5]/3),kb=Math.round(b.transform[5]/3);return ka!==kb?kb-ka:a.transform[4]-b.transform[4]});
      tit=big.map(function(i){return i.str}).join(' ').replace(/\s+/g,' ').trim();
      if(ruim(tit))tit=ruim(mt)?'':mt;
    }
    var doi=achaDoi(plano)||achaDoi(info.Subject)||achaDoi(info.doi);
    var cr=doi?await crossref(doi):null;
    if(cr&&cr.titulo&&norm(plano).indexOf(norm(cr.titulo).slice(0,25))>=0)out=cr;
    else{
      out.titulo=tit;if(doi)out.link='https://doi.org/'+doi;
      var au=(info.Author||'').trim();
      if(au&&au.length<=100&&!/^(admin|user|unknown)/i.test(au))out.autores=au;
    }
    try{pdf.destroy()}catch(e){}
  }catch(e){}
  return out;
}
async function uploadPdf(file,projeto,item){
  if(!isPdf(file))throw {code:'unsupported_type'};
  var up=await assetsApi.upload(file,{type:'application/pdf',projeto:projeto,item:item});
  return {pdf:up.id,pdfNome:file.name,pdfBytes:up.sizeBytes,pagina:0,paginas:0};
}
function pickPdf(cb,multiple){
  var inp=h('input',{type:'file',accept:'application/pdf,.pdf',multiple:multiple?true:null,style:'display:none'});
  inp.addEventListener('change',function(){var f=Array.prototype.slice.call(inp.files||[]);inp.remove();if(f.length)cb(multiple?f:f[0])});
  document.body.appendChild(inp);inp.click();
}
async function attachPdf(x,file){
  toast('Enviando PDF…');
  try{
    var r=await uploadPdf(file,projOf(x),x.id);
    await put(Object.assign({},find(x.id)||x,r));
    toast('PDF anexado');
  }catch(err){toast(uploadMsg(err))}
}
async function importFiles(files){
  if(!assetsApi)return;
  files=files.filter(isPdf);
  if(!files.length){toast('Escolha arquivos PDF');return}
  var ok=0,fail=0,lastErr=null;
  for(var i=0;i<files.length;i++){
    toast('Enviando '+(i+1)+' de '+files.length+'…');
    try{
      var novoIdLeitura=uid(),destino=curProj;
      var r=await uploadPdf(files[i],destino,novoIdLeitura);
      var nome=files[i].name.replace(/\.pdf$/i,'').replace(/[_]+/g,' ').trim();
      toast('Lendo o título de '+(i+1)+' de '+files.length+'…');
      var meta=await lerMetaPdf(files[i]);
      await put(Object.assign({id:novoIdLeitura,proj:destino,kind:'leitura',titulo:meta.titulo||nome||'Artigo sem título',autores:meta.autores||'',link:meta.link||'',status:'para-ler',relevancia:'0',criado:Date.now()+i},r));
      ok++;
    }catch(err){fail++;lastErr=err}
  }
  toast(ok?(ok+(ok===1?' artigo adicionado':' artigos adicionados')+(fail?'; '+fail+' falharam':'')):uploadMsg(lastErr));
}
function pdfRow(x){
  if(!x.pdf){
    if(!assetsApi||!podeEditar(x))return null;
    return h('div',{class:'pdfrow'},[h('button',{class:'btn small',type:'button',onclick:function(){pickPdf(function(f){attachPdf(x,f)},false)}},['Anexar PDF'])]);
  }
  var prog=x.paginas?' · p. '+(x.pagina||1)+' de '+x.paginas:'';
  return h('div',{class:'pdfrow'},[
    h('button',{class:'btn small primary',type:'button',onclick:function(){openReader(x.id)}},[x.pagina>1?'Continuar leitura':'Ler PDF']),
    h('a',{class:'btn small',href:'/_blob/'+x.pdf,target:'_blank',rel:'noopener noreferrer'},['Abrir em nova aba']),
    h('span',{class:'meta'},[(x.pdfNome||'artigo.pdf')+prog]),
    assetsApi&&podeEditar(x)?h('button',{class:'btn small ghost',type:'button',onclick:function(){confirmRemovePdf(x.id)}},['Remover PDF']):null]);
}
function confirmRemovePdf(id){
  var ov=h('div',{class:'ov'});
  var m=h('div',{class:'modal',role:'alertdialog','aria-modal':'true'},[
    h('h2',null,['Remover o PDF?']),
    h('p',{style:'margin:0;color:var(--ink2)'},['O arquivo e as marcações feitas nele serão apagados. O registro do artigo e o texto da aba Escrever continuam.']),
    h('div',{class:'mf'},[
      h('button',{class:'btn ghost',type:'button',onclick:function(){ov.remove()}},['Cancelar']),
      h('button',{class:'btn primary',type:'button',style:'background:var(--warn);border-color:var(--warn);color:#fff',onclick:async function(){
        ov.remove();var x=find(id);if(!x||!x.pdf)return;
        try{await assetsApi.delete(x.pdf)}catch(e){toast('Não consegui apagar o arquivo.');return}
        await dropAnnots(id);
        var n=Object.assign({},x);delete n.pdf;delete n.pdfNome;delete n.pdfBytes;delete n.pagina;delete n.paginas;
        put(n);
      }},['Remover'])])]);
  ov.appendChild(m);document.body.appendChild(ov);m.querySelector('.btn').focus();
}
var COLS={amarelo:['#ffd84d','#c99700'],verde:['#7be08b','#2f9e44'],rosa:['#ff8fb3','#d6336c'],azul:['#7ec8ff','#1c7ed6']};
var COLNAMES=[['amarelo','Amarelo'],['verde','Verde'],['rosa','Rosa'],['azul','Azul']];
var TIPOS_AN={marca:'Marca-texto',grifo:'Grifo',nota:'Nota'};
var measureCtx=null;
function measureText(str,font){if(!measureCtx)measureCtx=document.createElement('canvas').getContext('2d');measureCtx.font=font;return measureCtx.measureText(str).width}
function annsOf(lid){return items.filter(function(a){return a.kind==='anotacao'&&a.leitura===lid})}
async function dropAnnots(lid){var l=annsOf(lid);for(var i=0;i<l.length;i++)await del(l[i].id)}
function mergeRects(rs){
  rs.sort(function(a,b){return a.y-b.y||a.x-b.x});
  var out=[];
  rs.forEach(function(r){
    var p=out[out.length-1];
    if(p&&Math.abs(p.y-r.y)<Math.max(p.h,r.h)*0.6&&r.x<=p.x+p.w+0.006&&r.x+r.w>=p.x-0.006){
      var l=Math.min(p.x,r.x),t=Math.min(p.y,r.y),rt=Math.max(p.x+p.w,r.x+r.w),bt=Math.max(p.y+p.h,r.y+r.h);
      p.x=l;p.y=t;p.w=rt-l;p.h=bt-t;
    }else out.push({x:r.x,y:r.y,w:r.w,h:r.h});
  });
  return out;
}
async function openReader(id){
  var x0=find(id);if(!x0||!x0.pdf)return;
  var edita=podeEditar(x0),cria=podeCriar(x0.proj);
  if(x0.status==='para-ler'&&edita)put(Object.assign({},x0,{status:'lendo'}));
  var url='/_blob/'+x0.pdf;
  var pdf=null,sizes=[],scales=[],pgs=[],rendered=[],rtok=[],tasks=[],zoom=1,cur=1,tool='sel',cor='amarelo';
  var closed=false,saveT=null,noteT=null,rafT=null,pop=null,fl=null,sideTab='ann';

  var body=h('div',{class:'rd-body',tabindex:'0'});
  var wrap=h('div',{class:'rd-pages'});body.appendChild(wrap);
  var pgIn=h('input',{type:'number',min:'1',value:'1','aria-label':'Página'});
  var tot=h('span',null,['/ …']);
  var toolBtns={};
  function mkTool(key,txt,title){
    var b=h('button',{class:'btn small',type:'button',title:title,'aria-pressed':'false',onclick:function(){setTool(tool===key?'sel':key)}},[txt]);
    toolBtns[key]=b;return b;
  }
  function setTool(t){tool=t;ov.classList.toggle('tool-nota',t==='nota');Object.keys(toolBtns).forEach(function(k){toolBtns[k].setAttribute('aria-pressed',String(k===t))});hideFloat()}
  var swBtns={};
  function mkSw(k,n){
    var b=h('button',{class:'sw',type:'button',title:n,'aria-label':'Cor '+n,'aria-pressed':String(k===cor),style:'background:'+COLS[k][0],onclick:function(){cor=k;Object.keys(swBtns).forEach(function(j){swBtns[j].setAttribute('aria-pressed',String(j===k))})}});
    swBtns[k]=b;return b;
  }
  var lidoBtn=h('button',{class:'btn small',type:'button',onclick:function(){var c=find(id);if(c)put(Object.assign({},c,{status:'lido'}));lidoBtn.remove();toast('Marcado como lido')}},['Marcar como lido']);
  var sideBtn=h('button',{class:'btn small',type:'button','aria-pressed':String(window.innerWidth>=900),onclick:function(){var show=side.hidden;side.hidden=!show;sideBtn.setAttribute('aria-pressed',String(show));relayout()}},['Anotações']);
  var bar=h('div',{class:'rd-bar'},[
    h('div',{class:'rd-t',title:x0.titulo},[x0.titulo]),
    h('div',{class:'rd-pg'},['p.',pgIn,tot]),
    h('div',{class:'rd-pg'},[
      h('button',{class:'btn small',type:'button','aria-label':'Diminuir zoom',onclick:function(){zoomBy(-0.25)}},['−']),
      h('button',{class:'btn small',type:'button','aria-label':'Aumentar zoom',onclick:function(){zoomBy(0.25)}},['+'])]),
    cria?h('div',{class:'rd-pg'},[mkTool('marca','Marca-texto','Selecione o texto e ele é marcado na hora'),mkTool('grifo','Grifar','Selecione o texto e ele é sublinhado na hora'),mkTool('nota','Nota','Clique na página para colocar uma nota')]):null,
    cria?h('div',{class:'rd-pg'},COLNAMES.map(function(c){return mkSw(c[0],c[1])})):null,
    sideBtn,
    x0.status!=='lido'&&edita?lidoBtn:null,
    h('a',{class:'btn small',href:url,target:'_blank',rel:'noopener noreferrer',style:'text-decoration:none;color:inherit'},['Nova aba']),
    h('button',{class:'btn small primary',type:'button',onclick:close},['Fechar'])]);

  /* painel lateral: lista de anotações e caderno livre do artigo */
  var listBox=h('div',{class:'rd-list'});
  var ta=h('textarea',{class:'rd-write','aria-label':'Anotações livres sobre o artigo',placeholder:'Escreva aqui o que quiser sobre este artigo: resumo, dúvidas, ideias para o seu projeto…'});
  ta.value=x0.caderno||'';
  if(!edita){ta.readOnly=true;ta.placeholder='Só quem criou a leitura (ou quem foi liberado) escreve aqui.'}
  var cadBase=ta.value;
  /* junta o que outra pessoa escreveu no mesmo caderno com o que está na caixa */
  function juntarCaderno(){
    var c=find(id);if(!c)return;
    var s=c.caderno||'';if(s===cadBase)return;
    ta.value=window.cadernoJuntar.texto(cadBase,ta.value,s).texto;cadBase=s;
  }
  function saveCaderno(){
    clearTimeout(noteT);noteT=null;if(!edita)return;
    juntarCaderno();var c=find(id);
    if(c&&(c.caderno||'')!==ta.value){cadBase=ta.value;put(Object.assign({},c,{caderno:ta.value}))}
  }
  ta.addEventListener('input',function(){clearTimeout(noteT);noteT=setTimeout(saveCaderno,900)});
  var tabA=h('button',{class:'tab',type:'button','aria-selected':'true',onclick:function(){showSide('ann')}},['Anotações']);
  var tabW=h('button',{class:'tab',type:'button','aria-selected':'false',onclick:function(){showSide('write')}},['Escrever']);
  var side=h('aside',{class:'rd-side',hidden:window.innerWidth<900},[h('div',{class:'tabs',style:'margin:0'},[tabA,tabW]),listBox,ta]);
  function showSide(t){sideTab=t;tabA.setAttribute('aria-selected',String(t==='ann'));tabW.setAttribute('aria-selected',String(t==='write'));listBox.hidden=t!=='ann';ta.hidden=t!=='write';if(t==='write')ta.focus()}
  var ov=h('div',{class:'rd',role:'dialog','aria-modal':'true','aria-label':'Leitor de PDF'},[bar,h('div',{class:'rd-main'},[body,side])]);
  document.body.appendChild(ov);
  showSide('ann');setTool('sel');
  body.appendChild(h('div',{class:'rd-msg',id:'rd-loading'},['Abrindo o PDF…']));

  function fail(msg){body.textContent='';body.appendChild(h('div',{class:'rd-msg'},[msg+' Você ainda pode ',h('a',{href:url,target:'_blank',rel:'noopener noreferrer',style:'color:var(--accent)'},['abrir o arquivo em outra aba']),'.']))}

  /* progresso de leitura */
  function persist(){
    clearTimeout(saveT);saveT=null;if(!edita)return;
    var c=find(id);if(!c||!pdf)return;
    if(c.pagina===cur&&c.paginas===pdf.numPages)return;
    put(Object.assign({},c,{pagina:cur,paginas:pdf.numPages}));
  }
  function schedule(){clearTimeout(saveT);saveT=setTimeout(persist,1500)}

  /* páginas */
  function layout(){
    for(var i=0;i<pgs.length;i++){
      unrender(i);
      var s=sizes[i],sc=Math.min(Math.max(260,body.clientWidth-40)/s.w,2.2)*zoom;
      scales[i]=sc;pgs[i].style.width=Math.floor(s.w*sc)+'px';pgs[i].style.height=Math.floor(s.h*sc)+'px';
    }
    updateVisible();
  }
  function relayout(){
    if(!pgs.length)return;
    var ratio=body.scrollTop/Math.max(1,body.scrollHeight);
    layout();body.scrollTop=ratio*body.scrollHeight;updateVisible();
  }
  function zoomBy(d){zoom=Math.min(3,Math.max(0.5,zoom+d));relayout()}
  function jump(p){
    if(!pgs.length)return;
    p=Math.min(pgs.length,Math.max(1,Math.round(p)||1));
    body.scrollTop=pgs[p-1].offsetTop-8;updateVisible();
  }
  function unrender(i){
    rtok[i]++;
    if(tasks[i]){try{tasks[i].cancel()}catch(e){}tasks[i]=null}
    if(rendered[i]){pgs[i].textContent='';rendered[i]=0}
  }
  async function renderPg(i){
    if(rendered[i])return;
    rendered[i]=1;var tok=++rtok[i],sc=scales[i];
    try{
      var page=await pdf.getPage(i+1);
      if(closed||rtok[i]!==tok)return;
      var dpr=window.devicePixelRatio||1,vp=page.getViewport({scale:sc});
      var cv=document.createElement('canvas');
      cv.width=Math.floor(vp.width*dpr);cv.height=Math.floor(vp.height*dpr);
      cv.style.width=Math.floor(vp.width)+'px';cv.style.height=Math.floor(vp.height)+'px';
      var task=page.render({canvasContext:cv.getContext('2d'),viewport:page.getViewport({scale:sc*dpr})});
      tasks[i]=task;
      await task.promise;
      if(closed||rtok[i]!==tok)return;
      var an=h('div',{class:'ann'}),tl=h('div',{class:'tl'});
      pgs[i].textContent='';pgs[i].appendChild(cv);pgs[i].appendChild(an);pgs[i].appendChild(tl);
      rendered[i]=2;drawAnn(i);
      var tc=await page.getTextContent();
      if(closed||rtok[i]!==tok)return;
      buildText(tc,vp,tl);
    }catch(e){
      if(rtok[i]===tok)rendered[i]=(e&&e.name==='RenderingCancelledException')?0:3;
    }
  }
  function buildText(tc,vp,tl){
    var frag=document.createDocumentFragment(),U=window.pdfjsLib.Util;
    tc.items.forEach(function(it){
      if(!it.str){if(it.hasEOL)frag.appendChild(document.createElement('br'));return}
      var st=tc.styles[it.fontName]||{};
      var tx=U.transform(vp.transform,it.transform);
      var fh=Math.hypot(tx[2],tx[3]);if(!fh)return;
      var asc=fh;if(st.ascent)asc=st.ascent*fh;else if(st.descent)asc=(1+st.descent)*fh;
      var ang=Math.atan2(tx[1],tx[0]),left=tx[4],top=tx[5]-asc;
      if(ang){left=tx[4]+asc*Math.sin(ang);top=tx[5]-asc*Math.cos(ang)}
      var sp=document.createElement('span'),fam=st.fontFamily||'sans-serif';
      sp.textContent=it.str;
      sp.style.left=left+'px';sp.style.top=top+'px';sp.style.fontSize=fh+'px';sp.style.fontFamily=fam;
      var mw=measureText(it.str,fh+'px '+fam),sx=mw>0?(it.width*vp.scale)/mw:1;
      var tr=(ang?'rotate('+ang+'rad) ':'')+(Math.abs(sx-1)>0.01?'scaleX('+sx+')':'');
      if(tr)sp.style.transform=tr;
      frag.appendChild(sp);
      if(it.hasEOL)frag.appendChild(document.createElement('br'));
    });
    tl.appendChild(frag);
  }
  function updateVisible(){
    if(!pgs.length)return;
    var st=body.scrollTop,vh=body.clientHeight,lo=st-1400,hi=st+vh+1400,c=1,mid=st+vh*0.35;
    for(var i=0;i<pgs.length;i++){
      var t=pgs[i].offsetTop,b=t+pgs[i].offsetHeight;
      if(b>lo&&t<hi)renderPg(i);else if(rendered[i])unrender(i);
      if(t<=mid)c=i+1;
    }
    if(c!==cur){cur=c;pgIn.value=String(c);schedule()}
  }
  body.addEventListener('scroll',function(){if(!rafT)rafT=requestAnimationFrame(function(){rafT=null;if(!closed)updateVisible()})});

  /* anotações */
  function drawAnn(i){
    var an=pgs[i]&&pgs[i].querySelector('.ann');if(!an)return;
    an.textContent='';
    annsOf(id).filter(function(a){return a.pagina===i+1}).forEach(function(a){
      var c=COLS[a.cor]||COLS.amarelo,rs=a.rects||[];
      if(a.tipo==='nota'){
        if(rs[0])an.appendChild(h('div',{class:'pin',title:a.nota||'',style:'left:'+rs[0].x*100+'%;top:'+rs[0].y*100+'%'},['✎']));
        return;
      }
      rs.forEach(function(r){
        var st='left:'+r.x*100+'%;top:'+r.y*100+'%;width:'+r.w*100+'%;height:'+r.h*100+'%;';
        st+=a.tipo==='grifo'?'border-bottom:2px solid '+c[1]:'background:'+c[0]+';opacity:.5';
        an.appendChild(h('div',{class:'mk',style:st}));
      });
      if(a.nota&&rs[0])an.appendChild(h('div',{class:'cm',title:a.nota,style:'left:'+(rs[0].x+rs[0].w)*100+'%;top:'+rs[0].y*100+'%'}));
    });
  }
  function redrawAll(){for(var i=0;i<pgs.length;i++)if(rendered[i]===2)drawAnn(i);renderList()}
  function renderList(){
    listBox.textContent='';
    var l=annsOf(id).sort(function(a,b){return a.pagina-b.pagina||((a.rects[0]||{}).y||0)-((b.rects[0]||{}).y||0)});
    listBox.appendChild(h('div',{style:'display:flex;gap:6px;align-items:center;justify-content:space-between;margin-bottom:8px'},[
      h('span',{class:'meta',style:'font:12px var(--mono);color:var(--ink2)'},[pl(l.length,'anotação','anotações')]),
      l.length?h('button',{class:'btn small ghost',type:'button',onclick:copySummary},['Copiar resumo']):null]));
    if(!l.length){listBox.appendChild(h('p',{style:'color:var(--ink2);font-size:14px'},['Selecione um trecho do texto para marcar, grifar ou comentar. Use a ferramenta Nota para colocar uma anotação em qualquer ponto da página.']));return}
    l.forEach(function(a){
      var c=COLS[a.cor]||COLS.amarelo;
      listBox.appendChild(h('div',{class:'an'},[
        h('div',{class:'an-h'},[h('span',{class:'dot',style:'background:'+c[0]}),h('b',null,['p. '+a.pagina]),h('span',null,[TIPOS_AN[a.tipo]||'']),h('span',null,[nomeAutor(a)])]),
        a.texto?h('p',{class:'q'},[a.texto.length>180?a.texto.slice(0,180)+'…':a.texto]):null,
        a.nota?h('p',null,[a.nota]):null,
        h('div',{class:'acts',style:'display:flex;gap:6px;flex-wrap:wrap'},[
          h('button',{class:'btn small',type:'button',onclick:function(){jump(a.pagina);var r=(a.rects||[])[0];if(r){var pg=pgs[a.pagina-1];body.scrollTop=pg.offsetTop+r.y*pg.offsetHeight-body.clientHeight*0.3}}},['Ir']),
          h('button',{class:'btn small',type:'button',onclick:function(){openPop(a.id)}},[podeEditar(a)?'Editar':'Ver']),
          podeApagar(a)?h('button',{class:'btn small ghost',type:'button',onclick:function(){del(a.id);redrawAll()}},['Apagar']):null])]));
    });
  }
  function copySummary(){
    var l=annsOf(id).sort(function(a,b){return a.pagina-b.pagina||((a.rects[0]||{}).y||0)-((b.rects[0]||{}).y||0)});
    var t=x0.titulo+'\n\n'+l.map(function(a){return 'p. '+a.pagina+' · '+(TIPOS_AN[a.tipo]||'')+(a.texto?': “'+a.texto+'”':'')+(a.nota?'\n   → '+a.nota:'')}).join('\n')+(ta.value.trim()?'\n\nNotas:\n'+ta.value.trim():'');
    try{navigator.clipboard.writeText(t).then(function(){toast('Resumo copiado')},function(){toast('Não consegui copiar')})}catch(e){toast('Não consegui copiar')}
  }
  function pageRects(){return pgs.map(function(p){return p.getBoundingClientRect()})}
  function selectionData(){
    var sel=window.getSelection();
    if(!sel||sel.isCollapsed||!sel.rangeCount)return null;
    var range=sel.getRangeAt(0);
    if(!body.contains(range.commonAncestorContainer))return null;
    var prs=pageRects(),res={};
    Array.prototype.forEach.call(range.getClientRects(),function(r){
      if(r.width<1||r.height<1)return;
      var cx=r.left+r.width/2,cy=r.top+r.height/2;
      for(var i=0;i<prs.length;i++){
        var p=prs[i];
        if(cx>=p.left&&cx<=p.right&&cy>=p.top&&cy<=p.bottom){(res[i]=res[i]||[]).push({x:(r.left-p.left)/p.width,y:(r.top-p.top)/p.height,w:r.width/p.width,h:r.height/p.height});break}
      }
    });
    var ks=Object.keys(res);if(!ks.length)return null;
    ks.forEach(function(k){res[k]=mergeRects(res[k])});
    return {rects:res,text:sel.toString().replace(/\s+/g,' ').trim()};
  }
  function makeMarks(tipo,comment){
    var s=selectionData();
    if(!s){toast('Selecione um trecho do texto primeiro');return}
    var first=true,firstId=null;
    Object.keys(s.rects).sort(function(a,b){return a-b}).forEach(function(k){
      var a={id:uid(),kind:'anotacao',proj:x0.proj,leitura:id,pagina:(+k)+1,tipo:tipo,cor:cor,rects:s.rects[k],texto:first?s.text:'',nota:'',criado:Date.now()};
      if(first)firstId=a.id;first=false;put(a);
    });
    try{window.getSelection().removeAllRanges()}catch(e){}
    hideFloat();redrawAll();
    if(comment&&firstId)openPop(firstId);
  }
  function newNote(hit){
    var a={id:uid(),kind:'anotacao',proj:x0.proj,leitura:id,pagina:hit.i+1,tipo:'nota',cor:cor,rects:[{x:hit.x,y:hit.y,w:0,h:0}],texto:'',nota:'',criado:Date.now()};
    put(a);setTool('sel');redrawAll();openPop(a.id,hit.cx,hit.cy);
  }
  function hideFloat(){if(fl){fl.remove();fl=null}}
  function showFloat(cx,cy){
    hideFloat();
    var nm=function(e){e.preventDefault()};
    fl=h('div',{class:'fpop',onmousedown:nm},[
      h('button',{class:'btn small',type:'button',onclick:function(){makeMarks('marca')}},['Marca-texto']),
      h('button',{class:'btn small',type:'button',onclick:function(){makeMarks('grifo')}},['Grifar']),
      h('button',{class:'btn small',type:'button',onclick:function(){makeMarks('marca',true)}},['Comentar'])].concat(COLNAMES.map(function(c){
        return h('button',{class:'sw',type:'button',title:c[1],'aria-label':'Cor '+c[1],'aria-pressed':String(c[0]===cor),style:'background:'+COLS[c[0]][0],onclick:function(){cor=c[0];Object.keys(swBtns).forEach(function(j){swBtns[j].setAttribute('aria-pressed',String(j===cor))});showFloat(cx,cy)}});
      })));
    fl.style.left=Math.max(8,Math.min(window.innerWidth-330,cx-120))+'px';
    fl.style.top=Math.max(8,cy-52)+'px';
    document.body.appendChild(fl);
  }
  function closePop(){
    if(!pop)return;
    var aid=pop.aid;pop.el.remove();pop=null;
    var a=find(aid);
    if(a&&a.tipo==='nota'&&!(a.nota||'').trim()&&souCriador(a)&&cria){del(aid);redrawAll()}
  }
  function openPop(aid,cx,cy){
    closePop();
    var a=find(aid);if(!a)return;
    var mexe=podeEditar(a),notaBase=a.nota||'';
    var t=h('textarea',{rows:4,placeholder:mexe?'Escreva sua anotação…':'Sem comentário','aria-label':'Anotação'});t.value=a.nota||'';
    if(!mexe)t.readOnly=true;
    var sws=a.tipo==='nota'||!mexe?null:h('div',{class:'rd-pg'},COLNAMES.map(function(c){
      return h('button',{class:'sw',type:'button',title:c[1],'aria-label':'Cor '+c[1],'aria-pressed':String((a.cor||'amarelo')===c[0]),style:'background:'+COLS[c[0]][0],onclick:function(){put(Object.assign({},find(aid),{cor:c[0]}));redrawAll();openPop(aid,cx,cy)}});
    }));
    function saveNote(){
      var c=find(aid);if(!c||!mexe||t.value===notaBase)return;
      var nova=window.cadernoJuntar.texto(notaBase,t.value.trim(),c.nota||'').texto;
      if((c.nota||'')!==nova){put(Object.assign({},c,{nota:nova}));redrawAll()}
    }
    var el=h('div',{class:'apop',role:'dialog','aria-label':'Anotação'},[
      a.texto?h('p',{class:'q'},[a.texto.length>140?a.texto.slice(0,140)+'…':a.texto]):h('b',null,['Nota na página '+a.pagina]),
      t,sws,
      h('div',{class:'mf'},[
        podeApagar(a)?h('button',{class:'btn small ghost',type:'button',onclick:function(){var x=aid;pop.el.remove();pop=null;del(x);redrawAll()}},['Apagar']):h('span'),
        h('div',{style:'display:flex;gap:6px'},[
          h('button',{class:'btn small ghost',type:'button',onclick:function(){saveNote();closePop()}},['Fechar']),
          mexe?h('button',{class:'btn small primary',type:'button',onclick:function(){saveNote();closePop()}},['Salvar']):null])])]);
    var W=Math.min(320,window.innerWidth-16);
    el.style.width=W+'px';
    el.style.left=Math.max(8,Math.min(window.innerWidth-W-8,(cx==null?window.innerWidth/2-W/2:cx-W/2)))+'px';
    el.style.top=Math.max(8,Math.min(window.innerHeight-260,(cy==null?100:cy+14)))+'px';
    document.body.appendChild(el);pop={aid:aid,el:el};t.focus();
  }
  body.addEventListener('mousedown',function(e){hideFloat();if(pop&&!pop.el.contains(e.target))closePop()});
  body.addEventListener('mouseup',function(e){
    var cx=e.clientX,cy=e.clientY;
    setTimeout(function(){
      if(closed)return;
      var s=window.getSelection();
      if(s&&!s.isCollapsed&&body.contains(s.anchorNode)){
        if(tool==='marca'||tool==='grifo')makeMarks(tool);
        else if(tool==='sel'&&cria)showFloat(cx,cy);
        return;
      }
      var prs=pageRects(),hit=null;
      for(var i=0;i<prs.length;i++){var p=prs[i];if(cx>=p.left&&cx<=p.right&&cy>=p.top&&cy<=p.bottom){hit={i:i,x:(cx-p.left)/p.width,y:(cy-p.top)/p.height,pw:p.width,ph:p.height,cx:cx,cy:cy};break}}
      if(!hit)return;
      if(tool==='nota'){newNote(hit);return}
      var found=annsOf(id).filter(function(a){return a.pagina===hit.i+1}).reverse().filter(function(a){
        return (a.rects||[]).some(function(r){
          if(a.tipo==='nota')return Math.abs((hit.x-r.x)*hit.pw)<14&&Math.abs((hit.y-r.y)*hit.ph)<14;
          return hit.x>=r.x-0.002&&hit.x<=r.x+r.w+0.002&&hit.y>=r.y-0.004&&hit.y<=r.y+r.h+0.004;
        });
      })[0];
      if(found)openPop(found.id,cx,cy);
    },0);
  });

  function onKey(e){
    var tg=e.target&&e.target.tagName;
    if(e.key==='Escape'){if(pop)closePop();else if(fl)hideFloat();else close();return}
    if(tg==='TEXTAREA')return;
    if(e.target===pgIn){if(e.key==='Enter'){jump(parseInt(pgIn.value,10));body.focus()}return}
    if(tg==='INPUT')return;
    if(e.key==='+'||e.key==='='){zoomBy(0.25)}else if(e.key==='-'){zoomBy(-0.25)}
  }
  var rt=null;function onResize(){clearTimeout(rt);rt=setTimeout(relayout,200)}
  function close(){
    if(closed)return;closed=true;leitorAtualizar=null;
    closePop();hideFloat();saveCaderno();persist();
    document.removeEventListener('keydown',onKey);window.removeEventListener('resize',onResize);
    for(var i=0;i<pgs.length;i++)rtok[i]++;
    ov.remove();
    try{if(pdf)pdf.destroy()}catch(e){}
  }
  document.addEventListener('keydown',onKey);window.addEventListener('resize',onResize);
  leitorAtualizar=function(){
    if(closed||!pdf)return;
    if(!find(id)){close();toast('Essa leitura não está mais disponível.');return}
    redrawAll();if(document.activeElement!==ta)juntarCaderno();
  };
  pgIn.addEventListener('change',function(){jump(parseInt(pgIn.value,10))});

  var lib=window.pdfjsLib;
  if(!lib){fail('O leitor não carregou.');return}
  try{
    lib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    var res=await fetch(url);
    if(!res.ok)throw new Error('http '+res.status);
    var buf=await res.arrayBuffer();
    if(closed)return;
    pdf=await lib.getDocument({data:buf,isEvalSupported:false}).promise;
    if(closed){try{pdf.destroy()}catch(e){}return}
    tot.textContent='/ '+pdf.numPages;pgIn.max=String(pdf.numPages);
    for(var n=1;n<=pdf.numPages;n++){
      var pg0=await pdf.getPage(n),v1=pg0.getViewport({scale:1});
      if(closed)return;
      sizes.push({w:v1.width,h:v1.height});
      var d=h('div',{class:'pg'});pgs.push(d);wrap.appendChild(d);rendered.push(0);rtok.push(0);tasks.push(null);scales.push(1);
    }
    var ld=body.querySelector('#rd-loading');if(ld)ld.remove();
    layout();renderList();
    cur=Math.min(pdf.numPages,Math.max(1,x0.pagina||1));pgIn.value=String(cur);
    jump(cur);persist();
  }catch(e){if(!closed)fail('Não consegui abrir este PDF.')}
}
(function(){
  var vw=document.getElementById('view');
  function hasFiles(e){return e.dataTransfer&&Array.prototype.indexOf.call(e.dataTransfer.types||[],'Files')>=0}
  vw.addEventListener('dragover',function(e){if(curProj&&tab==='leitura'&&assetsApi&&podeCriar()&&hasFiles(e)){e.preventDefault();vw.classList.add('dropzone-on')}});
  vw.addEventListener('dragleave',function(e){if(!vw.contains(e.relatedTarget))vw.classList.remove('dropzone-on')});
  vw.addEventListener('drop',function(e){
    vw.classList.remove('dropzone-on');
    if(curProj&&tab==='leitura'&&assetsApi&&podeCriar()&&hasFiles(e)){e.preventDefault();importFiles(Array.prototype.slice.call(e.dataTransfer.files))}
  });
})();
async function initAssets(){
  try{if(window.claude&&window.claude.use){assetsApi=await window.claude.use('assets');if(assetsApi)render()}}catch(e){assetsApi=null}
}

/* ---------- compartilhar e liberar ---------- */
function janela(titulo,corpo){
  var ov=h('div',{class:'ov'});
  function close(){ov.remove();document.removeEventListener('keydown',onKey)}
  function onKey(e){if(e.key==='Escape')close()}
  document.addEventListener('keydown',onKey);
  var m=h('div',{class:'modal',role:'dialog','aria-modal':'true','aria-label':titulo},[h('h2',null,[titulo]),corpo,
    h('div',{class:'mf'},[h('span'),h('button',{class:'btn ghost',type:'button',onclick:close},['Fechar'])])]);
  ov.addEventListener('mousedown',function(e){if(e.target===ov)close()});
  ov.appendChild(m);document.body.appendChild(ov);
  return close;
}
function erroConvite(e){
  var c=e&&e.code;
  if(c==='limite')return 'O limite é de 5 colaboradores por projeto.';
  if(c==='repetido')return 'Essa pessoa já está no projeto.';
  if(c==='email')return 'Esse e-mail não parece válido.';
  return 'Não consegui fazer essa mudança.';
}
/* cada pessoa decide se agentes de IA podem usar a conta dela */
async function blocoAgentes(caixa,api){
  var ligado=await api.ligado();
  if(ligado===null)return;
  var url=location.origin+'/mcp';
  var st=h('p',{class:'conta-st',role:'status'});
  var chave=h('input',{type:'checkbox',id:'agentes-ligado'});chave.checked=ligado;
  var detalhe=h('div',{style:'display:grid;gap:8px'});
  async function desenha(){
    detalhe.textContent='';
    if(!chave.checked)return;
    detalhe.appendChild(h('p',{class:'meta',style:'margin:0'},['Para conectar, adicione este endereço no seu agente como servidor MCP (no Claude: conector personalizado). Ele vai pedir que você entre e autorize.']));
    detalhe.appendChild(h('div',{class:'pessoa'},[h('span',{class:'quem'},[url]),h('button',{class:'btn small',type:'button',onclick:function(){try{navigator.clipboard.writeText(url).then(function(){toast('Endereço copiado')},function(){toast('Não consegui copiar')})}catch(e){toast('Não consegui copiar')}}},['Copiar'])]));
    var apps=await api.conexoes();
    apps.forEach(function(g){
      var linha=h('div',{class:'pessoa'},[h('span',{class:'quem'},[(g.client&&g.client.name||'Aplicativo sem nome')+' · autorizado']),
        h('button',{class:'btn small ghost',type:'button',onclick:async function(){
          try{await api.desconectar(g.client.id);linha.remove()}catch(e){st.textContent='Não consegui desconectar.';st.className='conta-st err'}
        }},['Desconectar'])]);
      detalhe.appendChild(linha);
    });
  }
  chave.addEventListener('change',async function(){
    chave.disabled=true;st.textContent='';st.className='conta-st';
    try{await api.definir(chave.checked);st.textContent=chave.checked?'Agentes liberados.':'Agentes bloqueados. Vale na hora.'}
    catch(e){chave.checked=!chave.checked;st.textContent='Não consegui salvar.';st.className='conta-st err'}
    chave.disabled=false;desenha();
  });
  caixa.appendChild(h('h3',{style:'margin:6px 0 0;font-size:15px'},['Agentes de IA']));
  caixa.appendChild(h('label',{for:'agentes-ligado',style:'display:flex;gap:8px;align-items:center'},[chave,'Permitir agentes de IA na minha conta']));
  caixa.appendChild(h('p',{class:'meta',style:'margin:0'},['Um agente autorizado lê, cria e edita o que você pode ver e editar, inclusive em projetos compartilhados. Não apaga, não convida e não abre PDFs nem anexos.']));
  caixa.appendChild(detalhe);caixa.appendChild(st);
  desenha();
}
/* o app não envia e-mail: oferece a mensagem pronta */
function avisarPessoa(para,frase,assunto){
  var msg=frase+' Entre com a conta Google deste e-mail: '+location.origin+location.pathname;
  return h('div',{class:'pessoa'},[h('span',{class:'quem'},[para+' já pode entrar. O app não envia e-mail: avise a pessoa.']),
    h('a',{class:'btn small',href:'mailto:'+encodeURIComponent(para)+'?subject='+encodeURIComponent(assunto)+'&body='+encodeURIComponent(msg),style:'text-decoration:none'},['Escrever e-mail']),
    h('button',{class:'btn small',type:'button',onclick:function(){try{navigator.clipboard.writeText(msg).then(function(){toast('Convite copiado')},function(){toast('Não consegui copiar')})}catch(e){toast('Não consegui copiar')}}},['Copiar convite'])]);
}
/* administrador: quem pode entrar no app */
function openConvites(api){
  var corpo=h('div',{style:'display:grid;gap:10px'});
  var st=h('p',{class:'conta-st',role:'status'});
  var convidado=null,lista=[];
  function aviso(txt,erro){st.textContent=txt;st.className='conta-st'+(erro?' err':'')}
  async function carrega(){
    try{lista=await api.listar();desenha()}catch(e){desenha();aviso('Não consegui carregar a lista.',true)}
  }
  function desenha(){
    corpo.textContent='';
    corpo.appendChild(h('p',{class:'meta',style:'margin:0'},['Quem está nesta lista entra no app e cria os próprios projetos. Isso não dá acesso aos seus.']));
    var para=h('input',{type:'email',placeholder:'e-mail da conta Google','aria-label':'E-mail para convidar para o app',maxlength:'254'});
    var form=h('form',{class:'convite',novalidate:''},[para,h('button',{class:'btn primary',type:'submit'},['Convidar'])]);
    form.addEventListener('submit',async function(e){
      e.preventDefault();var v=para.value.trim().toLowerCase();if(!v)return;
      if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)){aviso('Esse e-mail não parece válido.',true);return}
      if(lista.some(function(x){return x.email.toLowerCase()===v})){aviso('Esse e-mail já está na lista.',true);return}
      aviso('Salvando…');
      try{await api.convidar(v);convidado=v;aviso('');await carrega()}
      catch(err){aviso(err&&err.code==='repetido'?'Esse e-mail já está na lista.':'Não consegui convidar.',true)}
    });
    corpo.appendChild(form);
    if(convidado)corpo.appendChild(avisarPessoa(convidado,'Convidei você para usar o ResearchControl.','Convite para o ResearchControl'));
    corpo.appendChild(st);
    corpo.appendChild(h('div',{style:'max-height:40vh;overflow:auto'},lista.map(function(x){
      return h('div',{class:'pessoa'},[h('span',{class:'quem'},[x.email+(x.email.toLowerCase()===eu.email?' (você)':'')]),
        x.admin?h('span',{class:'badge'},['administrador']):h('button',{class:'btn small ghost',type:'button','aria-label':'Remover '+x.email,onclick:function(){
          confirmAction('Tirar o acesso de '+x.email+'?','A pessoa deixa de entrar no app. O que ela criou continua guardado. Se o dono de um projeto a convidar de novo, o acesso volta.','Tirar acesso',async function(){
            try{await api.remover(x.email);if(convidado===x.email)convidado=null;await carrega()}catch(e){aviso('Não consegui remover.',true)}
          });
        }},['Remover'])]);
    })));
  }
  desenha();carrega();
  janela('Convidar pessoas',corpo);
}
function openEquipe(pid){
  var p=projById(pid);if(!p||!equipeApi)return;
  var dono=papelDe(pid)==='dono',corpo=h('div',{style:'display:grid;gap:10px'});
  var st=h('p',{class:'conta-st',role:'status'});
  var convidado=null; /* último e-mail convidado, para oferecer a mensagem */
  function aviso(txt,erro){st.textContent=txt;st.className='conta-st'+(erro?' err':'')}
  async function faz(fn){aviso('Salvando…');try{await fn();aviso('');desenha();return true}catch(e){desenha();aviso(erroConvite(e),true);return false}}
  function desenha(){
    var l=equipeDe(pid);corpo.textContent='';
    corpo.appendChild(h('p',{class:'meta',style:'margin:0'},[dono?'Leitor só vê. Editor cria itens, mexe no que é seu ou foi liberado e escreve na aba Escrita.':'Projeto de '+(p._autor||'outra pessoa')+'.']));
    if(!l.length)corpo.appendChild(h('p',{class:'meta',style:'margin:0'},['Ninguém foi convidado ainda.']));
    l.forEach(function(m){
      var papel=h('select',{'aria-label':'Papel de '+m.email},[h('option',{value:'leitor'},['Leitor']),h('option',{value:'editor'},['Editor'])]);
      papel.value=m.papel;
      papel.addEventListener('change',function(){faz(function(){return equipeApi.mudar(pid,m.email,papel.value)})});
      corpo.appendChild(h('div',{class:'pessoa'},[h('span',{class:'quem'},[m.email+(m.email===eu.email?' (você)':'')]),
        dono?papel:h('span',{class:'badge'},[NOME_PAPEL[m.papel]]),
        dono?h('button',{class:'btn small ghost',type:'button','aria-label':'Remover '+m.email,onclick:function(){faz(function(){return equipeApi.remover(m.dono,pid,m.email)})}},['Remover']):null]));
    });
    if(dono&&l.length<5){
      var para=h('input',{type:'email',placeholder:'e-mail da conta Google','aria-label':'E-mail para convidar',maxlength:'254'});
      var como=h('select',{'aria-label':'Papel do convidado'},[h('option',{value:'editor'},['Editor']),h('option',{value:'leitor'},['Leitor'])]);
      var form=h('form',{class:'convite'},[para,como,h('button',{class:'btn primary',type:'submit'},['Convidar'])]);
      form.addEventListener('submit',function(e){
        e.preventDefault();var v=para.value.trim().toLowerCase();if(!v)return;
        if(v===eu.email){aviso('Você já é o dono do projeto.',true);return}
        convidado=v;
        faz(function(){return equipeApi.convidar(pid,v,como.value)}).then(function(ok){if(!ok){convidado=null;desenha()}});
      });
      corpo.appendChild(form);
    }else if(dono)corpo.appendChild(h('p',{class:'meta',style:'margin:0'},['Limite de 5 colaboradores atingido.']));
    if(dono&&convidado&&l.some(function(m){return m.email===convidado}))
      corpo.appendChild(avisarPessoa(convidado,'Convidei você para o projeto "'+(p.nome||'sem nome')+'" no ResearchControl.','Convite para um projeto de pesquisa'));
    corpo.appendChild(st);
  }
  desenha();
  janela(dono?'Compartilhar projeto':'Colaboradores',corpo);
}
function openLiberar(it){
  var corpo=h('div',{style:'display:grid;gap:8px'});
  var editores=equipeDe(projOf(it)).filter(function(m){return m.papel==='editor'&&m.email!==it._autor});
  var marcados={};(it._lib||[]).forEach(function(e){marcados[e]=1});
  corpo.appendChild(h('p',{class:'meta',style:'margin:0'},['Quem for marcado pode editar e apagar este item'+(it.kind==='leitura'?' e as anotações feitas nele.':' e os arquivos anexados.')]));
  var caixas=editores.map(function(m){
    var c=h('input',{type:'checkbox'});c.checked=!!marcados[m.email];
    corpo.appendChild(h('label',{class:'pessoa'},[c,h('span',{class:'quem'},[m.email])]));
    return [m.email,c];
  });
  if(!editores.length)corpo.appendChild(h('p',{class:'meta',style:'margin:0'},['Não há outros editores neste projeto.']));
  var close;
  corpo.appendChild(h('div',null,[h('button',{class:'btn primary',type:'button',onclick:async function(){
    try{await col.doc(it.id).liberar(caixas.filter(function(x){return x[1].checked}).map(function(x){return x[0]}));close();toast('Permissões salvas')}
    catch(e){toast('Não consegui salvar as permissões.')}
  }},['Salvar'])]));
  close=janela('Liberar edição',corpo);
}
function confirmSair(pid){
  var p=projById(pid);if(!p||!equipeApi)return;
  confirmAction('Sair do projeto “'+(p.nome||'sem nome')+'”?','Você deixa de ver o projeto. O que você criou continua nele.','Sair do projeto',async function(){
    try{await equipeApi.remover(p._dono,pid,eu.email);if(curProj===pid)navTo(null);toast('Você saiu do projeto')}
    catch(e){toast('Não consegui sair do projeto.')}
  });
}

/* ---------- cabeçalho editável e exportação ---------- */
function saveMeta(){
  var p=curProj?projById(curProj):null;if(!p||papelDe(curProj)!=='dono')return;
  var nome=$('nome').value.trim(),perg=$('pergunta').value.trim();
  if((p.nome||'')===nome&&(p.pergunta||'')===perg)return;
  put(Object.assign({},p,{nome:nome,pergunta:perg}));
}
$('voltar').addEventListener('click',function(){navTo(null)});
$('conta').addEventListener('click',openConta);
$('compart').addEventListener('click',function(){if(curProj)openEquipe(curProj)});
$('nome').addEventListener('change',saveMeta);
$('pergunta').addEventListener('change',saveMeta);
window.addEventListener('hashchange',function(){
  var r=parseHash();
  if(r){if(r.p!==curProj||r.t!==tab){curProj=r.p;tab=r.t;render()}}
  else if(curProj){curProj=null;render()}
});

paintSync();render();initStore();initAssets();
})();
