/**
 * Job detail (JD) support for the Jobs side panel.
 *
 * - `getJobDetail` lazily fetches the job description through Career Ops:
 *   `fetch-jd.mjs` (ATS public APIs, JSON-LD fallback), then
 *   `browser-extract.mjs --mode jd` when that misses. Freehire listings are
 *   resolved from the freehire go URL to the employer posting first; freehire's
 *   own description HTML is never used. Results are cached in `job_details`.
 * - `parseJd` turns plain JD text into labelled sections + fact chips. It is
 *   deliberately conservative: a line is only treated as a section heading when
 *   the WHOLE line matches a known heading phrase, anything unrecognised stays
 *   in the previous section, and when fewer than two headings are recognised
 *   the text is returned as one unlabelled "Description" section.
 *
 * Identity fields (title, company, location, posted date) are never parsed from
 * the text; they come from the stored inbox job.
 *
 * The heading vocabulary is modelled on career-ops-ref/jd-skill-gap.mjs
 * (en/es/pt/zh/ja) but expressed as whole-line patterns.
 */

import { spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { codeRoot, dataRoot } from "./paths.mjs";
import { getJobDetailRow, listInboxJobs, upsertJobDetailRow } from "./db.mjs";
import {
  isFreehireHost,
  isLinkedInHost,
  jdFetchUrlForJob,
} from "./freehire-jd.mjs";

export const SECTION_LABELS = {
  overview: "Overview",
  responsibilities: "What you'll do",
  requirements: "Requirements",
  preferred: "Nice to have",
  benefits: "Benefits",
  about_company: "About the company",
  legal: "Equal opportunity",
  apply: "How to apply",
  description: "Description",
};

const COLLAPSED_BY_DEFAULT = new Set(["about_company", "legal", "apply"]);
const LIST_LIKE = new Set([
  "responsibilities",
  "requirements",
  "preferred",
  "benefits",
]);

const FETCH_TIMEOUT_MS = 45_000;
const BROWSER_FETCH_TIMEOUT_MS = 40_000;
const JD_TEXT_CAP = 20_000;
/** Cached misses from the old freehire-go fetch are retried immediately. */
const CAREER_OPS_MISS_PREFIX = "career-ops:";
/** A cached miss is retried after this long (misses are often transient). */
export const MISS_TTL_MS = 10 * 60 * 1000;
const MAX_TEXT = 60_000;

/* -------------------------------------------------------------------------- */
/* Heading vocabulary                                                         */
/* -------------------------------------------------------------------------- */

const J = (parts) => new RegExp(`^(?:${parts.join("|")})$`, "iu");

// Order matters: first match wins.
const HEADING_TABLE = [
  [
    "legal",
    J([
      "equal (?:employment )?opportunity(?: employer| statement)?",
      "eeo(?: statement)?",
      "(?:our )?commitment to (?:diversity|inclusion|equal opportunity)(?: (?:and|&) (?:inclusion|belonging))?",
      "diversity(?:,? (?:equity|equity,)?\\s*(?:and|&) inclusion)?(?: statement)?",
      "(?:diversity,? equity,? (?:and|&) inclusion|dei)",
      "(?:reasonable )?accommodations?",
      "(?:applicant |candidate |job applicant )?privacy(?: notice| policy| statement)?",
      "(?:legal|important) notices?",
      "disclaimer",
      // es / pt
      "igualdad de oportunidades",
      "igualdade de oportunidades",
      // zh / ja
      "平等就业机会",
      "多元化与包容",
    ]),
  ],
  [
    "apply",
    J([
      "how to apply",
      "to apply",
      "how we hire",
      "(?:our |the )?(?:application|interview|hiring|recruitment|selection) process",
      "next steps",
      "interview process and timeline",
      // es / pt / zh / ja
      "c[oó]mo postular",
      "postulaci[oó]n",
      "proceso de selecci[oó]n",
      "como (?:candidatar|te candidatares|se candidatar)",
      "candidatura",
      "processo de (?:recrutamento|sele[cç][aã]o)",
      "应聘方式",
      "應徵方式",
      "如何應徵",
    ]),
  ],
  [
    "preferred",
    J([
      "(?:preferred|desired|desirable|additional|bonus)(?: (?:qualifications?|skills?|experience|requirements?|attributes?|points?))?",
      "(?:preferred|desired|desirable) (?:but not required|qualifications? and experience)",
      "nice[- ]to[- ]haves?",
      "bonus(?: points)?(?: if you)?",
      "bonus if you(?: have)?",
      "extra credit",
      "pluses",
      "(?:it'?s |this is )?a plus",
      "it would be (?:great|nice|a plus) if you (?:have|had)",
      "(?:you )?(?:may|might|could) also have",
      "even better if you",
      "great to have",
      // es / pt
      "deseable(?:s)?",
      "valorable(?:s)?",
      "se valorar[aá]",
      "diferenciais?",
      "valorizamos",
      "ser[aá] valorizado",
      "mais[- ]valia",
      // zh / ja
      "加分项",
      "加分項目",
      "加分條件",
      "歓迎条件",
      "歓迎スキル",
      "歓迎要件",
    ]),
  ],
  [
    "requirements",
    J([
      "(?:(?:basic|minimum|key|core|job|role|position|technical|essential|required|mandatory|general|specific|candidate|professional|educational?) ){0,2}(?:requirements?|qualifications?)",
      "required(?: skills?| experience| qualifications?)?",
      "must[- ]haves?",
      "minimum (?:requirements?|qualifications?|experience)",
      "what we(?:'re| are| re) looking for",
      "what we look for",
      "what you(?:'ll| will)? bring(?: to the table| to the role| with you)?",
      "what you(?:'ll| will)? need(?: to succeed| to have)?",
      "what you need",
      "who you are",
      "who we(?:'re| are) looking for",
      "about you",
      "(?:your|the) (?:background|experience|profile|skills|skillset|qualifications)",
      "you(?:'ll| will)? have",
      "you have",
      "you(?: may| might| could) be a (?:good|great) fit if(?: you)?",
      "you(?:'d| would) be a (?:good|great) fit if(?: you)?",
      "skills (?:and|&) experience",
      "skills,? (?:experience )?(?:and|&) qualifications",
      "ideal candidate",
      "the ideal candidate",
      "(?:knowledge|experience|education)?(?:/(?:knowledge|experience|education))?,? ?skills,? (?:and|&) abilities",
      "it'?s important to us that you have",
      "to be successful(?: in this role)?(?:, you(?:'ll| will)? have)?",
      // es
      "requisitos(?: (?:del puesto|m[ií]nimos|principales|requeridos|necesarios))?",
      "requerimientos(?: (?:del puesto|espec[ií]ficos|generales))?",
      "calificaciones(?: (?:requeridas|necesarias))?",
      "qu[eé] buscamos",
      "lo que buscamos",
      "lo que necesitas",
      "lo que esperamos",
      "perfil(?: (?:del cargo|requerido|ideal|del candidato))?",
      "conocimientos(?: (?:requeridos|necesarios))?",
      "habilidades(?: (?:requeridas|necesarias))?",
      "competencias(?: (?:requeridas|necesarias))?",
      // pt
      "(?:o )?perfil(?: (?:pretendido|procurado|desejado|ideal|requerido|t[eé]cnico|do candidato|da candidata|do profissional))?",
      "o (?:teu|seu) perfil",
      "o que procuramos",
      "quem procuramos",
      "procuramos",
      "o que (?:precisas|esperamos|pedimos)",
      "compet[eê]ncias(?: (?:t[eé]cnicas|necess[aá]rias|requeridas|essenciais))?",
      "habilita[cç][oõ]es(?: liter[aá]rias)?",
      // zh
      "应聘条件",
      "應徵條件",
      "資格條件",
      "職務需求",
      "条件要求",
      "條件要求",
      "任職資格",
      "任职资格",
      "任职要求",
      "必要條件",
      "基本要求",
      "职位要求",
      "職位要求",
      "岗位要求",
      "岗位基本要求",
      // ja
      "応募資格",
      "応募条件",
      "必須条件",
      "必須要件",
      "必須スキル",
      "職務要件",
      "求める人材",
      "求める人物像",
      "求めるスキル",
    ]),
  ],
  [
    "responsibilities",
    J([
      "(?:(?:key|core|main|primary|principal|job|role|position|day[- ]to[- ]day) )?(?:responsibilities|duties|accountabilities)",
      "responsibilities (?:and|&) (?:duties|accountabilities|requirements)",
      "what you(?:'ll| will)? (?:be )?(?:do|doing|work on|own|focus on|accomplish)",
      "what you(?:'ll| will)? do(?: day[- ]to[- ]day)?",
      "(?:your|the) (?:role|impact|mission|responsibilities|day[- ]to[- ]day|work)",
      "in this role(?:, you(?:'ll| will))?",
      "you(?:'ll| will)",
      "day[- ]to[- ]day",
      "a day in the life",
      "how you(?:'ll| will) (?:make an impact|contribute|spend your time)",
      "the work",
      "what the job involves",
      "the job",
      // es
      "funciones?",
      "responsabilidades?",
      "lo que har[aá]s",
      "tus funciones",
      // pt
      "fun[cç][oõ]es",
      "tarefas",
      "principais (?:responsabilidades|fun[cç][oõ]es|tarefas)",
      "as tuas (?:fun[cç][oõ]es|responsabilidades|tarefas)",
      "o que (?:vais|ir[aá]s) fazer",
      "o (?:teu )?desafio",
      // zh
      "工作内容",
      "工作內容",
      "工作职责",
      "工作職責",
      "職責範疇",
      "岗位职责",
      "职位描述",
      // ja
      "職務内容",
      "仕事内容",
      "業務内容",
    ]),
  ],
  [
    "benefits",
    J([
      "(?:benefits?|perks?)(?: (?:and|&) (?:perks?|benefits?|compensation|rewards?))?",
      "(?:compensation|salary|pay|pay range|salary range|total rewards?|rewards?)(?: (?:and|&) (?:benefits?|perks?|equity))?",
      "compensation (?:and|&) benefits(?: overview)?",
      "(?:the )?pay range",
      "what we offer(?: you)?",
      "what(?:'s| is) in it for you",
      "what you(?:'ll| will) get",
      "why (?:you(?:'ll| will) )?(?:love|join|work (?:with|at|for)) [a-z0-9 .&'-]{1,40}",
      "why (?:join|work here|this role|us)",
      "why you(?:'ll| will) love (?:working )?(?:here|with us)",
      "our offer",
      "life at [a-z0-9 .&'-]{1,40}",
      // es
      "beneficios?",
      "qu[eé] ofrecemos",
      "lo que ofrecemos",
      "nuestro ofrecimiento",
      // pt
      "benef[ií]cios?",
      "regalias",
      "o que oferecemos",
      "oferecemos",
      "condi[cç][oõ]es(?: oferecidas)?",
      "remunera[cç][aã]o",
      "sal[aá]rio",
      // zh
      "福利",
      "薪资",
      "薪資",
      "薪酬",
      // ja
      "福利厚生",
      "給与",
    ]),
  ],
  [
    "overview",
    J([
      "(?:about )?the (?:role|job|position|opportunity)",
      "about (?:this|the) (?:role|job|position|opportunity)",
      "(?:role|job|position) (?:overview|summary|description|snapshot|purpose)",
      "(?:overview|summary|description|introduction)",
      "(?:job|position|role) (?:description|details)",
      "the opportunity",
      "the position",
      "(?:position|role) at a glance",
      "who we(?:'re| are) hiring",
      // es / pt
      "descripci[oó]n(?: del puesto)?",
      "sobre (?:a|la|el) (?:vaga|fun[cç][aã]o|puesto|posici[oó]n)",
      "sobre a (?:empresa|fun[cç][aã]o)",
    ]),
  ],
  [
    "about_company",
    J([
      "about (?:us|the company|the team|our (?:company|team|mission))",
      "about [a-z0-9][a-z0-9 .&',-]{0,40}",
      "who we are",
      "(?:our|the) (?:company|mission|story|values|culture|team|stack|tech stack|vision)",
      "company (?:overview|description|profile|background)",
      "(?:the )?team",
      "our values",
      "how we work",
      "(?:a )?(?:little|bit) about us",
      // es / pt
      "sobre nosotros",
      "acerca de (?:nosotros|la empresa)",
      "sobre n[oó]s",
      "quem somos",
      // zh / ja
      "公司介绍",
      "公司介紹",
      "关于我们",
      "關於我們",
      "会社概要",
    ]),
  ],
];

// "about you" / "about the role" must not be swallowed by the generic
// "about <company name>" pattern, so test the explicit sections first (the
// table order above already guarantees this: requirements/overview precede
// about_company).

/** Strip markdown / bold / colon decoration from a candidate heading line. */
function normalizeHeading(raw) {
  let s = String(raw).trim();
  let marked = false;
  const hash = /^#{1,6}\s+/.exec(s);
  if (hash) {
    s = s.slice(hash[0].length);
    marked = true;
  }
  s = s.replace(/\s+#+\s*$/, "").trim();
  if (/\*\*|__/.test(s)) {
    s = s.replace(/\*\*|__/g, "");
    marked = true;
  }
  s = s.replace(/^[\u3010[]\s*|\s*[\u3011\]]$/gu, "").trim();
  let colon = false;
  if (/[:\uFF1A]\s*$/.test(s)) {
    s = s.replace(/[:\uFF1A]\s*$/, "").trim();
    colon = true;
  }
  // Leading emoji / decoration.
  s = s.replace(/^[\p{Extended_Pictographic}\u2022\s]+/u, "");
  s = s.replace(/\s+/g, " ").trim();
  return { text: s, marked, colon };
}

/**
 * ALL-CAPS line that plausibly is a heading. Single short words ("SQL",
 * "AWS", "PHP") are far more often list items, so they do not count.
 */
function isAllCaps(s) {
  const letters = s.replace(/[^\p{L}]/gu, "");
  if (!(letters.length >= 3 && letters === letters.toUpperCase() && /\p{Lu}/u.test(letters)))
    return false;
  return s.trim().includes(" ") || letters.length >= 9;
}

function headingCandidate(text) {
  if (text.length < 2 || text.length > 70) return false;
  if (text.split(" ").length > 9) return false;
  if (/[.,;!]$/.test(text)) return false;
  return true;
}

/**
 * Classify a single line as a known section heading.
 * @param {string} line
 * @returns {{ key: string, text: string } | null}
 */
export function classifyHeading(line) {
  const { text } = normalizeHeading(line);
  if (!headingCandidate(text)) return null;
  const norm = text.toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'");
  for (const [key, re] of HEADING_TABLE) {
    if (re.test(norm)) return { key, text };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Section + block parsing                                                    */
/* -------------------------------------------------------------------------- */

const BULLET_RE =
  /^\s*(?:(?:[-*\u2013\u2014]\s+)|(?:[\u2022\u00b7\u25aa\u25cf\u25e6\u25cb\u2023\u2043]\s*)|(?:\d{1,2}(?:[.)]\s+|[\u3001\uff0e\uff09]\s*))|(?:[(\uff08]\d{1,2}[)\uff09]\s*)|(?:[\u2460-\u2473]\s*))(.+)$/u;

/**
 * @typedef {{ type: "p", text: string } | { type: "h", text: string } | { type: "ul", items: string[] }} Block
 */

function toEntries(text) {
  const out = [];
  for (const raw of String(text).split("\n")) {
    const line = raw.replace(/\s+$/g, "");
    if (!line.trim()) {
      out.push({ t: "blank" });
      continue;
    }
    const b = BULLET_RE.exec(line);
    if (b) {
      out.push({ t: "bullet", text: b[1].trim() });
      continue;
    }
    const norm = normalizeHeading(line);
    if (headingCandidate(norm.text)) {
      const hit = classifyHeading(line);
      if (hit) {
        out.push({ t: "head", key: hit.key, text: hit.text });
        continue;
      }
      // A trailing colon alone is not enough (intro lines like "You should
      // have:" are prose); a sub-heading needs bold/markdown/ALL CAPS.
      if (norm.marked || isAllCaps(norm.text)) {
        out.push({ t: "head", key: null, text: norm.text });
        continue;
      }
    }
    out.push({ t: "text", text: line.trim() });
  }
  return out;
}

function isShortLine(s) {
  return s.length <= 240;
}

/**
 * @param {ReturnType<typeof toEntries>} entries
 * @param {boolean} listy treat runs of short plain lines as bullet lists
 * @returns {Block[]}
 */
function buildBlocks(entries, listy) {
  /** @type {Block[]} */
  const blocks = [];
  /** @type {string[]} */
  let run = [];

  const pushParagraphs = (lines) => {
    for (const l of lines) blocks.push({ type: "p", text: l });
  };
  const flushSegment = (seg) => {
    if (!seg.length) return;
    if (listy && seg.length >= 3 && seg.every(isShortLine)) {
      blocks.push({ type: "ul", items: seg.slice() });
    } else {
      pushParagraphs(seg);
    }
  };
  const flushRun = () => {
    let seg = [];
    for (const line of run) {
      if (/[:\uFF1A]$/.test(line)) {
        flushSegment(seg);
        seg = [];
        blocks.push({ type: "p", text: line });
      } else {
        seg.push(line);
      }
    }
    flushSegment(seg);
    run = [];
  };

  for (const e of entries) {
    if (e.t === "blank") {
      flushRun();
    } else if (e.t === "bullet") {
      flushRun();
      const last = blocks[blocks.length - 1];
      if (last && last.type === "ul") last.items.push(e.text);
      else blocks.push({ type: "ul", items: [e.text] });
    } else if (e.t === "head") {
      flushRun();
      blocks.push({ type: "h", text: e.text });
    } else {
      run.push(e.text);
    }
  }
  flushRun();
  return blocks;
}

/**
 * Split JD text into labelled sections.
 * @param {string} text
 * @returns {{
 *   sections: { id: string, key: string, title: string, collapsed: boolean, blocks: Block[] }[],
 *   recognized: number,
 * }}
 */
export function parseSections(text) {
  const entries = toEntries(text);
  const recognized = entries.filter((e) => e.t === "head" && e.key).length;

  const mk = (key, blocks) => ({
    id: key,
    key,
    title: SECTION_LABELS[key] || key,
    collapsed: COLLAPSED_BY_DEFAULT.has(key),
    blocks,
  });

  // Fewer than two recognised headings: a wrong label is worse than none.
  if (recognized < 2) {
    const blocks = buildBlocks(entries, false);
    return { sections: blocks.length ? [mk("description", blocks)] : [], recognized };
  }

  /** @type {Map<string, ReturnType<typeof mk>>} */
  const byKey = new Map();
  /** @type {ReturnType<typeof mk>[]} */
  const order = [];
  let currentKey = "overview";
  let chunk = [];

  const flush = () => {
    const blocks = buildBlocks(chunk, LIST_LIKE.has(currentKey));
    chunk = [];
    if (!blocks.length) return;
    const existing = byKey.get(currentKey);
    if (existing) {
      for (const b of blocks) {
        const last = existing.blocks[existing.blocks.length - 1];
        if (b.type === "ul" && last && last.type === "ul") last.items.push(...b.items);
        else existing.blocks.push(b);
      }
    } else {
      const sec = mk(currentKey, blocks);
      byKey.set(currentKey, sec);
      order.push(sec);
    }
  };

  for (const e of entries) {
    if (e.t === "head" && e.key) {
      flush();
      currentKey = e.key;
    } else {
      chunk.push(e);
    }
  }
  flush();

  return { sections: order, recognized };
}

/* -------------------------------------------------------------------------- */
/* Facts                                                                      */
/* -------------------------------------------------------------------------- */

function labelledValue(text, labels) {
  const re = new RegExp(
    `^\\s*(?:[-*\\u2022]\\s*)?(?:\\*\\*)?(?:${labels})(?:\\*\\*)?\\s*[:\\uFF1A]\\s*(?:\\*\\*)?\\s*(.{1,120})$`,
    "gimu",
  );
  const m = re.exec(text);
  return m ? m[1].replace(/\*\*/g, "").trim() : null;
}

function detectWorkplace(text, known) {
  const pick = (s) => {
    if (!s) return null;
    if (/\bhybrid\b/i.test(s)) return "hybrid";
    if (/\b(?:on[- ]?site|in[- ]office|in[- ]person)\b/i.test(s)) return "onsite";
    if (/\bremote\b/i.test(s)) return "remote";
    return null;
  };
  const labelled = labelledValue(
    text,
    "work(?:place)?(?: (?:model|type|arrangement|policy|setup))?|location type|remote(?: status| policy)?|work location",
  );
  return (
    pick(labelled) ||
    pick(known?.location) ||
    (/\bhybrid (?:role|position|schedule|work|model|working|setup|environment|work environment|\(|-)/i.test(text)
      ? "hybrid"
      : null) ||
    (/\b(?:fully|100%|completely)[- ]remote\b|\bremote[- ](?:first|only|friendly)\b|\bremote (?:role|position|work|opportunity|job|eligible)\b|\bwork(?:ing)? (?:remotely|from home|from anywhere)\b|\bthis is a remote\b/i.test(
      text,
    )
      ? "remote"
      : null) ||
    (/\b(?:on[- ]?site|in[- ]office) (?:role|position|work|only|required|presence)\b|\bwork(?:ing)? (?:on[- ]?site|from (?:our|the) office)\b/i.test(
      text,
    )
      ? "onsite"
      : null)
  );
}

function detectEmploymentType(text) {
  const norm = (s) => {
    if (!s) return null;
    if (/\bfull[- ]?time\b/i.test(s)) return "Full-time";
    if (/\bpart[- ]?time\b/i.test(s)) return "Part-time";
    if (/\b(?:internship|intern)\b/i.test(s)) return "Internship";
    if (/\b(?:contract(?:or)?|fixed[- ]term|freelance|temporary|temp)\b/i.test(s))
      return "Contract";
    return null;
  };
  const labelled = labelledValue(
    text,
    "employment(?: type| status)?|job type|position type|commitment|schedule|contract type|time type",
  );
  return (
    norm(labelled) ||
    (/\bfull[- ]time (?:role|position|employee|employment|opportunity|job|basis)\b|\bthis is a full[- ]time\b/i.test(
      text,
    )
      ? "Full-time"
      : null) ||
    (/\bpart[- ]time (?:role|position|employee|employment|opportunity|job|basis)\b/i.test(text)
      ? "Part-time"
      : null) ||
    (/\b(?:contract|fixed[- ]term|temporary) (?:role|position|basis|opportunity|engagement)\b|\bcontract-to-hire\b/i.test(
      text,
    )
      ? "Contract"
      : null) ||
    (/\binternship\b/i.test(text) ? "Internship" : null)
  );
}

function detectYears(text) {
  const nums = [];
  const patterns = [
    /\b(\d{1,2})\s*(?:\+|-\s*\d{1,2}|to\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)\b[^.\n]{0,70}?\bexperience/gi,
    /\bat least (\d{1,2})\s*\+?\s*(?:years?|yrs?)\b/gi,
    /\bminimum (?:of )?(\d{1,2})\s*\+?\s*(?:years?|yrs?)\b/gi,
    /\bexperience\b[^.\n]{0,40}?\b(\d{1,2})\s*\+?\s*(?:years?|yrs?)\b/gi,
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const n = Number(m[1]);
      if (n >= 1 && n <= 25) nums.push(n);
    }
  }
  if (!nums.length) return null;
  return { min: Math.min(...nums), max: Math.max(...nums) };
}

const SIMPLE_COMP_RE =
  /(?:[$€£]|\b(?:USD|EUR|GBP|CAD|AUD)\s?)\s?\d{2,3}(?:[,.]\d{3})*(?:\.\d+)?\s?[kK]?(?:\s?(?:-|–|—|to)\s?(?:[$€£]|\b(?:USD|EUR|GBP|CAD|AUD)\s?)?\s?\d{2,3}(?:[,.]\d{3})*(?:\.\d+)?\s?[kK]?)?(?:\s?(?:\/|per\s)\s?(?:yr|year|hour|hr|month|mo|annum))?/g;

function detectCompensation(text, extractComp) {
  const found = [];
  const add = (s) => {
    const v = String(s || "").replace(/\s+/g, " ").trim();
    if (v && !found.includes(v)) found.push(v);
  };
  if (typeof extractComp === "function") {
    try {
      const res = extractComp(text);
      for (const a of res?.annual || []) {
        if (!a.nonSalary) add(a.raw);
      }
      if (res?.nonAnnual?.raw) add(res.nonAnnual.raw);
    } catch {
      /* fall through to the regex below */
    }
  }
  if (!found.length) {
    for (const m of text.matchAll(SIMPLE_COMP_RE)) {
      add(m[0]);
      if (found.length >= 3) break;
    }
  }
  return found.slice(0, 3);
}

/**
 * @param {string} text
 * @param {{ location?: string } | undefined} known
 * @param {((t: string) => any) | undefined} extractComp
 */
export function extractFacts(text, known, extractComp) {
  /** @type {Record<string, unknown>} */
  const facts = {};
  const workplace = detectWorkplace(text, known);
  if (workplace) facts.workplace = workplace;
  const employmentType = detectEmploymentType(text);
  if (employmentType) facts.employmentType = employmentType;
  const years = detectYears(text);
  if (years) facts.yearsExperience = years;
  const compensation = detectCompensation(text, extractComp);
  if (compensation.length) facts.compensation = compensation;
  return facts;
}

/**
 * Sanitize raw JD text (control chars, CRLF, excessive blank lines).
 * @param {string} text
 */
export function cleanJdText(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT);
}

/**
 * Parse JD plain text into sections + facts.
 * @param {string} text
 * @param {{ known?: { location?: string }, extractComp?: (t: string) => any }} [opts]
 */
export function parseJd(text, opts = {}) {
  const clean = cleanJdText(text);
  const { sections, recognized } = parseSections(clean);
  const facts = extractFacts(clean, opts.known, opts.extractComp);
  return { sections, facts, recognized, text: clean };
}

/* -------------------------------------------------------------------------- */
/* Fetching + cache                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Run career-ops-ref/fetch-jd.mjs for a URL.
 * @param {string} url
 * @returns {Promise<{ state: "ok" | "miss" | "closed", text?: string, evidence?: string }>}
 */
export function fetchJdViaScript(url) {
  const code = codeRoot();
  const script = join(code, "fetch-jd.mjs");
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    let child;
    try {
      child = spawn(process.execPath, [script, url], {
        cwd: code,
        env: {
          ...process.env,
          CAREER_OPS_ROOT: dataRoot(),
          CAREER_OPS_CODE_ROOT: code,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      done({ state: "miss" });
      return;
    }
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done({ state: "miss", evidence: "timeout" });
    }, FETCH_TIMEOUT_MS);
    child.stdout.on("data", (c) => {
      stdout += c.toString("utf8");
    });
    child.stderr.on("data", () => {});
    child.on("error", () => {
      clearTimeout(timer);
      done({ state: "miss" });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      if (exitCode === 3) {
        done({
          state: "closed",
          evidence: stdout.replace(/^CLOSED_POSTING\s*/, "").trim().slice(0, 300),
        });
      } else if (exitCode === 0 && stdout.trim()) {
        done({ state: "ok", text: stdout, source: "fetch-jd" });
      } else {
        done({ state: "miss" });
      }
    });
  });
}

/**
 * Career Ops browser JD reader. Used when fetch-jd misses, matching Career Ops'
 * own API-then-browser path. LinkedIn is left to the Career Ops LinkedIn guard.
 * @param {string} url
 * @returns {Promise<{ state: "ok" | "miss" | "closed", text?: string, evidence?: string, source?: string }>}
 */
export function fetchJdViaBrowserExtract(url) {
  if (isLinkedInHost(url)) {
    return Promise.resolve({ state: "miss", evidence: "linkedin" });
  }
  const code = codeRoot();
  const script = join(code, "browser-extract.mjs");
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    let child;
    try {
      child = spawn(
        process.execPath,
        [
          script,
          url,
          "--mode",
          "jd",
          "--max-chars",
          String(JD_TEXT_CAP),
          "--timeout",
          "20000",
        ],
        {
          cwd: code,
          env: {
            ...process.env,
            CAREER_OPS_ROOT: dataRoot(),
            CAREER_OPS_CODE_ROOT: code,
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    } catch {
      done({ state: "miss" });
      return;
    }
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done({ state: "miss", evidence: "timeout" });
    }, BROWSER_FETCH_TIMEOUT_MS);
    child.stdout.on("data", (c) => {
      stdout += c.toString("utf8");
    });
    child.stderr.on("data", () => {});
    child.on("error", () => {
      clearTimeout(timer);
      done({ state: "miss" });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      if (exitCode !== 0) {
        done({ state: "miss" });
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        const text = typeof parsed?.text === "string" ? parsed.text.trim() : "";
        if (text) {
          done({ state: "ok", text, source: "browser-extract" });
          return;
        }
      } catch {
        // Fall through to miss.
      }
      done({ state: "miss" });
    });
  });
}

/**
 * Career Ops JD retrieval: ATS/API first, then the browser reader.
 * @param {string} url
 */
export async function fetchJdViaCareerOps(url) {
  const primary = await fetchJdViaScript(url);
  if (primary.state === "ok" || primary.state === "closed") return primary;
  const browser = await fetchJdViaBrowserExtract(url);
  if (browser.state === "ok" || browser.state === "closed") return browser;
  return {
    state: "miss",
    evidence: browser.evidence || primary.evidence || null,
  };
}

let compExtractorPromise = null;
async function loadCompExtractor() {
  if (!compExtractorPromise) {
    compExtractorPromise = import(
      pathToFileURL(join(codeRoot(), "prescore.mjs")).href
    )
      .then((m) => (typeof m.extractJdComp === "function" ? m.extractJdComp : null))
      .catch(() => null);
  }
  return compExtractorPromise;
}

/** @type {Map<number, Promise<any>>} */
const inflight = new Map();

function toClient(row) {
  return {
    jobId: row.jobId,
    state: row.state,
    sections: row.sections,
    facts: row.facts,
    source: row.source,
    evidence: row.evidence,
    fetchedAt: row.fetchedAt,
  };
}

/**
 * Get (and lazily fetch + cache) the parsed job description.
 * @param {number | string} jobId
 * @param {{
 *   refresh?: boolean,
 *   fetcher?: (url: string) => Promise<{ state: string, text?: string, evidence?: string, source?: string }>,
 *   resolveUrl?: (url: string) => Promise<string>,
 *   extractComp?: ((t: string) => any) | null,
 *   missTtlMs?: number,
 * }} [opts]
 */
export async function getJobDetail(jobId, opts = {}) {
  const id = Number(jobId);
  const job = listInboxJobs({ includeDone: true }).find((j) => j.id === id);
  if (!job) {
    const err = new Error("Job not found");
    err.status = 404;
    throw err;
  }

  const cached = getJobDetailRow(id);
  if (cached && !opts.refresh) {
    const age = Date.now() - new Date(cached.fetchedAt).getTime();
    const staleFreehireMiss =
      cached.state === "miss" &&
      isFreehireHost(job.url) &&
      !String(cached.evidence || "").startsWith(CAREER_OPS_MISS_PREFIX);
    if (
      !staleFreehireMiss &&
      (cached.state !== "miss" || age < (opts.missTtlMs ?? MISS_TTL_MS))
    ) {
      return toClient(cached);
    }
  }

  const running = inflight.get(id);
  if (running) return running;

  const work = (async () => {
    const fetcher = opts.fetcher || fetchJdViaCareerOps;
    const fetchUrl = await jdFetchUrlForJob(job, { resolveUrl: opts.resolveUrl });
    const res = await fetcher(fetchUrl);
    const missEvidence = `${CAREER_OPS_MISS_PREFIX}${fetchUrl}${
      res.evidence ? ` ${res.evidence}` : ""
    }`.slice(0, 300);
    if (res.state === "ok" && res.text) {
      const extractComp =
        opts.extractComp === undefined ? await loadCompExtractor() : opts.extractComp;
      const parsed = parseJd(res.text, {
        known: { location: job.location },
        extractComp: extractComp || undefined,
      });
      if (parsed.text) {
        upsertJobDetailRow(id, {
          state: "ok",
          jdText: parsed.text,
          sections: parsed.sections,
          facts: parsed.facts,
          source: res.source || "fetch-jd",
        });
        return toClient(getJobDetailRow(id));
      }
    }
    if (res.state === "closed") {
      upsertJobDetailRow(id, {
        state: "closed",
        source: res.source || "fetch-jd",
        evidence: res.evidence || null,
      });
    } else {
      upsertJobDetailRow(id, { state: "miss", evidence: missEvidence });
    }
    return toClient(getJobDetailRow(id));
  })().finally(() => inflight.delete(id));

  inflight.set(id, work);
  return work;
}

/** Cached JD plain text for evaluation, or null. */
export function getCachedJdText(jobId) {
  const row = getJobDetailRow(jobId);
  return row && row.state === "ok" && row.jdText ? row.jdText : null;
}

/** Cached parsed JD facts for evaluation, or null. */
export function getCachedJdFacts(jobId) {
  const row = getJobDetailRow(jobId);
  if (!row || row.state !== "ok") return null;
  const facts = row.facts;
  return facts && typeof facts === "object" ? facts : null;
}
