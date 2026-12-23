import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/josa-lint.js", import.meta.url));

function withCatalog(t, contents) {
  const dir = mkdtempSync(join(tmpdir(), "josa-po-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "ko.po");
  writeFileSync(file, contents);
  return { dir, file };
}

function run(...args) {
  return spawnSync(process.execPath, [cli, "--format", "json", ...args], {
    encoding: "utf8",
  });
}

test("PO checks translated strings, including multiline and plural entries", (t) => {
  const { dir, file } = withCatalog(t, String.raw`msgid ""
msgstr ""
"Language: ko\n"
"X-Note: {header}은\n"

# {comment}은
msgid "{source}은"
msgstr "{name}은 환영합니다"

msgctxt "cart"
msgid "item"
msgid_plural "items"
msgstr[0] ""
"{item}"
"를 삭제할까요?"
msgstr[1] "2가 선택되었습니다"

msgctxt "menu"
msgid "item"
msgstr "{item}은(는)"

msgid "escaped"
msgstr "인사: \"{guest}이\""

msgid "untranslated"
msgstr ""

#~ msgid "obsolete"
#~ msgstr "{obsolete}은"
`);
  const result = run(dir);
  assert.equal(result.status, 1, result.stderr);
  const { findings } = JSON.parse(result.stdout);
  assert.equal(findings.length, 3);
  assert.deepEqual(findings.map((f) => f.placeholder), ["{name}", "{item}", "{guest}"]);
  assert.ok(findings.every((f) => f.file === file));
  assert.match(findings[1].key, /cart.*item.*0/);
  assert.equal(findings[1].text, "{item}를 삭제할까요?");
  assert.equal(findings[2].text, '인사: "{guest}이"');
});

test("clean and untranslated PO catalogs pass", (t) => {
  const { file } = withCatalog(t, 'msgid "hello"\r\nmsgstr "{name}은(는) 환영합니다"\r\n');
  assert.equal(run(file).status, 0);
});

test("malformed PO strings report a parse error", (t) => {
  const { file } = withCatalog(t, 'msgid "hello"\nmsgstr "unfinished\n');
  const result = run(file);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes(file));
});

test("--fix rejects PO before touching any catalog", (t) => {
  const raw = 'msgid "hello"\nmsgstr "{name}은"\n';
  const { dir, file } = withCatalog(t, raw);
  const json = join(dir, "messages.json");
  const original = '{"hello":"{name}은"}';
  writeFileSync(json, original);
  const result = run("--fix", json, file);
  assert.equal(result.status, 2);
  assert.equal(readFileSync(file, "utf8"), raw);
  assert.equal(readFileSync(json, "utf8"), original);
});
