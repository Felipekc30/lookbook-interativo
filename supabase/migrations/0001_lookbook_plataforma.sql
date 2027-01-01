-- Plataforma Lookbook (Missão Master, Fase 4) — migration pronta, NÃO aplicada.
-- Pré-requisitos antes de rodar: backup do projeto + revisão de RLS +
-- decisão do você (projeto principal com prefixo lookbook_ ou dedicado).
-- Isolamento: toda tabela carrega loja_id; RLS ligada em tudo;
-- service_role só em Edge Function, nunca no cliente.

create extension if not exists pgcrypto;

create table if not exists public.lookbook_lojas (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  nome text not null,
  dono_id uuid not null references auth.users(id),
  segmento text not null default 'moda',
  estilo text not null default 'minimalista',
  modulo text not null default 'catalogo' check (modulo in ('look','arara','catalogo')),
  whats text,
  plano text not null default 'gratuito'
    check (plano in ('gratuito','inicial','profissional','premium')),
  publicada boolean not null default false,
  dominio text unique,
  cupom_codigo text,
  cupom_pct numeric(5,2) not null default 0 check (cupom_pct between 0 and 90),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.lookbook_membros (
  loja_id uuid not null references public.lookbook_lojas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  papel text not null check (papel in ('dono','admin','funcionario')),
  criado_em timestamptz not null default now(),
  primary key (loja_id, user_id)
);

create table if not exists public.lookbook_produtos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lookbook_lojas(id) on delete cascade,
  nome text not null,
  descricao text,
  categoria text,
  sku text,
  preco_centavos integer not null check (preco_centavos >= 0),
  estoque integer check (estoque is null or estoque >= 0),
  foto_url text,
  foto_costas_url text,
  recortada boolean not null default false,
  ativo boolean not null default true,
  exemplo boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (loja_id, sku)
);

create table if not exists public.lookbook_variantes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lookbook_lojas(id) on delete cascade,
  produto_id uuid not null references public.lookbook_produtos(id) on delete cascade,
  nome text not null,               -- ex.: "M / Preto"
  sku text,
  preco_centavos integer check (preco_centavos is null or preco_centavos >= 0),
  estoque integer check (estoque is null or estoque >= 0),
  unique (loja_id, sku)
);

create table if not exists public.lookbook_cupons (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lookbook_lojas(id) on delete cascade,
  codigo text not null,
  pct numeric(5,2) not null check (pct between 0 and 90),
  ativo boolean not null default true,
  unique (loja_id, codigo)
);

create table if not exists public.lookbook_clientes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lookbook_lojas(id) on delete cascade,
  nome text,
  whats text,
  email text,
  consentimento_lgpd boolean not null default false,
  criado_em timestamptz not null default now()
);

create table if not exists public.lookbook_pedidos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lookbook_lojas(id) on delete cascade,
  codigo text not null,
  cliente_id uuid references public.lookbook_clientes(id),
  status text not null default 'novo'
    check (status in ('novo','aguardando_pagamento','pago','preparando','enviado','entregue','cancelado')),
  entrega text not null default 'retirada' check (entrega in ('retirada','entrega')),
  subtotal_centavos integer not null check (subtotal_centavos >= 0),
  desconto_centavos integer not null default 0 check (desconto_centavos >= 0),
  total_centavos integer not null check (total_centavos >= 0),
  pagamento_id text unique,         -- idempotência do webhook Mercado Pago
  criado_em timestamptz not null default now(),
  unique (loja_id, codigo)
);

create table if not exists public.lookbook_pedido_itens (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lookbook_lojas(id) on delete cascade,
  pedido_id uuid not null references public.lookbook_pedidos(id) on delete cascade,
  produto_id uuid references public.lookbook_produtos(id),
  nome_snapshot text not null,
  preco_centavos integer not null check (preco_centavos >= 0),
  quantidade integer not null check (quantidade > 0)
);

-- ---------- RLS ----------
alter table public.lookbook_lojas enable row level security;
alter table public.lookbook_membros enable row level security;
alter table public.lookbook_produtos enable row level security;
alter table public.lookbook_variantes enable row level security;
alter table public.lookbook_cupons enable row level security;
alter table public.lookbook_clientes enable row level security;
alter table public.lookbook_pedidos enable row level security;
alter table public.lookbook_pedido_itens enable row level security;

create or replace function public.lookbook_eh_membro(p_loja uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.lookbook_membros m
    where m.loja_id = p_loja and m.user_id = auth.uid()
  );
$$;

-- leitura pública: só loja publicada e produto ativo
create policy lojas_publicas on public.lookbook_lojas
  for select using (publicada = true or dono_id = auth.uid()
                    or public.lookbook_eh_membro(id));
create policy lojas_dono_escreve on public.lookbook_lojas
  for insert with check (dono_id = auth.uid());
create policy lojas_membro_atualiza on public.lookbook_lojas
  for update using (public.lookbook_eh_membro(id))
  with check (public.lookbook_eh_membro(id));

create policy membros_da_loja on public.lookbook_membros
  for select using (user_id = auth.uid() or public.lookbook_eh_membro(loja_id));

create policy produtos_publicos on public.lookbook_produtos
  for select using (
    (ativo = true and exists (select 1 from public.lookbook_lojas l
                              where l.id = loja_id and l.publicada = true))
    or public.lookbook_eh_membro(loja_id));
create policy produtos_membro_escreve on public.lookbook_produtos
  for all using (public.lookbook_eh_membro(loja_id))
  with check (public.lookbook_eh_membro(loja_id));

create policy variantes_publicas on public.lookbook_variantes
  for select using (
    exists (select 1 from public.lookbook_lojas l
            where l.id = loja_id and l.publicada = true)
    or public.lookbook_eh_membro(loja_id));
create policy variantes_membro_escreve on public.lookbook_variantes
  for all using (public.lookbook_eh_membro(loja_id))
  with check (public.lookbook_eh_membro(loja_id));

-- cupom/cliente/pedido: nunca leitura pública; escrita de pedido
-- público passa pela Edge Function (service_role) com validação
create policy cupons_membro on public.lookbook_cupons
  for all using (public.lookbook_eh_membro(loja_id))
  with check (public.lookbook_eh_membro(loja_id));
create policy clientes_membro on public.lookbook_clientes
  for all using (public.lookbook_eh_membro(loja_id))
  with check (public.lookbook_eh_membro(loja_id));
create policy pedidos_membro on public.lookbook_pedidos
  for all using (public.lookbook_eh_membro(loja_id))
  with check (public.lookbook_eh_membro(loja_id));
create policy pedido_itens_membro on public.lookbook_pedido_itens
  for all using (public.lookbook_eh_membro(loja_id))
  with check (public.lookbook_eh_membro(loja_id));

-- Storage (bucket privado de fotos; leitura pública via URL assinada
-- ou bucket público só de foto de produto publicado — decidir na Fase 4):
-- insert into storage.buckets (id, name, public)
-- values ('lookbook-fotos','lookbook-fotos', false)
-- on conflict (id) do nothing;
