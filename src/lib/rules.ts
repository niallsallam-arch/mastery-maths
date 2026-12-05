// Pure rules used by the engine and the screens. No database access here, so they are easy to test.

export const FACT_FLUENT_MS = 3000;
export const DEFAULT_TIME_MULTIPLIER = 1.5;

/** The "extra time on speed targets" learner setting, kept between 1.0 and 2.0. */
export function clampMultiplier(x: unknown): number {
  const n = typeof x === "number" ? x : Number(x);
  if (!Number.isFinite(n)) return DEFAULT_TIME_MULTIPLIER;
  return Math.round(Math.min(2, Math.max(1, n)) * 100) / 100;
}

/** The speed target for a fact, after extra time. */
export const factTargetMs = (mult: number) => Math.round(FACT_FLUENT_MS * clampMultiplier(mult));

export const factIsFluent = (correct: boolean, ms: number, mult: number) => correct && ms <= factTargetMs(mult);

/** A practice answer counts toward mastery if it is right and, where the skill has a speed target, inside it. */
export function countsTowardMastery(correct: boolean, ms: number, fluencyMs: number | undefined, mult: number): boolean {
  return correct && (!fluencyMs || ms <= fluencyMs * clampMultiplier(mult));
}

/** Mastery rule: at least 8 grade-level answers, 90% of the last 10 counting, and the latest one counting. `graded` is newest first. */
export function masteryReached(graded: { correct: boolean; ms: number }[], fluencyMs: number | undefined, mult: number): boolean {
  const counts = graded.slice(0, 10).map((g) => countsTowardMastery(g.correct, g.ms, fluencyMs, mult));
  return counts.length >= 8 && counts.filter(Boolean).length >= Math.ceil(counts.length * 0.9) && counts[0];
}

// ── challenge blocks
export const MAX_BLOCK = 6;

/** Split a challenge into the fewest blocks of at most 6 questions, as evenly as possible (14 → 5, 5, 4). */
export function blockSizes(total: number): number[] {
  if (total <= 0) return [];
  const n = Math.ceil(total / MAX_BLOCK), base = Math.floor(total / n), extra = total % n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface BlockInfo { block: number; blocks: number; q: number; blockSize: number; lastInBlock: boolean; lastBlock: boolean }

/** Where question `idx` (0-based) sits: block number, question number within it, and whether it closes the block. */
export function blockInfo(idx: number, total: number): BlockInfo {
  const sizes = blockSizes(total);
  let start = 0;
  for (let b = 0; b < sizes.length; b++) {
    if (idx < start + sizes[b]) return { block: b + 1, blocks: sizes.length, q: idx - start + 1, blockSize: sizes[b], lastInBlock: idx === start + sizes[b] - 1, lastBlock: b === sizes.length - 1 };
    start += sizes[b];
  }
  const last = sizes.length || 1;
  return { block: last, blocks: last, q: sizes[last - 1] ?? 1, blockSize: sizes[last - 1] ?? 1, lastInBlock: true, lastBlock: true };
}

// ── sessions
/** Browser storage key for the session a tab is in (used only to carry on after a reload). */
export const SESSION_KEY = "mm.session";
/** A session left unfinished can be picked up again for this long after her last activity. */
export const SESSION_RESUME_MS = 30 * 60_000;
export type SessionStatus = "finished" | "in progress" | "left early";
/** Finished means she reached the end screen. A session closed without that (`leftAt`) was left early. Otherwise it is still open for 30 minutes after her last answer or break. */
export function sessionStatus(ended: number | null, lastSeen: number | null, now: number, leftAt: number | null = null): SessionStatus {
  if (ended) return "finished";
  if (leftAt) return "left early";
  return lastSeen && now - lastSeen < SESSION_RESUME_MS ? "in progress" : "left early";
}
/** When a session ended: the end screen, or her last answer or break if she left early. Null while it is in progress. */
export function sessionEnd(s: { ended: number | null; left_at: number | null; last_seen: number | null; last_activity: number | null; started: number }, now: number): number | null {
  if (s.ended) return s.ended;
  if (sessionStatus(null, s.last_seen, now, s.left_at) === "in progress") return null;
  return s.left_at ?? s.last_activity ?? s.last_seen ?? s.started;
}

// ── flags
/** She pressed "Got it" on the explanation sooner than this. The stored flag is "skipped"; it is about the explanation, never the question. */
export const EXPLAIN_MIN_MS = 4000;
const FLAG_LABEL: Record<string, string> = { skipped: "explanation skipped", rushed: "rushed" };
/** Flags as shown to the parent and sent to the weekly summary. */
export const flagLabels = (flags: string | null | undefined) => (flags ?? "").split(",").map((f) => f.trim()).filter(Boolean).map((f) => FLAG_LABEL[f] ?? f).join(", ");
