// Empacota o motor puro (src/engine/serverSim.ts) num único módulo ESM
// para a função serverless da simulação no servidor: api/_engine.mjs.
// Gerado por `npm run build:engine` (também corre no `npm run build`,
// antes do build da app, para o bundle nunca ficar atrasado face ao
// motor). O ficheiro gerado fica no repo para a função o encontrar
// mesmo se a ordem de packaging da Vercel mudar.
import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'src/engine/serverSim.ts',
    outDir: 'api',
    emptyOutDir: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        format: 'es',
        entryFileNames: '_engine.mjs',
      },
    },
  },
})
