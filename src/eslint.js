// ESLint plugin: flags fixed Korean particles after placeholders in
// string literals and template literals, e.g. `${name}은 환영합니다`.
//
// Usage (flat config):
//   import josaLint from "josa-lint/eslint";
//   export default [josaLint.configs.recommended];

import { lintText, fixText } from "./index.js";

const HANGUL = /[가-힣]/;

function checkText(context, node, text) {
  if (!HANGUL.test(text)) return;
  for (const finding of lintText(text)) {
    context.report({
      node,
      message: finding.message,
      suggest: [
        {
          desc: `"${finding.suggestion}"로 바꾸기`,
          fix(fixer) {
            if (node.type === "Literal" && typeof node.value === "string") {
              const quote = node.raw?.[0] ?? '"';
              return fixer.replaceText(node, `${quote}${fixText(text)}${quote}`);
            }
            return null;
          },
        },
      ],
    });
  }
}

// Rebuild a template literal as text with ${...} placeholders so the
// core rules can run on it: `${name}은` -> "${name}은".
function templateText(node) {
  let text = "";
  node.quasis.forEach((quasi, i) => {
    text += quasi.value.cooked ?? quasi.value.raw;
    if (i < node.expressions.length) text += "${value}";
  });
  return text;
}

export const rules = {
  "no-fixed-josa": {
    meta: {
      type: "problem",
      docs: {
        description:
          "변수 뒤 고정 조사({name}은, `${name}은`)를 금지합니다. 받침에 따라 조사가 달라져야 합니다.",
      },
      hasSuggestions: true,
      schema: [],
    },
    create(context) {
      return {
        Literal(node) {
          if (typeof node.value === "string") checkText(context, node, node.value);
        },
        TemplateLiteral(node) {
          checkText(context, node, templateText(node));
        },
      };
    },
  },
};

const plugin = {
  meta: { name: "josa-lint", version: "0.1.0" },
  rules,
  configs: {},
};

plugin.configs.recommended = {
  plugins: { "josa-lint": plugin },
  rules: { "josa-lint/no-fixed-josa": "warn" },
};

export default plugin;
