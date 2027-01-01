# Lookbook Interativo

Loja/lookbook interativo em HTML+CSS+JS puro (sem framework): o visitante
arrasta a roupa/peça, vê o tecido se mover e monta o visual; um agente
guiado ajuda o lojista a montar a própria loja (produtos, preços, fotos) e
publicar a página. Pensado para celular fraco: reduz qualidade sem desligar
o movimento.

## O que tem aqui

| Arquivo/pasta | O que é |
|---|---|
| `index.html` | Vitrine/lookbook interativo (peça que reage ao arrastar) |
| `agente.html` | Agente guiado que monta a loja do lojista |
| `arara.html` | Variação visual (arara de roupas) |
| `lookbook-worker/` | Worker da Cloudflare que serve o agente completo |
| `lojas-worker/` | Worker + D1 que guarda as lojas publicadas (`pagina.html` é a página da loja) |
| `lookbook-ia/` | Worker de análise de foto de produto por IA (Workers AI) |
| `supabase/migrations/` | Esquema opcional da plataforma no Supabase |

Os endereços nos arquivos são **placeholders**
(`exemplo.seu-subdominio.workers.dev`, `seu-dominio.exemplo.com.br`):
troque pelos seus antes de publicar.

## Como rodar

Só as páginas: abra `index.html`/`agente.html` no navegador ou sirva a
pasta com qualquer servidor estático.

```bash
python3 -m http.server 8000
# http://localhost:8000
```

Workers (opcional, com a **sua** conta Cloudflare):

```bash
npm i -g wrangler
wrangler deploy lookbook-worker/worker.js   # ajuste nome/bindings
wrangler deploy lojas-worker/worker.js      # exige binding D1 chamado DB
wrangler deploy lookbook-ia/worker.js       # exige binding AI (Workers AI)
wrangler secret put CHAVE                   # segredo do lookbook-ia
```

Nenhuma credencial vem neste repo: conta, bindings e segredos são seus,
configurados no seu ambiente (`wrangler`/painel da Cloudflare).

## Limites (honesto)

- A análise por IA depende da cota do Workers AI da sua conta; estourou a
  cota, ela para até o dia virar.
- O endpoint de IA usa trava por origem + tamanho + rate limit: segura
  abuso casual, não é proteção forte (origem pode ser falsificada fora do
  navegador). Para uso maior, coloque Turnstile ou chave via backend.
- Fotos e dados da loja ficam onde você publicar (D1/Supabase seus); este
  repo não traz dado de nenhuma loja real.
- Não promete vendas nem renda: é a vitrine e o montador de loja.

## Licença

MIT — veja [LICENSE](LICENSE).
