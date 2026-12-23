import { test } from "node:test";
import assert from "node:assert/strict";
import { lintText, lintObject, fixText, numberBatchim, parseYaml } from "../src/index.js";

test("flags a fixed particle after a placeholder", () => {
  const findings = lintText("{name}은 회의에 참석했습니다");
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "josa-after-placeholder");
  assert.equal(findings[0].suggestion, "{name}은(는)");
});

test("flags i18next, template literal and printf placeholders", () => {
  assert.equal(lintText("{{item}}를 삭제할까요?").length, 1);
  assert.equal(lintText("${fileName}이 업로드되었습니다").length, 1);
  assert.equal(lintText("%s와 함께 시작하세요").length, 1);
  assert.equal(lintText("%1$d으로 이동").length, 1);
});

test("does not flag tolerance or runtime-selected forms", () => {
  assert.equal(lintText("{name}은(는) 회의에 참석했습니다").length, 0);
  assert.equal(lintText("{name}(으)로 이동").length, 0);
  assert.equal(lintText("{name|은는} 회의에 참석했습니다").length, 0);
});

test("does not flag invariant particles or counters", () => {
  assert.equal(lintText("{name}도 참석했습니다").length, 0);
  assert.equal(lintText("{name}님, 환영합니다").length, 0);
  assert.equal(lintText("{count}개는 무료입니다").length, 0);
  assert.equal(lintText("{name}입니다").length, 0);
});

test("flags a particle that disagrees with a number reading", () => {
  const findings = lintText("3가 선택되었습니다");
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "josa-after-number");
  assert.equal(findings[0].suggestion, "3이");
  assert.equal(lintText("2가 선택되었습니다").length, 0);
  assert.equal(lintText("10는 열 개입니다").length, 1);
  assert.equal(lintText("10은 열 개입니다").length, 0);
});

test("으로/로 follows the ㄹ rule for numbers", () => {
  assert.equal(lintText("1으로 이동").length, 1); // 일로
  assert.equal(lintText("1로 이동").length, 0);
  assert.equal(lintText("3으로 이동").length, 0); // 삼으로
  assert.equal(lintText("3로 이동").length, 1);
});

test("numberBatchim reads Korean number endings", () => {
  assert.equal(numberBatchim("0"), "other"); // 영
  assert.equal(numberBatchim("1"), "rieul"); // 일
  assert.equal(numberBatchim("2"), "none"); // 이
  assert.equal(numberBatchim("10"), "other"); // 십
  assert.equal(numberBatchim("100"), "other"); // 백
  assert.equal(numberBatchim("1,000"), "other"); // 천
  assert.equal(numberBatchim("21"), "rieul"); // 이십일
  assert.equal(numberBatchim("1.5"), "none"); // 일점오
});

test("lintObject walks nested locale files", () => {
  const findings = lintObject({
    greeting: "{name}은 환영합니다",
    cart: { items: "{count}개가 담겼습니다", total: "합계 {total}원" },
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].key, "greeting");
});

test("fixText rewrites to the tolerance form", () => {
  assert.equal(
    fixText("{name}은 {item}를 선택했습니다"),
    "{name}은(는) {item}을(를) 선택했습니다",
  );
  assert.equal(fixText("3가 선택되었습니다"), "3이 선택되었습니다");
  assert.equal(fixText("문제 없는 문장입니다"), "문제 없는 문장입니다");
});

test("parseYaml reads nested locale YAML", () => {
  const parsed = parseYaml(`
greeting:
  welcome: "{name}은 환영합니다"
  count: 3
messages:
  - "{item}를 삭제할까요?"
  - plain text
notice: |
  {file}이 업로드되었습니다
`);
  assert.equal(parsed.greeting.welcome, "{name}은 환영합니다");
  assert.equal(parsed.greeting.count, 3);
  assert.equal(parsed.messages[0], "{item}를 삭제할까요?");
  assert.equal(parsed.notice, "{file}이 업로드되었습니다");
  const findings = lintObject(parsed);
  assert.equal(findings.length, 3);
});

import plugin from "../src/eslint.js";

test("eslint rule flags template literals and strings", () => {
  const reports = [];
  const context = { report: (r) => reports.push(r) };
  const visitors = plugin.rules["no-fixed-josa"].create(context);
  visitors.TemplateLiteral({
    type: "TemplateLiteral",
    quasis: [
      { value: { cooked: "", raw: "" } },
      { value: { cooked: "은 환영합니다", raw: "은 환영합니다" } },
    ],
    expressions: [{ type: "Identifier", name: "name" }],
  });
  visitors.Literal({ type: "Literal", value: "{item}를 삭제", raw: '"{item}를 삭제"' });
  visitors.Literal({ type: "Literal", value: "문제 없는 문장", raw: '"문제 없는 문장"' });
  visitors.Literal({ type: "Literal", value: "hello world", raw: '"hello world"' });
  assert.equal(reports.length, 2);
  assert.match(reports[0].message, /받침/);
  assert.equal(plugin.configs.recommended.rules["josa-lint/no-fixed-josa"], "warn");
});
