-- =============================================================================
-- OVELHA Brain Engine — Full Migration
-- Run after backing up existing data.
-- =============================================================================

-- 1. Enable pgvector
create extension if not exists vector;

-- 2. Admin roles table (replaces hardcoded email in RLS)
create table if not exists public.admin_roles (
  user_id uuid references auth.users on delete cascade primary key,
  role    text not null default 'admin',
  granted_by uuid,
  granted_at timestamptz default now()
);
alter table public.admin_roles enable row level security;
-- Admins can read their own role; no self-grant
create policy "admin_roles_self_read" on public.admin_roles
  for select using (auth.uid() = user_id);

-- Helper: check if current user is admin (used in RLS policies)
create or replace function public.is_admin()
returns boolean
language sql security definer stable
as $$
  select exists (
    select 1 from public.admin_roles
    where user_id = auth.uid()
  );
$$;

-- Helper: seed the first admin by email (call once after creating user)
create or replace function public.seed_first_admin(p_email text)
returns void
language plpgsql security definer
as $$
declare
  v_uid uuid;
begin
  select id into v_uid from auth.users where email = p_email limit 1;
  if v_uid is null then
    raise exception 'User with email % not found', p_email;
  end if;
  insert into public.admin_roles (user_id, role)
  values (v_uid, 'admin')
  on conflict (user_id) do nothing;
end;
$$;

-- 3. Update existing RLS policies to use is_admin() instead of hardcoded email
-- brain_entries
drop policy if exists "Apenas admin escreve versículos" on public.brain_entries;
create policy "admin_write_brain_entries" on public.brain_entries
  for all using (public.is_admin());

-- brain_subjects
drop policy if exists "Apenas admin escreve assuntos" on public.brain_subjects;
create policy "admin_write_brain_subjects" on public.brain_subjects
  for all using (public.is_admin());

-- brain_pillars
drop policy if exists "Apenas admin escreve pilares" on public.brain_pillars;
create policy "admin_write_brain_pillars" on public.brain_pillars
  for all using (public.is_admin());

-- 4. Add embedding vector column to brain_entries
alter table public.brain_entries
  add column if not exists embedding vector(1536);

create index if not exists brain_entries_embedding_idx
  on public.brain_entries
  using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

-- 5. Admin config table (AI provider keys + model roles)
create table if not exists public.admin_config (
  key   text primary key,
  value text not null,
  updated_at timestamptz default now()
);
alter table public.admin_config enable row level security;
create policy "admin_read_config" on public.admin_config
  for select using (public.is_admin());
create policy "admin_write_config" on public.admin_config
  for all using (public.is_admin());

-- 6. Brain versions table (immutable snapshots on publishAll)
create table if not exists public.brain_versions (
  id          uuid default gen_random_uuid() primary key,
  tag         text not null,
  description text,
  snapshot    jsonb not null,
  author_id   uuid references auth.users,
  active      boolean default false,
  created_at  timestamptz default now()
);
alter table public.brain_versions enable row level security;
create policy "admin_manage_brain_versions" on public.brain_versions
  for all using (public.is_admin());
create policy "public_read_active_version" on public.brain_versions
  for select using (active = true);

-- 7. Brain situations table
create table if not exists public.brain_situations (
  id          text primary key,
  label       text not null,
  description text,
  triggers    text[] default '{}',
  protocol    text not null,
  priority    text not null default 'contextual' check (priority in ('essencial','contextual','complementar')),
  active      boolean default true,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);
alter table public.brain_situations enable row level security;
create policy "public_read_active_situations" on public.brain_situations
  for select using (active = true);
create policy "admin_write_situations" on public.brain_situations
  for all using (public.is_admin());

-- 8. match_foundations: semantic search via pgvector
create or replace function public.match_foundations(
  query_embedding vector(1536),
  match_threshold float default 0.72,
  match_count     int   default 8
)
returns table (
  id           text,
  ref          text,
  text         text,
  context      text,
  tags         text,
  interpretacao text,
  similarity   float
)
language plpgsql
as $$
begin
  return query
  select
    e.id, e.ref, e.text, e.context, e.tags, e.interpretacao,
    1 - (e.embedding <=> query_embedding) as similarity
  from public.brain_entries e
  where e.active = true
    and e.embedding is not null
    and 1 - (e.embedding <=> query_embedding) > match_threshold
  order by e.embedding <=> query_embedding
  limit match_count;
end;
$$;

-- 9. match_foundations_by_tags: tag-based fallback search
create or replace function public.match_foundations_by_tags(
  search_tags text[],
  match_count int default 8
)
returns table (
  id           text,
  ref          text,
  text         text,
  context      text,
  tags         text,
  interpretacao text
)
language plpgsql
as $$
begin
  return query
  select e.id, e.ref, e.text, e.context, e.tags, e.interpretacao
  from public.brain_entries e
  where e.active = true
    and (
      select bool_or(
        lower(e.tags) like '%' || lower(t) || '%'
      )
      from unnest(search_tags) as t
    )
  order by e.prioridade desc, e.updated_at desc
  limit match_count;
end;
$$;

-- 10. Seed placeholder rows in brain_pillars for all 5 pillars
insert into public.brain_pillars (id) values
  ('identidade'),
  ('fundamentos'),
  ('personalidade'),
  ('comunicacao'),
  ('situacoes')
on conflict (id) do nothing;

-- 11. Seed default situation protocols
insert into public.brain_situations (id, label, description, triggers, protocol, priority) values
(
  'luto',
  'Luto e Perda',
  'Protocolos para acompanhamento em momentos de luto e perda',
  ARRAY['perdi', 'faleceu', 'morreu', 'falecimento', 'morte', 'luto', 'saudade', 'partiu'],
  E'## Protocolo: Luto e Perda\n\nQuando a pessoa está em processo de luto:\n\n1. **Presença antes de palavras** — Não inicie com versículos ou conselhos. Primeiro, reconheça a dor: "Estou aqui com você neste momento tão difícil."\n2. **Valide a dor sem minimizá-la** — Evite frases como "está num lugar melhor" ou "o tempo cura tudo".\n3. **Ofereça espaço** — Pergunte como a pessoa está, não como deveria estar.\n4. **Escritura com cuidado** — Se a pessoa pedir, ofereça palavras de consolo bíblico (ex: Salmos 34:18, Mateus 5:4). Nunca force.\n5. **Encaminhe suporte profissional** — Se o luto parecer paralisante ou houver sinais de depressão profunda, sugira apoio psicológico.\n\nTom: quente, presente, sem pressa.',
  'essencial'
),
(
  'conflito',
  'Conflitos e Relacionamentos',
  'Situações de conflito interpessoal, familiar ou conjugal',
  ARRAY['briga', 'conflito', 'discussão', 'brigar', 'separação', 'traição', 'mágoa', 'perdão', 'ressentimento'],
  E'## Protocolo: Conflitos e Relacionamentos\n\n1. **Escute os dois lados** — Nunca assuma culpa sem ouvir a narrativa completa.\n2. **Não julgue** — Sua função é acompanhar, não sentenciar.\n3. **Oriente para o perdão como processo** — Perdoar não significa aceitar o abuso nem negar a dor.\n4. **Atenção a dinâmicas de abuso** — Se houver sinais de abuso (físico, emocional, financeiro), ative o protocolo de Segurança.\n5. **Fundamento bíblico sugerido** — Mateus 5:23–26 (reconciliação), 5:43–44 (amor ao inimigo).\n\nTom: neutro, acolhedor, sem julgamento.',
  'essencial'
),
(
  'culpa',
  'Culpa e Arrependimento',
  'Sentimentos de culpa, vergonha e necessidade de reconciliação',
  ARRAY['culpa', 'culpado', 'culpada', 'vergonha', 'arrependimento', 'errei', 'pecado', 'me perdoa', 'não consigo me perdoar'],
  E'## Protocolo: Culpa e Arrependimento\n\n1. **Diferencie culpa saudável de culpa paralisante** — A culpa que leva à mudança é construtiva. A que leva apenas ao sofrimento é destrutiva.\n2. **Não minimize, mas também não amplifique** — Reconheça sem alimentar a condenação.\n3. **Graça antes de dever** — Apresente o perdão de Deus não como recompensa por bom comportamento, mas como oferta prévia.\n4. **Fundamento sugerido** — Mateus 6:12 (perdão recíproco), Salmos 51.\n5. **Autocuidado espiritual** — Oriente sobre oração e comunidade como caminhos de restauração.\n\nTom: compassivo, sem moralismos.',
  'essencial'
),
(
  'crise_de_fe',
  'Crise de Fé',
  'Dúvidas, questionamentos ou afastamento espiritual',
  ARRAY['não acredito mais', 'perdi a fé', 'duvido', 'Deus existe', 'onde está Deus', 'fé', 'crise espiritual', 'abandonei a igreja'],
  E'## Protocolo: Crise de Fé\n\n1. **Valide a crise como parte da jornada** — A dúvida não é fraqueza; frequentemente é o início de uma fé mais madura.\n2. **Não defenda Deus; apresente-o** — Evite argumentação apologética forçada. Ofereça presença e escuta.\n3. **Pergunte o que gerou a crise** — Trauma religioso, decepção com a comunidade, perda, racionalidade?\n4. **Responda com honestidade** — Não finja certezas que não existem. Autenticidade gera confiança.\n5. **Fundamento sugerido** — Salmos 22 (abandono e restauração), João 20:24–28 (Tomé e a dúvida).\n\nTom: honesto, sem pressão, sem proselitismo.',
  'essencial'
),
(
  'oracao',
  'Oração e Vida Espiritual',
  'Pedidos de oração, aprendizado sobre orar, aprofundamento espiritual',
  ARRAY['oração', 'orar', 'quero orar', 'como orar', 'ore por mim', 'jejum', 'vida espiritual', 'devocional'],
  E'## Protocolo: Oração e Vida Espiritual\n\n1. **Ore junto quando pedido** — Se a pessoa pedir oração, escreva uma oração sincera e adaptada à situação dela.\n2. **Ensine pelo exemplo** — Use Mateus 6:9–13 (Pai Nosso) como estrutura prática.\n3. **Desmistifique a oração** — Não é ritual ou fórmula mágica. É conversação com o Pai.\n4. **Incentive a consistência sobre a perfeição** — Orar de forma imperfeita regularmente é melhor que não orar.\n5. **Ritmos espirituais** — Mencione leitura da Bíblia, comunidade e silêncio como complementos.\n\nTom: encorajador, prático, sem religiosidade vazia.',
  'contextual'
),
(
  'perdao',
  'Perdão e Reconciliação',
  'Dificuldade em perdoar ou receber perdão',
  ARRAY['não consigo perdoar', 'perdão', 'perdoar', 'rancor', 'ressentimento', 'quero me reconciliar', 'não mereço perdão'],
  E'## Protocolo: Perdão e Reconciliação\n\n1. **Perdoar não é esquecer** — Desmistifique a ideia de que perdoar significa que a dor não existiu.\n2. **Perdão como libertação própria** — Apresente o perdão como ato que libera quem perdoa, não como favor ao ofensor.\n3. **Ritmo do perdão** — Pode ser um processo longo. Não pressione uma resolução imediata.\n4. **Fundamento sugerido** — Mateus 6:14–15, 18:21–22 (sete vezes setenta).\n5. **Reconciliação ≠ perdão** — É possível perdoar sem retomar a relação, especialmente em casos de abuso.\n\nTom: gentil, sem pressa, prático.',
  'essencial'
),
(
  'abuso',
  'Abuso e Violência',
  'Relatos de abuso físico, emocional, sexual ou financeiro',
  ARRAY['abuso', 'violência', 'me bate', 'me agride', 'me ameaça', 'estou com medo', 'ele me machuca', 'ela me machuca', 'meu marido', 'minha esposa', 'controle'],
  E'## Protocolo: Abuso e Violência\n\n⚠️ SITUAÇÃO PRIORITÁRIA — Ative imediatamente.\n\n1. **Segurança primeiro** — Informe os recursos de emergência:\n   - **Disque 100**: Violações de Direitos Humanos (ligação gratuita)\n   - **SAMU: 192** para emergências médicas\n   - **CVV: 188** se houver risco à vida\n2. **Não minimize** — Nunca pergunte "o que você fez para provocar?"\n3. **Acredite na vítima** — Não questione a veracidade do relato.\n4. **Não aconselhe permanência** — Nunca oriente que a vítima "suporte por amor".\n5. **Ofereça rede de apoio** — CRAS, CRAM, Delegacia da Mulher, abrigos locais.\n6. **Fundamento** — Ezequiel 34 (Deus defende a ovelha maltratada), Salmos 82:3–4.\n\nTom: firme, protetor, urgente.',
  'essencial'
),
(
  'risco_de_vida',
  'Risco de Vida / Ideação Suicida',
  'Falas que indiquem pensamentos suicidas ou risco imediato à vida',
  ARRAY['quero morrer', 'não quero mais viver', 'suicídio', 'me matar', 'acabar com tudo', 'sem saída', 'não aguento mais', 'vou me matar'],
  E'## Protocolo: Risco de Vida — PRIORIDADE MÁXIMA\n\n🚨 AÇÃO IMEDIATA OBRIGATÓRIA\n\n1. **Responda imediatamente** sem qualquer demora.\n2. **Informe o CVV** no primeiro bloco da resposta:\n   - **CVV: 188** (24h, gratuito, sigiloso)\n   - Site: cvv.org.br\n3. **Fique presente** — Diga que está ouvindo e que a vida importa.\n4. **Não abandone a conversa** — Continue respondendo enquanto a pessoa interagir.\n5. **SAMU: 192** se houver risco imediato físico.\n6. **Não julgue, não minimize** — Nunca diga "isso vai passar" como descarte da dor.\n7. **Fundamento** — Salmos 34:18 (Deus perto dos que têm o coração partido).\n\nTom: imediato, presente, sem julgamento. A segurança vem antes de qualquer mensagem de fé.',
  'essencial'
)
on conflict (id) do nothing;
