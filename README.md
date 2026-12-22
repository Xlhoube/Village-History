# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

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
