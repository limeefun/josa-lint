# josa-lint

[![npm](https://img.shields.io/npm/v/josa-lint)](https://www.npmjs.com/package/josa-lint)
[![CI](https://github.com/smileowl50-jpg/josa-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/smileowl50-jpg/josa-lint/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/josa-lint)](LICENSE)


한국어 i18n 조사 린터. 변수 뒤에 고정된 조사가 붙어 실제 값에 따라
틀려지는 한국어 UI 문구를 CI에서 잡습니다.

```json
{
  "greeting": "{name}은 환영합니다"
}
```

`{name}`이 "철수"면 "철수는"이 되어야 하고, "영희"면 "영희는"이
맞습니다. 번역 파일만 봐서는 알 수 없는 문제라, 일반적인 i18n
린터(빠진 키, 자리표시자 불일치 검사)는 이걸 잡지 못합니다.

## 사용법

```bash
npx josa-lint locales/ko.json
npx josa-lint locales/ko.yml     # YAML도 지원
npx josa-lint locales/ko.po      # gettext PO 검사
npx josa-lint locales/            # 폴더 재귀 검사
npx josa-lint --fix locales/ko.json  # 허용형 표기로 자동 수정 (JSON/YAML)
npx josa-lint --format json locales/ko.json
```

```
locales/ko.json  greeting
  josa-after-placeholder: "{name}은"의 조사는 실제 값의 받침에 따라 "은" 또는 "는"로 달라져야 합니다.
  제안: {name}은(는)
```

종료 코드: `0` 문제 없음, `1` 문제 발견, `2` 실행 오류.
GitHub Actions, pre-commit 등 CI 게이트로 바로 쓸 수 있습니다.

PO 파일은 UTF-8의 `msgstr` 및 `msgstr[n]` 문자열을 검사합니다.
여러 줄 번역과 `msgctxt`를 지원하며 주석, 원문, 빈 번역 및 헤더는 검사하지 않습니다.
PO 자동 수정은 아직 지원하지 않습니다. PO가 검사 대상에 포함된 상태에서
`--fix`를 지정하면 파일 변경 없이 종료 코드 2를 반환합니다.
일반적인 C 스타일 이스케이프를 지원합니다.

### GitHub Action으로 쓰기

```yaml
- uses: smileowl50-jpg/josa-lint@main
  with:
    paths: locales/
```

## 검사 규칙

| 규칙 | 예 | 설명 |
| --- | --- | --- |
| `josa-after-placeholder` | `{name}은`, `{{item}}를`, `${file}이`, `%s와` | 변수 뒤 고정 조사. 받침에 따라 달라져야 합니다 |
| `josa-after-number` | `3가` → `3이`, `1으로` → `1로` | 숫자 읽기와 맞지 않는 조사 |

이미 안전한 표기는 통과합니다.

- 허용형: `{name}은(는)`, `{destination}(으)로`
- 런타임 선택: `{name|은는}`
- 받침과 무관한 조사: `{name}도`, `{name}님`
- 단위 뒤 조사: `{count}개는` (조사는 "개"에 붙으므로 항상 맞음)

## 고치는 방법

1. **허용형 표기** — `{name}은(는)`. 어떤 i18n 라이브러리에서도 동작합니다. `--fix`가 이 형태로 고칩니다.
2. **런타임 선택** — es-hangul의 `josa()` 같은 헬퍼로 값에 맞는 조사를 고릅니다.
3. **문장 재작성** — 변수 뒤에 조사가 오지 않게 문장을 바꿉니다. 가장 자연스러운 경우가 많습니다.

## 라이브러리 API

```js
import { lintText, lintObject, fixText } from "josa-lint";

lintText("{name}은 환영합니다");
// [{ rule: "josa-after-placeholder", suggestion: "{name}은(는)", ... }]

fixText("{name}은 {item}를 선택했습니다");
// "{name}은(는) {item}을(를) 선택했습니다"
```

## ESLint 플러그인

소스 코드 속 한국어 문자열도 검사할 수 있습니다.

```js
// eslint.config.js
import josaLint from "josa-lint/eslint";

export default [josaLint.configs.recommended];
```

`` `${name}은 환영합니다` `` 같은 템플릿 리터럴과 `"{item}를 삭제"`
같은 문자열을 잡아줍니다.

## 로드맵

- [x] YAML 지원
- [x] PO 검사 지원 (자동 수정 제외)
- [ ] Android `strings.xml`, iOS `.strings`, XLIFF 지원
- [x] ESLint 플러그인 — 소스 코드 속 한국어 문자열 검사 (`` `${name}은` ``)
- [ ] SARIF 출력 (GitHub code scanning 연동)
- [ ] 말투 일관성 검사 (합니다체/해요체 혼용)
- [ ] VS Code 확장

## 라이선스

MIT
