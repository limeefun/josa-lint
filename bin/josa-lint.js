#!/usr/bin/env node
import { readFileSync, writeFileSync, statSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
import { lintObject, fixObject, fixText, parseYaml } from "../src/index.js";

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
  npx josa-lint --fix locales/
  npx josa-lint --format json locales/ko.json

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
  } else if ([".json", ".yml", ".yaml"].includes(extname(path))) {
    out.push(path);
  }
  return out;
}

let files;
try {
  files = paths.flatMap((path) => collectLocaleFiles(path));
} catch (error) {
  console.error(`오류: ${error.message}`);
  process.exit(2);
}

const report = [];
let fixedCount = 0;

for (const file of files) {
  const raw = readFileSync(file, "utf8");
  const isYaml = extname(file) !== ".json";
  let parsed;
  try {
    parsed = isYaml ? parseYaml(raw) : JSON.parse(raw);
  } catch (error) {
    console.error(`오류: ${file} 파싱 실패 — ${error.message}`);
    process.exit(2);
  }
  const findings = lintObject(parsed);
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
