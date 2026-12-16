// ---- Path: /apps/api/src/services/ai/tools/verify-math.ts ----
import { z } from "zod";

export const VerifyMathArgsSchema = z.object({
  expression: z.string().min(1).max(300),
  expected: z.number().finite().optional(),
  tolerance: z.number().positive().max(1).default(1e-6),
});

export type VerifyMathArgs = z.infer<typeof VerifyMathArgsSchema>;

export type VerifyMathResult =
  | {
      ok: true;
      kind: "value" | "equality";
      value: number;
      rhs?: number;
      matches?: boolean;
    }
  | {
      ok: false;
      reason: "invalid_expression" | "non_finite";
    };

type Tok = { k: "num"; v: number } | { k: "id"; v: string } | { k: "op"; v: string };

const FUNCS: Readonly<Record<string, (x: number) => number>> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  log: Math.log,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
};

const CONSTS: Readonly<Record<string, number>> = {
  pi: Math.PI,
  e: Math.E,
};

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function tokenize(src: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) return null;
      out.push({ k: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      if (!m) return null;
      out.push({ k: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    if ("+-*/^()".includes(c)) {
      out.push({ k: "op", v: c });
      i += 1;
      continue;
    }
    return null;
  }
  return out;
}

/** Pure recursive-descent evaluator (zero eval / zero Function). */
export function evaluateConstantExpr(src: string): number | null {
  const toks = tokenize(src);
  if (!toks || toks.length === 0 || toks.length > 200) return null;
  const tokens: Tok[] = toks;
  let pos = 0;
  let ok = true;
  let depth = 0;

  const fail = (): number => {
    ok = false;
    return Number.NaN;
  };

  const isOp = (v: string): boolean => {
    const t = tokens[pos];
    return t !== undefined && t.k === "op" && t.v === v;
  };

  function parseExpr(): number {
    let left = parseTerm();
    while (isOp("+") || isOp("-")) {
      const plus = isOp("+");
      pos += 1;
      const right = parseTerm();
      left = plus ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    for (;;) {
      if (isOp("*")) {
        pos += 1;
        left *= parseUnary();
      } else if (isOp("/")) {
        pos += 1;
        left /= parseUnary();
      } else {
        const t = tokens[pos];
        if (t !== undefined && (t.k === "id" || (t.k === "op" && t.v === "("))) {
          left *= parseUnary();
        } else {
          break;
        }
      }
    }
    return left;
  }

  function parseUnary(): number {
    if (isOp("-")) {
      pos += 1;
      return -parseUnary();
    }
    if (isOp("+")) {
      pos += 1;
      return parseUnary();
    }
    return parsePower();
  }

  function parsePower(): number {
    const base = parsePrimary();
    if (isOp("^")) {
      pos += 1;
      const exp = parseUnary();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary(): number {
    depth += 1;
    if (depth > 24) return fail();
    const t = tokens[pos];
    let val: number;
    if (t === undefined) {
      val = fail();
    } else if (t.k === "num") {
      pos += 1;
      val = t.v;
    } else if (t.k === "id") {
      pos += 1;
      if (hasOwn(FUNCS, t.v)) {
        const fn = FUNCS[t.v];
        if (!fn || !isOp("(")) {
          val = fail();
        } else {
          pos += 1;
          const arg = parseExpr();
          if (!isOp(")")) val = fail();
          else {
            pos += 1;
            val = fn(arg);
          }
        }
      } else if (hasOwn(CONSTS, t.v)) {
        val = CONSTS[t.v] ?? Number.NaN;
      } else {
        val = fail();
      }
    } else if (t.v === "(") {
      pos += 1;
      val = parseExpr();
      if (!isOp(")")) val = fail();
      else pos += 1;
    } else {
      val = fail();
    }
    depth -= 1;
    return val;
  }

  const out = parseExpr();
  if (!ok || pos !== tokens.length) return null;
  return out;
}

/** Deterministic math verifier for Pass 1 & Q&A tool calls. */
export function verifyMath(args: VerifyMathArgs): VerifyMathResult {
  const parts = args.expression.split("=");
  if (parts.length > 2) return { ok: false, reason: "invalid_expression" };

  if (parts.length === 2) {
    const lhs = evaluateConstantExpr(parts[0] ?? "");
    const rhs = evaluateConstantExpr(parts[1] ?? "");
    if (lhs === null || rhs === null) return { ok: false, reason: "invalid_expression" };
    if (!Number.isFinite(lhs) || !Number.isFinite(rhs)) return { ok: false, reason: "non_finite" };
    return {
      ok: true,
      kind: "equality",
      value: lhs,
      rhs,
      matches: Math.abs(lhs - rhs) <= args.tolerance,
    };
  }

  const value = evaluateConstantExpr(args.expression);
  if (value === null) return { ok: false, reason: "invalid_expression" };
  if (!Number.isFinite(value)) return { ok: false, reason: "non_finite" };
  return {
    ok: true,
    kind: "value",
    value,
    ...(args.expected !== undefined ? { matches: Math.abs(value - args.expected) <= args.tolerance } : {}),
  };
}
