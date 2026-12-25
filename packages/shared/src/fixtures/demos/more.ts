// ---- Path: /packages/shared/src/fixtures/demos/more.ts ----
import { SCHEMA_VERSION } from "../../constants";
import type { DemoLessonEntry } from "./types";

export const MORE_DEMOS: readonly DemoLessonEntry[] = [
  {
    meta: {
      slug: "cse-binary-search",
      title: "Binary Search in O(log n)",
      titleBn: "বাইনারি সার্চ O(log n)",
      subject: "CSE",
      subjectBn: "কম্পিউটার সায়েন্স",
      category: "cse",
      mode: "topic_explainer",
      language: "en",
      thumbnailPath: "/demos/binary-search.svg",
      estimatedMinutes: 4,
      highlightTag: "Algorithms",
      highlightTagBn: "অ্যালগরিদম",
    },
    summary: "Cutting a sorted array in half each step finds any target in O(log n) time.",
    finalAnswer: "Time complexity: O(log n)",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000013",
      mode: "topic_explainer",
      language: "en",
      title: "Binary Search in O(log n)",
      source: { kind: "prompt" },
      slides: [
        {
          id: "c1_s1",
          title: "Eliminate half every step",
          source_pages: [],
          illustration: {
            subject: "Sorted array binary search pointers",
            src: "/demos/binary-search.svg",
            caption: "Compare target to mid and discard half the list.",
          },
          steps: [
            {
              id: "c1_s1_t1",
              speech_text: "Instead of checking every element one by one, binary search always checks the middle of a sorted list.",
              canvas_actions: [
                { id: "c1_a1", type: "write_text", at: 0, text: "Prerequisite: array MUST be sorted!", style: "heading", highlight: true },
                { id: "c1_a2", type: "render_latex", at: 0.4, latex: "\\text{mid} = \\left\\lfloor \\frac{\\text{low} + \\text{high}}{2} \\right\\rfloor", display: true, style: "plain", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "c1_s2",
          title: "The halving decision loop",
          source_pages: [],
          steps: [
            {
              id: "c1_s2_t1",
              speech_text: "If target equals mid we are done. Otherwise shift low right or high left to cut the search space in half.",
              canvas_actions: [
                {
                  id: "c1_a3",
                  type: "draw_flowchart",
                  at: 0.05,
                  direction: "LR",
                  nodes: [
                    { id: "b_mid", label: "Check arr[mid]", kind: "decision" },
                    { id: "b_left", label: "high = mid - 1", kind: "process" },
                    { id: "b_right", label: "low = mid + 1", kind: "process" },
                    { id: "b_found", label: "Found!", kind: "start_end" },
                  ],
                  edges: [
                    { from: "b_mid", to: "b_left", label: "<" },
                    { from: "b_mid", to: "b_right", label: ">" },
                    { from: "b_mid", to: "b_found", label: "==" },
                  ],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "c1_s3",
          title: "Logarithmic speed check",
          source_pages: [],
          steps: [
            {
              id: "c1_s3_t1",
              speech_text: "With one thousand elements, binary search needs at most ten comparisons.",
              canvas_actions: [
                { id: "c1_a4", type: "render_latex", at: 0, latex: "\\log_2(1024) = 10 \\implies O(\\log n)", display: true, style: "final_answer", highlight: true },
                {
                  id: "c1_a5",
                  type: "check_for_understanding",
                  at: 0.55,
                  prompt: "At most how many comparisons does binary search need for 16 sorted items?",
                  response_kind: "choice",
                  choices: [
                    { id: "a", text: "4 comparisons" },
                    { id: "b", text: "8 comparisons" },
                    { id: "c", text: "16 comparisons" },
                  ],
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
  {
    meta: {
      slug: "history-space-race",
      title: "Timeline of the Space Race (1957-1969)",
      titleBn: "মহাকাশ প্রতিযোগিতার কালপঞ্জি (১৯৫৭-১৯৬৯)",
      subject: "History",
      subjectBn: "ইতিহাস",
      category: "history",
      mode: "exam_prep",
      language: "en",
      thumbnailPath: "/demos/space-race.svg",
      estimatedMinutes: 4,
      highlightTag: "Timeline",
      highlightTagBn: "কালপঞ্জি",
    },
    summary: "Key milestones from Sputnik 1 in 1957 to Apollo 11 landing on the Moon in 1969.",
    finalAnswer: "1957 Sputnik -> 1961 Gagarin -> 1969 Apollo 11 Moon landing",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000014",
      mode: "exam_prep",
      language: "en",
      title: "Timeline of the Space Race (1957-1969)",
      source: { kind: "prompt" },
      slides: [
        {
          id: "h1_s1",
          title: "Cold War sprint to orbit",
          source_pages: [],
          illustration: {
            subject: "Rocket launching toward the Moon",
            src: "/demos/space-race.svg",
            caption: "Twelve years from the first satellite to footsteps on the Moon.",
          },
          steps: [
            {
              id: "h1_s1_t1",
              speech_text: "Between 1957 and 1969, rapid engineering competition pushed humanity from orbit all the way to the Moon.",
              canvas_actions: [
                { id: "h1_a1", type: "write_text", at: 0, text: "From Sputnik to Apollo 11", style: "heading", highlight: true },
                { id: "h1_a2", type: "write_text", at: 0.4, text: "Every breakthrough sparked a faster reply, shrinking decades of research into 12 years.", style: "body", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "h1_s2",
          title: "Four defining milestones",
          source_pages: [],
          steps: [
            {
              id: "h1_s2_t1",
              speech_text: "Walk along the timeline: Sputnik in 1957, Gagarin in 1961, Leonov in 1965, and Apollo 11 in 1969.",
              canvas_actions: [
                {
                  id: "h1_a3",
                  type: "draw_timeline",
                  at: 0.05,
                  orientation: "horizontal",
                  events: [
                    { id: "ev_1957", date_label: "1957", label: "Sputnik 1", detail: "First artificial satellite", emphasis: true },
                    { id: "ev_1961", date_label: "1961", label: "Yuri Gagarin", detail: "First human in orbit", emphasis: false },
                    { id: "ev_1965", date_label: "1965", label: "First Spacewalk", detail: "Alexei Leonov floats outside", emphasis: false },
                    { id: "ev_1969", date_label: "1969", label: "Apollo 11", detail: "First humans on the Moon", emphasis: true },
                  ],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "h1_s3",
          title: "Timeline recall quiz",
          source_pages: [],
          steps: [
            {
              id: "h1_s3_t1",
              speech_text: "Test your recall on the Space Race milestones with two quick questions.",
              canvas_actions: [
                {
                  id: "h1_a4",
                  type: "diagnostic_quiz",
                  at: 0.1,
                  questions: [
                    {
                      id: "h1_q1",
                      prompt: "Which event kicked off the Space Race in 1957?",
                      choices: [
                        { id: "a", text: "Apollo 11" },
                        { id: "b", text: "Sputnik 1" },
                        { id: "c", text: "Hubble Telescope" },
                      ],
                      correct_choice_id: "b",
                      explanation: "Sputnik 1 became the first artificial Earth satellite in October 1957.",
                    },
                    {
                      id: "h1_q2",
                      prompt: "In what year did Apollo 11 land on the Moon?",
                      choices: [
                        { id: "a", text: "1961" },
                        { id: "b", text: "1965" },
                        { id: "c", text: "1969" },
                      ],
                      correct_choice_id: "c",
                      explanation: "Apollo 11 landed on July 20, 1969.",
                    },
                  ],
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
  {
    meta: {
      slug: "bn-pythagoras-theorem",
      title: "পিথাগোরাসের উপপাদ্য (a² + b² = c²)",
      titleBn: "পিথাগোরাসের উপপাদ্য (a² + b² = c²)",
      subject: "বাংলা গণিত",
      subjectBn: "বাংলা গণিত",
      category: "bn",
      mode: "topic_explainer",
      language: "bn",
      thumbnailPath: "/demos/bn-pythagoras-theorem.svg",
      estimatedMinutes: 4,
      highlightTag: "বাংলা",
      highlightTagBn: "বাংলা",
    },
    summary: "সমকোণী ত্রিভুজের দুই বাহু থেকে অতিভুজ নির্ণয়ের পিথাগোরাসের উপপাদ্য: a² + b² = c²।",
    finalAnswer: "3² + 4² = 25, তাই অতিভুজ c = 5",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000015",
      mode: "topic_explainer",
      language: "bn",
      title: "পিথাগোরাসের উপপাদ্য",
      source: { kind: "prompt" },
      slides: [
        {
          id: "bn1_s1",
          title: "সমকোণী ত্রিভুজ চিনি",
          source_pages: [],
          steps: [
            {
              id: "bn1_s1_t1",
              speech_text: "একটি সমকোণী ত্রিভুজের সমকোণের বিপরীত সবচেয়ে বড় বাহুটিকে অতিভুজ বলে।",
              canvas_actions: [
                { id: "bn1_a1", type: "write_text", at: 0, text: "পিথাগোরাসের উপপাদ্য", style: "heading", highlight: true },
                {
                  id: "bn1_a2",
                  type: "draw_geometry",
                  at: 0.35,
                  title: "সমকোণী ত্রিভুজ (a=3, b=4, c=5)",
                  space: { x_range: { min: 0, max: 6 }, y_range: { min: 0, max: 5 } },
                  points: [
                    { id: "bp_a", pos: { x: 1, y: 1 }, label: "A" },
                    { id: "bp_b", pos: { x: 5, y: 1 }, label: "B" },
                    { id: "bp_c", pos: { x: 1, y: 4 }, label: "C" },
                  ],
                  segments: [
                    { id: "bs_ab", from: "bp_a", to: "bp_b", label: "b = 4", line: "solid", ink: "charcoal" },
                    { id: "bs_ac", from: "bp_a", to: "bp_c", label: "a = 3", line: "solid", ink: "emerald" },
                    { id: "bs_bc", from: "bp_b", to: "bp_c", label: "c = ?", line: "solid", ink: "coral" },
                  ],
                  right_angles: [{ at: "bp_a", between: ["bp_b", "bp_c"] }],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "bn1_s2",
          title: "সূত্রে মান বসাই",
          source_pages: [],
          steps: [
            {
              id: "bn1_s2_t1",
              speech_text: "তিনের বর্গ নয়, চারের বর্গ ষোলো। যোগ করলে হয় পঁচিশ, যার বর্গমূল পাঁচ।",
              canvas_actions: [
                { id: "bn1_a3", type: "render_latex", at: 0, latex: "a^2 + b^2 = c^2", display: true, style: "plain", highlight: false },
                { id: "bn1_a4", type: "render_latex", at: 0.45, latex: "3^2 + 4^2 = 9 + 16 = 25 \\implies c = 5", display: true, style: "final_answer", highlight: true },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "bn1_s3",
          title: "নিজে যাচাই করো",
          source_pages: [],
          steps: [
            {
              id: "bn1_s3_t1",
              speech_text: "এবার বলো তো, বাহু দুটির দৈর্ঘ্য ৬ ও ৮ হলে অতিভুজ কত হবে?",
              canvas_actions: [
                {
                  id: "bn1_a5",
                  type: "check_for_understanding",
                  at: 0.2,
                  prompt: "সমকোণী ত্রিভুজের বাহু দুটি ৬ ও ৮ হলে অতিভুজ c কত?",
                  response_kind: "choice",
                  choices: [
                    { id: "a", text: "১০" },
                    { id: "b", text: "১২" },
                    { id: "c", text: "১৪" },
                  ],
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
];
