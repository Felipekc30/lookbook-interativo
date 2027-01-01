// lookbook-ia — análise de produto por IA (Workers AI) para o Agente Lookbook.
// POST /analisar {imagem_base64, contexto_loja} -> {produto, categoria, cor, material, nome_sugerido, descricao, confianca}
// Proteção: CORS só domínio + Worker lookbook, limite de tamanho, rate limit por IP (best effort).
// Chamadas de servidor podem usar header x-chave (segredo CHAVE). A chave nunca vai para a página pública.
const ORIGENS = ['https://seu-dominio.exemplo.com.br', 'https://www.seu-dominio.exemplo.com.br', 'https://exemplo.seu-subdominio.workers.dev'];
const MAX_BASE64 = 1600000; // ~1,2 MB de imagem
const MODELO = '@cf/meta/llama-3.2-11b-vision-instruct';
const hits = new Map();

function cors(req) {
  const o = req.headers.get('Origin') || '';
  const ok = ORIGENS.includes(o);
  return {
    'access-control-allow-origin': ok ? o : ORIGENS[0],
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'vary': 'Origin',
  };
}
const json = (req, o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...cors(req) } });

async function chamarModelo(env, imagem, contexto) {
  const prompt = `Você analisa foto de produto de loja brasileira. Identifique a PEÇA PRINCIPAL vestida no tronco ou em destaque (moletom, camiseta, vestido, calça, tênis, bolsa...), ignorando a pessoa/modelo e a marca estampada. Contexto da loja: ${contexto || 'loja de moda'}. Responda SOMENTE um JSON válido, sem markdown, com os campos: {"produto":"tipo da peça em pt-BR","categoria":"categoria curta","cor":"cor principal","material":"material aparente ou 'não identificado'","nome_sugerido":"nome comercial em pt-BR no formato tipo da peça + cor + detalhe (ex.: Moletom preto com capuz), NUNCA só a marca e sem inventar marca","descricao":"descrição curta de vitrine, 1 frase, sem promessa","confianca":0.0}. confianca é número de 0 a 1. Se a imagem não mostrar produto vendável, produto deve ser "não identificado" e confianca baixa.`;
  const input = { messages: [{ role: 'user', content: [
    { type: 'text', text: prompt },
    { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imagem}` } },
  ] }], max_tokens: 400 };
  try {
    return await env.AI.run(MODELO, input);
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/license|agree|terms/i.test(msg)) {
      try { await env.AI.run(MODELO, { prompt: 'agree' }); } catch {}
      return await env.AI.run(MODELO, input);
    }
    throw e;
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    if (url.pathname === '/' && req.method === 'GET') return json(req, { ok: true, servico: 'lookbook-ia', modelo: MODELO, rotas: ['POST /analisar','POST /planejar'] });
    if (!['/analisar','/planejar'].includes(url.pathname) || req.method !== 'POST') return json(req, { ok: false, erro: 'rota nao encontrada' }, 404);

    const origem = req.headers.get('Origin') || '';
    const comChave = env.CHAVE && req.headers.get('x-chave') === env.CHAVE;
    if (!comChave && !ORIGENS.includes(origem)) return json(req, { ok: false, erro: 'origem nao permitida' }, 403);

    const ip = req.headers.get('cf-connecting-ip') || 'sem-ip';
    const agora = Date.now();
    const janela = (hits.get(ip) || []).filter(t => agora - t < 60000);
    if (!comChave && janela.length >= 10) return json(req, { ok: false, erro: 'muitas analises, aguarde 1 minuto' }, 429);
    janela.push(agora); hits.set(ip, janela);

    let b;
    try { b = await req.json(); } catch { return json(req, { ok: false, erro: 'json invalido' }, 400); }
    let imagem = String(b.imagem_base64 || '');
    imagem = imagem.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    if (url.pathname === '/analisar' && (!imagem || imagem.length < 100)) return json(req, { ok: false, erro: 'imagem_base64 ausente' }, 400);
    if (imagem.length > MAX_BASE64) return json(req, { ok: false, erro: 'imagem grande demais, reduza para ate ~1,2 MB' }, 413);
    let b2=b; const contexto = String(b.contexto_loja || '').slice(0, 300);
    if (url.pathname === '/planejar') {
      const pedido = String(b.pedido || '').slice(0, 600);
      if (!pedido) return json(req, { ok:false, erro:'pedido ausente' }, 400);
      const prompt = `Você é o motor de construção de uma plataforma brasileira de lojas/apps. Pedido do usuário: "${pedido}". Responda SOMENTE JSON válido: {"tipo":"loja|supermercado|restaurante|catalogo|marketplace|reservas","segmento":"id curto","modulos":["catalogo","departamentos","estoque","carrinho","checkout","entrega","variacoes","provador-360","cupons","reservas","calendario","clientes","painel","pedidos"],"resumo":"1 frase do que será construído"}. Escolha só módulos que o pedido pede ou que o tipo exige.`;
      let r;
      try { r = await env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct', { messages:[{role:'user',content:[{type:'text',text:prompt},{type:'image_url',image_url:{url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII='}}]}], max_tokens:300 }); }
      catch(e){ return json(req,{ok:false,erro:'ia_indisponivel',detalhe:String(e&&e.message||e).slice(0,200)},502); }
      const texto = String((r && r.response) || '');
      const m = texto.match(/\{[\s\S]*\}/);
      let plano=null; if(m){ try{ plano=JSON.parse(m[0]); }catch{} }
      if(!plano || !plano.tipo) return json(req,{ok:false,erro:'plano_invalido'},502);
      return json(req,{ok:true,plano});
    }



    let r;
    try {
      r = await chamarModelo(env, imagem, contexto);
    } catch (e) {
      return json(req, { ok: false, erro: 'ia_indisponivel', detalhe: String(e && e.message || e).slice(0, 300) }, 502);
    }
    const bruto = (r && (r.response ?? r.description)) || '';
    const texto = typeof bruto === 'string' ? bruto : JSON.stringify(bruto);
    let dados = null;
    const m = texto.match(/\{[\s\S]*\}/);
    if (m) { try { dados = JSON.parse(m[0]); } catch {} }
    if (!dados) dados = { produto: 'não identificado', categoria: '', cor: '', material: 'não identificado', nome_sugerido: '', descricao: texto.slice(0, 200), confianca: 0 };
    return json(req, {
      ok: true,
      produto: String(dados.produto || 'não identificado'),
      categoria: String(dados.categoria || ''),
      cor: String(dados.cor || ''),
      material: String(dados.material || 'não identificado'),
      nome_sugerido: String(dados.nome_sugerido || ''),
      descricao: String(dados.descricao || ''),
      confianca: Math.max(0, Math.min(1, Number(dados.confianca) || 0)),
      modelo: MODELO,
    });
  }
}
