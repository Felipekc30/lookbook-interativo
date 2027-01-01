// lookbook-lojas — publicação real das lojas do Agente Lookbook
// D1: lojas (dados + senha com hash), fotos, pedidos/reservas.
// Endereço público: /loja/<slug> · API: /api/loja/<slug>
const ORIGENS = ['https://seu-dominio.exemplo.com.br','https://www.seu-dominio.exemplo.com.br','https://exemplo.seu-subdominio.workers.dev'];
function cors(req){ const o=req.headers.get('Origin')||'';
  return {'access-control-allow-origin': ORIGENS.includes(o)?o:ORIGENS[0],
    'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,x-senha','vary':'Origin'}; }
const json=(req,o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json',...cors(req)}});
async function hashSenha(senha,salt){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt+':'+senha));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
const slugOk=s=>/^[a-z0-9][a-z0-9-]{2,40}$/.test(s||'');
async function garantirTabelas(env){
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS lojas(slug TEXT PRIMARY KEY,nome TEXT,dados TEXT,senha_hash TEXT,salt TEXT,criado TEXT,atualizado TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS fotos(slug TEXT,idx INTEGER,data TEXT,PRIMARY KEY(slug,idx))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS pedidos(id INTEGER PRIMARY KEY AUTOINCREMENT,slug TEXT,tipo TEXT,dados TEXT,criado TEXT)`),
  ]);
}
const PAGINA = __PAGINA__;
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers:cors(req)});
    await garantirTabelas(env);
    if(url.pathname==='/'&&req.method==='GET')
      return json(req,{ok:true,servico:'lookbook-lojas',rotas:['POST /publicar','GET /loja/<slug>','GET /api/loja/<slug>','POST /pedido','GET /pedidos?slug=']});
    // ---- publicar / atualizar (senha do lojista, hash) ----
    if(url.pathname==='/publicar'&&req.method==='POST'){
      const o=req.headers.get('Origin')||'';
      if(!ORIGENS.includes(o)) return json(req,{ok:false,erro:'origem nao permitida'},403);
      let b; try{b=await req.json();}catch{return json(req,{ok:false,erro:'json invalido'},400);}
      const slug=String(b.slug||'').toLowerCase().trim();
      if(!slugOk(slug)) return json(req,{ok:false,erro:'endereco invalido: use letras minusculas, numeros e hifen (3-41)'},400);
      if(!b.senha||String(b.senha).length<6) return json(req,{ok:false,erro:'senha do lojista com pelo menos 6 caracteres'},400);
      if(!b.dados||!Array.isArray(b.dados.produtos)) return json(req,{ok:false,erro:'dados da loja ausentes'},400);
      const existente=await env.DB.prepare('SELECT senha_hash,salt FROM lojas WHERE slug=?').bind(slug).first();
      let salt,hash;
      if(existente){
        hash=await hashSenha(String(b.senha),existente.salt);
        if(hash!==existente.senha_hash) return json(req,{ok:false,erro:'endereco ja existe e a senha nao confere'},401);
        salt=existente.salt;
      } else {
        salt=[...crypto.getRandomValues(new Uint8Array(12))].map(x=>x.toString(16).padStart(2,'0')).join('');
        hash=await hashSenha(String(b.senha),salt);
      }
      // fotos separadas dos dados (publicadas de verdade, sem demo)
      const dados=JSON.parse(JSON.stringify(b.dados));
      const fotos=[];
      (dados.produtos||[]).forEach((p,i)=>{
        if(p.foto&&String(p.foto).startsWith('data:image')){ fotos.push([i,String(p.foto)]); p.foto='foto:'+i; }
        if(p.fotoCostas&&String(p.fotoCostas).startsWith('data:image')){ fotos.push([1000+i,String(p.fotoCostas)]); p.fotoCostas='foto:'+(1000+i); }
        delete p.fotoOrigem;
      });
      const totalFotos=fotos.reduce((s,f)=>s+f[1].length,0);
      if(totalFotos>6000000) return json(req,{ok:false,erro:'fotos grandes demais para publicar (limite ~6 MB no total)'},413);
      const agora=new Date().toISOString();
      const stmts=[
        env.DB.prepare(`INSERT INTO lojas(slug,nome,dados,senha_hash,salt,criado,atualizado) VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(slug) DO UPDATE SET nome=excluded.nome,dados=excluded.dados,atualizado=excluded.atualizado`)
          .bind(slug,String(dados.nome||slug),JSON.stringify(dados),hash,salt,agora,agora),
        env.DB.prepare('DELETE FROM fotos WHERE slug=?').bind(slug),
        ...fotos.map(([i,data])=>env.DB.prepare('INSERT INTO fotos(slug,idx,data) VALUES(?,?,?)').bind(slug,i,data)),
      ];
      await env.DB.batch(stmts);
      return json(req,{ok:true,slug,url:`https://exemplo.seu-subdominio.workers.dev/loja/${slug}`,
        atualizada:!!existente,fotos:fotos.length,atualizado:agora});
    }
    // ---- dados públicos da loja ----
    const mApi=url.pathname.match(/^\/api\/loja\/([a-z0-9-]+)$/);
    if(mApi&&req.method==='GET'){
      const loja=await env.DB.prepare('SELECT nome,dados,atualizado FROM lojas WHERE slug=?').bind(mApi[1]).first();
      if(!loja) return json(req,{ok:false,erro:'loja nao encontrada'},404);
      const dados=JSON.parse(loja.dados);
      const {results}=await env.DB.prepare('SELECT idx,data FROM fotos WHERE slug=?').bind(mApi[1]).all();
      const mapa={}; for(const f of results) mapa[f.idx]=f.data;
      for(const p of dados.produtos||[]){
        if(typeof p.foto==='string'&&p.foto.startsWith('foto:')) p.foto=mapa[p.foto.slice(5)]||null;
        if(typeof p.fotoCostas==='string'&&p.fotoCostas.startsWith('foto:')) p.fotoCostas=mapa[p.fotoCostas.slice(5)]||null;
      }
      return json(req,{ok:true,slug:mApi[1],atualizado:loja.atualizado,dados});
    }
    // ---- página pública ----
    const mLoja=url.pathname.match(/^\/loja\/([a-z0-9-]+)$/);
    if(mLoja&&req.method==='GET'){
      const loja=await env.DB.prepare('SELECT slug FROM lojas WHERE slug=?').bind(mLoja[1]).first();
      if(!loja) return new Response('Loja nao encontrada.',{status:404,headers:{'content-type':'text/plain; charset=utf-8'}});
      return new Response(PAGINA.replaceAll('__SLUG__',mLoja[1]),
        {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
    }
    // ---- pedido / reserva (público, registrado) ----
    if(url.pathname==='/pedido'&&req.method==='POST'){
      let b; try{b=await req.json();}catch{return json(req,{ok:false,erro:'json invalido'},400);}
      const slug=String(b.slug||'');
      const loja=await env.DB.prepare('SELECT dados FROM lojas WHERE slug=?').bind(slug).first();
      if(!loja) return json(req,{ok:false,erro:'loja nao encontrada'},404);
      const tipo=b.tipo==='reserva'?'reserva':'pedido';
      const dados=JSON.parse(loja.dados);
      if(tipo==='pedido'&&Array.isArray(b.itens)){
        for(const it of b.itens){
          const p=(dados.produtos||[])[it.idx];
          if(p&&typeof p.estoque==='number') p.estoque=Math.max(0,p.estoque-(it.qtd||1));
        }
        await env.DB.prepare('UPDATE lojas SET dados=?,atualizado=? WHERE slug=?')
          .bind(JSON.stringify(dados),new Date().toISOString(),slug).run();
      }
      const r=await env.DB.prepare('INSERT INTO pedidos(slug,tipo,dados,criado) VALUES(?,?,?,?)')
        .bind(slug,tipo,JSON.stringify(b).slice(0,20000),new Date().toISOString()).run();
      return json(req,{ok:true,id:r.meta.last_row_id,tipo});
    }
    // ---- painel: pedidos da loja (senha) ----
    if(url.pathname==='/pedidos'&&req.method==='GET'){
      const slug=url.searchParams.get('slug')||'';
      const loja=await env.DB.prepare('SELECT senha_hash,salt FROM lojas WHERE slug=?').bind(slug).first();
      if(!loja) return json(req,{ok:false,erro:'loja nao encontrada'},404);
      const hash=await hashSenha(req.headers.get('x-senha')||'',loja.salt);
      if(hash!==loja.senha_hash) return json(req,{ok:false,erro:'senha nao confere'},401);
      const {results}=await env.DB.prepare('SELECT id,tipo,dados,criado FROM pedidos WHERE slug=? ORDER BY id DESC LIMIT 100').bind(slug).all();
      return json(req,{ok:true,pedidos:results.map(p=>({id:p.id,tipo:p.tipo,criado:p.criado,dados:JSON.parse(p.dados)}))});
    }
    return json(req,{ok:false,erro:'rota nao encontrada'},404);
  }
};
