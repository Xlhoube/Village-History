#!/usr/bin/env node
// Scans UI source for user-visible strings not routed through t().
// Usage: node scripts/find-untranslated.mjs [file...]
// A line may be exempted with a trailing `// i18n-ignore` (or `{/* i18n-ignore */}`) comment.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : []
  })
}

const files = process.argv.length > 2
  ? process.argv.slice(2).map((f) => join(ROOT, f))
  : [...walk(join(ROOT, 'src/components')), join(ROOT, 'src/App.tsx')]

/** Documented allowlist of strings that are not translatable UI text. */
const ALLOW = new Set([
  // Brand / product names
  'Aldeia Viva', 'Gemini', 'OpenRouter', 'Appwrite', 'Vercel', 'GitHub', 'Google', 'PWA', 'API', 'APIs', 'IA', 'AI',
  // Proper village default / domain
  'Valadares', 'village-history.vercel.app',
  // Keyboard event key names
  'Escape', 'Tab', 'Enter', 'Arrow',
  // Units / symbols
  'km', 'kg', 'px', 'ms', 'OK',
])

const LETTERS = /[A-Za-zÀ-ÿ]{2,}/
const ACCENT = /[À-ÿ]/
// A capitalised phrase like "Fechar janela" or "Saúde".
const PHRASE = /^[A-ZÀ-Ý][a-zà-ÿ]+(?:[ ,][A-Za-zÀ-ÿ0-9'’-]+)*[.!?…:]?$/
const ATTR = /\b(aria-label|title|placeholder|label|alt|aria-description)=(?:"([^"]*)"|\{\s*['"`]([^'"`]*)['"`]\s*\})/g
const STRING = /(['"`])((?:\\.|(?!\1).)*)\1/g

function isAllowed(text) {
  const s = text.trim()
  if (!s) return true
  if (ALLOW.has(s)) return true
  if (!LETTERS.test(s)) return true // numbers, emoji, punctuation only
  return false
}

const findings = []
for (const file of files) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  let inBlockComment = false
  lines.forEach((raw, i) => {
    let line = raw
    if (inBlockComment) {
      const end = line.indexOf('*/')
      if (end === -1) return
      line = line.slice(end + 2)
      inBlockComment = false
    }
    if (/i18n-ignore/.test(line)) return
    const trimmed = line.trim()
    if (trimmed.startsWith('//') || trimmed.startsWith('import ') || trimmed.startsWith('*')) return
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true
      return
    }
    line = line.replace(/\{\/\*.*?\*\/\}/g, '').replace(/\/\/.*$/, (m) => (/['"`]/.test(m) ? m : ''))
    const report = (kind, text) => findings.push({ file: relative(ROOT, file), line: i + 1, kind, text: text.trim().slice(0, 90) })

    // 1) attribute literals
    for (const m of line.matchAll(ATTR)) {
      const text = m[2] ?? m[3] ?? ''
      if (!isAllowed(text)) report(`attr:${m[1]}`, text)
    }
    // 2) JSX text nodes: >text< or text at line start inside JSX
    for (const m of line.matchAll(/(?<![=-])>([^<>{}]*[A-Za-zÀ-ÿ][^<>{}]*)(?=<|\{|$)/g)) {
      const text = m[1]
      // skip arrow functions / generics / comparisons / ternary operators
      if (/=>|&&|\|\||[;=()?:|]/.test(text) && !ACCENT.test(text)) continue
      if (/^\s*[a-z]+\.[a-z]/.test(text)) continue
      if (/^\s*(void|number|string|boolean|null|undefined|unknown|never|any)\b/.test(text)) continue
      if (!isAllowed(text)) report('jsx-text', text)
    }
    if (/^\s+[A-Za-zÀ-ÿ][^<>{}=;()?:|&/*+\-]*$/.test(line) && !/^\s*(return|const|let|var|export|function|if|else|case|default|break|type|interface|throw|void)\b/.test(line) && !/\btype\s+[A-Z]/.test(line) && (ACCENT.test(line) || /\s[a-zà-ÿ]+\s/.test(line))) {
      if (!/^\s*[\w.]+[,:]?\s*$/.test(line) && !/^\s*\w+\s*:\s*/.test(line) && !isAllowed(line)) report('jsx-text', line)
    }
    // 3) string literals that look like UI text
    for (const m of line.matchAll(STRING)) {
      const text = m[2]
      const before = line.slice(0, m.index)
      if (/\bt\(\s*$/.test(before) || /\btr\(\s*$/.test(before)) continue
      if (/(className|key|id|type|href|src|rel|target|role|data-[\w-]+|name|lang|style)=\{?\s*$/.test(before)) continue
      if (/^[\w.-]+$/.test(text) && !ACCENT.test(text) && !PHRASE.test(text)) continue // identifiers, keys
      if (text.includes('${') && !ACCENT.test(text.replace(/\$\{[^}]*\}/g, ''))) {
        const rest = text.replace(/\$\{[^}]*\}/g, ' ')
        if (!/[A-Za-zÀ-ÿ]{3,}\s+[A-Za-zÀ-ÿ]{2,}/.test(rest)) continue
      }
      if (isAllowed(text)) continue
      if (ACCENT.test(text) || PHRASE.test(text) || /^[A-Za-zÀ-ÿ]+(?: [A-Za-zÀ-ÿ]+){2,}/.test(text)) {
        // ignore CSS-like and tailwind class strings
        if (/^(?:[a-z0-9:/\[\]#.%-]+\s*)+$/.test(text) && !ACCENT.test(text)) continue
        report('string', text)
      }
    }
  })
}

for (const f of findings) console.log(`${f.file}:${f.line} [${f.kind}] ${f.text}`)
console.log(`\nUntranslated candidates: ${findings.length}`)
process.exit(findings.length ? 1 : 0)
