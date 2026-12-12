// Collects every text that needs a translation into src/i18n/catalog/keys.json:
//   * tr("…") messages in the interface (src/, shared/);
//   * messages the server sends (netlify/functions) — values become {0}, {1}…;
//   * reference data seeded by migrations (skill names, certificate types, XP rules).
//
//   node scripts/i18n/extract.mjs
import ts from 'typescript'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const keys = new Map() // text → Set(kind)

function add(text, kind) {
  const value = text.trim()
  if (!value || !/\p{L}{2}/u.test(value)) return
  if (!keys.has(value)) keys.set(value, new Set())
  keys.get(value).add(kind)
}

function walk(directory, filter, out = []) {
  for (const name of readdirSync(directory)) {
    const full = join(directory, name)
    if (name === 'node_modules' || name.startsWith('.')) continue
    if (statSync(full).isDirectory()) walk(full, filter, out)
    else if (filter(full)) out.push(full)
  }
  return out
}

const parse = (file) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)

// 1. Interface: first argument of tr().
for (const file of [...walk(resolve(root, 'src'), (f) => (f.endsWith('.ts') || f.endsWith('.tsx')) && !f.includes(`${sep}i18n${sep}`)), ...walk(resolve(root, 'shared'), (f) => f.endsWith('.ts'))]) {
  const source = parse(file)
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'tr' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      add(node.arguments[0].text, 'ui')
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}

// 1b. Stored values shown through tr(value): statements marked `// i18n-data-keys`.
for (const file of walk(resolve(root, 'src'), (f) => /\.tsx?$/.test(f))) {
  const text = readFileSync(file, 'utf8')
  for (const match of text.matchAll(/\/\/ i18n-data-keys[^\n]*\n([\s\S]*?\n\][^\n]*)/g)) {
    for (const [, value] of match[1].matchAll(/"([^"\n]+)"/g)) add(value, 'data')
  }
}

// 2. Server messages: Uzbek-looking literals outside SQL.
const UZBEK = /[‘’ʻ]|(?<![\p{L}‘’])(?:va|uchun|bilan|emas|yo‘q|kerak|mumkin|kiriting|tanlang|saqlandi|topilmadi|bekor|tasdiq\w*|o‘quvchi\w*|ustoz\w*|sinf\w*|sertifikat\w*|parol\w*|sessiya\w*|faqat|noto‘g‘ri|yuborildi|qo‘shildi|yaratildi|yangilandi|o‘chirildi|ruxsat\w*|xatolik|qayta|kiring|yoqing|beruvchi|raqami|kiritgan|tavsiya|sana|zaxira)(?![\p{L}‘’])/iu
for (const file of walk(resolve(root, 'netlify/functions'), (f) => f.endsWith('.ts'))) {
  const source = parse(file)
  const visit = (node) => {
    if (ts.isTaggedTemplateExpression(node)) { // SQL text itself is skipped; values passed into it are not
      if (ts.isTemplateExpression(node.template)) node.template.templateSpans.forEach((span) => visit(span.expression))
      return
    }
    if (ts.isStringLiteralLike(node) && UZBEK.test(node.text) && !ts.isImportDeclaration(node.parent)) add(node.text, 'server')
    if (ts.isTemplateExpression(node)) {
      let message = node.head.text
      node.templateSpans.forEach((span, index) => { message += `{${index}}${span.literal.text}` })
      if (UZBEK.test(message)) add(message, 'server')
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}

// 2b. Text the server returns straight from SQL ('Faol sinf biriktirilmagan' AS reason, …).
for (const file of walk(resolve(root, 'netlify/functions'), (f) => f.endsWith('.ts'))) {
  const source = parse(file)
  const visit = (node) => {
    if (ts.isTaggedTemplateExpression(node)) {
      for (const [, text] of node.template.getText(source).matchAll(/'((?:[^'\n]|'')+)'/g)) {
        const value = text.replace(/''/g, "'")
        if (UZBEK.test(value) && /\s/.test(value)) add(value, 'server')
      }
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}

// 3. Reference data seeded by migrations (quoted SQL strings that read as text).
for (const file of walk(resolve(root, 'netlify/database/migrations'), (f) => f.endsWith('.sql'))) {
  const sql = readFileSync(file, 'utf8').replace(/--[^\n]*/g, '')
  for (const statement of sql.split(';')) {
    if (!/INSERT INTO (skill_domains|skills|certificate_types|xp_rules|subjects|conduct_\w+)/i.test(statement)) continue
    for (const [, text] of statement.matchAll(/'((?:[^']|'')*)'/g)) {
      const value = text.replace(/''/g, "'")
      if (/^[A-Z0-9_]+$/.test(value) || /^[0-9a-f-]{36}$/.test(value) || /^#[0-9a-f]{6}$/i.test(value) || value.startsWith('{')) continue
      if (/\s/.test(value) || /[‘’]/.test(value) || /^[A-ZĞŞÇ][a-z‘’]+/.test(value)) add(value, 'data')
    }
  }
}

const list = [...keys.entries()].map(([text, kinds]) => ({ text, kinds: [...kinds].sort() })).sort((a, b) => a.text.localeCompare(b.text, 'uz'))
const output = JSON.stringify(list, null, 1) + '\n'
const target = resolve(root, 'src/i18n/catalog/keys.json')
if (process.argv.includes('--check')) {
  // Used by the tests: the committed key list must match the code.
  if (readFileSync(target, 'utf8') !== output) {
    console.error('keys.json eskirgan: `node scripts/i18n/extract.mjs` ni ishga tushiring va tarjimalarni qo‘shing.')
    process.exit(1)
  }
  process.exit(0)
}
writeFileSync(target, output)
const count = (kind) => list.filter((item) => item.kinds.includes(kind)).length
console.log(`${list.length} ta matn: interfeys ${count('ui')}, server ${count('server')}, ma’lumotnoma ${count('data')}`)
console.log(relative(root, resolve(root, 'src/i18n/catalog/keys.json')))
