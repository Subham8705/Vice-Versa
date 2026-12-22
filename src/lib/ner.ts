import type {
  ExtractedInterventionItem,
  ExtractedRecord,
  MedReason,
  MedRoute,
  MedUnit,
  UnassignedQuantity,
} from './types';
import {
  QUANTITY_WITH_UNIT_REGEX,
  extractNote,
  inferProcedureReason,
  normalizeDoseUnitSpan,
  normalizeDrugName,
  normalizeProcedureName,
  normalizeReasonSpan,
  normalizeRouteSpan,
} from './extract';
import {
  extractNegatedAndAllergyDrugs,
  findAllIndianDrugMatches,
  matchIndianDrugDictionary,
} from '../data/indianDrugDictionary';
import { stripVerifiedNonSpeechTags } from './transcriptSanitizer';

export type NEREngineType = 'onnx' | 'fallback' | 'transformers-quantized' | 'clinical-rule-hybrid';
export type NERModelStatus = 'idle' | 'loading' | 'cached' | 'ready' | 'fallback';

import type { EntityTag } from './types';
export type { EntityTag };

export interface NERToken {
  text: string;
  tag: EntityTag;
  confidence: number;
}

export interface GlinerEntitySpan {
  spanText: string;
  start: number;
  end: number;
  label: string;
  score: number;
}

export interface ExtractedNERResult {
  drug: string | null;
  brandSpoken?: string;
  drugCode?: string;
  dose: number | null;
  unit: MedUnit | null;
  doseFromBrand?: boolean;
  route: MedRoute | null;
  reason: MedReason | null;
  administeredAt: string; // ISO 8601
  capturedAt: string; // ISO 8601
  rawText: string;
  timeType: 'just_now' | 'relative' | 'explicit' | 'default_now';
  engine: NEREngineType;
  modelName: string;
  latencyMs: number;
  confidence: {
    drug: number;
    dose: number;
    route: number;
    reason: number;
    overall: number;
  };
  tokens: NERToken[];
  isProcedure: boolean;
  procedureName: string | null;
  additionalDetails?: string;
  negatedAlerts?: string[];
  items?: ExtractedInterventionItem[];
  unassignedQuantities?: UnassignedQuantity[];
  extractedFields: {
    drug: boolean;
    dose: boolean;
    unit: boolean;
    route: boolean;
    reason: boolean;
    time: boolean;
  };
}

type WorkerOutMessage =
  | { type: 'status'; status: 'loading'; modelName: string }
  | { type: 'ready'; modelName: string }
  | { type: 'fallback'; reason: string }
  | {
      type: 'result';
      requestId: number;
      engine: 'onnx' | 'fallback';
      modelName: string;
      entities: GlinerEntitySpan[];
      latencyMs: number;
    };

const GLINER_MODEL_NAME = 'onnx-community/gliner_small-v2.1';
const LOCAL_FALLBACK_NAME = 'Local Clinical Parser (Fallback)';

let nerWorkerInstance: Worker | null = null;
let initStarted = false;
let currentStatus: NERModelStatus = 'idle';
let currentProgress = 0;
let statusMessage = 'Clinical data is processed and stored securely on this device.';
let activeModelName = GLINER_MODEL_NAME;
let nextRequestId = 1;

const pendingPreloadResolvers: Array<(ready: boolean) => void> = [];
const pendingExtractions = new Map<
  number,
  {
    resolve: (res: {
      engine: 'onnx' | 'fallback';
      modelName: string;
      entities: GlinerEntitySpan[];
      latencyMs: number;
    }) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

const statusListeners = new Set<(status: NERModelStatus, progress: number, message: string) => void>();

export function subscribeNERStatus(
  cb: (status: NERModelStatus, progress: number, message: string) => void
) {
  statusListeners.add(cb);
  cb(currentStatus, currentProgress, statusMessage);
  return () => {
    statusListeners.delete(cb);
  };
}

function notifyStatus(status: NERModelStatus, progress: number, msg: string) {
  currentStatus = status;
  currentProgress = progress;
  statusMessage = msg;
  statusListeners.forEach((fn) => fn(status, progress, msg));
}

export function getNERStatus() {
  return {
    status: currentStatus,
    progress: currentProgress,
    message: statusMessage,
    modelName: activeModelName,
    isReady: currentStatus === 'ready',
    isFallback: currentStatus === 'fallback',
  };
}

function ensureNERWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }

  if (!nerWorkerInstance) {
    try {
      nerWorkerInstance = new Worker(new URL('../workers/nerWorker.ts', import.meta.url), {
        type: 'module',
      });

      nerWorkerInstance.addEventListener('message', (event: MessageEvent<WorkerOutMessage>) => {
        const msg = event.data;
        if (!msg) return;

        if (msg.type === 'status') {
          activeModelName = msg.modelName || GLINER_MODEL_NAME;
          notifyStatus('loading', 35, 'Loading on-device GLiNER clinical extractor...');
          return;
        }

        if (msg.type === 'ready') {
          activeModelName = msg.modelName || GLINER_MODEL_NAME;
          notifyStatus('ready', 100, 'On-device clinical extractor ready.');
          while (pendingPreloadResolvers.length > 0) {
            pendingPreloadResolvers.shift()?.(true);
          }
          return;
        }

        if (msg.type === 'fallback') {
          notifyStatus('fallback', 100, 'Local clinical parser active.');
          while (pendingPreloadResolvers.length > 0) {
            pendingPreloadResolvers.shift()?.(false);
          }
          return;
        }

        if (msg.type === 'result') {
          const pending = pendingExtractions.get(msg.requestId);
          if (pending) {
            clearTimeout(pending.timer);
            pendingExtractions.delete(msg.requestId);
            pending.resolve({
              engine: msg.engine,
              modelName: msg.modelName,
              entities: msg.entities || [],
              latencyMs: msg.latencyMs,
            });
          }
        }
      });

      nerWorkerInstance.addEventListener('error', (err) => {
        console.warn('[F2R GLiNER ONNX] Worker error, activating fallback:', err.message);
        notifyStatus('fallback', 100, 'Local clinical parser active.');
        while (pendingPreloadResolvers.length > 0) {
          pendingPreloadResolvers.shift()?.(false);
        }
        for (const [reqId, pending] of pendingExtractions.entries()) {
          clearTimeout(pending.timer);
          pending.resolve({
            engine: 'fallback',
            modelName: LOCAL_FALLBACK_NAME,
            entities: [],
            latencyMs: 1,
          });
          pendingExtractions.delete(reqId);
        }
      });
    } catch (err) {
      console.warn('[F2R GLiNER ONNX] Unable to start Web Worker, using fallback:', err);
      return null;
    }
  }

  return nerWorkerInstance;
}

/**
 * Quietly preloads & caches the INT8 GLiNER ONNX model inside a background Web Worker.
 * Never blocks UI interaction and safely falls back to the local clinical parser.
 */
export async function initNERPipeline(): Promise<boolean> {
  if (currentStatus === 'ready') return true;
  if (currentStatus === 'fallback') return false;

  const worker = ensureNERWorker();
  if (!worker) {
    notifyStatus('fallback', 100, 'Local clinical parser active.');
    return false;
  }

  return new Promise<boolean>((resolve) => {
    pendingPreloadResolvers.push(resolve);
    if (!initStarted) {
      initStarted = true;
      notifyStatus('loading', 15, 'Preparing clinical extractor in background...');
      worker.postMessage({ type: 'preload' });
    }
  });
}

function runWorkerInference(
  text: string,
  timeoutMs: number = 4000
): Promise<{
  engine: 'onnx' | 'fallback';
  modelName: string;
  entities: GlinerEntitySpan[];
  latencyMs: number;
}> {
  const worker = ensureNERWorker();
  if (!worker) {
    return Promise.resolve({
      engine: 'fallback',
      modelName: LOCAL_FALLBACK_NAME,
      entities: [],
      latencyMs: 1,
    });
  }

  const requestId = nextRequestId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingExtractions.delete(requestId);
      resolve({
        engine: 'fallback',
        modelName: LOCAL_FALLBACK_NAME,
        entities: [],
        latencyMs: timeoutMs,
      });
    }, timeoutMs);

    pendingExtractions.set(requestId, { resolve, timer });
    worker.postMessage({ type: 'extract', requestId, text });
  });
}

function toTitleCase(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

function pickTopEntity(entities: GlinerEntitySpan[], labels: string[]): GlinerEntitySpan | null {
  const matching = entities
    .filter((e) => labels.includes(e.label.toLowerCase()) && e.spanText.trim().length > 0)
    .sort((a, b) => b.score - a.score);
  return matching[0] || null;
}

/**
 * Merges GLiNER ONNX zero-shot entity spans cleanly with deterministic clinical normalization
 * and preserves non-drug procedure safeguards (blank Dose/Route for CPR, tourniquet, etc.).
 */
export function mergeGlinerSpans(
  text: string,
  entities: GlinerEntitySpan[],
  baseResult: ExtractedRecord
): ExtractedRecord {
  if (!entities || entities.length === 0) {
    return baseResult;
  }

  // If the entire note is an allergy/negated medication statement with no active administered entry,
  // never let zero-shot spans turn an allergy/denied drug into an administered medication or procedure.
  const negationCheck = extractNegatedAndAllergyDrugs(text);
  const hasNegatedAlerts = negationCheck.negatedAlerts.length > 0;
  if (hasNegatedAlerts && !baseResult.drug && !baseResult.isProcedure) {
    return baseResult;
  }

  // Exclude GLiNER spans that belong solely to a negated clause
  const activeTextLower = negationCheck.cleanedText.toLowerCase();
  const safeEntities = hasNegatedAlerts
    ? entities.filter((e) => activeTextLower.includes(e.spanText.trim().toLowerCase()))
    : entities;

  const medSpan = pickTopEntity(safeEntities, ['medication']);
  const procSpan = pickTopEntity(safeEntities, ['medical procedure']);
  const doseSpan = pickTopEntity(safeEntities, ['dosage']);
  const routeSpan = pickTopEntity(safeEntities, ['administration route']);
  const reasonSpan = pickTopEntity(safeEntities, ['medical condition', 'symptom']);

  let drug = baseResult.drug;
  let brandSpoken = baseResult.brandSpoken;
  let drugCode = baseResult.drugCode;
  let isProcedure = Boolean(baseResult.isProcedure);
  let procedureName = baseResult.procedureName || null;

  // Prefer explicit Indian Brand / Clinical lexicon normalization, or accept unseen GLiNER medication/procedure spans
  if (!drug && medSpan) {
    const procAlias = normalizeProcedureName(medSpan.spanText);
    if (procAlias) {
      isProcedure = true;
      procedureName = procAlias;
    } else {
      const dictMatch = matchIndianDrugDictionary(medSpan.spanText);
      if (dictMatch) {
        drug = dictMatch.entry.generic;
        brandSpoken = dictMatch.brandSpoken;
        drugCode = dictMatch.entry.drugCode;
      } else {
        drug = normalizeDrugName(medSpan.spanText) || toTitleCase(medSpan.spanText);
      }
      isProcedure = false;
      procedureName = null;
    }
  } else if (!drug && !normalizeProcedureName(text) && procSpan) {
    isProcedure = true;
    procedureName = normalizeProcedureName(procSpan.spanText) || toTitleCase(procSpan.spanText);
  }

  let dose = baseResult.dose;
  let unit = baseResult.unit;
  let doseFromBrand = Boolean(baseResult.doseFromBrand);
  if ((dose === null || unit === null) && doseSpan) {
    const parsedDose = normalizeDoseUnitSpan(doseSpan.spanText);
    if (parsedDose.unit !== null) {
      dose = parsedDose.dose;
      unit = parsedDose.unit;
      doseFromBrand = false;
    } else if (parsedDose.dose !== null && !isProcedure) {
      dose = parsedDose.dose;
      doseFromBrand = false;
    }
  }

  if (dose === null && unit === null && medSpan) {
    const dictMatch = matchIndianDrugDictionary(medSpan.spanText);
    if (dictMatch?.fixedStrength) {
      dose = dictMatch.fixedStrength.value;
      unit = dictMatch.fixedStrength.unit;
      doseFromBrand = true;
    }
  }

  let route = baseResult.route;
  if (!route && routeSpan && !isProcedure) {
    route = normalizeRouteSpan(routeSpan.spanText) || routeSpan.spanText.trim();
  }

  // Strictly leave Dose & Route blank for non-drug procedures without quantified unit (CPR, tourniquet, etc.)
  if (isProcedure && !unit) {
    dose = null;
    route = null;
    doseFromBrand = false;
  }

  let reason = baseResult.reason;
  if (!reason && reasonSpan) {
    reason = normalizeReasonSpan(reasonSpan.spanText) || reasonSpan.spanText.trim().toLowerCase();
  }
  if (isProcedure && !reason) {
    reason = inferProcedureReason(procedureName);
  }

  const updatedItems = baseResult.items?.length
    ? [
        {
          ...baseResult.items[0],
          drug,
          brandSpoken,
          drugCode,
          dose,
          unit,
          doseFromBrand,
          route,
          reason,
          isProcedure,
          procedureName,
          extractedFields: {
            drug: drug !== null,
            dose: dose !== null,
            unit: unit !== null,
            route: route !== null,
            reason: reason !== null,
            time: baseResult.extractedFields.time,
          },
        },
        ...baseResult.items.slice(1),
      ]
    : baseResult.items;

  return {
    ...baseResult,
    drug,
    brandSpoken,
    drugCode,
    dose,
    unit,
    doseFromBrand,
    route,
    reason,
    isProcedure,
    procedureName,
    items: updatedItems,
    extractedFields: {
      drug: drug !== null,
      dose: dose !== null,
      unit: unit !== null,
      route: route !== null,
      reason: reason !== null,
      time: baseResult.extractedFields.time,
    },
  };
}

/**
 * Splits raw text into token segments and labels each segment with DRUG, DOSE, ROUTE, REASON, TIME, PROCEDURE, or O.
 */
export function tokenizeAndTag(
  text: string,
  drug: string | null,
  dose: number | null,
  unit: MedUnit | null,
  route: MedRoute | null,
  reason: MedReason | null,
  timeType: string,
  isProcedure: boolean = false,
  procedureName: string | null = null,
  glinerEntities: GlinerEntitySpan[] = [],
  brandSpoken?: string,
  additionalItems: ExtractedInterventionItem[] = []
): NERToken[] {
  if (!text.trim()) return [];

  interface Span {
    start: number;
    end: number;
    tag: EntityTag;
    confidence: number;
  }

  const spans: Span[] = [];

  // Map GLiNER ONNX spans directly when available
  for (const ent of glinerEntities) {
    if (typeof ent.start !== 'number' || typeof ent.end !== 'number' || ent.end <= ent.start) continue;
    const lbl = ent.label.toLowerCase();
    let tag: EntityTag | null = null;
    if (lbl === 'medication') tag = normalizeProcedureName(ent.spanText) ? 'PROCEDURE' : 'DRUG';
    else if (lbl === 'medical procedure') tag = 'PROCEDURE';
    else if (lbl === 'dosage' && (!isProcedure || unit !== null)) tag = 'DOSE';
    else if (lbl === 'administration route' && (!isProcedure || route !== null)) tag = 'ROUTE';
    else if (lbl === 'medical condition' || lbl === 'symptom') tag = 'REASON';

    if (tag) {
      spans.push({
        start: Math.max(0, ent.start),
        end: Math.min(text.length, ent.end),
        tag,
        confidence: Number(ent.score.toFixed(2)),
      });
    }
  }

  const allDrugs = Array.from(
    new Set([drug, ...additionalItems.map((i) => i.drug)].filter((v): v is string => Boolean(v)))
  );
  const allBrands = Array.from(
    new Set(
      [brandSpoken, ...additionalItems.map((i) => i.brandSpoken)].filter(
        (v): v is string => Boolean(v)
      )
    )
  );
  const allRoutes = Array.from(
    new Set([route, ...additionalItems.map((i) => i.route)].filter((v): v is MedRoute => Boolean(v)))
  );
  const allProcedureNames = Array.from(
    new Set(
      [procedureName, ...additionalItems.map((i) => i.procedureName)].filter(
        (v): v is string => Boolean(v)
      )
    )
  );
  const anyProcedure = isProcedure || additionalItems.some((i) => Boolean(i.isProcedure));
  const anyDose =
    dose !== null ||
    unit !== null ||
    additionalItems.some((i) => i.dose !== null || i.unit !== null);
  const anyReason = Boolean(reason || additionalItems.some((i) => Boolean(i.reason)));
  const anyExplicitTime =
    timeType !== 'default_now' ||
    additionalItems.some((i) => i.timeType !== 'default_now');

  // Fallback/supplemental tagging for lexical and normalized spans across ALL extracted items
  if (anyProcedure) {
    const procRegex =
      /\b(cpr|chest\s*compressions?|cardiopulmonary\s*resuscitation|defibrillat(?:ion|ed|or)?|defib|shock(?:ed)?|intubat(?:ion|ed)?|advanced\s*airway|ett|endotracheal\s*tube|bvm|bag\s*valve\s*mask|tourniquet|pressure\s*dressing|wound\s*packing|pacing|cardioversion|suction(?:ing)?|i-?gel|non-rebreather|nrb|nasal\s*cannula|12-?lead|ec?g|c-collar|cervical\s*collar|splint(?:ed)?|blood\s*sugar|bgl|iv\s*access)\b/gi;
    let m: RegExpExecArray | null;
    let matchedAny = false;
    while ((m = procRegex.exec(text)) !== null) {
      spans.push({
        start: m.index,
        end: m.index + m[0].length,
        tag: 'PROCEDURE',
        confidence: 0.99,
      });
      matchedAny = true;
    }
    if (!matchedAny) {
      for (const pName of allProcedureNames) {
        const lowerIdx = text.toLowerCase().indexOf(pName.toLowerCase());
        if (lowerIdx >= 0) {
          spans.push({
            start: lowerIdx,
            end: lowerIdx + pName.length,
            tag: 'PROCEDURE',
            confidence: 0.95,
          });
        }
      }
    }
  }

  if (allDrugs.length > 0) {
    const cleanedForDrug = extractNegatedAndAllergyDrugs(text).cleanedText;
    const dictMatches = findAllIndianDrugMatches(cleanedForDrug);
    const terms: string[] = [];
    for (const d of allDrugs) {
      terms.push(d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    }
    for (const b of allBrands) {
      terms.push(b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    }
    for (const dm of dictMatches) {
      if (dm.matchedSurfaceText) {
        terms.push(dm.matchedSurfaceText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      }
      if (dm.entry.generic) {
        terms.push(dm.entry.generic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      }
    }
    const uniqueTerms = Array.from(new Set(terms));
    const drugPattern = new RegExp(
      `\\b(?:${uniqueTerms.join('|')})\\b|\\b(versed|adrenaline|epi|morphine|sublimaze|narcan|asa|aspirin|nitro|gtn|txa|cordarone|zofran|albuterol|ventolin|atrovent|valium|ketalar|d50|dextrose|oral glucose|glucagon|oxygen\\s+therapy|oxygen|o2|saline|nacl)\\b`,
      'gi'
    );
    let m: RegExpExecArray | null;
    while ((m = drugPattern.exec(text)) !== null) {
      spans.push({
        start: m.index,
        end: m.index + m[0].length,
        tag: 'DRUG',
        confidence: 0.99,
      });
    }
  }

  if (allRoutes.length > 0) {
    const routeRegexMap: Partial<Record<string, RegExp>> = {
      'IV push': /\b(iv\s*push|intravenous\s*push|i\.v\.\s*push)\b/gi,
      IV: /\b(iv|intravenous|i\.v\.)\b/gi,
      IM: /\b(im|intramuscular|i\.m\.)\b/gi,
      IO: /\b(io|intraosseous|i\.o\.)\b/gi,
      SC: /\b(subcut|subcutaneous|sq|s\.c\.)\b/gi,
      sublingual: /\b(sublingual|sublingually|sub-lingual|s\.l\.|sl|under\s*tongue)\b/gi,
      intranasal: /\b(intranasal|intranasally|intra-nasal|nasal|i\.n\.)\b/gi,
      nebulised: /\b(nebulised|nebulized|nebuliser|nebulizer|neb|nebs)\b/gi,
      inhaled: /\b(inhaled|inhaler|mdi|puff|mask|cannula)\b/gi,
      topical: /\b(topical|topically|ointment|patch|transdermal)\b/gi,
      oral: /\b(oral|orally|chewed|by\s*mouth|po|p\.o\.|tablets?|tabs?|capsules?|caps?)\b/gi,
      'N/A': /\b(n\/a|none)\b/gi,
    };

    for (const r of allRoutes) {
      const reg = routeRegexMap[r];
      if (!reg) continue;
      reg.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = reg.exec(text)) !== null) {
        spans.push({
          start: m.index,
          end: m.index + m[0].length,
          tag: 'ROUTE',
          confidence: 0.97,
        });
      }
    }
  }

  if (anyDose) {
    const doseRegex = new RegExp(QUANTITY_WITH_UNIT_REGEX.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = doseRegex.exec(text)) !== null) {
      if (m[0].trim().length === 0) continue;
      const isTimeNumber = /at\s+\d+:\d+/i.test(
        text.substring(Math.max(0, m.index - 5), m.index + m[0].length + 5)
      );
      if (!isTimeNumber) {
        spans.push({
          start: m.index,
          end: m.index + m[0].length,
          tag: 'DOSE',
          confidence: 0.98,
        });
      }
    }
  }

  if (anyReason) {
    const reasonRegex =
      /\b(active\s*seizure|seizure|seizures|seizing|cardiac\s*arrest|asystole|anaphylaxis|anaphylactic|severe\s*pain|pain|overdose|opioid\s*overdose|poisoning|low\s*sugar|hypoglycemia|chest\s*pain|breathing\s*difficulty|shortness\s*of\s*breath|asthma\s*attack|trauma|bleeding|hemorrhage|stroke|cva|nausea|vomiting|(?:(?:high|mild|low[\s-]grade)\s+)?(?:fever|pyrexia|febrile)|burns?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = reasonRegex.exec(text)) !== null) {
      spans.push({
        start: m.index,
        end: m.index + m[0].length,
        tag: 'REASON',
        confidence: 0.96,
      });
    }
  }

  if (anyExplicitTime) {
    const timeRegex =
      /\b(just\s*now|right\s*now|(?:an|1|half\s*(?:an\s*)?)\s*hour\s*ago|\d+\s*(?:minute|minutes|min|mins)\s*(?:ago|later)|(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty(?:\s+five)?|fifty)\s*(?:minute|minutes|min|mins)\s*(?:ago|later)|(?:at\s+)?\d{1,2}:\d{2}(?:\s*(?:a\.?m\.?|p\.?m\.?))?|at\s+(?:\d{1,2}[.\s]\d{2}|(?:0\d{3}|1\d{3}|2[0-3]\d{2}))(?:\s*(?:hours?|hrs?|a\.?m\.?|p\.?m\.?))?|at\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:a\.?m\.?|p\.?m\.?|o['’]?clock)|at\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:oh|o|zero)\s+(?:one|two|three|four|five|six|seven|eight|nine)|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?)(?:\s*(?:a\.?m\.?|p\.?m\.?))?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = timeRegex.exec(text)) !== null) {
      spans.push({
        start: m.index,
        end: m.index + m[0].length,
        tag: 'TIME',
        confidence: 0.99,
      });
    }
  }

  // Sort spans by start position, then longer span first, then higher confidence
  spans.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    const lenDiff = (b.end - b.start) - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return b.confidence - a.confidence;
  });
  const cleanSpans: Span[] = [];
  let lastEnd = 0;
  for (const s of spans) {
    if (s.start >= lastEnd) {
      cleanSpans.push(s);
      lastEnd = s.end;
    }
  }

  const tokens: NERToken[] = [];
  let cursor = 0;

  for (const s of cleanSpans) {
    if (s.start > cursor) {
      tokens.push({
        text: text.slice(cursor, s.start),
        tag: 'O',
        confidence: 1.0,
      });
    }
    tokens.push({
      text: text.slice(s.start, s.end),
      tag: s.tag,
      confidence: s.confidence,
    });
    cursor = s.end;
  }

  if (cursor < text.length) {
    tokens.push({
      text: text.slice(cursor),
      tag: 'O',
      confidence: 1.0,
    });
  }

  return tokens;
}

/**
 * Main In-Browser Clinical Entity Extraction function.
 * Routes extraction through the dedicated GLiNER ONNX INT8 Web Worker when loaded,
 * with automatic sub-millisecond local fallback while caching or on constrained devices.
 */
export async function extractMedicationNER(
  text: string,
  referenceTime: Date = new Date()
): Promise<ExtractedNERResult> {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const sanitizedText = stripVerifiedNonSpeechTags(text);

  const fallbackRecord = extractNote(sanitizedText, referenceTime);
  const workerRes = sanitizedText ? await runWorkerInference(sanitizedText) : {
    engine: 'fallback' as const,
    modelName: LOCAL_FALLBACK_NAME,
    entities: [],
    latencyMs: 0,
  };

  const engineUsed: NEREngineType = workerRes.engine === 'onnx' ? 'onnx' : 'fallback';
  const modelNameUsed =
    engineUsed === 'onnx' ? workerRes.modelName : LOCAL_FALLBACK_NAME;

  const isMultiItemFallback =
    (fallbackRecord.items?.length ?? 0) > 1 ||
    (fallbackRecord.unassignedQuantities?.length ?? 0) > 0;

  const finalRecord =
    !isMultiItemFallback && engineUsed === 'onnx' && workerRes.entities.length > 0
      ? mergeGlinerSpans(sanitizedText, workerRes.entities, fallbackRecord)
      : fallbackRecord;

  // Keep GLiNER entities suppressed when fallback detected multi-intervention clauses cleanly
  // so one global GLiNER drug span never collapses multiple items into one.
  const normalizedItems: ExtractedInterventionItem[] = finalRecord.items?.length
    ? finalRecord.items
    : [
        {
          id: 'item-1',
          drug: finalRecord.drug,
          brandSpoken: finalRecord.brandSpoken,
          drugCode: finalRecord.drugCode,
          dose: finalRecord.dose,
          unit: finalRecord.unit,
          doseFromBrand: Boolean(finalRecord.doseFromBrand),
          route: finalRecord.route,
          reason: finalRecord.reason,
          administeredAt: finalRecord.administeredAt,
          timeType: finalRecord.timeType,
          isProcedure: Boolean(finalRecord.isProcedure),
          procedureName: finalRecord.procedureName || null,
          sourceClause: sanitizedText,
          extractedFields: finalRecord.extractedFields,
        },
      ];

  const primaryItem = normalizedItems[0];

  const drugConf = primaryItem.drug ? (primaryItem.extractedFields.drug ? 0.99 : 0.85) : 0;
  const doseConf = primaryItem.dose !== null ? (primaryItem.unit ? 0.98 : 0.8) : 0;
  const routeConf = primaryItem.route ? 0.97 : 0;
  const reasonConf = primaryItem.reason ? 0.95 : 0;

  const validScores = [drugConf, doseConf, routeConf, reasonConf].filter((s) => s > 0);
  const overallConf =
    validScores.length > 0
      ? parseFloat((validScores.reduce((a, b) => a + b, 0) / validScores.length).toFixed(2))
      : 0;

  const tokens = tokenizeAndTag(
    sanitizedText,
    primaryItem.drug,
    primaryItem.dose,
    primaryItem.unit,
    primaryItem.route,
    primaryItem.reason,
    primaryItem.timeType,
    primaryItem.isProcedure,
    primaryItem.procedureName,
    isMultiItemFallback ? [] : workerRes.entities,
    primaryItem.brandSpoken,
    normalizedItems.slice(1)
  );

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const latencyMs = Math.max(1, Math.round(endTime - startTime));

  console.info('[F2R GLiNER ONNX]', {
    latencyMs,
    engine: engineUsed,
    model: modelNameUsed,
    itemCount: normalizedItems.length,
    unassignedCount: finalRecord.unassignedQuantities?.length ?? 0,
    entities: {
      intervention: primaryItem.isProcedure
        ? primaryItem.procedureName || primaryItem.drug
        : primaryItem.drug,
      brandSpoken: primaryItem.brandSpoken,
      drugCode: primaryItem.drugCode,
      isProcedure: Boolean(primaryItem.isProcedure),
      dose: primaryItem.dose,
      unit: primaryItem.unit,
      doseFromBrand: Boolean(primaryItem.doseFromBrand),
      route: primaryItem.route,
      indication: primaryItem.reason,
      negatedAlerts: finalRecord.negatedAlerts,
      spans: workerRes.entities,
    },
  });

  return {
    drug: primaryItem.drug,
    brandSpoken: primaryItem.brandSpoken,
    drugCode: primaryItem.drugCode,
    dose: primaryItem.dose,
    unit: primaryItem.unit,
    doseFromBrand: Boolean(primaryItem.doseFromBrand),
    route: primaryItem.route,
    reason: primaryItem.reason,
    administeredAt: primaryItem.administeredAt,
    capturedAt: finalRecord.capturedAt,
    rawText: finalRecord.rawText,
    timeType: primaryItem.timeType,
    isProcedure: Boolean(primaryItem.isProcedure),
    procedureName: primaryItem.procedureName || null,
    additionalDetails: finalRecord.additionalDetails,
    negatedAlerts: finalRecord.negatedAlerts,
    items: normalizedItems,
    unassignedQuantities: finalRecord.unassignedQuantities || [],
    engine: engineUsed,
    modelName: modelNameUsed,
    latencyMs,
    confidence: {
      drug: drugConf,
      dose: doseConf,
      route: routeConf,
      reason: reasonConf,
      overall: overallConf,
    },
    tokens,
    extractedFields: primaryItem.extractedFields,
  };
}

/**
 * Re-applies clinical entity highlight tokens to a display-normalized treatment string
 * using already-extracted entities so formatting cleanup never loses highlight pills.
 */
export function retokenizeTreatmentForDisplay(
  displayText: string,
  extracted: ExtractedNERResult
): NERToken[] {
  const cleanDisplay = stripVerifiedNonSpeechTags(displayText || '');
  if (!cleanDisplay) return [];
  const items = extracted.items || [];
  const primary = items[0];
  return tokenizeAndTag(
    cleanDisplay,
    primary?.drug ?? extracted.drug,
    primary?.dose ?? extracted.dose,
    primary?.unit ?? extracted.unit,
    primary?.route ?? extracted.route,
    primary?.reason ?? extracted.reason,
    primary?.timeType ?? extracted.timeType,
    Boolean(primary?.isProcedure ?? extracted.isProcedure),
    primary?.procedureName ?? extracted.procedureName ?? null,
    [],
    primary?.brandSpoken ?? extracted.brandSpoken,
    items.slice(1)
  );
}
