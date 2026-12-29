import type {
  DropdownOption,
  RotaryFocusSuggestion,
  SdgAutoMapResult,
  SdgAutoMapSuggestion,
  SdgMetadata,
} from './types.js';

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Resolves a candidate SDG sub-goal string strictly to an official template option for `sdgNumber`.
 * Guarantees AI suggestions never invent invalid dropdown values.
 */
export function matchOfficialSdgOption(
  sdgs: SdgMetadata[],
  sdgNumber: number,
  candidateText: string
): { sdg: SdgMetadata; option: DropdownOption } | null {
  const sdg = sdgs.find((s) => s.number === sdgNumber);
  if (!sdg || sdg.options.length === 0) return null;

  const clean = candidateText.trim();
  if (!clean) return null;

  // 1. Exact value or displayText match
  const exact = sdg.options.find(
    (o) =>
      o.value.trim().toLowerCase() === clean.toLowerCase() ||
      o.displayText.trim().toLowerCase() === clean.toLowerCase()
  );
  if (exact) return { sdg, option: exact };

  // 2. Sub-goal code prefix match (e.g. "13.1" or "4.7")
  const codeMatch = clean.match(/\b(\d{1,2}\.[0-9a-z]+)\b/i);
  if (codeMatch) {
    const code = codeMatch[1].toLowerCase();
    const byCode = sdg.options.find(
      (o) =>
        o.value.toLowerCase().startsWith(code) ||
        o.displayText.toLowerCase().startsWith(code)
    );
    if (byCode) return { sdg, option: byCode };
  }

  // 3. Normalized substring / token overlap match
  const nCand = norm(clean);
  const candTokens = new Set(nCand.split(' ').filter((t) => t.length > 2));
  let bestOpt: DropdownOption | null = null;
  let bestScore = 0;
  for (const opt of sdg.options) {
    const nOpt = norm(opt.displayText || opt.value);
    if (nOpt.includes(nCand) || nCand.includes(nOpt)) {
      return { sdg, option: opt };
    }
    const optTokens = nOpt.split(' ').filter((t) => t.length > 2);
    let overlap = 0;
    for (const t of optTokens) {
      if (candTokens.has(t)) overlap++;
    }
    const score = optTokens.length > 0 ? overlap / Math.max(optTokens.length, candTokens.size) : 0;
    if (score > bestScore) {
      bestScore = score;
      bestOpt = opt;
    }
  }

  if (bestOpt && bestScore >= 0.35) {
    return { sdg, option: bestOpt };
  }
  return { sdg, option: sdg.options[0] };
}

/**
 * Resolves a candidate Rotary Focus Area strictly to an official template option.
 */
export function matchOfficialRotaryOption(
  rotaryOptions: DropdownOption[],
  candidateText: string
): DropdownOption | null {
  const clean = candidateText.trim();
  if (!clean || rotaryOptions.length === 0) return null;

  const exact = rotaryOptions.find(
    (o) =>
      o.value.trim().toLowerCase() === clean.toLowerCase() ||
      o.displayText.trim().toLowerCase() === clean.toLowerCase()
  );
  if (exact) return exact;

  const nCand = norm(clean);
  for (const opt of rotaryOptions) {
    const nOpt = norm(opt.displayText || opt.value);
    if (nOpt.includes(nCand) || nCand.includes(nOpt)) return opt;
  }

  const candTokens = new Set(nCand.split(' ').filter((t) => t.length > 2));
  let best: DropdownOption | null = null;
  let bestOverlap = 0;
  for (const opt of rotaryOptions) {
    const optTokens = norm(opt.displayText || opt.value).split(' ').filter((t) => t.length > 2);
    let overlap = 0;
    for (const t of optTokens) {
      if (candTokens.has(t)) overlap++;
    }
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = opt;
    }
  }
  return bestOverlap >= 1 ? best : null;
}

const SDG_KEYWORDS: Record<number, { words: string[]; labelHint: string }> = {
  1: { words: ['poverty', 'poor', 'charity', 'donation', 'underprivileged', 'relief', 'shelter', 'orphanage', 'essential'], labelHint: 'supports vulnerable or low-income communities' },
  2: { words: ['hunger', 'food', 'meal', 'nutrition', 'dry ration', 'feeding', 'agriculture', 'garden', 'farming'], labelHint: 'addresses food security or nutrition needs' },
  3: { words: ['health', 'blood', 'medical', 'mental', 'wellness', 'cancer', 'clinic', 'hospital', 'fitness', 'first aid', 'hygiene', 'well-being', 'awareness'], labelHint: 'promotes physical or mental health and well-being' },
  4: { words: ['education', 'school', 'student', 'literacy', 'workshop', 'seminar', 'training', 'book', 'library', 'scholarship', 'career', 'learning', 'skill', 'university', 'tutor'], labelHint: 'advances education, literacy, or skill development' },
  5: { words: ['women', 'gender', 'girl', 'female', 'menstrual', 'sanitary', 'empowerment', 'equality', 'pink'], labelHint: 'promotes gender equality or women empowerment' },
  6: { words: ['water', 'sanitation', 'hygiene', 'wash', 'clean water', 'drinking', 'filter', 'toilet'], labelHint: 'improves access to clean water or sanitation' },
  7: { words: ['energy', 'solar', 'renewable', 'electricity', 'power'], labelHint: 'supports clean or sustainable energy awareness' },
  8: { words: ['entrepreneur', 'career', 'employment', 'job', 'cv', 'resume', 'interview', 'economic', 'business', 'professional', 'leadership', 'startup'], labelHint: 'builds employability, entrepreneurship, or economic skills' },
  9: { words: ['innovation', 'technology', 'tech', 'coding', 'hackathon', 'ai', 'digital', 'infrastructure', 'robotics', 'software'], labelHint: 'fosters innovation, digital skills, or technology' },
  10: { words: ['inclusion', 'disability', 'special needs', 'elderly', 'equal', 'marginalized', 'accessibility', 'diversity'], labelHint: 'reduces inequalities and supports inclusion' },
  11: { words: ['city', 'community', 'campus', 'urban', 'cleanup', 'clean-up', 'public space', 'heritage', 'safe', 'traffic'], labelHint: 'strengthens sustainable, clean, and safe communities' },
  12: { words: ['recycle', 'recycling', 'waste', 'plastic', 'zero-waste', 'compost', 'reusable', 'sustainable', 'upcycle', 'eco'], labelHint: 'promotes responsible consumption, recycling, or waste reduction' },
  13: { words: ['climate', 'carbon', 'green', 'eco', 'environment', 'global warming', 'disaster', 'resilience'], labelHint: 'drives climate action and environmental awareness' },
  14: { words: ['beach', 'ocean', 'marine', 'coastal', 'sea', 'reef', 'river', 'aquatic'], labelHint: 'protects marine and coastal ecosystems' },
  15: { words: ['tree', 'planting', 'forest', 'biodiversity', 'wildlife', 'animal', 'stray', 'dog', 'mangrove', 'land', 'soil', 'garden'], labelHint: 'protects terrestrial ecosystems, trees, or wildlife' },
  16: { words: ['peace', 'ethics', 'justice', 'rights', 'civic', 'governance', 'leadership', 'fellowship', 'conflict', 'law'], labelHint: 'promotes peace, civic engagement, or ethical institutions' },
  17: { words: ['partner', 'collaboration', 'joint', 'inter-club', 'district', 'twinning', 'international', 'sponsor', 'coalition'], labelHint: 'builds multi-club or stakeholder partnerships for shared impact' },
};

const ROTARY_KEYWORDS: Array<{ match: string; words: string[]; reason: string }> = [
  { match: 'peace', words: ['peace', 'fellowship', 'international', 'conflict', 'cultural', 'harmony', 'twinning', 'debate', 'civic'], reason: 'Fosters understanding, fellowship, or peaceful dialogue.' },
  { match: 'disease', words: ['health', 'blood', 'medical', 'cancer', 'mental', 'wellness', 'clinic', 'screening', 'pink', 'hygiene', 'doctor'], reason: 'Directly supports health awareness, screening, or disease prevention.' },
  { match: 'water', words: ['water', 'sanitation', 'hygiene', 'wash', 'menstrual', 'filter', 'clean water'], reason: 'Improves clean water, sanitation, or community hygiene.' },
  { match: 'maternal', words: ['mother', 'maternal', 'child', 'children', 'kids', 'orphanage', 'pediatric', 'infant', 'youth'], reason: 'Supports the health and welfare of mothers or children.' },
  { match: 'education', words: ['education', 'school', 'student', 'literacy', 'book', 'workshop', 'seminar', 'training', 'career', 'learning', 'scholarship'], reason: 'Expands education, literacy, or practical youth learning.' },
  { match: 'economic', words: ['economic', 'community', 'entrepreneur', 'career', 'job', 'poverty', 'donation', 'relief', 'charity', 'livelihood', 'professional'], reason: 'Strengthens local community well-being or economic opportunity.' },
  { match: 'environment', words: ['environment', 'eco', 'green', 'tree', 'beach', 'cleanup', 'recycle', 'waste', 'plastic', 'climate', 'sustainability', 'planting'], reason: 'Protects the environment through conservation, cleanup, or sustainability.' },
];

/**
 * Deterministic local/offline SDG & Rotary Focus recommender used both as an offline fallback
 * and for fast validation testing.
 */
export function heuristicAutoMapSdgsAndRotary(
  combinedText: string,
  sdgs: SdgMetadata[],
  rotaryOptions: DropdownOption[]
): SdgAutoMapResult {
  const lower = combinedText.toLowerCase();

  // Score SDGs 1..17
  const scoredSdgs: Array<{ sdg: SdgMetadata; score: number; matchedWord: string; hint: string }> = [];
  for (const sdg of sdgs) {
    const cfg = SDG_KEYWORDS[sdg.number];
    if (!cfg || sdg.options.length === 0) continue;
    let score = 0;
    let firstWord = '';
    for (const w of cfg.words) {
      if (lower.includes(w)) {
        score += w.length >= 6 ? 2 : 1;
        if (!firstWord) firstWord = w;
      }
    }
    if (score > 0) {
      scoredSdgs.push({ sdg, score, matchedWord: firstWord, hint: cfg.labelHint });
    }
  }
  scoredSdgs.sort((a, b) => b.score - a.score);

  const sdgSuggestions: SdgAutoMapSuggestion[] = scoredSdgs.slice(0, 5).map((entry) => {
    // Pick best matching sub-goal option for this SDG by keyword overlap with combinedText
    let bestOpt = entry.sdg.options[0];
    let bestOptScore = -1;
    const textTokens = new Set(norm(combinedText).split(' ').filter((t) => t.length > 3));
    for (const opt of entry.sdg.options) {
      const optTokens = norm(opt.displayText || opt.value).split(' ').filter((t) => t.length > 3);
      let hits = 0;
      for (const t of optTokens) {
        if (textTokens.has(t)) hits++;
      }
      if (hits > bestOptScore) {
        bestOptScore = hits;
        bestOpt = opt;
      }
    }
    return {
      sdgNumber: entry.sdg.number,
      sdgLabel: entry.sdg.label,
      mainGoal: entry.sdg.mainGoal,
      subGoalValue: bestOpt.value,
      reason: `Matched "${entry.matchedWord}" in your report — ${entry.hint}.`,
      confidence: entry.score >= 3 ? 'high' : 'medium',
    };
  });

  // Score Rotary Focus Areas
  const scoredRotary: Array<{ opt: DropdownOption; score: number; reason: string }> = [];
  for (const rcfg of ROTARY_KEYWORDS) {
    let score = 0;
    for (const w of rcfg.words) {
      if (lower.includes(w)) score += w.length >= 6 ? 2 : 1;
    }
    if (score > 0) {
      const opt = matchOfficialRotaryOption(rotaryOptions, rcfg.match);
      if (opt && !scoredRotary.some((x) => x.opt.value === opt.value)) {
        scoredRotary.push({ opt, score, reason: rcfg.reason });
      }
    }
  }
  scoredRotary.sort((a, b) => b.score - a.score);

  const rotarySuggestions: RotaryFocusSuggestion[] = scoredRotary.slice(0, 3).map((r) => ({
    value: r.opt.value,
    reason: r.reason,
  }));

  return {
    sdgs: sdgSuggestions,
    rotaryFocusAreas: rotarySuggestions,
    summaryNote:
      sdgSuggestions.length > 0
        ? `Identified ${sdgSuggestions.length} UN SDG sub-goal(s) and ${rotarySuggestions.length} Rotary Focus Area(s) from your project details.`
        : 'Add more detail to Project Description or Objectives so relevant SDGs can be detected accurately.',
    source: 'heuristic',
  };
}
