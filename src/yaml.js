// Minimal YAML reader for locale files: nested mappings, sequences of
// scalars, quoted/plain scalars and block scalars (| and >).
// It intentionally covers the subset translation files actually use,
// keeping josa-lint dependency-free.

function parseScalar(raw) {
  const value = raw.trim();
  if (value === "" || value === "~" || value === "null") return null;
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    const inner = value.slice(1, -1);
    return value[0] === '"'
      ? inner.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\")
      : inner.replace(/''/g, "'");
  }
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (value === "true") return true;
  if (value === "false") return false;
  // Strip a trailing comment from plain scalars.
  const comment = value.indexOf(" #");
  return comment === -1 ? value : value.slice(0, comment).trim();
}

export function parseYaml(text) {
  const lines = text.split(/\r?\n/);
  let index = 0;

  function indentOf(line) {
    return line.length - line.trimStart().length;
  }

  function skipBlank() {
    while (
      index < lines.length &&
      (lines[index].trim() === "" || lines[index].trimStart().startsWith("#"))
    ) {
      index++;
    }
  }

  function parseBlock(minIndent) {
    skipBlank();
    if (index >= lines.length) return null;
    const indent = indentOf(lines[index]);
    if (indent < minIndent) return null;
    const isSequence = lines[index].trimStart().startsWith("- ");
    return isSequence ? parseSequence(indent) : parseMapping(indent);
  }

  function parseMapping(indent) {
    const out = {};
    while (index < lines.length) {
      skipBlank();
      if (index >= lines.length) break;
      const line = lines[index];
      if (indentOf(line) !== indent) break;
      const trimmed = line.trimStart();
      if (trimmed.startsWith("- ")) break;
      const colon = trimmed.indexOf(":");
      if (colon === -1) break;
      const key = trimmed.slice(0, colon).trim().replace(/^["']|["']$/g, "");
      const rest = trimmed.slice(colon + 1).trim();
      index++;
      if (rest === "|" || rest === ">" || rest === "|-" || rest === ">-") {
        out[key] = parseBlockScalar(indent, rest.startsWith(">"));
      } else if (rest === "") {
        out[key] = parseBlock(indent + 1);
      } else {
        out[key] = parseScalar(rest);
      }
    }
    return out;
  }

  function parseSequence(indent) {
    const out = [];
    while (index < lines.length) {
      skipBlank();
      if (index >= lines.length) break;
      const line = lines[index];
      if (indentOf(line) !== indent) break;
      const trimmed = line.trimStart();
      if (!trimmed.startsWith("- ")) break;
      const rest = trimmed.slice(2).trim();
      index++;
      if (rest === "") {
        out.push(parseBlock(indent + 1));
      } else if (/^[^:]+:\s/.test(rest) || rest.endsWith(":")) {
        // Inline mapping start: rewind and parse as a mapping one level in.
        index--;
        lines[index] = " ".repeat(indent + 2) + rest;
        out.push(parseMapping(indent + 2));
      } else {
        out.push(parseScalar(rest));
      }
    }
    return out;
  }

  function parseBlockScalar(parentIndent, folded) {
    const collected = [];
    let blockIndent = null;
    while (index < lines.length) {
      const line = lines[index];
      if (line.trim() === "") {
        collected.push("");
        index++;
        continue;
      }
      const indent = indentOf(line);
      if (blockIndent === null) {
        if (indent <= parentIndent) break;
        blockIndent = indent;
      }
      if (indent < blockIndent) break;
      collected.push(line.slice(blockIndent));
      index++;
    }
    while (collected.length && collected[collected.length - 1] === "") {
      collected.pop();
    }
    return collected.join(folded ? " " : "\n");
  }

  return parseBlock(0) ?? {};
}
