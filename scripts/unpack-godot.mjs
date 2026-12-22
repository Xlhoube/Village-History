// Descompacta o export web do protótipo Godot (godot/godot-prototipo.zip,
// ~7,8 MB) para dist/godot/ depois do vite build. Assim o repo não guarda
// os 35 MB do export solto e a página /godot/ fica separada da app.
// Nunca falha o build: se algo correr mal, fica a página placeholder de
// public/godot/index.html e a app principal publica na mesma.
import { readFileSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { dirname, join } from 'node:path';

const zipPath = 'godot/godot-prototipo.zip';
const outDir = 'dist/godot';

try {
  if (!existsSync(zipPath) || !existsSync('dist')) {
    console.warn('[godot] zip ou dist em falta — placeholder mantém-se');
    process.exit(0);
  }
  const buf = readFileSync(zipPath);
  // End of central directory: assinatura 0x06054b50, procurar do fim.
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip sem diretório central');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  mkdirSync(outDir, { recursive: true });
  let n = 0;
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('entrada central inválida');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    off += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || name.includes('..')) continue;
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? comp : inflateRawSync(comp);
    const dest = join(outDir, name);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    n++;
  }
  // Sem ecrã de apresentação do Godot: mesmo que um export futuro volte
  // ao shell padrão, retira o splash/logo e deixa só progresso discreto.
  const indexPath = join(outDir, 'index.html');
  if (existsSync(indexPath)) {
    let html = readFileSync(indexPath, 'utf8');
    html = html
      .replace(/<img[^>]*id="status-splash"[^>]*>\s*/g, '')
      .replace(/<title>[^<]*<\/title>/, '<title>Aldeia Viva</title>')
      .replace('background-color: black;', 'background-color: #8db379;')
      .replace('background-color: #242424;', 'background-color: transparent;')
      .replace('</style>', '#status{background:transparent!important;justify-content:flex-end!important;align-items:flex-end!important;padding:12px;box-sizing:border-box}#status-progress{width:72px;height:6px;margin:0;bottom:auto!important}</style>');
    writeFileSync(indexPath, html);
    rmSync(join(outDir, 'index.png'), { force: true });
  }
  console.log(`[godot] protótipo descompactado: ${n} ficheiros em ${outDir}/`);
} catch (err) {
  console.warn('[godot] falhou a descompactação, placeholder mantém-se:', err.message);
}
