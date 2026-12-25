// ---- Path: /packages/shared/src/fixtures/demos/science.ts ----
import { SCHEMA_VERSION } from "../../constants";
import type { DemoLessonEntry } from "./types";

export const SCIENCE_DEMOS: readonly DemoLessonEntry[] = [
  {
    meta: {
      slug: "science-why-sky-blue",
      title: "Why Is the Sky Blue?",
      titleBn: "আকাশ নীল কেন?",
      subject: "Science",
      subjectBn: "বিজ্ঞান",
      category: "bio_chem",
      mode: "topic_explainer",
      language: "en",
      thumbnailPath: "/demos/rayleigh-sky.svg",
      estimatedMinutes: 3,
      highlightTag: "Optics",
      highlightTagBn: "আলো",
    },
    summary: "Rayleigh scattering sends short blue wavelengths in every direction across the sky.",
    finalAnswer: "Short blue waves scatter strongly in Earth's atmosphere.",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000009",
      mode: "topic_explainer",
      language: "en",
      title: "Why Is the Sky Blue?",
      source: { kind: "prompt" },
      slides: [
        {
          id: "s1_s1",
          title: "Sunlight carries every color",
          source_pages: [],
          illustration: {
            subject: "Rayleigh scattering of blue light",
            src: "/demos/rayleigh-sky.svg",
            caption: "Nitrogen and oxygen scatter short blue waves far more than red.",
          },
          steps: [
            {
              id: "s1_s1_t1",
              speech_text: "Sunlight looks white, yet it mixes long red waves with short blue waves.",
              canvas_actions: [
                { id: "s1_a1", type: "write_text", at: 0, text: "Rayleigh Scattering", style: "heading", highlight: true },
                { id: "s1_a2", type: "write_text", at: 0.4, text: "Tiny air molecules bounce short blue light far more strongly than long red light.", style: "body", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s1_s2",
          title: "Cause and effect chain",
          source_pages: [],
          steps: [
            {
              id: "s1_s2_t1",
              speech_text: "Follow how white light enters the atmosphere and blue reaches your eyes from every angle.",
              canvas_actions: [
                {
                  id: "s1_a3",
                  type: "draw_flowchart",
                  at: 0.1,
                  direction: "LR",
                  nodes: [
                    { id: "n_sun", label: "White sunlight", kind: "start_end" },
                    { id: "n_air", label: "Hits air molecules", kind: "process" },
                    { id: "n_blue", label: "Blue scatters wide", kind: "start_end" },
                  ],
                  edges: [
                    { from: "n_sun", to: "n_air" },
                    { from: "n_air", to: "n_blue" },
                  ],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s1_s3",
          title: "Think like a physicist",
          source_pages: [],
          steps: [
            {
              id: "s1_s3_t1",
              speech_text: "Because sunset light travels farther through air, blue scatters away first and red remains.",
              canvas_actions: [
                {
                  id: "s1_a4",
                  type: "check_for_understanding",
                  at: 0.2,
                  prompt: "Why do sunsets look orange or red?",
                  response_kind: "choice",
                  choices: [
                    { id: "a", text: "Blue scatters away along the longer path" },
                    { id: "b", text: "The Sun cools down at night" },
                    { id: "c", text: "Oceans reflect red paint" },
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
      slug: "biology-photosynthesis",
      title: "Photosynthesis in a Leaf",
      titleBn: "পাতায় সালোকসংশ্লেষণ",
      subject: "Biology",
      subjectBn: "জীববিজ্ঞান",
      category: "bio_chem",
      mode: "exam_prep",
      language: "en",
      thumbnailPath: "/demos/photosynthesis-leaf.svg",
      estimatedMinutes: 4,
      highlightTag: "Biology",
      highlightTagBn: "জীববিজ্ঞান",
    },
    summary: "How chloroplasts turn sunlight, water, and CO2 into glucose and oxygen.",
    finalAnswer: "6CO2 + 6H2O -> C6H12O6 + 6O2",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000010",
      mode: "exam_prep",
      language: "en",
      title: "Photosynthesis in a Leaf",
      source: { kind: "prompt" },
      slides: [
        {
          id: "s2_s1",
          title: "Inputs entering the leaf",
          source_pages: [],
          illustration: {
            subject: "Photosynthesis inside a green leaf",
            src: "/demos/photosynthesis-leaf.svg",
            caption: "Sunlight powers water + CO2 inside chloroplasts.",
          },
          steps: [
            {
              id: "s2_s1_t1",
              speech_text: "Green leaves pull carbon dioxide from the air, water from roots, and energy from sunlight.",
              canvas_actions: [
                { id: "s2_a1", type: "write_text", at: 0, text: "Solar Energy -> Chemical Energy", style: "heading", highlight: true },
                { id: "s2_a2", type: "write_text", at: 0.4, text: "Chlorophyll inside chloroplasts captures light to build sugar.", style: "body", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s2_s2",
          title: "The balanced equation",
          source_pages: [],
          steps: [
            {
              id: "s2_s2_t1",
              speech_text: "Six carbon dioxide plus six water yields one glucose molecule plus six oxygen.",
              canvas_actions: [
                { id: "s2_a3", type: "render_latex", at: 0, latex: "6\\text{CO}_2 + 6\\text{H}_2\\text{O} \\xrightarrow{\\text{light}} \\text{C}_6\\text{H}_{12}\\text{O}_6 + 6\\text{O}_2", display: true, style: "final_answer", highlight: true },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s2_s3",
          title: "Biology quick quiz",
          source_pages: [],
          steps: [
            {
              id: "s2_s3_t1",
              speech_text: "Check the organelle and gas released with two quick questions.",
              canvas_actions: [
                {
                  id: "s2_a4",
                  type: "diagnostic_quiz",
                  at: 0.1,
                  questions: [
                    {
                      id: "s2_q1",
                      prompt: "Which gas is released as a byproduct of photosynthesis?",
                      choices: [
                        { id: "a", text: "Oxygen (O2)" },
                        { id: "b", text: "Nitrogen (N2)" },
                        { id: "c", text: "Carbon monoxide" },
                      ],
                      correct_choice_id: "a",
                      explanation: "Plants release oxygen (O2) while making glucose.",
                    },
                    {
                      id: "s2_q2",
                      prompt: "Where inside the plant cell does photosynthesis happen?",
                      choices: [
                        { id: "a", text: "Mitochondria" },
                        { id: "b", text: "Chloroplast" },
                        { id: "c", text: "Cell wall" },
                      ],
                      correct_choice_id: "b",
                      explanation: "Chloroplasts contain chlorophyll to absorb light.",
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
      slug: "biology-dna-helix",
      title: "DNA Double Helix & Base Pairing",
      titleBn: "ডিএনএ ডাবল হেলিক্স ও বেস পেয়ারিং",
      subject: "Biology",
      subjectBn: "জীববিজ্ঞান",
      category: "bio_chem",
      mode: "socratic_helper",
      language: "en",
      thumbnailPath: "/demos/dna-helix.svg",
      estimatedMinutes: 3,
      highlightTag: "Genetics",
      highlightTagBn: "জিনতত্ত্ব",
    },
    summary: "Understanding complementary base pairing rules: A pairs with T, C pairs with G.",
    finalAnswer: "A-T and C-G keep the double helix evenly wide.",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000011",
      mode: "socratic_helper",
      language: "en",
      title: "DNA Double Helix & Base Pairing",
      source: { kind: "prompt" },
      slides: [
        {
          id: "s3_s1",
          title: "Twisted ladder structure",
          source_pages: [],
          illustration: {
            subject: "DNA double helix showing base pairs",
            src: "/demos/dna-helix.svg",
            caption: "A always bonds with T; C always bonds with G.",
          },
          steps: [
            {
              id: "s3_s1_t1",
              speech_text: "Picture DNA as a twisted ladder whose rungs are matching chemical pairs.",
              canvas_actions: [
                { id: "s3_a1", type: "write_text", at: 0, text: "Complementary Base Rules", style: "heading", highlight: true },
                { id: "s3_a2", type: "write_text", at: 0.4, text: "A pairs with T (2 hydrogen bonds). C pairs with G (3 hydrogen bonds).", style: "body", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s3_s2",
          title: "Build the matching strand",
          source_pages: [],
          steps: [
            {
              id: "s3_s2_t1",
              speech_text: "Follow each letter across the ladder to pair every base accurately.",
              canvas_actions: [
                {
                  id: "s3_a3",
                  type: "draw_flowchart",
                  at: 0.1,
                  direction: "LR",
                  nodes: [
                    { id: "d_a", label: "A -> T", kind: "process" },
                    { id: "d_t", label: "T -> A", kind: "process" },
                    { id: "d_c", label: "C -> G", kind: "process" },
                  ],
                  edges: [
                    { from: "d_a", to: "d_t" },
                    { from: "d_t", to: "d_c" },
                  ],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s3_s3",
          title: "Your turn to decode",
          source_pages: [],
          steps: [
            {
              id: "s3_s3_t1",
              speech_text: "Given the template strand A T G C, write its matching partner strand.",
              canvas_actions: [
                {
                  id: "s3_a4",
                  type: "check_for_understanding",
                  at: 0.2,
                  prompt: "What is the complementary DNA strand for A-T-G-C?",
                  response_kind: "free_text",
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
      slug: "chemistry-balancing-water",
      title: "Balancing H2 + O2 -> H2O",
      titleBn: "H2 + O2 -> H2O সমতা বিধান",
      subject: "Chemistry",
      subjectBn: "রসায়ন",
      category: "bio_chem",
      mode: "socratic_helper",
      language: "en",
      thumbnailPath: "/demos/water-molecules.svg",
      estimatedMinutes: 3,
      highlightTag: "Chemistry",
      highlightTagBn: "রসায়ন",
    },
    summary: "Balancing chemical equations by matching atom counts on both sides.",
    finalAnswer: "2H2 + O2 -> 2H2O",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000012",
      mode: "socratic_helper",
      language: "en",
      title: "Balancing H2 + O2 -> H2O",
      source: { kind: "prompt" },
      slides: [
        {
          id: "s4_s1",
          title: "Count atoms on each side",
          source_pages: [],
          illustration: {
            subject: "Water molecules balancing hydrogen and oxygen",
            src: "/demos/water-molecules.svg",
            caption: "Change coefficients in front, never subscripts inside formulas.",
          },
          steps: [
            {
              id: "s4_s1_t1",
              speech_text: "Right now there are two oxygens on the left, but only one oxygen on the right.",
              canvas_actions: [
                { id: "s4_a1", type: "render_latex", at: 0, latex: "\\text{H}_2 + \\text{O}_2 \\rightarrow \\text{H}_2\\text{O}", display: true, style: "problem_setup", highlight: false },
                { id: "s4_a2", type: "write_text", at: 0.45, text: "Left: 2 H, 2 O   |   Right: 2 H, 1 O (unbalanced!)", style: "handwritten_note", highlight: true },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s4_s2",
          title: "Add a coefficient of 2 to water",
          source_pages: [],
          steps: [
            {
              id: "s4_s2_t1",
              speech_text: "Putting two in front of H two O fixes oxygen, giving two on each side—now how many hydrogens are on the right?",
              canvas_actions: [
                { id: "s4_a3", type: "render_latex", at: 0, latex: "\\text{H}_2 + \\text{O}_2 \\rightarrow 2\\,\\text{H}_2\\text{O}", display: true, style: "plain", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "s4_s3",
          title: "Finish the balance",
          source_pages: [],
          steps: [
            {
              id: "s4_s3_t1",
              speech_text: "What coefficient should go in front of H two on the left to match all four hydrogens?",
              canvas_actions: [
                {
                  id: "s4_a4",
                  type: "check_for_understanding",
                  at: 0.25,
                  prompt: "What number goes in front of H2 to balance H2 + O2 -> 2H2O?",
                  response_kind: "free_text",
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
