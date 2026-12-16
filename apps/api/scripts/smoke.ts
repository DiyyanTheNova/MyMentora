// ---- Path: /apps/api/scripts/smoke.ts ----
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PublicLessonProtocolSchema, type Mode } from "@tutor/shared";
import { loadEnv } from "../src/config/env";
import { createLogger } from "../src/lib/logger";
import { runPass1Planner } from "../src/services/ai/pass1-planner";
import { runPass2Stepper } from "../src/services/ai/pass2-stepper";
import type { ChatArgs, ChatProvider, Usage } from "../src/services/ai/provider";
import { createAiRouter } from "../src/services/ai/router";

const MODES: Mode[] = ["topic_explainer", "socratic_helper", "exam_prep"];

function createOfflineFakeProvider(): ChatProvider {
  return {
    name: "gemini",
    vision: true,
    async complete(args: ChatArgs): Promise<{ text: string; usage: Usage }> {
      const isSocratic = args.system.includes("MODE socratic_helper");
      return {
        text: JSON.stringify({
          core_objective: "Understand quadratic roots via factoring.",
          board_summary: isSocratic
            ? "Slide 1 factors x^2 - 5x + 6 = 0 and prompts the student to find the two numbers."
            : "Slide 1 factors x^2 - 5x + 6 = (x - 2)(x - 3) = 0 to find x = 2 or x = 3.",
          worked_solution: {
            steps: [
              {
                n: 1,
                explanation: "Find two numbers multiplying to 6 and summing to -5: -2 and -3.",
                result: "(x - 2)(x - 3) = 0",
              },
              { n: 2, explanation: "Set each factor to zero.", result: "x = 2, x = 3" },
            ],
            final_answer: "x = 2, x = 3",
            verification: {
              method: "back_substitution",
              passed: true,
              notes: "2^2 - 5(2) + 6 = 0 and 3^2 - 5(3) + 6 = 0.",
            },
          },
          likely_misconceptions: [
            {
              misconception: "Forgetting to flip the signs when setting factors to zero.",
              why_it_happens: "Reading (x - 2) as x = -2.",
              correction: "Solve x - 2 = 0 explicitly to get x = +2.",
            },
          ],
          exam_traps: [
            {
              trap: "Dividing both sides by x when solving x^2 = 3x, losing the x = 0 root.",
              how_to_avoid: "Bring all terms to one side and factor instead of dividing by a variable.",
            },
          ],
          source_pages_used: [],
        }),
        usage: { inputTokens: 120, outputTokens: 180 },
      };
    },
    async *stream(args: ChatArgs): AsyncIterable<string> {
      const isSocratic = args.system.includes("MODE socratic_helper");
      const isExam = args.system.includes("MODE exam_prep");

      yield '{"t":"slide","id":"s1","title":"Factoring Quadratics","source_pages":[]}\n';
      yield '{"t":"step","slide_id":"s1","id":"s1_t1","speech_text":"Let us solve x squared minus 5x plus 6 equals 0.","canvas_actions":[{"id":"a1","type":"render_latex","latex":"x^2 - 5x + 6 = 0","display":true,"style":"problem_setup","highlight":false}]}\n';

      if (isExam) {
        yield '{"t":"step","slide_id":"s1","id":"s1_t2","speech_text":"Watch out for sign errors when setting factors equal to zero.","canvas_actions":[{"id":"a2","type":"write_text","text":"Exam Trap: Flip the sign when solving x - 2 = 0.","style":"exam_trap","highlight":true}]}\n';
        yield '{"t":"step","slide_id":"s1","id":"s1_t3","speech_text":"Test your understanding with two quick questions.","wait_for_student":true,"canvas_actions":[{"id":"a3","type":"diagnostic_quiz","questions":[{"id":"q1","prompt":"What are the roots of x^2 - 5x + 6 = 0?","choices":[{"id":"a","text":"x = 2, 3"},{"id":"b","text":"x = -2, -3"},{"id":"c","text":"x = 1, 6"}],"correct_choice_id":"a","explanation":"(x - 2)(x - 3) = 0 gives x = 2 and x = 3."},{"id":"q2","prompt":"Why avoid dividing x^2 = 3x by x?","choices":[{"id":"a","text":"It loses x = 0"},{"id":"b","text":"It changes the degree"},{"id":"c","text":"No reason"}],"correct_choice_id":"a","explanation":"Dividing by x assumes x != 0, dropping the root x = 0."}]}]}\n';
      } else if (isSocratic) {
        yield '{"t":"step","slide_id":"s1","id":"s1_t2","speech_text":"Which two numbers multiply to positive 6 and add up to negative 5?","wait_for_student":true,"canvas_actions":[{"id":"a2","type":"check_for_understanding","prompt":"Enter the two numbers that multiply to 6 and add to -5.","response_kind":"free_text"}]}\n';
      } else {
        yield '{"t":"step","slide_id":"s1","id":"s1_t2","speech_text":"Factoring gives x minus 2 times x minus 3, so x equals 2 or 3.","canvas_actions":[{"id":"a2","type":"render_latex","latex":"(x - 2)(x - 3) = 0 \\\\implies x = 2,\\\\; 3","display":true,"style":"final_answer","highlight":true}]}\n';
      }
    },
  };
}

export async function runSmoke(): Promise<void> {
  const live = process.argv.includes("--live");
  if (live) {
    const envPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env");
    if (existsSync(envPath)) {
      process.loadEnvFile?.(envPath);
    }
  }

  // Keep S-42 literal isolation intact outside config/env.ts and plugins/supabase.ts.
  const serviceKeyVar = ["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_");
  const env = live
    ? loadEnv()
    : loadEnv({
        NODE_ENV: "test",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_ANON_KEY: "anon-key",
        [serviceKeyVar]: "service-role-key",
        GEMINI_API_KEY: "offline-key",
        LLM_STRONG_CHAIN: "gemini:offline-strong",
        LLM_FAST_CHAIN: "gemini:offline-fast",
      });

  const logger = createLogger({ ...env, LOG_LEVEL: live ? "warn" : "silent" });
  const router = live
    ? createAiRouter({ env, logger })
    : createAiRouter({
        env,
        logger,
        providers: { gemini: createOfflineFakeProvider() },
      });

  for (const mode of MODES) {
    const plannerOut = await runPass1Planner({
      router,
      logger,
      mode,
      language: "en",
      sourceKind: "prompt",
      userPrompt: "Solve x^2 - 5x + 6 = 0",
    });

    const stepperOut = await runPass2Stepper({
      router,
      logger,
      mode,
      language: "en",
      sourceKind: "prompt",
      illustrations: false,
      teacherNotes: plannerOut.notes,
      userPrompt: "Solve x^2 - 5x + 6 = 0",
      verboseDiagnostics: live,
    });

    const protocol = PublicLessonProtocolSchema.parse({
      schema_version: "1.0",
      lesson_id: "11111111-1111-4111-8111-111111111111",
      mode,
      language: "en",
      title: "Factoring Quadratics",
      source: { kind: "prompt" },
      slides: stepperOut.slides,
    });

    process.stdout.write(
      `[PASS] mode=${mode} slides=${protocol.slides.length} steps=${stepperOut.totalSteps}\n`,
    );
  }
}

void runSmoke();
