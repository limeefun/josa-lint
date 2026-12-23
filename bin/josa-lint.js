#!/usr/bin/env node
import { readFileSync, writeFileSync, statSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
import { lintObject, lintText, fixObject, fixText, parseYaml } from "../src/index.js";

const args = process.argv.slice(2);
const options = { format: "text", fix: false };
const paths = [];

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--fix") options.fix = true;
  else if (arg === "--format") options.format = args[++i];
  else if (arg.startsWith("--format=")) options.format = arg.slice(9);
  else if (arg === "-h" || arg === "--help") {
    console.log(`josa-lint — 한국어 i18n 조사 린터

사용법:
  josa-lint [--fix] [--format text|json] <파일 또는 폴더...>

예:
  npx josa-lint locales/ko.json\n  npx josa-lint locales/ko.yml
  npx josa-lint locales/ko.po
  npx josa-lint --fix locales/ko.json
  npx josa-lint --format json locales/ko.json

PO 파일은 검사만 지원합니다 (자동 수정 제외).

종료 코드: 0 = 문제 없음, 1 = 문제 발견, 2 = 실행 오류`);
    process.exit(0);
  } else paths.push(arg);
}

if (paths.length === 0) {
  console.error("검사할 파일이나 폴더를 지정하세요. --help 참고");
  process.exit(2);
}

function collectLocaleFiles(path, out = []) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    for (const entry of readdirSync(path)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      collectLocaleFiles(join(path, entry), out);
    }
  } else if ([".json", ".yml", ".yaml", ".po"].includes(extname(path))) {
    out.push(path);
  }
  return out;
}

// PO catalogs are read-only: lint the translated strings, not comments,
// source strings, or metadata. Keep contexts and plural forms distinct.
function parsePo(raw) {
  const entries = [];
  let entry = { translations: new Map() };
  let active;
  let lineNumber = 0;

  function fail(message) {
    throw new Error(`line ${lineNumber}: ${message}`);
  }

  // gettext quoted strings use C-style escapes, not JSON's Unicode escapes.
  function quoted(value) {
    if (!/^"(?:[^"\\]|\\.)*"$/.test(value)) fail("invalid quoted PO string");
    const escapes = { a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", '"': '"', "\\": "\\" };
    return value.slice(1, -1).replace(/\\(.)/g, (_, char) => {
      if (!Object.hasOwn(escapes, char)) fail(`unsupported PO escape: \\${char}`);
      return escapes[char];
    });
  }

  function flush() {
    if (entry.id === undefined && entry.context === undefined) return;
    if (entry.id === undefined || entry.translations.size === 0) fail("incomplete PO entry");
    if (entry.id !== "") {
      for (const [form, text] of entry.translations) {
        if (!text) continue;
        const key = (entry.context === undefined ? "" : `${entry.context}: `) +
          entry.id + (form === "" ? "" : `[${form}]`);
        entries.push({ key, text });
      }
    }
    entry = { translations: new Map() };
    active = undefined;
  }

  for (const rawLine of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    lineNumber++;
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith("#")) continue;
    if (line.startsWith('"')) {
      if (!active) fail("unexpected PO continuation");
      const value = quoted(line);
      if (active.kind === "translation") {
        entry.translations.set(active.form, entry.translations.get(active.form) + value);
      } else {
        entry[active.kind] += value;
      }
      continue;
    }
    const match = /^(msgctxt|msgid_plural|msgid|msgstr)(?:\[(\d+)\])?\s+(.+)$/.exec(line);
    if (!match) fail("unsupported PO directive");
    const [, directive, form, literal] = match;
    const value = quoted(literal);
    if (directive === "msgctxt" || directive === "msgid") {
      if (entry.id !== undefined) flush();
      if (form !== undefined) fail("unexpected PO index");
      const kind = directive === "msgctxt" ? "context" : "id";
      if (entry[kind] !== undefined) fail("duplicate PO field");
      entry[kind] = value;
      active = { kind };
    } else if (directive === "msgid_plural") {
      if (form !== undefined || entry.id === undefined || entry.plural !== undefined || entry.translations.size) {
        fail("unexpected msgid_plural");
      }
      entry.plural = value;
      active = { kind: "plural" };
    } else {
      if (entry.id === undefined || (entry.plural !== undefined) !== (form !== undefined)) {
        fail("unexpected msgstr");
      }
      const index = form ?? "";
      if (entry.translations.has(index)) fail("duplicate msgstr");
      entry.translations.set(index, value);
      active = { kind: "translation", form: index };
    }
  }
  flush();
  return entries;
}

let files;
try {
  files = paths.flatMap((path) => collectLocaleFiles(path));
} catch (error) {
  console.error(`오류: ${error.message}`);
  process.exit(2);
}

if (options.fix && files.some((file) => extname(file) === ".po")) {
  console.error("오류: PO 파일은 검사만 지원합니다. --fix 를 제외하고 실행하세요.");
  process.exit(2);
}

const report = [];
let fixedCount = 0;

for (const file of files) {
  const raw = readFileSync(file, "utf8");
  const isPo = extname(file) === ".po";
  const isYaml = [".yml", ".yaml"].includes(extname(file));
  let parsed;
  try {
    parsed = isPo ? parsePo(raw) : isYaml ? parseYaml(raw) : JSON.parse(raw);
  } catch (error) {
    console.error(`오류: ${file} 파싱 실패 — ${error.message}`);
    process.exit(2);
  }
  const findings = isPo
    ? parsed.flatMap(({ key, text }) => lintText(text).map((finding) => ({ key, text, ...finding })))
    : lintObject(parsed);
  for (const finding of findings) report.push({ file, ...finding });
  if (options.fix && findings.length > 0) {
    if (isYaml) {
      // Fix in place line by line to preserve YAML formatting/comments.
      writeFileSync(file, raw.split("\n").map((line) => fixText(line)).join("\n"));
    } else {
      writeFileSync(file, JSON.stringify(fixObject(parsed), null, 2) + "\n");
    }
    fixedCount += findings.length;
  }
}

if (options.format === "json") {
  console.log(JSON.stringify({ findings: report, fixed: fixedCount }, null, 2));
} else {
  for (const finding of report) {
    console.log(`${finding.file}  ${finding.key}`);
    console.log(`  ${finding.rule}: ${finding.message}`);
    console.log(`  제안: ${finding.suggestion}`);
  }
  if (report.length === 0) {
    console.log(`문제 없음 (${files.length}개 파일 검사)`);
  } else if (options.fix) {
    console.log(`\n${fixedCount}건을 허용형 표기로 고쳤습니다.`);
  } else {
    console.log(`\n${report.length}건 발견. --fix 로 허용형 표기(은(는) 등)로 고칠 수 있습니다.`);
  }
}

process.exit(options.fix || report.length === 0 ? 0 : 1);
