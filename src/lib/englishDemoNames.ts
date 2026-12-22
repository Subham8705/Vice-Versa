/**
 * Compact offline common-English first-name candidate corrector for MedASR.
 *
 * Design:
 * - Zero network requests, zero third-party downloads; bundled as a static asset in the PWA build.
 * - Uses a compact ~270+ common English first-name vocabulary grouped by canonical spelling pairs
 *   with phonetic-skeleton + Damerau-Levenshtein candidate ranking.
 * - Handles small insertions, deletions, substitutions, transpositions, and split syllables
 *   ("Scar let" -> "Scarlet", "Jess ica" -> "Jessica", "starlet" -> "Scarlet", "jesika" -> "Jessica").
 * - Applies strictly in patient-name context — never medications, doses, units, routes, times,
 *   complaints, or negations.
 * - Clinical words, drug-like terms, short fragments (<= 2 chars), and close ties remain verbatim
 *   so no fake identity is invented.
 * - Indian-name and multi-accent recognition remain future work; toggle
 *   `ENABLE_ENGLISH_DEMO_NAME_AUTOCORRECT` to `false` to disable.
 */
export const ENABLE_ENGLISH_DEMO_NAME_AUTOCORRECT = true;

export interface EnglishDemoNameResolution {
  recognizedName: string;
  proposedName: string;
  corrected: boolean;
  uncertain: boolean;
  reason: string | null;
}

/**
 * Compact common English first-name clusters (primary followed by optional close spelling aliases
 * separated by ':') unpacked once at module initialization.
 */
const COMPACT_NAME_CLUSTERS =
  'Aaron,Abigail,Adam,Adrian,Alan:Allan:Allen,Albert,Alex,Alexander,Alexis,Alice,Alicia,Allison:Alison,' +
  'Amanda,Amber,Amelia,Amy,Andrea,Andrew,Angela,Anna:Anne,Anthony,Arthur,Ashley,Audrey,Austin,' +
  'Barbara,Barry,Benjamin,Beth:Bethany,Beverly,Billy,Blake,Bobby,Bradley,Brandon,Brenda,Brett,Brian:Bryan,Brianna,Brooke,Bruce,' +
  'Caleb,Cameron,Carl:Karl,Carol,Caroline,Carolyn,Carrie,Carter,Casey,Catherine:Katherine:Kathryn,Chad,Charles,Charlotte,' +
  'Chelsea,Cheryl,Chloe,Christian,Christina,Christine,Christopher,Cindy,Claire:Clare,Cody,Cole,Colin,Connie,Connor,Cooper,Courtney,Craig,Crystal,Curtis,Cynthia,' +
  'Dale,Dana,Daniel,Danielle,Darlene,Darren,David,Dawn,Dean,Debbie:Debra,Deborah,Denise,Dennis,Derek,Devon,Diana,Diane,Dominic,Donald,Donna,Doris,Dorothy,Douglas,Drew,Dustin,Dylan,' +
  'Edward,Edwin,Eileen,Elaine,Eleanor,Elena,Eli,Elias,Elijah,Elizabeth,Ella,Ellen,Elliot:Elliott,Emily,Emma,Eric:Erik,Erica:Erika,Erin,Ernest,Esther,Ethan,Eugene,Eva,Evan,Evelyn,' +
  'Faith,Felicia,Felix,Fiona,Florence,Floyd,Frances,Francis,Frank,Fred,Frederick,' +
  'Gabriel,Gail,Gary,Gavin,George,Gerald,Gina,Gloria,Grace,Graham,Grant,Gregory,' +
  'Hannah:Hanna,Harold,Harper,Harriet,Harry,Harvey,Hayley:Haley,Hazel,Heather,Heidi,Helen,Henry,Herbert,Herman,Holly,Hope,Howard,Hugh,Hunter,' +
  'Ian,Irene,Iris,Isaac,Isabel:Isabella,Ivan,' +
  'Jack,Jacob,Jacqueline,Jade,Jake,James,Jamie,Jane,Janet,Janice,Jared,Jason,Jasper,Jay,Jean,Jeffrey:Jeffery,Jenna,Jennifer,Jeremy,Jerome,Jerry,Jesse,Jessica,Jill,Jimmy,Joan,Joanna:Joanne,Jodi,Joel,John:Jon,Jonathan,Jordan,Joseph,Joshua,Joy,Joyce,Judith,Judy,Julia,Julian,Julie,June,Justin,' +
  'Karen,Katie,Kayla,Keith,Kelly,Kelsey,Kenneth,Kenny,Kent,Kerry,Kevin,Kimberly,Kirk,Kristen:Kristin:Kirsten,Kristina,Kyle,' +
  'Lance,Larry,Laura,Lauren,Laurie,Lawrence,Leah,Lee,Leo,Leon,Leonard,Leslie,Lester,Lewis,Liam,Lillian,Lily,Linda,Lindsay:Lindsey,Lisa,Lloyd,Logan,Lois,Lori,Lorraine,Louis,Louise,Lucas,Lucy,Luke,Lydia,Lynn,' +
  'Mackenzie,Madeline,Madison,Maggie,Malcolm,Mandy,Marcus,Margaret,Maria,Marie,Marilyn,Mario,Marion,Mark:Marc,Marlene,Marsha,Martha,Martin,Marvin,Mary,Mason,Matthew,Maureen,Megan,Melanie,Melinda,Melissa,Melody,Melvin,Michael,Michelle,Miles,Miranda,Miriam,Misty,Mitchell,Molly,Mona,Monica,Morgan,Morris,' +
  'Nancy,Naomi,Natalie,Natasha,Nathan,Nathaniel,Neil,Nelson,Nicholas,Nicole,Nina,Noah,Nolan,Nora,Norma,Norman,' +
  'Oliver,Olivia,Omar,Oscar,Owen,' +
  'Paige,Pamela,Patricia,Patrick,Paul,Paula,Pauline,Peggy,Penny,Peter,Philip:Phillip,Phyllis,Preston,Priscilla,' +
  'Rachel:Rachael,Ralph,Ramona,Randall,Randy,Raymond,Rebecca,Regina,Renee,Rhonda,Richard,Ricky,Rita,Robert,Roberta,Robin,Rodney,Roger,Roland,Ronald,Rosa,Rose,Rosemary,Ross,Roy,Ruby,Russell,Ruth,Ryan,' +
  'Sabrina,Sadie,Sally,Samantha,Samuel,Sandra,Sarah:Sara,Savannah,Scarlet:Scarlett,Scott,Sean:Shawn:Shaun,Sebastian,Selena:Serena,Seth,Shane,Shannon,Sharon,Sheila,Shelby,Shelly,Sherry,Shirley,Sierra,Simon,Simone,Sophia:Sophie,Spencer,Stacey:Stacy,Stanley,Stella,Stephanie,Stephen:Steven,Steve,Stewart:Stuart,Summer,Susan,Suzanne,Sydney,Sylvia,' +
  'Tabitha,Tamara,Tammy,Tanya,Tara,Taylor,Teresa:Theresa,Thomas,Tiffany,Timothy,Tina,Todd,Tommy,Tony,Tonya,Tracy:Traci,Travis,Trevor,Trisha:Tricia,Troy,Tyler,' +
  'Valerie,Vanessa,Vera,Verna,Veronica,Vicki:Vicky:Vickie,Victor,Victoria,Vincent,Virginia,Vivian,' +
  'Wade,Wallace,Walter,Wanda,Warren,Wayne,Wendy,Wesley,Whitney,William,Willie,Wilma,Winston,Wyatt,' +
  'Yolanda,Yvonne,Zachary,Zoe';

interface NameCandidate {
  name: string;
  cluster: string;
  lower: string;
  vowelApprox: string;
  phonetic: string;
}

const PRECOMPUTED_CANDIDATES: NameCandidate[] = [];
const EXACT_NAME_LOOKUP = new Map<string, string>();

for (const group of COMPACT_NAME_CLUSTERS.split(',')) {
  const variants = group.split(':').filter(Boolean);
  if (variants.length === 0) continue;
  const clusterKey = variants[0].toLowerCase();
  for (const name of variants) {
    const lower = name.toLowerCase();
    EXACT_NAME_LOOKUP.set(lower, name);
    PRECOMPUTED_CANDIDATES.push({
      name,
      cluster: clusterKey,
      lower,
      vowelApprox: toVowelApprox(name),
      phonetic: phoneticSkeleton(name),
    });
  }
}

/** High-signal single-token ASR variants that should resolve cleanly without hesitation. */
const UNAMBIGUOUS_ASR_EXACT_VARIANTS: Record<string, string> = {
  stive: 'Steve',
  steef: 'Steve',
  steave: 'Steve',
  stev: 'Steve',
  skarlet: 'Scarlet',
  scarlat: 'Scarlet',
  skarleth: 'Scarlet',
  starlet: 'Scarlet',
  jhon: 'John',
  gennifer: 'Jennifer',
  genefer: 'Jennifer',
  jenifer: 'Jennifer',
  jenifar: 'Jennifer',
  jennifar: 'Jennifer',
  jesika: 'Jessica',
  jessika: 'Jessica',
  jassica: 'Jessica',
  gessica: 'Jessica',
  yesica: 'Jessica',
  yessica: 'Jessica',
};

/**
 * Common clinical/symptom/non-name words that must NEVER be coerced into patient names.
 */
const CLINICAL_OR_AMBIGUOUS_NON_NAME_WORDS = new Set([
  'serum',
  'saline',
  'tablet',
  'tablets',
  'capsule',
  'capsules',
  'vial',
  'ampoule',
  'bolus',
  'dose',
  'doses',
  'oxygen',
  'infusion',
  'injection',
  'nebulizer',
  'neb',
  'inhaler',
  'patient',
  'details',
  'treatment',
  'medication',
  'complaint',
  'chest',
  'pain',
  'breathing',
  'cough',
  'fever',
  'bleeding',
  'trauma',
  'fracture',
  'seizure',
  'asthma',
  'nausea',
  'vomiting',
  'dizziness',
  'male',
  'female',
  'unknown',
  'none',
  'negative',
  'normal',
  'stable',
  'alert',
  'voice',
  'midazolam',
  'albuterol',
  'salbutamol',
  'aspirin',
  'epinephrine',
  'adrenaline',
  'cetirizine',
  'naloxone',
  'morphine',
  'fentanyl',
  'glucose',
  'paracetamol',
]);

function toVowelApprox(word: string): string {
  let s = word
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/x/g, 'ks')
    .replace(/ph/g, 'f')
    .replace(/ch(?=[rl])/g, 'k')
    .replace(/(?:sh|ch)/g, 'X')
    .replace(/th/g, 'T')
    .replace(/ck/g, 'k')
    .replace(/g(?=[eiy])/g, 'j')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/y/g, 'i')
    .replace(/(?:aw|au|oh|oo)/g, 'o')
    .replace(/oa/g, 'ou')
    .replace(/(?:ee|ea|ie|ei)/g, 'i')
    .replace(/(?:ai|ay|ey)/g, 'e')
    .replace(/(?<=[aeou])w/g, '')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/([a-zA-Z])\1+/g, '$1');
  if (s.length >= 4 && s.endsWith('e')) {
    s = s.slice(0, -1);
  }
  return s;
}

function phoneticSkeleton(word: string): string {
  let clean = word
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/x/g, 'ks')
    .replace(/ph/g, 'f')
    .replace(/ch(?=[rl])/g, 'k')
    .replace(/(?:sh|ch)/g, 'X')
    .replace(/th/g, 'T')
    .replace(/ck/g, 'k')
    .replace(/g(?=[eiy])/g, 'j')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/(?<=[aeou])w/g, '')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/([a-zA-Z])\1+/g, '$1');

  if (clean.length >= 4 && clean.endsWith('e')) {
    clean = clean.slice(0, -1);
  }
  if (!clean) return '';
  return clean.charAt(0) + clean.slice(1).replace(/[aeiouh]/g, '');
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

interface SingleTokenResolution {
  proposed: string;
  corrected: boolean;
  uncertain: boolean;
}

function resolveSingleFirstNameToken(rawTok: string): SingleTokenResolution {
  const cleaned = rawTok.trim().replace(/^[^a-zA-Z]+|[^a-zA-Z'-]+$/g, '');
  const lower = cleaned.toLowerCase().replace(/[^a-z]/g, '');

  if (!lower || lower.length <= 2 || CLINICAL_OR_AMBIGUOUS_NON_NAME_WORDS.has(lower)) {
    return { proposed: rawTok.trim(), corrected: false, uncertain: true };
  }

  const exact = EXACT_NAME_LOOKUP.get(lower);
  if (exact) {
    return {
      proposed: exact,
      corrected: false,
      uncertain: false,
    };
  }

  const directVariant = UNAMBIGUOUS_ASR_EXACT_VARIANTS[lower];
  if (directVariant) {
    return {
      proposed: directVariant,
      corrected: directVariant.toLowerCase() !== lower,
      uncertain: false,
    };
  }

  const inputPh = phoneticSkeleton(lower);
  const inputVowel = toVowelApprox(lower);
  const clusterBest = new Map<string, { name: string; score: number }>();

  for (const cand of PRECOMPUTED_CANDIDATES) {
    const maxLen = Math.max(lower.length, cand.lower.length);
    const dl = damerauLevenshtein(lower, cand.lower);
    const maxAllowedDl = cand.lower.length >= 9 ? 4 : cand.lower.length >= 7 ? 3 : 2;
    if (dl > maxAllowedDl) continue;

    const phDist = damerauLevenshtein(inputPh, cand.phonetic);
    if (dl === 4 && phDist > 1) continue;
    const phMax = Math.max(1, inputPh.length, cand.phonetic.length);
    const vDist = damerauLevenshtein(inputVowel, cand.vowelApprox);
    const vMax = Math.max(1, inputVowel.length, cand.vowelApprox.length);
    const charSim = 1 - dl / maxLen;
    const vowelSim = 1 - vDist / vMax;
    const phSim = 1 - phDist / phMax;
    const sameInitialBonus = inputPh.charAt(0) === cand.phonetic.charAt(0) ? 0.13 : 0;
    const score = charSim * 0.38 + vowelSim * 0.30 + phSim * 0.32 + sameInitialBonus;

    const prev = clusterBest.get(cand.cluster);
    if (!prev || score > prev.score) {
      clusterBest.set(cand.cluster, { name: cand.name, score });
    }
  }

  const ranked = Array.from(clusterBest.values()).sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const second = ranked[1];

  if (!best) {
    return { proposed: rawTok.trim(), corrected: false, uncertain: false };
  }

  const margin = second ? best.score - second.score : 1;
  if (best.score >= 0.78 && margin >= 0.068) {
    return {
      proposed: best.name,
      corrected: best.name.toLowerCase() !== lower,
      uncertain: false,
    };
  }

  return {
    proposed: rawTok.trim(),
    corrected: false,
    uncertain: true,
  };
}

function capitalizeWord(w: string): string {
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : w;
}

/**
 * Conservatively resolves an ASR-recognized patient name for the English demo.
 * Also repairs accidental single-space splits inside a first name (e.g. "Scar let", "Jess ica")
 * while keeping multi-word first+last names and non-vocabulary names intact.
 */
export function resolveEnglishDemoPatientName(rawName: string): EnglishDemoNameResolution {
  const recognized = rawName
    .trim()
    .replace(/^[\s,;:.!?"'()[\]-]+|[\s,;:.!?"'()[\]-]+$/g, '');
  if (!recognized || !ENABLE_ENGLISH_DEMO_NAME_AUTOCORRECT) {
    return {
      recognizedName: recognized,
      proposedName: recognized,
      corrected: false,
      uncertain: false,
      reason: null,
    };
  }

  const parts = recognized.split(/\s+/).filter(Boolean);
  const firstLower = parts[0].toLowerCase().replace(/[^a-z]/g, '');

  // Handle split-syllable ASR glitch on a first name (e.g. "Scar let" -> "Scarlet", "Jess ica" -> "Jessica")
  // only when parts[0] isn't already a valid exact vocabulary name.
  if (parts.length >= 2 && !EXACT_NAME_LOOKUP.has(firstLower)) {
    const joinedFirstTwo = (parts[0] + parts[1]).replace(/[^a-zA-Z]/g, '');
    if (joinedFirstTwo.length >= 4) {
      const joinedRes = resolveSingleFirstNameToken(joinedFirstTwo);
      if (!joinedRes.uncertain && EXACT_NAME_LOOKUP.has(joinedRes.proposed.toLowerCase())) {
        const rest = parts.slice(2).map(capitalizeWord);
        const proposedJoined = [joinedRes.proposed, ...rest].join(' ').trim();
        return {
          recognizedName: recognized,
          proposedName: proposedJoined,
          corrected: proposedJoined.toLowerCase() !== recognized.toLowerCase(),
          uncertain: false,
          reason: null,
        };
      }
    }
  }

  const firstRes = resolveSingleFirstNameToken(parts[0]);

  if (firstRes.uncertain) {
    return {
      recognizedName: recognized,
      proposedName: recognized,
      corrected: false,
      uncertain: true,
      reason: `Recognized name "${recognized}" is ambiguous or clinical-sounding — kept verbatim; edit if needed or leave unidentified.`,
    };
  }

  const surnameRest = parts.slice(1).map(capitalizeWord);
  const proposedName = [firstRes.proposed, ...surnameRest].join(' ').trim();
  const corrected =
    firstRes.corrected || proposedName.toLowerCase() !== recognized.toLowerCase();

  return {
    recognizedName: recognized,
    proposedName,
    corrected,
    uncertain: false,
    reason: null,
  };
}
