# Aldeia Viva — Valadares, Vila Nova de Gaia

Simulação autónoma de uma aldeia portuguesa costeira que vive sozinha ao
ritmo de **1 hora real = 1 dia na aldeia** (mesmo com a página fechada:
catch-up ao abrir). Residentes com personalidade, memórias e relações,
economia local, visitantes de comboio/barco, festividades reais,
meteorologia real (Open-Meteo), genealogia, jornal semanal e Mão do
Destino com limites. Tudo grátis; IA opcional no servidor (ver abaixo).

Publicado em https://village-history.vercel.app/ (Vercel, a partir da main).

## Desenvolvimento

```bash
npm install
npm run dev     # desenvolvimento
npm test        # vitest (simulação, economia, visitantes, IA, UX, PWA)
npm run build   # tsc + vite
```

Estado guardado no browser (IndexedDB + localStorage), exportável/importável
em JSON. PWA instalável e offline (service worker network-first nas
navegações; `/api` nunca em cache).

## Notificações push (app fechada)

Web Push (VAPID) via `api/push.ts` + subscrições na Neon
(`push_subscriptions`); eventos especiais detetados no servidor ao
sincronizar a aldeia e propostas de outras aldeias notificam mesmo com a
app fechada. Permissão só nas Definições; toggles por tipo, dedupe e
anti-spam (máx. 4/15 min) no servidor; sem Neon, fallback para as
notificações locais. Chaves VAPID: `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`
(+ `VAPID_SUBJECT` opcional) nas Environment Variables da Vercel mandam;
sem elas, o servidor gera um par na primeira utilização e guarda-o na
Neon (`push_config`) — a chave privada nunca sai do servidor.

## Simulação no servidor (opt-in, app fechada dias a fio)

Desligada por defeito; liga-se em Definições → 🌙 Aldeia viva no
servidor. Um agendamento da Vercel (`schedules` no `vercel.json`, de
hora em hora — o cron legacy no Hobby só corre 1x/dia) chama
`GET /api/simulacao`, que avança cada aldeia com opt-in pelo tempo
real devido (1 hora real = 1 dia simulado) com o mesmo motor puro do
cliente, empacotado em `api/_engine.mjs` (`npm run build:engine`, a
partir de `src/engine/serverSim.ts`). Eventos especiais do avanço
vão por push. Anti-duplo-avanço: só tempo devido desde a âncora,
lock por aldeia na Neon e gravação condicional à revisão — se um
aparelho gravou entretanto, o servidor descarta o seu resultado.
Tetos por corrida (aldeias/ticks/tempo) mantêm tudo nos limites
gratuitos; sem opt-in ou sem Neon, fica o catch-up do aparelho ao
reabrir. Se `CRON_SECRET` estiver nas env vars, o disparo exige
`Authorization: Bearer <CRON_SECRET>`.

## Estado partilhado entre dispositivos (futuro, requer conta do dono)

Hoje cada browser tem a sua aldeia. Para a mesma aldeia no telemóvel e PC,
opções gratuitas avaliadas (nenhuma adotada — exigem criar conta/chaves):

1. **Neon Postgres (free tier) via Vercel Marketplace** — uma tabela
   `world(id, json, updated_at)` + função serverless com token simples;
   conflito resolvido por `updated_at` (último a gravar ganha, com aviso).
2. **Upstash Redis (free tier)** — guardar o JSON comprimido numa chave;
   simples, mas limite de tamanho por valor a vigiar (saves crescem).
3. **Vercel Blob (free tier)** — um ficheiro JSON por aldeia; simples,
   consistência eventual.

Recomendação: Neon, quando o dono quiser criar a conta. Até lá, exportar/
importar JSON transfere a aldeia entre dispositivos.

---

## Aldeia Viva v4 — Cérebro de IA no servidor (Vercel, grátis)

O motor de regras continua a mandar na simulação; a IA só escreve diálogos,
reflexões e textos do jornal/resumo. O frontend nunca fala diretamente com o
fornecedor de IA nem vê chaves: chama funções serverless da própria Vercel.

- `POST /api/dialogo` — contexto dos dois intervenientes → JSON com 2–4 falas
  em pt-PT + consequência estruturada (validada/clampada no servidor).
- `POST /api/texto` — `{kind: 'jornal'|'resumo'|'reflexao', facts, context}` → texto.
- `GET /api/dialogo` — estado do cérebro (fornecedores, usados hoje, orçamentos), sem segredos.
- Cliente: `src/engine/aiBrain.ts` (`fetchBrainStatus`, `requestAiDialogue`,
  `requestAiText`), com timeout curto, ligar/desligar em
  `localStorage['aldeia-viva-ai-enabled']` e fallback silencioso (`null`)
  para os templates atuais sempre que a IA não responder.

### Cadeia de fornecedores (fallback automático, sem retries)

1. **Google Gemini, modelo Flash-Lite** (principal): no tier gratuito é o
   Flash-Lite que tem limite diário generoso (ordem das centenas/dia); os
   modelos Flash principais têm limite gratuito muito baixo — não usar como
   principal. Confirmar os limites atuais do projeto em AI Studio; não
   assumir números fixos.
2. **OpenRouter, modelos `:free`** (reserva): uma só chave dá acesso a vários
   modelos gratuitos; limite de 20 pedidos/minuto e 50/dia sem créditos
   comprados (verificado dez/2026). O nome do modelo vem de
   `OPENROUTER_MODEL` (ex.: `openrouter/free`), nunca fixo no código, porque
   o catálogo free muda. Nota opcional: comprar 10 $ de créditos uma vez
   sobe o limite free para 1.000/dia — decisão do utilizador, não requisito.
3. **Templates atuais** (último recurso, sempre disponíveis): o servidor
   devolve `source: 'fallback'` e a simulação continua sem bloquear.

Cada fornecedor é opcional: sem chave, salta-se para o seguinte. Em erro
429/timeout abre um circuit breaker (sem retries — no OpenRouter até pedidos
falhados contam para o limite) e passa-se ao fornecedor seguinte.

### Orçamento diário e prioridades

Orçamento por fornecedor, configurável por env, abaixo dos tetos gratuitos:
`AI_GEMINI_DAILY_BUDGET` (default 200) e `AI_OPENROUTER_DAILY_BUDGET`
(default 40). Prioridades: diálogos podem usar 100% do orçamento, reflexões
90%, jornal/resumo 75% — o resto fica reservado para diálogos visíveis.
Há ainda cache simples em memória para contextos idênticos (TTL de 5 min),
rate limit por IP (`AI_RATE_LIMIT_PER_MIN`, default 30), tamanho máximo de
pedido (`AI_MAX_BODY_BYTES`, default 16384) e verificação de origem (só
pedidos da própria app; `AI_ALLOWED_ORIGINS` para origens extra e
`AI_ENDPOINT_SECRET` opcional para chamadas fora do browser via header
`x-ai-secret` — um segredo nunca pode ir no frontend).

**Limitação conhecida:** contadores de orçamento, circuit breakers, rate
limit e cache vivem na memória do processo serverless. Cada instância da
Vercel tem os seus e um cold start repõe tudo, por isso os orçamentos são
um travão aproximado, não uma garantia global. Estado partilhado entre
dispositivos (a mesma aldeia no telemóvel e no PC) e contagem partilhada
fiável **não estão implementados**: exigem uma base de dados gratuita
compatível com Vercel (ex.: Neon/Postgres free tier ou Vercel KV/Blob) e
ficam como passo seguinte; até lá o estado da aldeia continua em
localStorage/IndexedDB, com exportar/importar JSON.

### Como criar as chaves grátis e onde as pôr

1. **Gemini:** ir a [aistudio.google.com](https://aistudio.google.com),
   iniciar sessão com a conta Google, "Get API key" → criar chave num
   projeto (tier gratuito, sem cartão). Confirmar em AI Studio o modelo
   Flash-Lite disponível e os limites do projeto.
2. **OpenRouter:** ir a [openrouter.ai](https://openrouter.ai), criar conta,
   "Keys" → criar uma API key (grátis; só usar modelos `:free`).
3. **Vercel:** projeto → Settings → Environment Variables → adicionar
   `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENROUTER_API_KEY`,
   `OPENROUTER_MODEL` (e, se quiseres, os orçamentos) para Production (e
   Preview, se testares aí). Fazer redeploy para as variáveis entrarem.
   Ver `.env.example` para a lista completa — sem valores reais, nunca no Git.

Sem nenhuma chave configurada, a app funciona na mesma, só com templates.
