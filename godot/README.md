# Aldeia Viva — protótipo Godot (camada visual)

Protótipo isolado: **não substitui nem parte a app atual** (React + Canvas).
Avalia migrar só a camada visual/mapa para Godot 4 exportado para web.

## Arquitetura proposta

- **Motor de simulação continua em TypeScript** (`src/engine/`, Web Worker,
  APIs Neon/Vercel, push, contas) — nada disso se reescreve.
- **Godot é só o renderizador**: recebe um resumo JSON do `WorldState`
  (nome, geração, habitantes, edifícios, hora, tempo) e desenha/anima.
- Ponte na web: a página React escreve `window.aldeiaStateJson = JSON.stringify(resumo)`
  e o Godot lê via `JavaScriptBridge` (ver `scripts/main.gd:_poll_js_state`).
  Cliques/toques no mapa voltam por callbacks JS registados na mesma ponte.
- Sem ponte (editor/desktop), o protótipo mostra a fundação demo:
  praça + 2 casas + 2 casais de colonos a andar, árvores ao vento, pássaros.

## Arte

Sprites ilustrados próprios em `assets/` (fundo pintado com mar/praça de
calçada, casas caiadas com telha e portadas, pinheiro/oliveira/frondosa,
colonos com folha de 4 frames de andar, adereços), gerados por
`tools/make_art.py` (PIL, supersampling 4x). Direção: aldeia costeira
portuguesa, luz quente, sombra suave, profundidade por ordenação Y,
fumo de chaminé, espuma do mar animada e sombras de nuvens no renderizador.
Regenerar: `python3 godot/tools/make_art.py` e reexportar.

## O que já está provado

- Godot 4.3 headless valida o script e corre a cena sem erros.
- Export web (preset `Web`, sem threads → sem exigir COOP/COEP no Vercel)
  para `public/godot/index.html`, servido como página separada
  (`/godot/`) sem tocar na app principal.

## Custos/riscos honestos

- Bundle Godot web: vários MB (wasm+engine) vs. canvas atual leve;
  primeiro carregamento mais lento, sobretudo em telemóvel fraco.
- UI (menus, Governo, jornal, definições) deve ficar em React/HTML —
  refazê-la em Godot seria pior em acessibilidade e texto.
- Ganho real: animação, partículas, câmara, sprites e física de
  movimento muito superiores ao canvas 2D atual.
- Recomendação: Godot só para o **mapa vivo** embutido, React para o resto;
  decidir depois de ver o protótipo no telemóvel.

## Comandos

```bash
godot --headless --path godot --check-only --script scripts/main.gd
godot --headless --path godot --export-release Web ../public/godot/index.html
```

## Publicado para ver

- Página separada: https://village-history.vercel.app/godot/
- O export web vai zipado em `godot/godot-prototipo.zip` (~7,8 MB; solto
  seriam 35 MB, wasm 34 MB / ~8 MB gzip). No build, `scripts/unpack-godot.mjs`
  descompacta para `dist/godot/`; se falhar, fica o placeholder de
  `public/godot/index.html` e a app principal publica na mesma.
- Cache: `index.html` sempre revalidado; restantes ficheiros 1 dia +
  stale-while-revalidate (ver `vercel.json`).
- Atualizar o protótipo: reexportar, zipar por cima de
  `godot/godot-prototipo.zip` e publicar.
