// Lists each test case that a commit holds and that the working tree changed or removed, so a
// review can see which old cases a change touched (CODING_STANDARDS.md).
// Run it from the repo with: node scripts/changed-cases.mjs <base>
//
// - A JavaScript or TypeScript case is a call of test or it, as in it.skip or it.each(table),
//   whose first argument is its name. Inside a describe, its name is "group > case".
// - A shell test's case is a block of its lines, which starts after a blank line or at a comment
//   that follows code. It goes by the first line of the comment that heads it, or else by its
//   first line. So a helper's block counts too: a change to it changes the cases that use it.
// - Each line says changed or removed, then the file and line, where the case is now for a
//   changed case and where it was for a removed one, then the case's name, apart by tabs.
// - It exits 1 when it can't read a file's cases, after naming the file, and 2 with no base.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const JS_TEST = /\.(test|spec)\.[cm]?[jt]sx?$/
const SHELL_TEST = /\.test\.sh$/

// After one of these words, a slash starts a regular expression and not a division.
const BEFORE_EXPRESSION = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
])

class Unreadable extends Error {}

// The tokens of JavaScript or TypeScript, comments dropped. A string or template keeps its text
// between the quotes. A template's ${…} parts are read through and kept in its text.
function tokenize(text, start = 0, inTemplate = false) {
  const tokens = []
  let i = start
  let braces = 0
  if (start === 0 && text.startsWith("#!")) i = text.indexOf("\n") + 1 || text.length
  while (i < text.length) {
    const c = text[i]
    if (/\s/.test(c)) {
      i += 1
    } else if (text.startsWith("//", i)) {
      const end = text.indexOf("\n", i)
      i = end < 0 ? text.length : end
    } else if (text.startsWith("/*", i)) {
      const end = text.indexOf("*/", i + 2)
      if (end < 0) throw new Unreadable("a comment that never ends")
      i = end + 2
    } else if (c === '"' || c === "'") {
      let j = i + 1
      while (text[j] !== c) {
        if (j >= text.length || text[j] === "\n") throw new Unreadable("a string that never ends")
        j += text[j] === "\\" ? 2 : 1
      }
      tokens.push({ type: "string", value: text.slice(i + 1, j), start: i, end: j + 1 })
      i = j + 1
    } else if (c === "`") {
      let j = i + 1
      while (text[j] !== "`") {
        if (j >= text.length) throw new Unreadable("a template that never ends")
        if (text[j] === "\\") j += 2
        else if (text.startsWith("${", j)) j = tokenize(text, j + 2, true).end + 1
        else j += 1
      }
      tokens.push({ type: "template", value: text.slice(i + 1, j), start: i, end: j + 1 })
      i = j + 1
    } else if (c === "/" && startsExpression(tokens.at(-1))) {
      let j = i + 1
      let inClass = false
      while (inClass || text[j] !== "/") {
        if (j >= text.length || text[j] === "\n") throw new Unreadable("a pattern that never ends")
        if (text[j] === "[") inClass = true
        else if (text[j] === "]") inClass = false
        j += text[j] === "\\" ? 2 : 1
      }
      j += 1
      while (/\w/.test(text[j] ?? "")) j += 1
      tokens.push({ type: "regex", value: text.slice(i, j), start: i, end: j })
      i = j
    } else if (/[\w$\u0080-\uffff]/.test(c)) {
      let j = i + 1
      while (/[\w$\u0080-\uffff]/.test(text[j] ?? "")) j += 1
      const type = /\d/.test(c) ? "number" : "name"
      tokens.push({ type, value: text.slice(i, j), start: i, end: j })
      i = j
    } else {
      if (inTemplate && c === "}" && braces === 0) return { tokens, end: i }
      if (c === "{") braces += 1
      if (c === "}") braces -= 1
      tokens.push({ type: "punct", value: c, start: i, end: i + 1 })
      i += 1
    }
  }
  if (inTemplate) throw new Unreadable("a template that never ends")
  return { tokens, end: i }
}

function startsExpression(token) {
  if (!token) return true
  if (token.type === "name") return BEFORE_EXPRESSION.has(token.value)
  // A slash after "<" closes a JSX tag, as in </p>.
  if (token.type === "punct") return !")]}<".includes(token.value)
  return false
}

// The index of each opening bracket's token, mapped to its closing bracket's.
function partners(tokens) {
  const pairs = new Map()
  const open = []
  for (const [index, token] of tokens.entries()) {
    if (token.type !== "punct") continue
    if ("([{".includes(token.value)) open.push(index)
    else if (")]}".includes(token.value)) {
      const from = open.pop()
      if (from === undefined || "([{".indexOf(tokens[from].value) !== ")]}".indexOf(token.value))
        throw new Unreadable("a bracket out of place")
      pairs.set(from, index)
    }
  }
  if (open.length > 0) throw new Unreadable("a bracket that never closes")
  return pairs
}

const lineAt = (text, offset) => text.slice(0, offset).split("\n").length

// The words that may follow test, it or describe in a case's or a group's call, as in it.skip,
// test.describe.serial or it.each(table).
const MODIFIERS = new Set([
  "skip",
  "only",
  "todo",
  "fixme",
  "fail",
  "concurrent",
  "sequential",
  "serial",
  "parallel",
  "each",
])

// The call of a case or a group that starts at the token: whether it's a group, its name, and
// its closing bracket. A call on a value, such as SLUG.test("x") or test.step("x"), is neither.
function callAt(tokens, pairs, index) {
  const first = tokens[index]
  if (first.type !== "name" || !["test", "it", "describe"].includes(first.value)) return null
  if (tokens[index - 1]?.value === ".") return null
  const words = [first.value]
  let at = index + 1
  while (tokens[at]?.value === "." && tokens[at + 1]?.type === "name") {
    words.push(tokens[at + 1].value)
    at += 2
  }
  if (!words.slice(1).every((word) => MODIFIERS.has(word) || word === "describe")) return null
  if (words.includes("each")) {
    if (tokens[at]?.type === "template") at += 1
    else if (tokens[at]?.value === "(") at = pairs.get(at) + 1
    else return null
  }
  if (tokens[at]?.value !== "(") return null
  const name = tokens[at + 1]
  if (name?.type !== "string" && name?.type !== "template") return null
  return { group: words.includes("describe"), name: name.value, end: pairs.get(at) }
}

// A JavaScript case: a call of test or it whose first argument is its name, a table's rows and
// all. Inside a describe, the group's name goes first: "group > case".
function jsCases(text) {
  const { tokens } = tokenize(text)
  const pairs = partners(tokens)
  const cases = []
  const groups = []
  for (const [index, token] of tokens.entries()) {
    while (groups.length > 0 && index > groups.at(-1).end) groups.pop()
    const call = callAt(tokens, pairs, index)
    if (!call) continue
    const name = groups.length > 0 ? `${groups.at(-1).name} > ${call.name}` : call.name
    if (call.group) groups.push({ name, end: call.end })
    else {
      const body = text.slice(token.start, tokens[call.end].end)
      cases.push({ name, text: body, line: lineAt(text, token.start) })
    }
  }
  return cases
}

// A shell case: a block of lines that starts after a blank line, or at a comment that follows a
// line of code. A heredoc's lines belong to the block that starts it.
function shellCases(text) {
  const blocks = []
  let block = null
  let code = false
  let heredoc = null
  for (const [index, line] of text.split("\n").entries()) {
    if (heredoc) {
      block.lines.push(line)
      if (line.replace(/^\t+/, "") === heredoc) heredoc = null
      continue
    }
    if (line.trim() === "") {
      block = null
      continue
    }
    const comment = line.startsWith("#")
    if (!block || (comment && code)) {
      block = { line: index + 1, lines: [] }
      blocks.push(block)
    }
    block.lines.push(line)
    code = !comment
    if (code) heredoc = line.match(/(?<!<)<<-?\s*(["']?)(\w+)\1/)?.[2] ?? null
  }
  if (heredoc) throw new Unreadable("a heredoc that never ends")
  return blocks.map(({ line, lines }) => ({ name: blockName(lines), text: lines.join("\n"), line }))
}

// The first line of the comment that heads the block, past a #! line, or else its first line.
function blockName(lines) {
  for (const line of lines) {
    if (!line.startsWith("#")) break
    const words = line.replace(/^#+/, "").trim()
    if (!line.startsWith("#!") && words) return words
  }
  return lines[0].trim()
}

export function readCases(file, text) {
  if (JS_TEST.test(file)) return jsCases(text)
  if (SHELL_TEST.test(file)) return shellCases(text)
  return []
}

// The base's cases that the working tree changed or removed, in the base's order. A case keeps
// its name, and among cases of one name, one whose text is unchanged pairs first.
function compare(before, after) {
  const left = [...after]
  const unpaired = before.filter((old) => {
    const same = left.findIndex((now) => now?.name === old.name && now.text === old.text)
    if (same >= 0) left[same] = null
    return same < 0
  })
  return unpaired.map((old) => {
    const named = left.findIndex((now) => now?.name === old.name)
    if (named < 0) return { status: "removed", name: old.name, line: old.line }
    const now = left[named]
    left[named] = null
    return { status: "changed", name: old.name, line: now.line }
  })
}

function main(base) {
  let root = "."
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 })
  root = git("rev-parse", "--show-toplevel").trim()
  let commit
  try {
    commit = base && git("rev-parse", "--verify", "--quiet", `${base}^{commit}`).trim()
  } catch {
    console.error(`changed-cases: ${base} names no commit`)
  }
  if (!commit) {
    console.error("usage: node scripts/changed-cases.mjs <base>")
    process.exitCode = 2
    return
  }
  // Each entry is its status and its path, or for a move, its path at the base and its path now.
  const fields = git("diff", "--name-status", "-z", "-M", commit, "--").split("\0")
  for (let i = 0; i < fields.length - 1;) {
    const status = fields[i]
    const moved = /^[RC]/.test(status)
    const [was, now] = moved ? [fields[i + 1], fields[i + 2]] : [fields[i + 1], fields[i + 1]]
    i += moved ? 3 : 2
    if (/^[AC]/.test(status) || !(JS_TEST.test(was) || SHELL_TEST.test(was))) continue
    let side = "at the base"
    try {
      const before = readCases(was, git("cat-file", "blob", `${commit}:${was}`))
      side = "in the working tree"
      const after = status === "D" ? [] : readCases(now, readFileSync(path.join(root, now), "utf8"))
      // A changed case is named where it is now, and a removed one where it was.
      for (const found of compare(before, after)) {
        const file = found.status === "changed" ? now : was
        console.log(`${found.status}\t${file}:${found.line}\t${found.name}`)
      }
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error
      const file = side === "at the base" ? was : now
      console.error(
        `changed-cases: can't read the cases of ${file} ${side} (${error.message}); compare them with the base by hand`
      )
      process.exitCode = 1
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2])
