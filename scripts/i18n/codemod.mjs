// Wraps Uzbek interface text in tr() so it can be translated.
//
//   node scripts/i18n/codemod.mjs            rewrite files
//   node scripts/i18n/codemod.mjs --check    list text that is still unwrapped (exit 1 if any)
//
// Uses the TypeScript parser and type checker, never text search:
//  * JSX text becomes {tr("…")}; a sentence interleaved with string/number values
//    becomes ONE message with named placeholders, so each language can reorder it;
//  * human-readable attributes (placeholder, title, aria-label, label, …) are wrapped;
//  * string and template literals in code are wrapped only when they read as Uzbek
//    and are not identifiers, paths, comparisons, query keys, CSS or storage keys.
import ts from 'typescript'
import { writeFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const check = process.argv.includes('--check')

const configPath = resolve(root, 'tsconfig.app.json')
const config = ts.readConfigFile(configPath, ts.sys.readFile)
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root)
const extraShared = ['shared/skills.ts', 'shared/conduct-policy.ts', 'shared/profile-fields.ts', 'shared/password-policy.ts', 'shared/admin-policy.ts']
  .map((file) => resolve(root, file)).filter((file) => ts.sys.fileExists(file))
const program = ts.createProgram([...new Set([...parsed.fileNames, ...extraShared])], parsed.options)
const checker = program.getTypeChecker()

const isTarget = (file) => {
  const rel = relative(root, file).split(sep).join('/')
  if (rel.startsWith('src/i18n/') || rel.includes('.test.')) return false
  // Already per-language tables, or product names.
  if (['src/lib/format.ts', 'src/lib/device-name.ts'].includes(rel)) return false
  if (rel.startsWith('src/')) return true
  return extraShared.includes(file)
}

// ---------------------------------------------------------------- heuristics
const UZBEK_MARK = /[‘’ʻʼ]|(?<![\p{L}‘’])(?:va|yoki|uchun|bilan|emas|yo‘q|yoq|bor|kerak|mumkin|qiling|kiriting|tanlang|saqlash|saqlandi|qo‘shish|o‘chirish|tahrirlash|yuklanmadi|yuklanmoqda|topilmadi|bekor|tasdiq\w*|o‘quvchi\w*|ustoz\w*|sinf\w*|fan\w*|sertifikat\w*|jadval\w*|dars\w*|foydalanuvchi\w*|parol\w*|sessiya\w*|ma’muriyat\w*|yangilik\w*|yutuq\w*|ko‘nikma\w*|to‘garak\w*|sana|soat|daqiqa|kun|oy|yil\w*|hafta\w*|xona\w*|ball\w*|barcha|hammasi|qaytadan|xatolik|ruxsat|holat\w*|izoh|sabab\w*|nomi|faol|nofaol|ochish|yopish|chiqish|kirish|profil\w*|portfolio|reyting|daraja\w*|natija\w*|so‘rov\w*|ariza\w*|murojaat\w*|davomat\w*|rasm\w*|nusxa\w*|tizim\w*|maktab\w*|ta’lim\w*|o‘qituvchi\w*|admin\w*|ro‘yxat\w*|qidir\w*|belgilang|yuborish|yuborildi|tugadi|tugaydi|muddati?|qo‘shildi|olib|berish|berildi|ko‘rish|ko‘rsat\w*|hozircha|shu|bu|hali|yangi|eski|umumiy|jami|ta)(?![\p{L}‘’])/iu
const CODE_LIKE = /^(?:[A-Z0-9_-]+|[a-z]{2,3}(?:-[A-Z]{2})?|[a-z]+\/[a-z0-9.+-]+|[a-z0-9_.:-]+:[a-z0-9_.:-]*|[a-z]+(?:[A-Z][a-z0-9]*)+|[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+|[a-z0-9_.-]+|#[0-9a-f]{3,8}|\d[\d.,:%\s-]*)$/
const NEVER = /^(?:\/|https?:|mailto:|tel:|data:|\.\/|\.\.\/|@\/)|:\/\//

// "h-10 w-full rounded-md border …": most words carry a dash, colon or slash.
function cssLike(text) {
  const words = text.trim().split(/\s+/)
  return words.length >= 2 && words.filter((word) => /[-:/[]/.test(word) || /^(?:flex|grid|block|hidden|inline|relative|absolute|sticky|truncate|uppercase|italic|underline|border|rounded|shadow|transition|group|peer|container)$/.test(word)).length / words.length >= 0.6
}

function readable(text) {
  // The brand name alone is not text to translate.
  const trimmed = text.replace(/INTILSCHOOL/g, '').replace(/\{\w+\}/g, '').trim()
  if (/\d+px|repeat\(|minmax\(|\bsolid\b|^var\(--|^use (client|server)$/.test(trimmed)) return false
  // Already multilingual on purpose (the language picker must be readable in every language).
  if (/[\u0400-\u04FF]/.test(trimmed) && /[a-z]/.test(trimmed)) return false
  if (trimmed.length < 2 || !/\p{L}/u.test(trimmed)) return false
  if (NEVER.test(trimmed) || CODE_LIKE.test(trimmed) || cssLike(trimmed)) return false
  return true
}

// JSX text is always on screen, so a lone lowercase word ("{name} sinf") counts when it is Uzbek.
function readableJsx(text) {
  return readable(text) || (/\p{L}{2}/u.test(text) && UZBEK_MARK.test(text.trim()))
}

/** Statements marked `// i18n-data` hold stored values (a default country, staff positions): never translate them. */
function markedAsData(node, sourceFile) {
  for (let current = node; current && !ts.isSourceFile(current); current = current.parent) {
    const ranges = ts.getLeadingCommentRanges(sourceFile.getFullText(), current.getFullStart()) ?? []
    if (ranges.some((range) => /i18n-(data|ignore)/.test(sourceFile.getFullText().slice(range.pos, range.end)))) return true
  }
  return false
}
const uzbek = (text) => readable(text) && (UZBEK_MARK.test(text) || /\s/.test(text.trim()) && /^[A-ZO‘G‘Ʌ]/.test(text.trim()) && /[a-z]{3}/.test(text))

const TEXT_ATTRIBUTES = new Set(['placeholder', 'title', 'aria-label', 'aria-description', 'alt', 'label', 'description', 'eyebrow',
  'emptyText', 'heading', 'subtitle', 'text', 'message', 'caption', 'summary', 'tooltip', 'hint', 'loadingText', 'confirmText', 'cancelText'])
const NON_TEXT_ATTRIBUTES = new Set(['className', 'id', 'htmlFor', 'type', 'name', 'href', 'to', 'key', 'variant', 'size', 'role', 'value',
  'defaultValue', 'autoComplete', 'inputMode', 'pattern', 'accept', 'method', 'rel', 'target', 'lang', 'dir', 'src', 'd', 'fill', 'stroke',
  'viewBox', 'align', 'side', 'form', 'queryKey', 'tabIndex', 'icon', 'tone', 'as'])
const NON_TEXT_KEYS = new Set(['key', 'id', 'code', 'value', 'path', 'to', 'href', 'icon', 'tone', 'className', 'variant', 'color', 'queryKey',
  'type', 'method', 'status', 'role', 'category', 'source', 'mode', 'field', 'kind', 'badgeBg', 'bg', 'border', 'labelKey', 'titleKey', 'country', 'region', 'district', 'position', 'timeZone', 'locale', 'hour', 'minute', 'year', 'month', 'day', 'weekday', 'fontFamily', 'format', 'accept', 'rel', 'target', 'name', 'displayName', 'username', 'email'])
const NON_TEXT_CALLS = new Set(['api', 'backgroundApi', 'fetch', 'navigate', 'require', 'import', 'setItem', 'getItem', 'removeItem', 'querySelector',
  'querySelectorAll', 'getElementById', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'startsWith', 'endsWith', 'includes', 'test',
  'match', 'replace', 'replaceAll', 'split', 'indexOf', 'toLocaleLowerCase', 'toLocaleUpperCase', 'localeCompare', 'get', 'set', 'has', 'delete',
  'append', 'matchMedia', 'createElement', 'setAttribute', 'getAttribute', 'toggle', 'add', 'remove', 'contains', 'invalidateQueries', 'Intl',
  'RegExp', 'URLSearchParams', 'URL', 'Event', 'CustomEvent', 'useSearchParams', 'cn', 'cva', 'clsx', 'tr', 'log', 'warn', 'error', 'info', 'debug'])

function isInsideTr(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isCallExpression(current) && current.expression.getText() === 'tr') return true
    if (ts.isSourceFile(current)) return false
  }
  return false
}

function calleeName(call) {
  const expression = call.expression
  if (ts.isIdentifier(expression)) return expression.text
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text
  return ''
}

/** Is this literal used as data (a key, path, comparison, CSS…) rather than shown to a person? */
function isDataPosition(node) {
  const parent = node.parent
  if (!parent) return true
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isImportTypeNode?.(parent) || ts.isExternalModuleReference(parent)) return true
  if (ts.isLiteralTypeNode(parent)) return true
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true
  if (ts.isPropertyAssignment(parent)) {
    const key = parent.name.getText().replace(/['"]/g, '')
    if (NON_TEXT_KEYS.has(key)) return true
  }
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === node) return true
  if (ts.isBinaryExpression(parent) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(parent.operatorToken.kind)) return true
  if (ts.isCaseClause(parent)) return true
  if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments?.includes(node)) {
    const name = ts.isNewExpression(parent) ? parent.expression.getText() : calleeName(parent)
    if (NON_TEXT_CALLS.has(name)) return true
  }
  if (ts.isJsxAttribute(parent)) return true // handled by the attribute rule
  // Inside className={`…`} or cn(…) arguments.
  for (let current = parent; current && !ts.isSourceFile(current); current = current.parent) {
    if (ts.isJsxAttribute(current) && NON_TEXT_ATTRIBUTES.has(current.name.getText())) return true
    if (ts.isCallExpression(current) && ['cn', 'clsx', 'cva', 'api', 'backgroundApi', 'fetch', 'navigate'].includes(calleeName(current))) return true
    if (ts.isArrayLiteralExpression(current) && ts.isPropertyAssignment(current.parent) && current.parent.name.getText() === 'queryKey') return true
    if (ts.isFunctionLike(current)) break
  }
  return false
}

// --------------------------------------------------------------- transforms
const q = (text) => JSON.stringify(text)

function jsxVisibleText(raw) {
  if (!raw.includes('\n')) return raw
  const lines = raw.split('\n')
  return lines.map((line, index) => {
    let value = line
    if (index > 0) value = value.trimStart()
    if (index < lines.length - 1) value = value.trimEnd()
    return value
  }).filter((line) => line.length > 0).join(' ')
}

function isTextual(expression) {
  const type = checker.getTypeAtLocation(expression)
  const parts = type.isUnion() ? type.types : [type]
  let any = false
  for (const part of parts) {
    const flags = part.getFlags()
    if (flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike)) { any = true; continue }
    if (flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) continue
    return false
  }
  return any
}

function placeholderName(expression, used) {
  let base = 'value'
  if (ts.isIdentifier(expression)) base = expression.text
  else if (ts.isPropertyAccessExpression(expression)) base = expression.name.text
  else if (ts.isCallExpression(expression)) {
    const name = calleeName(expression)
    base = /date/i.test(name) ? 'date' : /time/i.test(name) ? 'time' : /count|length/i.test(name) ? 'count' : 'value'
  } else if (ts.isPropertyAccessExpression(expression.expression ?? {}) && expression.expression?.name?.text === 'length') base = 'count'
  base = base.replace(/[^A-Za-z0-9_]/g, '') || 'value'
  let name = base
  let index = 2
  while (used.has(name)) name = `${base}${index++}`
  used.add(name)
  return name
}

function transformFile(sourceFile) {
  const edits = []
  const unwrapped = []

  const jsxChildrenHandled = new Set()

  function visit(node) {
    // JSX element children: merge text + simple values into one message.
    if (markedAsData(node, sourceFile)) return
    if ((ts.isJsxElement(node) || ts.isJsxFragment(node)) && !isInsideTr(node)) {
      const children = node.children.filter((child) => !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces))
      const texts = children.filter(ts.isJsxText)
      const hasText = texts.some((text) => readableJsx(jsxVisibleText(text.text)))
      const mergeable = hasText && children.length > 1 && children.every((child) =>
        ts.isJsxText(child) || (ts.isJsxExpression(child) && child.expression && isTextual(child.expression)))
      if (mergeable) {
        const used = new Set()
        const vars = []
        let message = ''
        for (const child of node.children) {
          if (ts.isJsxText(child)) message += child.containsOnlyTriviaWhiteSpaces ? (child.text.includes('\n') ? '' : child.text) : jsxVisibleText(child.text)
          else if (ts.isJsxExpression(child) && child.expression) {
            const name = placeholderName(child.expression, used)
            vars.push(`${name}: ${child.expression.getText(sourceFile)}`)
            message += `{${name}}`
          }
        }
        const first = node.children[0]
        const last = node.children[node.children.length - 1]
        const leading = message.match(/^\s*/)[0]
        const trailing = message.match(/\s*$/)[0]
        const core = message.trim()
        edits.push({ start: first.getStart(sourceFile, false) === first.pos ? first.pos : first.pos, end: last.end,
          text: `${leading ? '{" "}' : ''}{tr(${q(core)}, { ${vars.join(', ')} })}${trailing ? '{" "}' : ''}` })
        for (const child of node.children) jsxChildrenHandled.add(child)
        unwrapped.push(core)
      }
    }

    if (ts.isJsxText(node) && !jsxChildrenHandled.has(node) && !isInsideTr(node)) {
      const visible = jsxVisibleText(node.text)
      if (readableJsx(visible) && !node.containsOnlyTriviaWhiteSpaces) {
        const leading = /^\s/.test(visible) ? '{" "}' : ''
        const trailing = /\s$/.test(visible) ? '{" "}' : ''
        edits.push({ start: node.pos, end: node.end, text: `${leading}{tr(${q(visible.trim())})}${trailing}` })
        unwrapped.push(visible.trim())
      }
    }

    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && !isInsideTr(node)) {
      const name = node.name.getText(sourceFile)
      const value = node.initializer.text
      const wanted = TEXT_ATTRIBUTES.has(name) ? readable(value) : (!NON_TEXT_ATTRIBUTES.has(name) && !name.startsWith('data-') && uzbek(value))
      if (wanted) {
        edits.push({ start: node.initializer.getStart(sourceFile), end: node.initializer.end, text: `{tr(${q(value)})}` })
        unwrapped.push(value)
      }
    }

    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !isInsideTr(node) && !ts.isJsxAttribute(node.parent) && !ts.isExpressionStatement(node.parent)) {
      if (readable(node.text) && !isDataPosition(node)) {
        edits.push({ start: node.getStart(sourceFile), end: node.end, text: `tr(${q(node.text)})` })
        unwrapped.push(node.text)
      }
    }

    if (ts.isTemplateExpression(node) && !isInsideTr(node) && !isDataPosition(node)) {
      const literalText = node.head.text + node.templateSpans.map((span) => span.literal.text).join(' ')
      if ((readable(literalText) || (!cssLike(literalText) && UZBEK_MARK.test(literalText.replace(/\S*[/=?#_-]\S*/g, ' ')))) && /\p{L}{2}/u.test(literalText)) {
        const used = new Set()
        const vars = []
        let message = node.head.text
        for (const span of node.templateSpans) {
          const name = placeholderName(span.expression, used)
          vars.push(`${name}: ${span.expression.getText(sourceFile)}`)
          message += `{${name}}${span.literal.text}`
        }
        edits.push({ start: node.getStart(sourceFile), end: node.end, text: `tr(${q(message)}, { ${vars.join(', ')} })` })
        unwrapped.push(message)
        return // the inner expressions are copied verbatim
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return { edits, unwrapped }
}

function importPath(file) {
  let path = relative(dirname(file), resolve(root, 'shared/text')).split(sep).join('/')
  if (!path.startsWith('.')) path = `./${path}`
  return path
}

let changedFiles = 0
let totalEdits = 0
const report = []
for (const sourceFile of program.getSourceFiles()) {
  const file = sourceFile.fileName
  if (sourceFile.isDeclarationFile || !isTarget(file)) continue
  if (resolve(file) === resolve(root, 'shared/text.ts')) continue
  const { edits, unwrapped } = transformFile(sourceFile)
  if (edits.length === 0) continue
  if (check) {
    report.push(`${relative(root, file)}: ${unwrapped.slice(0, 3).map((text) => JSON.stringify(text)).join(', ')}${unwrapped.length > 3 ? ` … (+${unwrapped.length - 3})` : ''}`)
    totalEdits += edits.length
    continue
  }
  // Apply from the end so earlier positions stay valid; drop edits nested in an earlier one.
  edits.sort((a, b) => b.start - a.start || a.end - b.end)
  let text = sourceFile.getFullText()
  let lastStart = Infinity
  for (const edit of edits) {
    if (edit.end > lastStart) continue
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
    lastStart = edit.start
  }
  if (!/import\s*\{[^}]*\btr\b[^}]*\}\s*from\s*["'][^"']*\/text["']/.test(text)) {
    const imports = [...text.matchAll(/^import[\s\S]*?from\s+["'][^"']+["']\s*$/gm)]
    const statement = `import { tr } from "${importPath(file)}"\n`
    if (imports.length) {
      const lastImport = imports[imports.length - 1]
      const at = lastImport.index + lastImport[0].length + 1
      text = text.slice(0, at) + statement + text.slice(at)
    } else {
      text = statement + text
    }
  }
  writeFileSync(file, text)
  changedFiles += 1
  totalEdits += edits.length
}

if (check) {
  if (report.length) {
    console.log(`Tarjima qilinmagan matn: ${totalEdits} ta, ${report.length} faylda`)
    for (const line of report) console.log('  ' + line)
    process.exit(1)
  }
  console.log('Barcha interfeys matnlari tr() ichida.')
} else {
  console.log(`${changedFiles} fayl, ${totalEdits} ta matn tr() ga o‘ralgan.`)
}
