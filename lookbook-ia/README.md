# lookbook-ia — análise de produto por IA

Worker separado na Cloudflare. Código em `worker.js`; publique com `wrangler deploy` na sua conta (binding `AI` + segredo `CHAVE`).

- Endpoint: POST https://exemplo.seu-subdominio.workers.dev/analisar
- Modelo: @cf/meta/llama-3.2-11b-vision-instruct (Workers AI, binding AI).
  A licença do modelo foi aceita na primeira chamada ("agree").
- Entrada JSON: {"imagem_base64": "...", "contexto_loja": "loja de roupas..."}
  imagem_base64 pode vir com ou sem prefixo data:image/...;base64,
  limite ~1,2 MB de imagem (413 acima disso).
- Saída JSON: {"ok":true,"produto","categoria","cor","material",
  "nome_sugerido","descricao","confianca"(0-1),"modelo"}
- Erros: 403 origem não permitida, 400 imagem ausente, 413 grande demais,
  429 muitas análises, 502 ia_indisponivel com detalhe.

## Como a página chama (sem chave no código público)

fetch('https://exemplo.seu-subdominio.workers.dev/analisar', {
  method: 'POST',
  headers: {'content-type': 'application/json'},
  body: JSON.stringify({imagem_base64: base64SemPrefixo, contexto_loja: contexto})
})

CORS só para https://seu-dominio.exemplo.com.br (e www).
Rate limit: 10 análises/min por IP (best effort, memória do Worker).

## Risco e trava recomendada

Origin é cabeçalho do navegador: fora do navegador ele pode ser
falsificado, então alguém técnico consegue consumir a cota grátis do
Workers AI chamando o endpoint direto. A trava atual (origem + tamanho
+ rate limit) segura abuso casual. Se o uso crescer, a trava certa é
Cloudflare Turnstile na página ou uma chave emitida por um backend
nosso — nunca a chave dos agentes no código público. Chamadas de
servidor podem usar header x-chave (segredo CHAVE do Worker).

## Limites do grátis

Workers AI free: cota diária de "neurons" (10 mil/dia no plano free,
conferir valor atual antes de depender); estourou, a análise para até
virar o dia, sem cobrança. Workers free: 100 mil pedidos/dia.
O token da conta não tem permissão Workers AI na API REST (403 ao
listar modelos), mas o binding de IA dentro do Worker funciona —
provado em teste real em 2026-12-26.

## Alternativas documentadas (não usadas)

- NVIDIA NIM: chave sua, se quiser usar.
- Groq: chave antiga exposta no chat, precisa trocar antes de usar.
