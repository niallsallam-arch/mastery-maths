// Drives the real engine against a throwaway local database, to prove the learner settings are wired through.
import { describe, it, expect, beforeAll } from "vitest";
import { sessionStatus, sessionEnd, flagLabels } from "../src/lib/rules";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "mastery-test-")), "test.db")}`;
delete process.env.TURSO_AUTH_TOKEN;

let E: typeof import("../src/lib/engine");
let D: typeof import("../src/lib/db");
let sessionId: number;

beforeAll(async () => {
  D = await import("../src/lib/db");
  E = await import("../src/lib/engine");
  sessionId = await E.startSession(20);
});

async function answerFact(ms: number) {
  const next = await E.nextItem(sessionId, "facts");
  if (!("item" in next)) throw new Error("expected a fact");
  const row = await D.one<{ payload: string }>("SELECT payload FROM pending WHERE id = ?", [next.item.id]);
  const answer = JSON.parse(row!.payload).problem.answer as string;
  return (await E.submit(next.item.id, answer, ms))!;
}

describe("engine with learner settings", () => {
  it("defaults to 1.5 and clamps what is saved", async () => {
    expect((await D.getSettings()).timeMultiplier).toBe(1.5);
    expect((await D.getSettings()).calculator).toBe(true);
    await D.saveSettings({ timeMultiplier: 9 });
    expect((await D.getSettings()).timeMultiplier).toBe(2);
    await D.saveSettings({ timeMultiplier: 0 });
    expect((await D.getSettings()).timeMultiplier).toBe(1);
  });

  it("applies the multiplier to fact fluency", async () => {
    await D.saveSettings({ timeMultiplier: 1.5 });
    expect((await answerFact(4000)).fluent).toBe(true);
    await D.saveSettings({ timeMultiplier: 1 });
    expect((await answerFact(4000)).fluent).toBe(false);
    expect((await answerFact(2900)).fluent).toBe(true);
  });

  it("reports her own recent best time for a fact", async () => {
    let seen = false;
    for (let i = 0; i < 120 && !seen; i++) {
      const r = await answerFact(2000 + i); // each try a little slower than the last
      if (r.factBestMs === undefined) continue;
      seen = true;
      // worked out a second way: the fastest of her previous 5 correct tries on the same fact
      const me = (await D.one<{ skill_id: string }>("SELECT skill_id FROM attempts WHERE id = ?", [r.attemptId]))!;
      const prior = await D.all<{ ms: number }>("SELECT ms FROM attempts WHERE skill_id = ? AND correct = 1 AND id < ? ORDER BY id DESC LIMIT 5", [me.skill_id, r.attemptId]);
      expect(prior.length).toBeGreaterThan(0);
      expect(r.factBestMs).toBe(Math.min(...prior.map((x) => Number(x.ms))));
    }
    expect(seen).toBe(true);
  });

  it("applies the multiplier to a skill's speed target for mastery", async () => {
    const id = "g4.mulfacts"; // speed target 6 s
    async function practise(n: number, ms: number) {
      let last;
      for (let i = 0; i < n; i++) {
        const next = await E.nextItem(sessionId, "main", id);
        if ("example" in next) { await E.completeExample(id); i--; continue; }
        if (!("item" in next)) throw new Error("expected a practice question");
        const row = await D.one<{ payload: string }>("SELECT payload FROM pending WHERE id = ?", [next.item.id]);
        last = await E.submit(next.item.id, JSON.parse(row!.payload).problem.answer, ms);
      }
      return last!;
    }
    const open = (lvl: number) => D.run("INSERT INTO skill_state(id,status,level,stage,since) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status='learning', level=excluded.level, since=excluded.since, example_at=NULL", [id, "learning", lvl, 0, Date.now()]);

    await D.saveSettings({ timeMultiplier: 1 });
    await open(2);
    const strict = await practise(10, 8000); // right, but slower than 6 s
    expect(strict.event?.type).not.toBe("mastered");
    expect((await D.one<{ status: string }>("SELECT status FROM skill_state WHERE id = ?", [id]))!.status).toBe("learning");

    await D.saveSettings({ timeMultiplier: 1.5 }); // target becomes 9 s
    const relaxed = await practise(1, 8000);
    expect(relaxed.event).toEqual({ type: "mastered", skill: "Multiplication facts to 10 × 10" });
  });

  it("shows a worked example once per learning period, then practice on the same skill", async () => {
    const id = "g8.pythag";
    await D.run("DELETE FROM skill_state");
    await D.run("INSERT INTO skill_state(id,status,level,stage,since) VALUES(?,?,?,?,?)", [id, "learning", 1, 0, Date.now()]);
    const first = await E.nextItem(sessionId, "main");
    expect("example" in first && first.example.skillId).toBe(id);
    if ("example" in first) { expect(first.example.steps.length).toBeGreaterThan(0); expect(first.example.steps[0].speak).not.toMatch(/[²√]/); }
    expect("example" in (await E.nextItem(sessionId, "main"))).toBe(true); // not finished yet, so still due
    await E.completeExample(id);
    const second = await E.nextItem(sessionId, "main", id);
    expect("item" in second && second.item.mode).toBe("learn");
    expect("item" in second && second.item.calculator).toBe(true);
    // the first practice question is never the example she has just watched
    for (let i = 0; i < 40; i++) {
      const ex = await E.nextItem(sessionId, "main", id, undefined);
      const avoid = "item" in ex ? ex.item.prompt : "";
      const again = await E.nextItem(sessionId, "main", id, avoid);
      expect("item" in again && again.item.prompt).not.toBe(avoid);
    }
  });

  it("only offers and records the calculator where it is allowed", async () => {
    const pyth = await E.nextItem(sessionId, "main", "g8.pythag");
    if (!("item" in pyth)) throw new Error("expected a question");
    const r = (await E.submit(pyth.item.id, "0", 5000, true))!;
    expect((await D.one<{ calc: number }>("SELECT calc FROM attempts WHERE id = ?", [r.attemptId]))!.calc).toBe(1);
    const fact = await E.nextItem(sessionId, "facts");
    if (!("item" in fact)) throw new Error("expected a fact");
    expect(fact.item.calculator).toBe(false);
    const f = (await E.submit(fact.item.id, "0", 5000, true))!; // a client claiming calculator use on a fact is ignored
    expect((await D.one<{ calc: number }>("SELECT calc FROM attempts WHERE id = ?", [f.attemptId]))!.calc).toBe(0);
    await D.saveSettings({ calculator: false });
    const off = await E.nextItem(sessionId, "main", "g8.pythag");
    expect("item" in off && off.item.calculator).toBe(false);
    await D.saveSettings({ calculator: true });
  });

  it("reports a checkpoint at each block end of a challenge, and none at the end", async () => {
    await D.run("DELETE FROM skill_state");
    await E.startChallenge(3); // 8 questions → blocks of 4 and 4
    const seen: (number | null)[] = [];
    for (let i = 0; i < 8; i++) {
      const next = await E.nextItem(sessionId, "main");
      if (!("item" in next)) throw new Error("expected a challenge question");
      expect(next.item.progress).toMatchObject({ block: i < 4 ? 1 : 2, blocks: 2, q: (i % 4) + 1, blockSize: 4 });
      const row = await D.one<{ payload: string }>("SELECT payload FROM pending WHERE id = ?", [next.item.id]);
      const r = (await E.submit(next.item.id, JSON.parse(row!.payload).problem.answer, 5000))!;
      seen.push(r.checkpoint ? r.checkpoint.done : null);
      if (i === 7) expect(r.event).toMatchObject({ type: "challengeDone", passed: true });
    }
    expect(seen).toEqual([null, null, null, 4, null, null, null, null]);
  });

  it("saves nothing until her first answer, then resumes the same session after a reload", async () => {
    const before = Number((await D.one<{ n: number }>("SELECT COUNT(*) n FROM sessions"))!.n);
    await D.run("UPDATE sessions SET ended = ? WHERE ended IS NULL", [Date.now()]); // close the sessions earlier tests left open
    expect(await E.findResumable(0, 20)).toBeNull();                               // a fresh Start names no session

    // page open: a question is served with no session yet, and no row is written
    const first = await E.nextItem(0, "facts");
    if (!("item" in first)) throw new Error("expected a fact");
    expect(Number((await D.one<{ n: number }>("SELECT COUNT(*) n FROM sessions"))!.n)).toBe(before);

    // first answer: the row is created and the answer is filed under it
    const id = await E.startSession(20);
    const row = await D.one<{ payload: string }>("SELECT payload FROM pending WHERE id = ?", [first.item.id]);
    const r = (await E.submit(first.item.id, JSON.parse(row!.payload).problem.answer, 2000, false, id))!;
    expect(Number((await D.one<{ session_id: number }>("SELECT session_id FROM attempts WHERE id = ?", [r.attemptId]))!.session_id)).toBe(id);
    await E.tickSession(id, 7 * 60_000);

    // reload: same session, clock where it was
    expect(await E.findResumable(id, 20)).toEqual({ sessionId: id, activeMs: 7 * 60_000, questions: 1, correct: 1 });
    expect(await E.findResumable(id, 10)).toBeNull();                                // a different length starts fresh
    expect(await E.findResumable(id, 20, Date.now() + 31 * 60_000)).toBeNull();        // too long ago
    await E.tickSession(id, 20 * 60_000, true);
    expect(await E.findResumable(id, 20)).toBeNull();                               // finished sessions are not reopened

    const listed = (await E.recentSessions()).find((x) => Number(x.id) === id)!;
    expect(Number(listed.ended)).toBeGreaterThan(0);
    expect(Number(listed.last_seen)).toBeGreaterThan(0);
  });

  // Answers one main-work question in the given session. `right` picks the stored answer or a wrong one.
  async function answerMain(sid: number, right: boolean) {
    for (let i = 0; i < 20; i++) {
      const next = await E.nextItem(sid, "main");
      if ("example" in next && next.example) { await E.completeExample(next.example.skillId); continue; }
      if ("intro" in next && next.intro) { await E.startChallenge(next.intro.grade); continue; }
      if (!("item" in next) || !next.item) throw new Error("expected a question");
      const row = await D.one<{ payload: string }>("SELECT payload FROM pending WHERE id = ?", [next.item.id]);
      const answer = JSON.parse(row!.payload).problem.answer as string;
      const response = right ? answer : "987654";
      return { response, result: (await E.submit(next.item.id, response, 9000, false, sid))! };
    }
    throw new Error("no question served");
  }

  it("makes every start its own session and closes the one left open with its real end time", async () => {
    const first = await E.startSession(20);
    const a = await answerMain(first, true);
    await E.tickSession(first, 5 * 60_000, false, true);
    const lastAnswer = Number((await D.one<{ ts: number }>("SELECT ts FROM attempts WHERE id = ?", [a.result.attemptId]))!.ts);
    await new Promise((r) => setTimeout(r, 15));

    // she comes back 15 minutes later and presses Start: no session is named, so nothing is resumed
    expect(await E.findResumable(0, 20)).toBeNull();
    const second = await E.startSession(20);
    expect(second).not.toBe(first);
    await answerMain(second, true);
    const brk = await E.startBreak(second, "self");
    await E.endBreak(brk, 60);

    const rows = await E.recentSessions();
    const one = rows.find((x) => Number(x.id) === first)!, two = rows.find((x) => Number(x.id) === second)!;
    expect([Number(one.questions), Number(one.breaks)]).toEqual([1, 0]);   // the first keeps its own answers
    expect([Number(two.questions), Number(two.breaks)]).toEqual([1, 1]);   // the break belongs to the second
    expect(Number(one.left_at)).toBe(lastAnswer);                           // closed at her last answer, not at the new start
    expect(one.ended).toBeNull();
    expect(sessionStatus(one.ended, one.last_seen, Date.now(), one.left_at)).toBe("left early");
    expect(sessionEnd(one, Date.now())).toBe(lastAnswer);
    expect(await E.findResumable(first, 20)).toBeNull();                    // a closed session is not picked up again
    expect(sessionStatus(two.ended, two.last_seen, Date.now(), two.left_at)).toBe("in progress");
  });

  it("does not file new work under an old session when the tab was left open for days", async () => {
    const old = await E.startSession(20);
    await answerMain(old, true);
    await E.tickSession(old, 15 * 60_000, false, true);
    // three days pass with the tab open: the page still holds the old session and its clock
    const THREE_DAYS = 3 * 86_400_000;
    await D.run("UPDATE sessions SET started = started - ?, last_seen = last_seen - ? WHERE id = ?", [THREE_DAYS, THREE_DAYS, old]);
    await D.run("UPDATE attempts SET ts = ts - ? WHERE session_id = ?", [THREE_DAYS, old]);
    await E.tickSession(old, 15 * 60_000 + 30_000);                         // the 30-second save from the open tab changes nothing
    const a = await answerMain(old, true);                                  // she answers in that same tab
    const used = Number((await D.one<{ session_id: number }>("SELECT session_id FROM attempts WHERE id = ?", [a.result.attemptId]))!.session_id);
    expect(used).not.toBe(old);                                             // the answer is in a session of its own
    expect(a.result.sessionId).toBe(used);                                  // and the page is told which one
    const b = await answerMain(old, true);                                  // a page that keeps sending the old id still lands in the new session
    expect(b.result.sessionId).toBe(used);

    const rows = await E.recentSessions();
    const was = rows.find((x) => Number(x.id) === old)!, now = rows.find((x) => Number(x.id) === used)!;
    expect(Number(was.questions)).toBe(1);
    expect(sessionStatus(was.ended, was.last_seen, Date.now(), was.left_at)).toBe("left early");
    expect(Date.now() - Number(was.left_at)).toBeGreaterThan(THREE_DAYS - 60_000);   // closed three days ago, not today
    expect(Number(now.questions)).toBe(2);
    expect(Date.now() - Number(now.started)).toBeLessThan(60_000);          // listed under today
    await E.tickSession(old, 20 * 60_000, true);                            // the old page reaching its end screen does not reopen or finish the old row
    expect((await E.recentSessions()).find((x) => Number(x.id) === old)!.ended).toBeNull();
  });

  it("splits a session that already holds work from different days", async () => {
    const id = await E.startSession(20);
    const t0 = Date.now() - 5 * 86_400_000, MIN = 60_000;
    const add = (ts: number) => D.run("INSERT INTO attempts(ts, session_id, skill_id, mode, level, prompt, answer, response, correct, ms, flags, payload) VALUES(?,?,'g3.addsub','learn',2,'1 + 1','2','2',1,60000,'','{}')", [ts, id]);
    for (const m of [0, 1, 2, 3]) await add(t0 + m * MIN);                              // first sitting: 4 answers
    for (const m of [0, 1]) await add(t0 + 2 * 86_400_000 + m * MIN);                   // two days later, same row: 2 answers
    await D.run("INSERT INTO breaks(session_id, ts, seconds, kind) VALUES(?,?,60,'self')", [id, t0 + 2 * 86_400_000 + 30_000]);
    await D.run("UPDATE sessions SET started = ?, last_seen = ?, active_ms = ?, ended = ? WHERE id = ?", [t0, t0 + 2 * 86_400_000 + MIN, 12 * MIN, t0 + 2 * 86_400_000 + 2 * MIN, id]);
    const before = Number((await D.one<{ n: number }>("SELECT COUNT(*) n FROM attempts"))!.n);

    const rows = await E.recentSessions(50);
    const first = rows.find((x) => Number(x.id) === id)!;
    const second = rows.find((x) => Number(x.started) === t0 + 2 * 86_400_000)!;
    expect([Number(first.questions), Number(first.breaks)]).toEqual([4, 0]);
    expect([Number(second.questions), Number(second.breaks)]).toEqual([2, 1]);
    expect(Number(first.left_at)).toBe(t0 + 3 * MIN);                                    // the first sitting ends at its own last answer
    expect(first.ended).toBeNull();
    expect(Number(second.ended)).toBe(t0 + 2 * 86_400_000 + 2 * MIN);                    // the finish belongs to the sitting that reached it
    expect(Number(first.active_ms) + Number(second.active_ms)).toBe(12 * MIN);          // active time is shared out, not invented
    expect(Number(first.active_ms)).toBe(8 * MIN);
    expect(Number((await D.one<{ n: number }>("SELECT COUNT(*) n FROM attempts"))!.n)).toBe(before);   // no answer is lost
    const again = await E.recentSessions(50);                                            // running it again changes nothing
    expect(again.length).toBe(rows.length);
  });

  it("does not let the background save keep a session alive", async () => {
    const id = await E.startSession(20);
    await D.run("UPDATE sessions SET last_seen = ? WHERE id = ?", [Date.now() - 40 * 60_000, id]);
    await E.tickSession(id, 60_000);                                        // the 30-second save from a tab left open
    expect(await E.findResumable(id, 20)).toBeNull();
  });

  it("records an answered question as wrong with her answer, whatever she does on the explanation", async () => {
    const id = await E.startSession(20);
    const { response, result } = await answerMain(id, false);
    expect(result.correct).toBe(false);
    expect(await E.recordExplainTime(result.attemptId, 1500)).toEqual({ skipped: true });
    const saved = (await D.one<{ response: string; correct: number; flags: string }>("SELECT response, correct, flags FROM attempts WHERE id = ?", [result.attemptId]))!;
    expect(saved.response).toBe(response);
    expect(Number(saved.correct)).toBe(0);
    expect(flagLabels(saved.flags)).toBe("explanation skipped");
    const film = await E.gameFilm(id);                                      // game film asks about the wrong answer, and shows it
    expect(film.map((f) => [Number(f.id), f.response])).toContainEqual([result.attemptId, response]);
    const listed = (await E.recentAttempts(5)).find((x) => x.response === response)!;
    expect(Number(listed.correct)).toBe(0);
  });

  it("keeps an activity log, newest first, and never throws from it", async () => {
    await D.logEvent("login", "Chrome on Mac");
    await D.logEvent("server error", "answer: " + "x".repeat(900));
    const ev = await D.recentEvents(2);
    expect(ev.map((e) => e.kind)).toEqual(["server error", "login"]);
    expect(ev[0].detail!.length).toBe(500);                                 // long messages are cut, not refused
    expect(Date.now() - Number(ev[1].ts)).toBeLessThan(5000);
    await expect(D.logEvent("login", null as unknown as string)).resolves.toBeUndefined(); // a bad entry is swallowed
  });

  it("leaves empty page-open rows out of the sessions list", async () => {
    const r = await D.run("INSERT INTO sessions(started, minutes) VALUES(?, 20)", [Date.now()]);
    expect((await E.recentSessions(50)).some((x) => Number(x.id) === Number(r.lastInsertRowid))).toBe(false);
  });

  it("logs breaks and counts them per session", async () => {
    const a = await E.startBreak(sessionId, "self"), b = await E.startBreak(sessionId, "prompted");
    await E.endBreak(a, 42); await E.endBreak(b, 60);
    const s = (await E.recentSessions()).find((x) => Number(x.id) === sessionId)!;
    expect(Number(s.breaks)).toBe(2);
    expect(Number(s.prompted)).toBe(1);
    expect(Number(s.break_seconds)).toBe(102);
  });
});
