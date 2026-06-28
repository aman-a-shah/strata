/* ------------------------------------------------------------------ *
 * Shared, dependency-free syntax highlighting + line-level diffing.
 *
 * One small tokenizer powers both the marketing CodeDiff on the
 * landing page and the live Refactors diff in the product, so the
 * "before/after" code reads identically everywhere. The tokenizer is
 * deliberately language-agnostic: it recognizes the lexical shapes
 * common to the languages Strata analyzes (Python, JS/TS, Go, Rust,
 * Java, C-family, Ruby) rather than parsing any one grammar.
 * ------------------------------------------------------------------ */

export type TokenKind =
  | "plain"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "type"
  | "func"
  | "ident"
  | "punct";

export interface Token {
  t: string;
  c: TokenKind;
}

/** Token colors — tuned to the ink palette; shared by every code surface. */
export const TOKEN_COLOR: Record<TokenKind, string> = {
  plain: "#C9C9CF",
  comment: "#54545B",
  string: "#C8A06B",
  number: "#C8A06B",
  keyword: "#A98BD9",
  type: "#7FB7E8",
  func: "#E4E4E8",
  ident: "#C9C9CF",
  punct: "#83838B",
};

// Cross-language keyword union. Over-inclusive on purpose — highlighting a
// keyword from another language is harmless and keeps the lexer tiny.
const KEYWORDS = new Set([
  // python
  "from", "import", "def", "return", "if", "else", "elif", "for", "while", "class", "in",
  "not", "and", "or", "None", "True", "False", "with", "as", "try", "except", "finally",
  "raise", "lambda", "await", "async", "yield", "pass", "self", "global", "nonlocal", "del",
  "assert", "is",
  // js / ts
  "const", "let", "var", "function", "new", "typeof", "instanceof", "of", "switch", "case",
  "break", "continue", "throw", "catch", "default", "export", "extends", "implements",
  "interface", "type", "enum", "public", "private", "protected", "readonly", "static",
  "get", "set", "void", "this", "super", "null", "undefined", "true", "false", "abstract",
  "namespace", "declare", "keyof", "infer", "satisfies",
  // go / rust / java / c-family
  "func", "package", "struct", "map", "chan", "go", "defer", "select", "range", "nil",
  "fn", "mut", "pub", "impl", "trait", "use", "mod", "match", "loop", "where", "dyn",
  "int", "string", "bool", "float", "double", "char", "long", "short", "unsigned",
  "final", "synchronized", "volatile", "transient", "throws", "extern", "sizeof",
  "end", "do", "then", "elsif", "begin", "ensure", "module", "require",
]);

const LINE_COMMENT: Record<string, string> = {
  python: "#",
  ruby: "#",
  shell: "#",
  bash: "#",
  yaml: "#",
};

function lineCommentToken(language: string): string {
  return LINE_COMMENT[language.toLowerCase()] ?? "//";
}

/**
 * Lex a single line into colored tokens. Line-oriented (no multi-line state)
 * because every consumer renders code one row at a time.
 */
export function tokenize(src: string, language = "python"): Token[] {
  const out: Token[] = [];
  const lc = lineCommentToken(language);
  const n = src.length;
  let i = 0;
  const push = (t: string, c: TokenKind) => {
    if (t) out.push({ t, c });
  };

  while (i < n) {
    const ch = src[i];

    // whitespace
    if (ch === " " || ch === "\t") {
      let j = i;
      while (j < n && (src[j] === " " || src[j] === "\t")) j++;
      push(src.slice(i, j), "plain");
      i = j;
      continue;
    }

    // line comment (# for python-family, // elsewhere)
    if (src.startsWith(lc, i)) {
      push(src.slice(i), "comment");
      break;
    }
    // C-style block comment opener — color to end of line (line-scoped)
    if (ch === "/" && src[i + 1] === "*") {
      const close = src.indexOf("*/", i + 2);
      const end = close === -1 ? n : close + 2;
      push(src.slice(i, end), "comment");
      i = end;
      continue;
    }

    // strings: ' " `
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch;
      let j = i + 1;
      while (j < n && src[j] !== q) {
        if (src[j] === "\\") j++;
        j++;
      }
      j = Math.min(j + 1, n);
      push(src.slice(i, j), "string");
      i = j;
      continue;
    }

    // numbers (incl. hex/float/underscored)
    if (ch >= "0" && ch <= "9") {
      let j = i;
      while (j < n && /[0-9a-fA-FxX._]/.test(src[j])) j++;
      push(src.slice(i, j), "number");
      i = j;
      continue;
    }

    // identifiers / keywords / types / call sites
    if (/[A-Za-z_$@]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
      const w = src.slice(i, j);
      let c: TokenKind = "ident";
      if (KEYWORDS.has(w)) c = "keyword";
      else if (/^[A-Z]/.test(w)) c = "type";
      else if (src[j] === "(") c = "func";
      push(w, c);
      i = j;
      continue;
    }

    // punctuation / operators
    let j = i;
    while (j < n && !/[A-Za-z0-9_$@ \t'"`#]/.test(src[j]) && !src.startsWith(lc, j)) j++;
    if (j === i) j++; // never stall
    push(src.slice(i, j), "punct");
    i = j;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Line-level diff (LCS) for split (side-by-side) rendering.
 *
 * Produces aligned rows: equal lines sit on the same row in both
 * columns; a contiguous removal is paired with the adjacent insertion
 * as a "change", and any overflow on either side becomes a one-sided
 * row with an empty filler opposite it — exactly how GitHub aligns a
 * split diff.
 * ------------------------------------------------------------------ */

export type RowType = "same" | "add" | "del" | "change";

export interface DiffRow {
  left: string | null; // null = filler (no line on this side)
  right: string | null;
  type: RowType;
  leftNo: number | null;
  rightNo: number | null;
}

function splitLines(src: string): string[] {
  // Trim a single trailing newline so a clean block doesn't show a blank row.
  const s = src.replace(/\n$/, "");
  return s.length === 0 ? [] : s.split("\n");
}

export function diffLines(before: string, after: string): DiffRow[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const m = a.length;
  const n = b.length;

  // LCS table
  const lcs: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  // Emit a flat op stream from the LCS table (same / del / add).
  type Op = { k: "same" | "del" | "add"; t: string };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({ k: "same", t: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      ops.push({ k: "del", t: a[i++] });
    } else {
      ops.push({ k: "add", t: b[j++] });
    }
  }
  while (i < m) ops.push({ k: "del", t: a[i++] });
  while (j < n) ops.push({ k: "add", t: b[j++] });

  // Group consecutive del/add runs and zip them into aligned rows, so a
  // changed line sits on the SAME visual row in both columns (split view).
  const rows: DiffRow[] = [];
  let la = 1;
  let lb = 1;
  let dels: string[] = [];
  let adds: string[] = [];

  const flush = () => {
    const k = Math.max(dels.length, adds.length);
    for (let x = 0; x < k; x++) {
      const left = x < dels.length ? dels[x] : null;
      const right = x < adds.length ? adds[x] : null;
      const type: RowType =
        left !== null && right !== null ? "change" : left !== null ? "del" : "add";
      rows.push({
        left,
        right,
        type,
        leftNo: left !== null ? la++ : null,
        rightNo: right !== null ? lb++ : null,
      });
    }
    dels = [];
    adds = [];
  };

  for (const op of ops) {
    if (op.k === "same") {
      flush();
      rows.push({ left: op.t, right: op.t, type: "same", leftNo: la++, rightNo: lb++ });
    } else if (op.k === "del") {
      dels.push(op.t);
    } else {
      adds.push(op.t);
    }
  }
  flush();

  return rows;
}

/** Count of rows that represent an actual change (for "N lines changed"). */
export function changedLineCount(rows: DiffRow[]): number {
  return rows.filter((r) => r.type !== "same").length;
}
