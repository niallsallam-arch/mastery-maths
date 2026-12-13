# Mastery Maths: project context

Private maths mastery platform for one student, Amira (Grade 8, BC, Canada). Built by her father, Niall, with Claude.
Goal: take her through Grades 3 to 8 to genuine mastery, so she is solid at Grade 8 level.

## The model (from the Peter Attia interview with the Alpha School founder)
- Age grade is not knowledge grade. Students pass grades with 70–80% and the holes compound (facts → fractions → algebra).
- Mastery bar is near 100%. A grade challenge passes only at 100% ("100 for 100").
- Missed challenge questions open hole-filling; then retake.
- Fact fluency matters: memorised facts free working memory. Careless errors usually signal a fluency gap.
- Practice difficulty near 80–85% correct; spaced repetition; retrieval practice; active not passive.
- Game film: review every miss, labelled slip vs didn't know.
- Waste meter: detect rushing and skipped explanations, coach. No chat interface (cheating risk).
- Motivation is most of it: extrinsic reward per grade passed; framing is "earn the 100", not "go back to Grade 4".
- Alpha benchmark: 20–30 hours per grade to mastery (about 22 for Grades 6 and 7 maths).

## Amira: design constraints
- Low reading load: read-aloud on every question, Lexend font, warm background, short text, visuals where possible. Facts are raced against her own best, never a punishing clock.
- Attention: short blocks, one problem per screen, instant feedback.
- Parent invisible: she should not see Niall in the app. He sets rewards and reviews the dashboard. No parent tutoring.
- Sessions: 20 minutes standard, 10-minute fallback; may stretch to 30–35 later.
- Laptop, browser. Money motivates her (reward ladder per grade, configurable in the parent dashboard).
- Learner settings (see below) are adjustable supports. Describe them only as learner settings: never name a diagnosis, a school document, or the reason for a setting in code, comments, commits, pull requests or the journal. Do not store personal or school records in the repo.

## Architecture
- Next.js 15 (App Router, TypeScript, Tailwind 4). One API catch-all: `src/app/api/[...path]/route.ts`.
- `src/lib/skills.ts`: skill map (43 skills, Grades 3–8, prerequisite links) with deterministic problem generators. Every answer is computed in code.
- `src/lib/check.ts`: answer marking (numbers, fractions incl. simplest/mixed/improper forms, remainders, choices).
- `src/lib/engine.ts`: mastery engine. Rules: mastered at ≥8 grade-level attempts, ≥90% of last 10, last correct, within fluencyMs where set. Spaced checks at 1, 7, 21 days. Below 50% over 8 → prerequisites set to "check" (gap tracing). Facts in Leitner boxes, fluent ≤3 s. Every speed target is multiplied by the `timeMultiplier` setting; the "rushed" coaching threshold is not.
- `src/lib/rules.ts`: pure rules with no database access (time multiplier, fact fluency, the mastery test, challenge block maths, session status and end time, flag labels). `src/lib/calc.ts`: the calculator's expression evaluator (hand-written parser, no `eval`).
- `src/components/learner.tsx`: break screen, midpoint break offer, challenge checkpoint, worked example, calculator.
- `src/lib/ai.ts`: Claude API. Explanations after a wrong answer (guarded: must contain the code-computed answer, else static steps shown) and the weekly parent summary. The AI never marks.
- `src/lib/db.ts`: libSQL (local `local.db`; production Turso). Schema auto-creates. Columns added after the first release go in `ADDED_COLUMNS`, which adds each one only if it is missing, so the live database upgrades itself and keeps its rows. Never change or drop an existing column.
- `src/lib/auth.ts`: two passcodes (student, parent) via env; signed cookie.
- `src/lib/time.ts`: the parent dashboard shows every date and time in America/Vancouver, labelled "Vancouver time", whatever the viewer's device. Use `formatDateTime` and `formatDate`; do not call `toLocaleString` directly on the dashboard. The day streak is also counted in Vancouver days (`dayKey`, `countStreak`), never on the server's clock.
- Pages: `/` student home, `/session` session runner (fact sprint → check-back → main → game film), `/parent` dashboard and settings (including a recent sessions table with breaks, and a "Calc" column on recent answers).
- Dev shortcut: `/session?skip=1` jumps to main work (development only).

## Sessions (how time is counted and saved)
- Active time is counted in the browser: one second at a time while the tab is visible, she is not on a break, and she has pressed a key or clicked in the last 60 seconds. Mouse movement does not count. Active time, not the wall clock, decides when a session ends.
- Nothing is saved when the session page opens (`session/peek`). The session row is created on her first answer or first break (`session/start`).
- Active time is saved with every answer and every 30 seconds. `sessions.last_seen` is her last answer or break; the 30-second save does not move it, so a tab left open does not keep a session alive.
- Every Start is its own session. `startSession` first closes any unfinished session by setting `sessions.left_at` to her last answer or break in it (`closeOpenSessions`). The dashboard also closes sessions quiet for 30 minutes when it loads. `ended` is set only when she reaches the end screen.
- Resume is for a reload only: the session page keeps its session id in the tab's `sessionStorage` (`SESSION_KEY`) and passes it to `session/peek`; it is carried on if unfinished, not closed, and active in the last 30 minutes (`SESSION_RESUME_MS`). The home page clears the key, so going Home and pressing Start is a new session.
- A page left open is not trusted. Server: `liveSession` files an answer or break only under a session that is unfinished, not closed and active in the last 30 minutes; otherwise it goes to the newest open session or a new one, and the answer response carries the `sessionId` used. `tickSession` changes nothing on a finished or closed session. Client: after 30 minutes without an answer or break, the next key press or click reloads the page as a new session.
- `splitGappedSessions` runs when the dashboard loads: a session row holding answers more than 30 minutes apart is split into one row per sitting. It only re-points `session_id` and shares out `active_ms`; no answer is removed.
- A lost request must never strand her: loading the next question retries, a 410 on an answer moves on to a new question, the finish save retries, and `db()` forgets a failed start-up so the next request tries again.
- Dashboard status comes from `sessionStatus`: Finished, In progress or Left early; the Ended column comes from `sessionEnd`. Rows with no answers and no breaks are not listed.
- Flags on an answer: `rushed` (wrong in under 2.5 s) and `skipped`, which means she pressed "Got it" within 4 s of the explanation appearing. It is about the explanation, never the question: an answered question always keeps her response and is marked wrong. Show flags through `flagLabels` ("explanation skipped"), never the raw value. The "Got it" button is disabled until the explanation has loaded.

## Activity log
- `events` table, written by `logEvent` in `src/lib/db.ts` (never throws) and shown newest first on the parent dashboard. It records student logins and failed logins, home and session pages opened, sessions started and finished, server errors (every API request is wrapped in `handle`), and page errors (`api()` in `src/components/ui.tsx` reports any failed request, keeping it in `localStorage` to send later if there is no connection). Entries made under the parent login say so.
- When something is reported that the record does not show, read the log first. Do not conclude from code alone.

## Settings (parent dashboard, stored in the `settings` table)
- `rewards`, `currency`, `interests`, `autoRead`, `minutes`, `shortMinutes`, `ai`, `name`.
- Learner settings: `timeMultiplier` (1.0 to 2.0, default 1.5, "Extra time on speed targets", clamped on save) and `calculator` (default on, "Calculator on applied problems").

## Learner settings (how each one works)
- Extra time: `timeMultiplier` scales the 3 s fact target and every skill's `fluencyMs`. Fact feedback shows her time against her fastest of her previous 5 correct tries on that fact.
- Breaks: "Take a break" on every question screen; a one-off offer at the session midpoint; an offer at each challenge checkpoint. A break pauses the active-time clock and is left out of the answer time; a fact is swapped for a new one afterwards. Logged in the `breaks` table (`self` or `prompted`).
- Chunked challenges: balanced blocks of at most 6 (`blockSizes`: 8 → 4+4, 14 → 5+5+4, 16 → 6+5+5). Computed from the stored `idx` and `total`, so nothing extra is saved. Checkpoints show questions completed, never the score.
- Worked example: shown once per learning period (`skill_state.example_at`, cleared whenever a skill moves to "learning"), level 1, steps one at a time with read-aloud. The first practice question is then on the same skill and is never the same problem.
- Calculator: only on skills with `calculatorOk` (g6.percent, g7.circle, g8.percentx, g8.proportion, g8.pythag). Never on a fact, arithmetic, fraction, integer or decimal operation skill; a test enforces the list. Use is recorded in `attempts.calc`.
- Reading level of AI explanations: set in the tutor prompt in `src/lib/ai.ts`.

## Build journal
- `docs/build-journal.md` documents the build for teaching others. Add a dated entry at the end of every session that changes the project.
- A reading copy of the journal and the LAC teacher skill list live in Niall's Google Drive folder `mastery-maths` (folder id `1GNPbrlNMAuTy5Eg-tiaT1o2bl_nUilvT`). After adding a journal entry, refresh the Drive copy if the Drive connector is available. The repo is the source of truth.

## Commands
- `npm install --legacy-peer-deps`
- `npm run dev` (dev passcodes: amira / parent)
- `npx vitest run` (166 tests; generators checked at 400 problems per skill per level against an independent evaluator; `tests/rules.test.ts` covers the pure rules; `tests/engine.test.ts` drives the engine against a throwaway local database)
- `npx next build`

## Conventions
- Canadian/British spelling in all UI copy. No m-dashes. Plain, calm, no superlatives.
- Any new skill needs: prerequisites, a generator for levels 1–3, steps, and must pass the generator tests.
- Never let the AI decide correctness.
- Student-facing copy never says "Grade". Grades 3–8 are shown to Amira as Levels 1–6 via `src/lib/level.ts`. The parent dashboard and the data keep real grades.

## Status and next phases
- Learner settings built 2026-11-23 (extra time, breaks, chunked challenges, worked examples, calculator, reading level).
- Phase 1 done: skill map (number, operations, fractions, decimals and percents, algebra, plus circles, squares/roots, Pythagoras), engine, sessions, challenges, rewards, parent dashboard.
- Open: confirm reward amounts and the proposal message to Amira; her interests (for AI theming); LAC teacher to review the skill list against BC curriculum.
- Deployed 2026-11-19: GitHub `main` → Vercel (auto-redeploys on merge); Turso database; env vars per `.env.example` set in Vercel. Vercel Install Command is overridden to `npm install --legacy-peer-deps`.
- Phase 2: remaining BC strands (geometry and measurement, data and probability, financial literacy); AI word problems themed to her interests with code-verified answers; fact-fluency heatmap.
- Phase 3: richer waste-meter coaching, weekly AI report by email, possible tutor voice.
