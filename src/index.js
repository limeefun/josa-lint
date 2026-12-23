export { parseYaml } from "./yaml.js";

// josa-lint core rules.
//
// The problem: in Korean UI strings, a particle (조사) right after a
// placeholder depends on the runtime value, so a fixed form is wrong
// for half of the possible values.
//   "{name}은"  ->  "철수는" (wrong) / "영희는" (right)
//   "{count}가" ->  "3가" (wrong, reads 삼이) / "2가" (right)
//
// This module flags those patterns and suggests a safe rewrite.

export const PARTICLE_PAIRS = [
  // [withBatchim, withoutBatchim, toleranceForm]
  ["이에요", "예요", "(이)예요"],
  ["이었다", "였다", "(이)었다"],
  ["입니다", null, null], // invariant after a noun placeholder; never flag
  ["으로", "로", "(으)로"],
  ["이나", "나", "(이)나"],
  ["이랑", "랑", "(이)랑"],
  ["이다", "다", "(이)다"],
  ["은", "는", "은(는)"],
  ["이", "가", "이(가)"],
  ["을", "를", "을(를)"],
  ["과", "와", "과(와)"],
  ["아", "야", "아(야)"],
];

const FLAGGABLE = PARTICLE_PAIRS.filter(([, , tolerance]) => tolerance);

// Longest first so "이에요" wins over "이", "으로" over "로", etc.
const PARTICLE_FORMS = FLAGGABLE.flatMap(([withB, withoutB, tolerance]) => [
  { form: withB, pair: [withB, withoutB], tolerance, needsBatchim: true },
  { form: withoutB, pair: [withB, withoutB], tolerance, needsBatchim: false },
]).sort((a, b) => b.form.length - a.form.length);

// {name}, {{name}}, ${name}, {user.name}, %s, %1$d
// ICU plural/select ({count, plural, ...}) is intentionally skipped:
// the particle after it follows the rendered branch, not the variable.
const PLACEHOLDER =
  /\{\{\s*[A-Za-z_$][\w$.-]*\s*\}\}|\{\s*[A-Za-z_$][\w$.-]*\s*(?:\|[^{}]*)?\}|\$\{[^{}]+\}|%\d+\$[sdif]|%[sdif]/g;

// A particle is only a particle if what follows it can end an eojeol:
// whitespace, punctuation, end of string, or a small set of endings
// that attach after a particle (요, 의, 만, 도).
const BOUNDARY = /^(?:$|[\s.,!?;:'")\]}>…·]|요(?:$|[\s.,!?])|의(?:$|[\s.,!?])|만(?:$|[\s.,!?])|도(?:$|[\s.,!?]))/;

function matchParticleAt(text, index) {
  const rest = text.slice(index);
  // Already a tolerance form: {name}은(는), {name}(으)로, {name}(이)예요
  if (/^(?:은\(는\)|이\(가\)|을\(를\)|과\(와\)|\(으\)로|\(이\)나|\(이\)랑|\(이\)예요|\(이\)다|아\(야\))/.test(rest)) {
    return null;
  }
  for (const candidate of PARTICLE_FORMS) {
    if (rest.startsWith(candidate.form)) {
      const after = rest.slice(candidate.form.length);
      if (BOUNDARY.test(after)) return candidate;
    }
  }
  return null;
}

export function lintText(text) {
  const findings = [];
  if (typeof text !== "string") return findings;

  // Rule 1: fixed particle directly after a placeholder.
  for (const match of text.matchAll(PLACEHOLDER)) {
    const placeholder = match[0];
    // {name|은는} already selects the particle at runtime.
    if (placeholder.includes("|")) continue;
    const particleIndex = match.index + placeholder.length;
    const particle = matchParticleAt(text, particleIndex);
    if (!particle) continue;
    findings.push({
      rule: "josa-after-placeholder",
      index: particleIndex,
      placeholder,
      particle: particle.form,
      pair: particle.pair,
      suggestion: `${placeholder}${particle.tolerance}`,
      message:
        `"${placeholder}${particle.form}"의 조사는 실제 값의 받침에 따라 ` +
        `"${particle.pair[0]}" 또는 "${particle.pair[1]}"로 달라져야 합니다.`,
    });
  }

  // Rule 2: fixed particle after a number whose reading disagrees.
  for (const match of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const number = match[0];
    const particleIndex = match.index + number.length;
    const particle = matchParticleAt(text, particleIndex);
    if (!particle) continue;
    const correct = correctParticleForNumber(number, particle.pair);
    if (correct === particle.form) continue;
    findings.push({
      rule: "josa-after-number",
      index: particleIndex,
      placeholder: number,
      particle: particle.form,
      pair: particle.pair,
      suggestion: `${number}${correct}`,
      message:
        `"${number}${particle.form}"는 숫자 읽기와 조사가 맞지 않습니다. ` +
        `"${number}${correct}"로 써야 합니다.`,
    });
  }

  return findings.sort((a, b) => a.index - b.index);
}

// Batchim (final consonant) of the Korean reading of a number.
// Returns "none", "rieul" (ㄹ, special for 으로/로), or "other".
export function numberBatchim(numberText) {
  const cleaned = numberText.replace(/,/g, "");
  const [integerPart, fractionPart] = cleaned.split(".");
  if (fractionPart) {
    // 1.5 -> 일점오: the last fractional digit decides.
    return digitBatchim(fractionPart[fractionPart.length - 1]);
  }
  const digits = integerPart.replace(/^0+(?=\d)/, "");
  const lastNonZero = digits.search(/[1-9][0]*$/);
  if (lastNonZero === -1) return "other"; // 0 -> 영
  const trailingZeros = digits.length - lastNonZero - 1;
  if (trailingZeros === 0) return digitBatchim(digits[digits.length - 1]);
  // 십/백/천/만/억 all end in a batchim; 조 (10^12) does not.
  if (trailingZeros === 12) return "none";
  return "other";
}

function digitBatchim(digit) {
  // 영(0) 일(1) 이(2) 삼(3) 사(4) 오(5) 육(6) 칠(7) 팔(8) 구(9)
  if ("2459".includes(digit)) return "none";
  if ("178".includes(digit)) return "rieul";
  return "other";
}

function correctParticleForNumber(numberText, [withBatchim, withoutBatchim]) {
  const batchim = numberBatchim(numberText);
  if (withBatchim === "으로") {
    // 서울로, 1로: a ㄹ batchim takes 로, not 으로.
    return batchim === "other" ? "으로" : "로";
  }
  return batchim === "none" ? withoutBatchim : withBatchim;
}

// Flatten a parsed JSON locale file into [keyPath, string] pairs.
export function flattenStrings(value, prefix = "", out = []) {
  if (typeof value === "string") {
    out.push([prefix, value]);
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => flattenStrings(item, `${prefix}[${i}]`, out));
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      flattenStrings(item, prefix ? `${prefix}.${key}` : key, out);
    }
  }
  return out;
}

export function lintObject(value) {
  const findings = [];
  for (const [key, text] of flattenStrings(value)) {
    for (const finding of lintText(text)) {
      findings.push({ key, text, ...finding });
    }
  }
  return findings;
}

// Rewrite flagged placeholder particles to their tolerance form,
// e.g. "{name}은" -> "{name}은(는)". Number findings are rewritten
// to the correct particle. Returns the new string.
export function fixText(text) {
  const findings = lintText(text);
  let result = text;
  // Apply from the end so earlier indexes stay valid.
  for (const finding of [...findings].reverse()) {
    const replacement =
      finding.rule === "josa-after-placeholder"
        ? finding.suggestion.slice(finding.placeholder.length)
        : finding.suggestion.slice(finding.placeholder.length);
    result =
      result.slice(0, finding.index) +
      replacement +
      result.slice(finding.index + finding.particle.length);
  }
  return result;
}

export function fixObject(value) {
  if (typeof value === "string") return fixText(value);
  if (Array.isArray(value)) return value.map(fixObject);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fixObject(item)]),
    );
  }
  return value;
}
