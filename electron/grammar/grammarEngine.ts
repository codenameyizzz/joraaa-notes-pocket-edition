import fs from 'node:fs';
import path from 'node:path';
import { createBinaryModuleFromUrl, Dialect, LocalLinter } from 'harper.js';
import {
  EnglishDialect,
  GrammarCheckResult,
  GrammarIssue,
  GrammarIssueCategory,
  GrammarMode,
  IeltsMetrics,
} from '../../shared/types';

// Academic IELTS informal-to-formal dictionary with 1-click Band 7-8+ upgrades
const ACADEMIC_UPGRADES: Array<{ pattern: RegExp; message: string; suggestions: string[] }> = [
  {
    pattern: /\b(a lot of|lots of)\b/gi,
    message: 'Informal quantifier — avoid "a lot of / lots of" in IELTS Academic writing.',
    suggestions: ['numerous', 'a considerable number of', 'a substantial amount of'],
  },
  {
    pattern: /\bvery good\b/gi,
    message: 'Weak modifier — upgrade "very good" for stronger Lexical Resource.',
    suggestions: ['highly beneficial', 'advantageous', 'effective'],
  },
  {
    pattern: /\bvery bad\b/gi,
    message: 'Weak modifier — upgrade "very bad" for academic tone.',
    suggestions: ['detrimental', 'adverse', 'harmful'],
  },
  {
    pattern: /\bvery big\b/gi,
    message: 'Informal phrase — use a stronger academic adjective.',
    suggestions: ['substantial', 'considerable', 'significant'],
  },
  {
    pattern: /\bvery small\b/gi,
    message: 'Informal phrase — use a more precise academic adjective.',
    suggestions: ['negligible', 'minimal', 'marginal'],
  },
  {
    pattern: /\bvery important\b/gi,
    message: 'Upgrade "very important" to avoid overusing "very" in IELTS.',
    suggestions: ['crucial', 'vital', 'pivotal'],
  },
  {
    pattern: /\bkids\b/gi,
    message: 'Colloquial noun — prefer formal nouns in IELTS Academic essays.',
    suggestions: ['children', 'young people', 'juveniles'],
  },
  {
    pattern: /\bstuff\b/gi,
    message: 'Too informal for academic writing — specify the noun.',
    suggestions: ['items', 'materials', 'elements'],
  },
  {
    pattern: /\bthings\b/gi,
    message: 'Vague noun — replace "things" with a more precise academic term.',
    suggestions: ['factors', 'aspects', 'issues'],
  },
  {
    pattern: /\b(gonna|wanna|kinda|sorta)\b/gi,
    message: 'Spoken slang is penalized in IELTS Academic writing.',
    suggestions: ['going to', 'want to', 'somewhat'],
  },
  {
    pattern: /\bmore and more\b/gi,
    message: 'Informal repetitive phrase — upgrade for Band 7+ Lexical Resource.',
    suggestions: ['an increasing number of', 'increasingly'],
  },
  {
    pattern: /\bbig problem\b/gi,
    message: 'Colloquial collocation — use a stronger academic collocation.',
    suggestions: ['pressing issue', 'major challenge', 'critical problem'],
  },
  {
    pattern: /\bgood for\b/gi,
    message: 'Informal phrasing — upgrade for academic register.',
    suggestions: ['beneficial to', 'conducive to'],
  },
  {
    pattern: /\bbad for\b/gi,
    message: 'Informal phrasing — upgrade for academic register.',
    suggestions: ['detrimental to', 'harmful to'],
  },
  {
    pattern: /\bget better\b/gi,
    message: 'Avoid phrasal "get" in formal IELTS essays.',
    suggestions: ['improve', 'ameliorate'],
  },
  {
    pattern: /\bget worse\b/gi,
    message: 'Avoid phrasal "get" in formal IELTS essays.',
    suggestions: ['deteriorate', 'worsen'],
  },
  {
    pattern: /\bget rid of\b/gi,
    message: 'Informal phrasal verb — use a formal single-word verb.',
    suggestions: ['eliminate', 'eradicate', 'abolish'],
  },
  {
    pattern: /\bin my opinion,?\s+I think\b/gi,
    message: 'Redundant hedging — use either "In my opinion," or "I believe that".',
    suggestions: ['In my opinion,', 'I firmly believe that'],
  },
  {
    pattern: /\bbecause of the fact that\b/gi,
    message: 'Wordy connector — tighten for clarity and precision.',
    suggestions: ['because', 'since', 'given that'],
  },
];

// Contractions discouraged in IELTS Academic Task 1 & Task 2
const CONTRACTIONS: Record<string, string> = {
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "can't": 'cannot',
  "couldn't": 'could not',
  "won't": 'will not',
  "wouldn't": 'would not',
  "shouldn't": 'should not',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "it's": 'it is',
  "that's": 'that is',
  "there's": 'there is',
  "they're": 'they are',
  "we're": 'we are',
  "you're": 'you are',
  "i'm": 'I am',
  "i've": 'I have',
  "i'll": 'I will',
  "i'd": 'I would',
};

const ACADEMIC_LINKERS = [
  'however',
  'nevertheless',
  'nonetheless',
  'whereas',
  'although',
  'even though',
  'despite',
  'in spite of',
  'furthermore',
  'moreover',
  'in addition',
  'additionally',
  'consequently',
  'therefore',
  'thus',
  'hence',
  'as a result',
  'for instance',
  'for example',
  'specifically',
  'in contrast',
  'on the other hand',
  'conversely',
  'similarly',
  'likewise',
  'overall',
  'in conclusion',
  'to conclude',
  'to summarise',
  'to summarize',
  'notably',
  'significantly',
  'meanwhile',
  'subsequently',
];

const COMPLEX_MARKERS_RE =
  /\b(although|though|whereas|while|because|since|unless|provided that|even though|despite|in spite of|which|whose|whom|whereby|in which|if|whenever|whether)\b/i;

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'being', 'below', 'between', 'could', 'doing', 'during',
  'every', 'first', 'found', 'great', 'having', 'hence', 'however', 'might', 'never', 'other', 'ought',
  'shall', 'should', 'since', 'still', 'their', 'there', 'these', 'thing', 'think', 'those', 'through',
  'under', 'until', 'where', 'which', 'while', 'without', 'would', 'people', 'because', 'therefore',
]);

const SYNONYM_BANK: Record<string, string[]> = {
  important: ['crucial', 'vital', 'essential', 'pivotal'],
  problem: ['issue', 'challenge', 'dilemma', 'predicament'],
  government: ['authorities', 'policymakers', 'the state', 'legislators'],
  society: ['the public', 'communities', 'the population'],
  technology: ['digital innovation', 'modern tools', 'advancements'],
  education: ['schooling', 'academic training', 'learning'],
  increase: ['rise', 'surge', 'escalate', 'expand'],
  decrease: ['decline', 'drop', 'diminish', 'plummet'],
  money: ['funding', 'financial resources', 'capital'],
  effect: ['impact', 'consequence', 'outcome', 'ramification'],
  change: ['shift', 'transformation', 'alteration', 'transition'],
  company: ['corporation', 'enterprise', 'organisation', 'firm'],
  student: ['learner', 'pupil', 'undergraduate'],
  country: ['nation', 'state', 'region'],
  health: ['well-being', 'medical welfare', 'fitness'],
};

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

// Mask YAML frontmatter, fenced code blocks, inline code, URLs, images, and #tags with spaces
// so character offsets remain 100% identical to the original document!
function maskMarkdownForProse(raw: string): { masked: string; bodyOffset: number } {
  const chars = raw.split('');
  const maskRange = (start: number, end: number) => {
    for (let i = start; i < end && i < chars.length; i++) {
      if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
    }
  };

  let bodyOffset = 0;
  // 1. YAML frontmatter
  if (raw.startsWith('---\n') || raw.startsWith('---\r\n')) {
    const endMatch = /\r?\n---(?:\r?\n|$)/.exec(raw.slice(3));
    if (endMatch) {
      bodyOffset = 3 + endMatch.index + endMatch[0].length;
      maskRange(0, bodyOffset);
    }
  }

  // 2. Fenced code blocks
  const fenceRe = /```[\s\S]*?```/g;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(raw)) !== null) {
    maskRange(m.index, m.index + m[0].length);
  }

  // 3. Inline images ![...](...)
  const imgRe = /!\[[^\]]*\]\([^)]+\)/g;
  while ((m = imgRe.exec(raw)) !== null) {
    maskRange(m.index, m.index + m[0].length);
  }

  // 4. Inline code `...`
  const codeRe = /`[^`\n]+`/g;
  while ((m = codeRe.exec(raw)) !== null) {
    maskRange(m.index, m.index + m[0].length);
  }

  // 5. Wiki-links [[Target|Alias]] -> keep only visible label spaces
  const wikiRe = /\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g;
  while ((m = wikiRe.exec(raw)) !== null) {
    maskRange(m.index, m.index + m[0].length);
  }

  // 6. URLs & #tags
  const urlRe = /https?:\/\/\S+/g;
  while ((m = urlRe.exec(raw)) !== null) {
    maskRange(m.index, m.index + m[0].length);
  }
  const tagRe = /(?:^|[\s(])#[a-zA-Z][a-zA-Z0-9_/-]*/g;
  while ((m = tagRe.exec(raw)) !== null) {
    maskRange(m.index, m.index + m[0].length);
  }

  // 7. Markdown table separator rows & leading syntax chars (#, >, -, |)
  const sepRe = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/gm;
  while ((m = sepRe.exec(raw)) !== null) {
    maskRange(m.index, m.index + m[0].length);
  }

  return { masked: chars.join(''), bodyOffset };
}

function mapHarperCategory(kind: string): GrammarIssueCategory {
  const k = kind.toLowerCase();
  if (k.includes('spell') || k.includes('typo')) return 'spelling';
  if (k.includes('punct') || k.includes('capital')) return 'punctuation';
  if (k.includes('style') || k.includes('word') || k.includes('redund') || k.includes('readab')) return 'style';
  return 'grammar';
}

function roundHalfBand(val: number): number {
  const clamped = Math.max(4.0, Math.min(8.5, val));
  return Math.round(clamped * 2) / 2;
}

export class OfflineGrammarEngine {
  private linters = new Map<EnglishDialect, LocalLinter>();
  private wasmDataUri: string | null = null;

  private getWasmDataUri(): string {
    if (this.wasmDataUri) return this.wasmDataUri;
    const candidates = [
      path.join(__dirname, 'harper_wasm_slim_bg.wasm'),
      path.join(process.cwd(), 'dist-electron', 'harper_wasm_slim_bg.wasm'),
      path.join(process.cwd(), 'node_modules', 'harper.js', 'dist', 'harper_wasm_slim_bg.wasm'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        const b64 = fs.readFileSync(p).toString('base64');
        this.wasmDataUri = `data:application/wasm;base64,${b64}`;
        return this.wasmDataUri;
      }
    }
    throw new Error('Harper offline WASM binary not found');
  }

  private async getLinter(dialect: EnglishDialect): Promise<LocalLinter> {
    const existing = this.linters.get(dialect);
    if (existing) return existing;

    const binary = createBinaryModuleFromUrl(this.getWasmDataUri(), 'slim');
    const linter = new LocalLinter({
      binary,
      dialect: dialect === 'uk' ? Dialect.British : Dialect.American,
    });
    await linter.setup();
    this.linters.set(dialect, linter);
    return linter;
  }

  public async check(rawText: string, dialect: EnglishDialect, mode: GrammarMode): Promise<GrammarCheckResult> {
    const t0 = Date.now();
    if (mode === 'off' || !rawText.trim()) {
      return {
        issues: [],
        metrics: this.emptyMetrics(mode),
        counts: { total: 0, grammar: 0, spelling: 0, academic: 0, structure: 0 },
        elapsedMs: 0,
      };
    }

    const { masked } = maskMarkdownForProse(rawText);
    const issues: GrammarIssue[] = [];
    let idSeq = 1;

    // 1. Run Harper Rust WASM Grammar & Spelling Engine
    try {
      const linter = await this.getLinter(dialect);
      const lints = await linter.lint(masked, { language: 'markdown', dedup: true });
      for (const lint of lints) {
        const sp = lint.span();
        const from = sp.start;
        const to = sp.end;
        const problemText = rawText.slice(from, to);
        const kind = lint.lint_kind();
        const message = lint.message();
        const suggestions = lint
          .suggestions()
          .map((s) => s.get_replacement_text())
          .filter((s, idx, arr) => s !== problemText && arr.indexOf(s) === idx)
          .slice(0, 4);

        sp.free();
        lint.free();

        if (!problemText.trim() || from >= to) continue;

        issues.push({
          id: `h-${idSeq++}`,
          from,
          to,
          line: lineNumberAt(rawText, from),
          problemText,
          category: mapHarperCategory(kind),
          ruleKind: kind,
          message,
          suggestions,
          source: 'harper',
        });
      }
    } catch (err) {
      console.error('[joraaa-notes] Harper check error:', err);
    }

    // 2. Run IELTS Academic Register, Contractions & Sentence Structure Coach
    const isIelts = mode === 'ielts_t1' || mode === 'ielts_t2';

    if (isIelts) {
      // Contraction check
      const contractionRe = /\b([A-Za-z]+'[a-z]+)\b/g;
      let cm: RegExpExecArray | null;
      while ((cm = contractionRe.exec(masked)) !== null) {
        const key = cm[1].toLowerCase();
        const expanded = CONTRACTIONS[key];
        if (!expanded) continue;
        const matchText = rawText.slice(cm.index, cm.index + cm[1].length);
        const cased =
          matchText[0] === matchText[0].toUpperCase()
            ? expanded[0].toUpperCase() + expanded.slice(1)
            : expanded;
        issues.push({
          id: `i-${idSeq++}`,
          from: cm.index,
          to: cm.index + cm[1].length,
          line: lineNumberAt(rawText, cm.index),
          problemText: matchText,
          category: 'academic',
          ruleKind: 'IELTS Contraction',
          message: `Avoid contractions ("${matchText}") in IELTS Academic writing; write full forms instead.`,
          suggestions: [cased],
          source: 'ielts',
        });
      }

      // Informal / weak academic phrases
      for (const rule of ACADEMIC_UPGRADES) {
        rule.pattern.lastIndex = 0;
        let am: RegExpExecArray | null;
        while ((am = rule.pattern.exec(masked)) !== null) {
          const matched = rawText.slice(am.index, am.index + am[0].length);
          issues.push({
            id: `i-${idSeq++}`,
            from: am.index,
            to: am.index + am[0].length,
            line: lineNumberAt(rawText, am.index),
            problemText: matched,
            category: 'academic',
            ruleKind: 'IELTS Lexical Upgrade',
            message: rule.message,
            suggestions: rule.suggestions,
            source: 'ielts',
          });
        }
      }
    }

    // 3. Sentence Structure & IELTS Band Metrics Analysis
    const metrics = this.analyzeStructureAndIelts(masked, rawText, mode, issues, () => `s-${idSeq++}`);

    // Sort issues cleanly by position in document
    issues.sort((a, b) => a.from - b.from || a.to - b.to);

    const counts = {
      total: issues.length,
      grammar: issues.filter((i) => i.category === 'grammar' || i.category === 'punctuation').length,
      spelling: issues.filter((i) => i.category === 'spelling').length,
      academic: issues.filter((i) => i.category === 'academic' || i.category === 'style').length,
      structure: issues.filter((i) => i.category === 'structure').length,
    };

    return {
      issues: issues.slice(0, 120),
      metrics,
      counts,
      elapsedMs: Date.now() - t0,
    };
  }

  private emptyMetrics(mode: GrammarMode): IeltsMetrics {
    return {
      wordCount: 0,
      targetWords: mode === 'ielts_t1' ? 150 : mode === 'ielts_t2' ? 250 : 0,
      paragraphCount: 0,
      sentenceCount: 0,
      avgSentenceLength: 0,
      complexSentencePct: 0,
      lexicalDiversityPct: 0,
      academicLinkersCount: 0,
      academicLinkersUsed: [],
      repeatedWords: [],
      trScore: 0,
      ccScore: 0,
      lrScore: 0,
      graScore: 0,
      estimatedBand: 0,
      coachingTips: [],
    };
  }

  private analyzeStructureAndIelts(
    masked: string,
    rawText: string,
    mode: GrammarMode,
    issues: GrammarIssue[],
    nextId: () => string
  ): IeltsMetrics {
    const cleanProse = masked
      .replace(/^#{1,6}\s+.*$/gm, '')
      .replace(/^\s*[-*]\s+\[[ xX]\]\s*/gm, '')
      .replace(/^\s*>\s*(?:\[![A-Z]+\])?\s*/gm, '')
      .replace(/[*_~=|]/g, ' ');

    const paragraphs = cleanProse
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter((p) => /[a-zA-Z]{2,}/.test(p));

    const words = cleanProse.match(/\b[a-zA-Z]+(?:['-][a-zA-Z]+)*\b/g) || [];
    const wordCount = words.length;
    const targetWords = mode === 'ielts_t1' ? 150 : mode === 'ielts_t2' ? 250 : 0;

    // Sentence splitting with offsets in masked string
    const sentenceRe = /[^.!?\n]+(?:[.!?]+|$)/g;
    let sentenceCount = 0;
    let complexCount = 0;
    let simpleStarterCount = 0;
    let sm: RegExpExecArray | null;

    while ((sm = sentenceRe.exec(masked)) !== null) {
      const seg = sm[0].trim();
      const sWords = seg.match(/\b[a-zA-Z]{2,}\b/g) || [];
      if (sWords.length < 3) continue;
      // Ignore markdown headings
      if (/^#{1,6}\s/.test(seg)) continue;

      sentenceCount++;
      if (COMPLEX_MARKERS_RE.test(seg) || (seg.includes(',') && sWords.length >= 16)) {
        complexCount++;
      }

      if (/^(And|But|So|Also)\b/.test(seg)) {
        simpleStarterCount++;
      }

      // Flag overly long / run-on sentences (> 40 words)
      if (sWords.length > 40) {
        const startOffset = sm.index + sm[0].indexOf(seg);
        const endOffset = Math.min(rawText.length, startOffset + Math.min(seg.length, 64));
        issues.push({
          id: nextId(),
          from: startOffset,
          to: endOffset,
          line: lineNumberAt(rawText, startOffset),
          problemText: seg.slice(0, 48) + '...',
          category: 'structure',
          ruleKind: 'Long Sentence',
          message: `Sentence is ${sWords.length} words long. Split into two clearer sentences (ideal IELTS range: 15–28 words).`,
          suggestions: [],
          source: 'ielts',
        });
      }
    }

    const avgSentenceLength = sentenceCount > 0 ? Math.round((wordCount / sentenceCount) * 10) / 10 : 0;
    const complexSentencePct = sentenceCount > 0 ? Math.round((complexCount / sentenceCount) * 100) : 0;

    // Lexical diversity & repetition on content words (>= 5 letters)
    const freq = new Map<string, number>();
    let contentTotal = 0;
    for (const w of words) {
      const lw = w.toLowerCase();
      if (lw.length >= 5 && !STOP_WORDS.has(lw)) {
        contentTotal++;
        freq.set(lw, (freq.get(lw) || 0) + 1);
      }
    }
    const lexicalDiversityPct = contentTotal > 0 ? Math.round((freq.size / contentTotal) * 100) : 0;

    const repeatedWords = Array.from(freq.entries())
      .filter(([, cnt]) => cnt >= 4)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([word, count]) => ({
        word,
        count,
        synonyms: SYNONYM_BANK[word] || [],
      }));

    // Academic linkers detection
    const lowerProse = cleanProse.toLowerCase();
    const academicLinkersUsed: string[] = [];
    for (const linker of ACADEMIC_LINKERS) {
      const re = new RegExp(`\\b${linker.replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (re.test(lowerProse)) {
        academicLinkersUsed.push(linker);
      }
    }

    // Coaching tips tailored to IELTS Task 1 / Task 2 / General
    const coachingTips: string[] = [];
    if (mode === 'ielts_t1') {
      if (wordCount < 150) coachingTips.push(`Under target: add ${150 - wordCount} more words (IELTS Task 1 minimum: 150 words).`);
      if (!/\b(overall|in summary|in general|generally)\b/i.test(lowerProse) && wordCount >= 40) {
        coachingTips.push('Missing Overview: include a clear "Overall," summary paragraph highlighting main trends (key for Band 7+ Task Achievement).');
      }
      if (paragraphs.length < 3 && wordCount >= 80) {
        coachingTips.push('Organise into 3–4 paragraphs: Introduction (paraphrase), Overview, and 1–2 Body Detail paragraphs.');
      }
    } else if (mode === 'ielts_t2') {
      if (wordCount < 250) coachingTips.push(`Under target: add ${250 - wordCount} more words (IELTS Task 2 minimum: 250 words).`);
      if (paragraphs.length < 4 && wordCount >= 120) {
        coachingTips.push(`Only ${paragraphs.length} paragraph(s) detected — aim for 4–5 clear paragraphs (Intro, Body 1, Body 2, Conclusion).`);
      }
      if (!/\b(in conclusion|to conclude|to summarise|to summarize|all in all)\b/i.test(lowerProse) && wordCount >= 180) {
        coachingTips.push('Add a clear concluding paragraph ("In conclusion, ...") restating your thesis.');
      }
    }

    if (academicLinkersUsed.length < 3 && wordCount >= 100) {
      coachingTips.push('Use varied cohesive devices (e.g., "However,", "Furthermore,", "Consequently,", "Whereas").');
    }
    if (simpleStarterCount >= 3) {
      coachingTips.push(`Avoid starting ${simpleStarterCount} sentences with "And / But / So / Also" — switch to formal transitions.`);
    }
    if (complexSentencePct < 30 && sentenceCount >= 4) {
      coachingTips.push(`Complex sentence ratio is ${complexSentencePct}%. Combine ideas using "although", "whereas", "which", or "despite".`);
    }
    if (avgSentenceLength > 0 && avgSentenceLength < 11 && sentenceCount >= 4) {
      coachingTips.push(`Average sentence length is short (${avgSentenceLength}w). Link related ideas for smoother Band 7+ flow.`);
    }

    // Transparent local practice band estimates (for learning guidance, not an official exam score)
    const harperErrorCount = issues.filter((i) => i.source === 'harper' && i.category !== 'style').length;
    const academicIssueCount = issues.filter((i) => i.category === 'academic').length;
    const errorRatePer100 = wordCount > 0 ? (harperErrorCount / wordCount) * 100 : 0;

    let trScore = 6.0;
    if (wordCount >= (targetWords || 120)) trScore += 1.0;
    else if (targetWords > 0 && wordCount < targetWords * 0.7) trScore -= 1.5;
    if (mode === 'ielts_t2' && paragraphs.length >= 4) trScore += 0.5;
    if (mode === 'ielts_t1' && /\boverall\b/i.test(lowerProse)) trScore += 0.5;

    let ccScore = 5.5;
    if (academicLinkersUsed.length >= 2) ccScore += 0.5;
    if (academicLinkersUsed.length >= 4) ccScore += 0.5;
    if (paragraphs.length >= 3) ccScore += 0.5;
    if (simpleStarterCount >= 3) ccScore -= 0.5;

    let lrScore = 5.5;
    if (lexicalDiversityPct >= 62) lrScore += 0.5;
    if (lexicalDiversityPct >= 74) lrScore += 0.5;
    if (academicIssueCount === 0 && wordCount >= 80) lrScore += 0.5;
    else lrScore -= Math.min(1.5, academicIssueCount * 0.25);
    if (repeatedWords.length >= 3) lrScore -= 0.5;

    let graScore = 7.5 - Math.min(3.0, errorRatePer100 * 0.55);
    if (complexSentencePct >= 35 && sentenceCount >= 4) graScore += 0.5;
    if (complexSentencePct >= 55 && sentenceCount >= 4) graScore += 0.5;

    trScore = roundHalfBand(trScore);
    ccScore = roundHalfBand(ccScore);
    lrScore = roundHalfBand(lrScore);
    graScore = roundHalfBand(graScore);
    const estimatedBand = wordCount < 20 ? 0 : roundHalfBand((trScore + ccScore + lrScore + graScore) / 4);

    return {
      wordCount,
      targetWords,
      paragraphCount: paragraphs.length,
      sentenceCount,
      avgSentenceLength,
      complexSentencePct,
      lexicalDiversityPct,
      academicLinkersCount: academicLinkersUsed.length,
      academicLinkersUsed,
      repeatedWords,
      trScore,
      ccScore,
      lrScore,
      graScore,
      estimatedBand,
      coachingTips,
    };
  }
}
