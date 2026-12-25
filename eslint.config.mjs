// ---- Path: /eslint.config.mjs ----
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const KEY = "SUPABASE_SERVICE_ROLE_KEY";
const AUTH_WORDS = "/token|auth|jwt|session|sb-/i";

/** Zero localStorage for auth tokens / sessions. */
const LOCAL_STORAGE_RULES = [
  {
    selector: `CallExpression[callee.object.name='localStorage'][callee.property.name=/^(setItem|getItem)$/][arguments.0.value=${AUTH_WORDS}]`,
    message: "Never keep auth tokens or sessions in localStorage. Use @supabase/ssr cookies and in-memory tokens (S-35).",
  },
  {
    selector: `CallExpression[callee.object.property.name='localStorage'][callee.property.name=/^(setItem|getItem)$/][arguments.0.value=${AUTH_WORDS}]`,
    message: "Never keep auth tokens or sessions in localStorage. Use @supabase/ssr cookies and in-memory tokens (S-35).",
  },
  {
    selector: "Property[key.name='storage'][value.name='localStorage']",
    message: "Do not point an auth client's storage at localStorage.",
  },
  {
    selector: "Property[key.name='storage'][value.property.name='localStorage']",
    message: "Do not point an auth client's storage at localStorage.",
  },
];

/** Raw-HTML sinks: only LatexSlot.tsx may use them (KaTeX with trust:false). */
const HTML_SINK_RULES = [
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: "dangerouslySetInnerHTML is allowed only in apps/web/src/components/whiteboard/slots/LatexSlot.tsx (S-34).",
  },
  {
    selector: "Property[key.name='dangerouslySetInnerHTML']",
    message: "dangerouslySetInnerHTML is allowed only in LatexSlot.tsx (S-34).",
  },
  {
    selector: "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]",
    message: "Assigning innerHTML/outerHTML is forbidden. Render model text as React text nodes (S-34).",
  },
  {
    selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
    message: "insertAdjacentHTML is forbidden (S-34).",
  },
];

/** The service-role key may be referenced only in plugins/supabase.ts and config/env.ts. */
const SERVICE_KEY_RULES = [
  {
    selector: `Identifier[name='${KEY}']`,
    message: `${KEY} may only be referenced in apps/api/src/plugins/supabase.ts and apps/api/src/config/env.ts (S-42).`,
  },
  {
    selector: `Literal[value=/${KEY}/]`,
    message: `${KEY} may only be referenced in apps/api/src/plugins/supabase.ts and apps/api/src/config/env.ts (S-42).`,
  },
  {
    selector: `TemplateElement[value.raw=/${KEY}/]`,
    message: `${KEY} may only be referenced in apps/api/src/plugins/supabase.ts and apps/api/src/config/env.ts (S-42).`,
  },
];

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.netlify/**",
      "**/coverage/**",
      "**/*.d.ts",
      "pnpm-lock.yaml",
      "apps/web/public/ort/**",
      "apps/web/public/pdf.worker.min.mjs",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,js,mjs,cjs}"],
    rules: {
      "no-restricted-syntax": ["error", ...LOCAL_STORAGE_RULES, ...HTML_SINK_RULES, ...SERVICE_KEY_RULES],
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports", fixStyle: "inline-type-imports" }],
    },
  },
  {
    // @tutor/shared must stay pure: no Node, DOM, fetch, timers or UI frameworks.
    files: ["packages/shared/src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...[
          "window",
          "document",
          "fetch",
          "localStorage",
          "sessionStorage",
          "navigator",
          "process",
          "Buffer",
          "setTimeout",
          "setInterval",
          "requestAnimationFrame",
        ].map((name) => ({ name, message: "@tutor/shared is pure TypeScript + Zod only." })),
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "path", "crypto", "react", "react-dom", "next", "next/*"],
              message: "@tutor/shared may not import Node, DOM or UI packages.",
            },
          ],
        },
      ],
    },
  },
  {
    // Sole allowed raw-HTML sink.
    files: ["apps/web/src/components/whiteboard/slots/LatexSlot.tsx"],
    rules: { "no-restricted-syntax": ["error", ...LOCAL_STORAGE_RULES, ...SERVICE_KEY_RULES] },
  },
  {
    // Sole places that may touch the service-role key.
    files: ["apps/api/src/plugins/supabase.ts", "apps/api/src/config/env.ts"],
    rules: { "no-restricted-syntax": ["error", ...LOCAL_STORAGE_RULES, ...HTML_SINK_RULES] },
  },
  {
    // The lint config itself names the key to define SERVICE_KEY_RULES.
    files: ["eslint.config.mjs"],
    rules: { "no-restricted-syntax": ["error", ...LOCAL_STORAGE_RULES, ...HTML_SINK_RULES] },
  },
  {
    // API unit tests construct mock env fixtures for loadEnv() without touching real secrets.
    files: ["apps/api/test/**/*.ts"],
    rules: { "no-restricted-syntax": ["error", ...LOCAL_STORAGE_RULES, ...HTML_SINK_RULES] },
  },
  {
    // L-08: Providers may not declare tool/function-calling wire fields except in tool-wire-*.ts.
    files: ["apps/api/src/services/ai/providers/**/*.ts"],
    ignores: ["**/tool-wire-gemini.ts", "**/tool-wire-groq.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...LOCAL_STORAGE_RULES,
        ...HTML_SINK_RULES,
        ...SERVICE_KEY_RULES,
        {
          selector:
            "Property[key.name=/^(tools|tool_choice|functions|function_call|toolConfig|functionDeclarations|google_search|googleSearch)$/]",
          message:
            "Tool/function-calling wire fields are forbidden in providers except tool-wire-gemini.ts and tool-wire-groq.ts (L-08).",
        },
      ],
    },
  },
  {
    // L-14: Pass 2 stepper and JSONL parser stay strictly tool-free.
    files: ["apps/api/src/services/ai/pass2-stepper.ts", "apps/api/src/services/ai/jsonl-parser.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/tools/**", "**/providers/tool-wire-*"],
              message: "Pass 2 stepper and JSONL parser must remain strictly tool-free (L-14).",
            },
          ],
        },
      ],
    },
  },
  {
    // L-15: Live voice services/routes are isolated from AI router/tools and lesson hub/runner.
    files: ["apps/api/src/services/live/**/*.ts", "apps/api/src/routes/live*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/ai/router", "**/ai/tools/**", "**/lessons/stream-hub", "**/lessons/lesson-runner"],
              message: "Live voice modules must remain isolated from AI router/tools and lesson hub/runner (L-15).",
            },
          ],
        },
      ],
    },
  },
);
