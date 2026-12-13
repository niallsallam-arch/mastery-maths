"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api, Button, Card, FractionBar, SpeakButton, speak } from "@/components/ui";
import { levelOf } from "@/lib/level";
import { SESSION_KEY, SESSION_RESUME_MS } from "@/lib/rules";
import { BreakScreen, Calculator, Checkpoint, Example, MidpointOffer, WorkedExample } from "@/components/learner";

type Item = { id: string; mode: string; skillTitle?: string; grade?: number; prompt: string; speak: string; kind: string; choices?: string[]; unit?: string; visual?: { type: "fractionBar"; parts: number; shaded: number }; progress?: { idx: number; total: number; block: number; blocks: number; q: number; blockSize: number }; calculator?: boolean };
type Intro = { grade: number; total: number; blocks: number; reward: number; currency: string; retake: boolean };
type Check = { block: number; blocks: number; done: number; total: number };
type Result = { correct: boolean; answer: string; feedback?: string; steps: string[]; attemptId: number; coach?: string; factMs?: number; fluent?: boolean; factBestMs?: number; checkpoint?: Check; event?: any; sessionId?: number };
type FilmItem = { id: number; prompt: string; answer: string; response: string };
type Segment = "facts" | "review" | "main";

const secs = (ms: number) => (ms / 1000).toFixed(1);
/** Fact feedback: her time against her own recent best for that fact. */
function factFlash(r: Result) {
  const base = `Correct · ${secs(r.factMs!)} s`;
  const versus = r.factBestMs === undefined ? "first time" : r.factMs! < r.factBestMs ? `new best (was ${secs(r.factBestMs)} s)` : `your best ${secs(r.factBestMs)} s`;
  return `${base} · ${versus}${r.fluent ? " ⚡" : ""}`;
}

const SEG_LABEL: Record<string, string> = { facts: "Fact sprint", review: "Quick check-back", main: "Main work", film: "Game film" };

export default function Page() { return <Suspense><Session /></Suspense>; }

// The session this tab is in, kept for a reload. The home page clears it, so every Start is a new session.
const remembered = () => { try { return Number(sessionStorage.getItem(SESSION_KEY)) || 0; } catch { return 0; } };
const remember = (id: number) => { try { sessionStorage.setItem(SESSION_KEY, String(id)); } catch {} };
const forget = () => { try { sessionStorage.removeItem(SESSION_KEY); } catch {} };

function Session() {
  const router = useRouter();
  const params = useSearchParams();
  const short = params.get("m") === "short";
  const devSkip = process.env.NODE_ENV !== "production" && params.get("skip") === "1"; // dev only: start at main work
  const [ready, setReady] = useState(false);
  const [minutes, setMinutes] = useState(20);
  const [autoRead, setAutoRead] = useState(false);
  const [phase, setPhase] = useState<"loading" | "item" | "feedback" | "intro" | "challengeDone" | "film" | "summary" | "break" | "offer" | "checkpoint" | "example">("loading");
  const [segment, setSegment] = useState<Segment | "film">("facts");
  const [item, setItem] = useState<Item | null>(null);
  const [intro, setIntro] = useState<Intro | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [aiText, setAiText] = useState<string | null | undefined>(undefined);
  const [answer, setAnswer] = useState("");
  const [given, setGiven] = useState(""); // what she answered, typed or chosen, for the feedback screen
  const [flash, setFlash] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [film, setFilm] = useState<FilmItem[]>([]);
  const [stats, setStats] = useState({ n: 0, c: 0, fast: 0, mastered: [] as string[] });
  const [idle, setIdle] = useState(false);
  const [factTarget, setFactTarget] = useState(3000);
  const [checkpoint, setCheckpoint] = useState<Check | null>(null);
  const [example, setExample] = useState<Example | null>(null);

  const active = useRef(0), lastInput = useRef(Date.now()), shownAt = useRef(0), feedbackAt = useRef(0), busy = useRef(false), reviewEmpty = useRef(false);
  // Learner settings state: breaks pause the clock; the calculator flag is per question.
  // The session row is only created on her first answer or break; until then `sid` is null.
  const sid = useRef<number | null>(null), creating = useRef<Promise<number> | null>(null);
  const paused = useRef(false), midOffered = useRef(false), calcOpened = useRef(false), pendingCheck = useRef<Check | null>(null), prefer = useRef<{ skillId: string; avoid: string } | null>(null);
  const brk = useRef<{ id: Promise<number | null>; started: number; resume: "item" | "next" } | null>(null);
  // When she last answered or took a break on this page (or opened it). A page left open past the resume window
  // starts again as a new session on her next key press or click, so old work and new work are never mixed.
  const lastWork = useRef(Date.now()), done = useRef(false);
  const total = minutes * 60_000;
  const bounds = { facts: Math.max(2, Math.round(minutes * 0.15)) * 60_000, review: 0, film: total - Math.max(1, Math.round(minutes * 0.1)) * 60_000 };
  bounds.review = bounds.facts + Math.max(1, Math.round(minutes * 0.15)) * 60_000;

  // Active-time clock: only counts while the tab is visible, she has touched the keyboard or mouse in the last minute, and she is not on a break.
  useEffect(() => {
    const restartIfStale = () => {
      if (done.current || Date.now() - lastWork.current <= SESSION_RESUME_MS) return false;
      forget(); window.location.reload();
      return true;
    };
    const touch = () => { if (restartIfStale()) return; lastInput.current = Date.now(); setIdle(false); };
    const shown = () => { if (document.visibilityState === "visible") restartIfStale(); };
    window.addEventListener("keydown", touch); window.addEventListener("pointerdown", touch); document.addEventListener("visibilitychange", shown);
    const t = setInterval(() => {
      const quiet = Date.now() - lastInput.current;
      if (!paused.current && document.visibilityState === "visible" && quiet < 60_000) active.current += 1000;
      if (quiet > 45_000) setIdle(true);
    }, 1000);
    return () => { clearInterval(t); window.removeEventListener("keydown", touch); window.removeEventListener("pointerdown", touch); document.removeEventListener("visibilitychange", shown); };
  }, []);
  useEffect(() => { const t = setInterval(() => { if (sid.current) api("tick", { sessionId: sid.current, activeMs: active.current }).catch(() => {}); }, 30_000); return () => clearInterval(t); }, []);
  function ensureSession(): Promise<number> {
    if (sid.current) return Promise.resolve(sid.current);
    if (!creating.current) creating.current = api<{ sessionId: number }>("session/start", { short }).then((s) => { sid.current = s.sessionId; remember(s.sessionId); return s.sessionId; }).finally(() => { creating.current = null; });
    return creating.current;
  }

  useEffect(() => {
    (async () => {
      try {
        const st = await api("state"); setAutoRead(st.settings.autoRead); if (st.settings.factTargetMs) setFactTarget(st.settings.factTargetMs);
        const s = await api("session/peek", { short, resumeId: remembered() }); setMinutes(s.minutes);
        if (s.resume) {
          // A reload of this page within 30 minutes carries on: same session, clock where it was, no second fact sprint.
          // Pressing Start on the home page is always a new session (the home page forgets the remembered one).
          sid.current = s.resume.sessionId; active.current = s.resume.activeMs;
          if (s.resume.activeMs >= (s.minutes * 60_000) / 2) midOffered.current = true;
          setStats((x) => ({ ...x, n: s.resume.questions, c: s.resume.correct }));
        } else if (devSkip) { active.current = Math.round(s.minutes * 0.3) * 60_000 + 60_000; reviewEmpty.current = true; }
        setReady(true);
      } catch { router.push("/"); }
    })();
  }, [short, router, devSkip]);

  const pickSegment = useCallback((): Segment | "film" => {
    const a = active.current;
    if (a < bounds.facts) return "facts";
    if (a < bounds.review && !reviewEmpty.current) return "review";
    if (a < bounds.film) return "main";
    return "film";
  }, [bounds.facts, bounds.review, bounds.film]);

  const advance = useCallback(async (skipOffer = false) => {
    if (!ready) return;
    const seg = pickSegment();
    // Once per session, at the halfway mark, offer a break between questions.
    if (!skipOffer && !midOffered.current && seg !== "film" && active.current >= total / 2) { midOffered.current = true; setPhase("offer"); return; }
    setSegment(seg);
    setResult(null); setAiText(undefined); setAnswer(""); setFlash(null);
    if (seg === "film") {
      const f = sid.current ? await api<{ items: FilmItem[] }>("gamefilm", { sessionId: sid.current }).catch(() => ({ items: [] as FilmItem[] })) : { items: [] };
      setFilm(f.items); setPhase(f.items.length ? "film" : "summary");
      if (!f.items.length) finish();
      return;
    }
    // A dropped connection must not leave her on a blank screen: try a few times before saying so.
    let r: any = null;
    for (let tries = 0; !r; tries++) {
      try { r = await api("next", { sessionId: sid.current ?? 0, segment: seg, prefer: prefer.current?.skillId, avoid: prefer.current?.avoid }); }
      catch (e: any) {
        if (e?.status === 401) { router.push("/"); return; }
        if (tries >= 4) { showToast("Could not load the next question. Check the internet, then reload this page."); return; }
        await new Promise((res) => setTimeout(res, 1500 * (tries + 1)));
      }
    }
    prefer.current = null;
    if (r.empty) { reviewEmpty.current = true; return advance(true); }
    if (r.example) { setExample(r.example); setPhase("example"); if (autoRead) speak(r.example.speak); return; }
    if (r.intro) { setIntro(r.intro); setPhase("intro"); return; }
    if (r.item) { calcOpened.current = false; setItem(r.item); setPhase("item"); shownAt.current = Date.now(); if (autoRead) speak(r.item.speak); }
  }, [ready, pickSegment, autoRead, total]);

  // After an answer: a finished challenge block shows its checkpoint first.
  function afterAnswer() {
    busy.current = false;
    if (pendingCheck.current) {
      setCheckpoint(pendingCheck.current); pendingCheck.current = null;
      if (active.current >= total / 2) midOffered.current = true; // the checkpoint already offers a break
      setPhase("checkpoint");
      return;
    }
    advance();
  }

  // Breaks pause the active-time clock and are logged. "item" returns to the same question; "next" moves on.
  function startBreak(kind: "self" | "prompted", resume: "item" | "next") {
    if (busy.current || !ready) return;
    paused.current = true;
    brk.current = { id: ensureSession().then((sessionId) => api<{ id: number }>("break/start", { sessionId, kind })).then((x) => x.id).catch(() => null), started: Date.now(), resume };
    setPhase("break");
  }
  function endBreak() {
    const b = brk.current;
    if (!b) return;
    brk.current = null;
    const elapsed = Date.now() - b.started;
    b.id.then((id) => { if (id !== null) api("break/end", { id, seconds: Math.round(elapsed / 1000) }).catch(() => {}); });
    paused.current = false; lastInput.current = Date.now(); lastWork.current = Date.now(); setIdle(false);
    // Break time is not counted in the answer time. A fact is swapped for a new one so fact times stay honest.
    if (b.resume === "item" && item && item.mode !== "fact") { shownAt.current += elapsed; setPhase("item"); }
    else advance(true);
  }

  useEffect(() => { if (ready) advance(); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(resp: string) {
    if (!item || busy.current || !resp.trim()) return;
    busy.current = true;
    try {
      const ms = Date.now() - shownAt.current;
      const sessionId = await ensureSession();
      const r = await api<Result>("answer", { itemId: item.id, response: resp, ms, calc: calcOpened.current, sessionId, activeMs: active.current });
      lastWork.current = Date.now();
      // The server files an answer under a live session only. If it moved this one to a new session, carry on in that one from zero.
      if (r.sessionId && r.sessionId !== sessionId) { sid.current = r.sessionId; remember(r.sessionId); active.current = 0; midOffered.current = false; reviewEmpty.current = false; }
      pendingCheck.current = r.checkpoint ?? null;
      setStats((s) => ({ n: s.n + 1, c: s.c + (r.correct ? 1 : 0), fast: s.fast + (r.fluent ? 1 : 0), mastered: r.event?.type === "mastered" ? [...s.mastered, r.event.skill] : s.mastered }));
      if (r.event?.type === "mastered") showToast(`Mastered: ${r.event.skill}`);
      if (r.event?.type === "traced") showToast(`Let's shore up the basics first: ${r.event.skills.join(", ")}`);
      if (r.event?.type === "reopened") showToast(`${r.event.skill} needs a refresh. Back on the list.`);
      if (r.event?.type === "challengeDone") { setResult(r); setPhase("challengeDone"); return; }
      if (r.correct && !r.feedback) {
        setFlash(r.factMs ? factFlash(r) : "Correct");
        setTimeout(afterAnswer, item.mode === "fact" ? 1100 : 900);
        return;
      }
      setGiven(resp.trim()); setResult(r); setPhase("feedback"); feedbackAt.current = Date.now();
      if (item.mode !== "fact" && !r.feedback?.startsWith("Right amount")) {
        api<{ text: string | null }>("explain", { attemptId: r.attemptId }).then((x) => setAiText(x.text)).catch(() => setAiText(null));
      } else setAiText(null);
    } catch (e: any) {
      busy.current = false;
      if (e?.status === 401) { router.push("/"); return; }
      // 410: this question is no longer open on the server (already answered, or timed out). Retrying can never work, so move on.
      if (e?.status === 410) { showToast("That question had closed. Here is a new one."); advance(true); return; }
      showToast("Something went wrong saving that. Try again.");
    }
  }

  // Marks the session finished. Retried, because a session she completed must not show as left early over one lost request.
  async function finish() {
    done.current = true;
    for (let tries = 0; sid.current && tries < 4; tries++) {
      try { await api("tick", { sessionId: sid.current, activeMs: active.current, end: true }); return; }
      catch { await new Promise((res) => setTimeout(res, 2000 * (tries + 1))); }
    }
  }

  // The explanation timer starts when the explanation is on screen, not while it is still loading.
  useEffect(() => { if (phase === "feedback" && aiText !== undefined) feedbackAt.current = Date.now(); }, [phase, aiText]);

  async function gotIt() {
    if (result && item?.mode !== "fact") {
      try {
        const r = await api<{ skipped: boolean }>("explain-time", { attemptId: result.attemptId, ms: Date.now() - feedbackAt.current });
        if (r.skipped) showToast("Read the explanation through before moving on. That's where the learning happens.");
      } catch { /* a lost timing note must not stop her moving on */ }
    }
    afterAnswer();
  }
  function showToast(t: string) { setToast(t); setTimeout(() => setToast(null), 4500); }

  const pct = Math.min(100, (active.current / total) * 100);

  return (
    <main className="max-w-3xl mx-auto px-5 py-6">
      <header className="flex items-center gap-4 mb-6">
        <Link href="/" className="text-soft hover:text-ink text-base">← Home</Link>
        <div className="flex-1 h-2 rounded-full bg-line overflow-hidden"><div className="h-full bg-teal transition-all duration-1000" style={{ width: `${pct}%` }} /></div>
        <span className="text-soft text-base w-36 text-right">{SEG_LABEL[segment]}</span>
      </header>

      {toast && <div className="pop mb-4 rounded-xl bg-gold-soft border border-gold/40 px-4 py-3">{toast}</div>}

      {phase === "item" && item && (
        <Card className="pop">
          <div className="flex justify-between items-center text-soft text-base mb-4">
            <span>{item.mode === "fact" ? `Fast facts: beat your own best. Target ${Number(secs(factTarget))} seconds` : item.skillTitle}</span>
            {item.progress && <span>Block {item.progress.block} · question {item.progress.q} of {item.progress.blockSize}</span>}
          </div>
          <div className="flex items-start gap-4 mb-6">
            <SpeakButton text={item.speak} />
            <div className={`problem ${item.prompt.length > 40 ? "long" : ""}`}>{item.prompt}</div>
          </div>
          {item.visual?.type === "fractionBar" && <div className="mb-6"><FractionBar parts={item.visual.parts} shaded={item.visual.shaded} /></div>}
          {flash ? (
            <div className="pop text-2xl font-semibold text-teal py-3">{flash}</div>
          ) : item.kind === "choice" ? (
            <div className="flex gap-3">{item.choices!.map((c) => <button key={c} onClick={() => submit(c)} className="big-answer w-24 h-20 rounded-xl border-2 border-line hover:border-teal bg-paper">{c}</button>)}</div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); submit(answer); }} className="flex items-center gap-3">
              {item.unit === "$" && <span className="big-answer text-soft">$</span>}
              <input autoFocus value={answer} onChange={(e) => setAnswer(e.target.value)} autoComplete="off" spellCheck={false} aria-label="Your answer"
                className="big-answer w-full max-w-xs border-2 border-line focus:border-teal outline-none rounded-xl px-4 py-2 bg-paper" />
              {item.unit && item.unit !== "$" && <span className="big-answer text-soft">{item.unit}</span>}
              <Button type="submit" className="text-xl px-6 py-4">Check</Button>
            </form>
          )}
          {item.kind === "fraction" && !flash && <p className="text-soft text-base mt-3">Type fractions like 3/4, and mixed numbers like 1 3/4.</p>}
          {idle && !flash && <p className="text-soft text-base mt-4">Stuck? Tap the speaker to hear it again, or give it your best try. A wrong answer is useful.</p>}
          {!flash && (
            <div className="flex justify-between items-end gap-4 mt-6 pt-4 border-t border-line">
              <div>{item.calculator && <Calculator key={item.id} onOpen={() => { calcOpened.current = true; }} />}</div>
              <Button kind="quiet" onClick={() => startBreak("self", "item")}>Take a break</Button>
            </div>
          )}
        </Card>
      )}

      {phase === "break" && <BreakScreen onDone={endBreak} />}
      {phase === "offer" && <MidpointOffer onBreak={() => startBreak("prompted", "next")} onContinue={() => advance(true)} />}
      {phase === "checkpoint" && checkpoint && <Checkpoint {...checkpoint} onBreak={() => startBreak("prompted", "next")} onContinue={() => advance(true)} />}
      {phase === "example" && example && (
        <WorkedExample key={example.skillId + example.prompt} example={example} onDone={async () => { await api("example/done", { skillId: example.skillId }).catch(() => {}); prefer.current = { skillId: example.skillId, avoid: example.prompt }; advance(true); }} />
      )}

      {phase === "feedback" && result && item && (
        <Card className="pop">
          <div className="text-soft text-base mb-2">{item.prompt}</div>
          {result.feedback?.startsWith("Right amount") ? (
            <p className="text-xl mb-4">{result.feedback}</p>
          ) : (
            <>
              <p className="text-xl mb-1">You put <span className="font-semibold">{given}</span>. The answer is <span className="font-semibold text-teal">{item.unit === "$" ? "$" : ""}{result.answer}{item.unit && item.unit !== "$" ? ` ${item.unit}` : ""}</span>.</p>
              {result.feedback && <p className="text-soft mb-2">{result.feedback}</p>}
            </>
          )}
          {result.coach && <p className="rounded-xl bg-rose-soft px-4 py-2 my-3">{result.coach}</p>}
          {item.mode !== "fact" && (
            <div className="rounded-xl bg-teal-soft px-5 py-4 my-4">
              {aiText === undefined ? <p className="text-soft">Working out the clearest way to explain it…</p> : (
                <div className="flex gap-3 items-start">
                  <SpeakButton text={aiText ?? result.steps.join(". ")} />
                  <div className="whitespace-pre-line">{aiText ?? result.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}</div>
                </div>
              )}
            </div>
          )}
          <Button onClick={gotIt} disabled={item.mode !== "fact" && aiText === undefined} className="mt-2">{item.mode === "fact" ? "Next" : "Got it. Try another"}</Button>
        </Card>
      )}

      {phase === "intro" && intro && (
        <Card className="pop text-center py-10">
          <div className="text-soft uppercase tracking-wider text-sm">{intro.retake ? "Retake" : "Challenge"}</div>
          <h2 className="text-4xl font-semibold my-2">Level {levelOf(intro.grade)}</h2>
          <p className="text-xl mb-1">{intro.total} questions{intro.blocks > 1 ? ` in ${intro.blocks} short blocks` : ""}. Get every one right to pass.</p>
          {intro.reward > 0 && <p className="text-2xl font-semibold text-gold mb-6">100% earns {intro.currency}{intro.reward}</p>}
          <p className="text-soft mb-6">No rush. You can stop part way and carry on next time.</p>
          <Button kind="gold" className="text-xl px-8 py-4" onClick={async () => { try { await api("challenge/start", { grade: intro.grade }); advance(true); } catch { showToast("Could not start it. Try again."); } }}>Start the challenge</Button>
        </Card>
      )}

      {phase === "challengeDone" && result?.event && (
        <Card className="pop text-center py-10">
          {result.event.passed ? (
            <>
              <h2 className="text-4xl font-semibold mb-2">Level {levelOf(result.event.grade)}: 100%</h2>
              {result.event.reward > 0 && <p className="text-3xl font-semibold text-gold mb-4">You earned {result.event.currency}{result.event.reward}</p>}
              <p className="text-xl mb-6">{result.event.grade >= 8 ? "Passed. That is every level." : `Passed. On to Level ${levelOf(result.event.grade + 1)}.`}</p>
            </>
          ) : (
            <>
              <h2 className="text-3xl font-semibold mb-2">Level {levelOf(result.event.grade)}: {result.event.correct} of {result.event.total}</h2>
              <p className="text-xl mb-2">{result.event.total - result.event.correct <= 3 ? "Close." : "Good map of where to work."} Fill these, then retake for the 100:</p>
              <ul className="mb-6">{result.event.holes.map((h: string) => <li key={h} className="text-lg">• {h}</li>)}</ul>
            </>
          )}
          <Button onClick={() => { busy.current = false; advance(); }}>Keep going</Button>
        </Card>
      )}

      {phase === "film" && film[0] && (
        <Card className="pop">
          <h2 className="text-xl font-semibold mb-1">Game film</h2>
          <p className="text-soft mb-5">Look back at one you missed today. Be honest. It helps the app send you the right practice.</p>
          <div className="problem long mb-2">{film[0].prompt}</div>
          <p className="text-xl mb-6">You put <b>{film[0].response}</b>. The answer was <b className="text-teal">{film[0].answer}</b>.</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => label("careless")}>I knew it. I slipped</Button>
            <Button kind="quiet" onClick={() => label("didnt_know")}>I didn&apos;t know how</Button>
          </div>
        </Card>
      )}

      {phase === "summary" && (
        <Card className="pop text-center py-10">
          <h2 className="text-3xl font-semibold mb-4">Done for today</h2>
          <p className="text-xl">{stats.n} questions · {stats.c} correct{stats.fast ? ` · ${stats.fast} lightning facts` : ""}</p>
          {stats.mastered.length > 0 && <p className="text-xl mt-3">Mastered today: {stats.mastered.join(", ")}</p>}
          <Link href="/" className="inline-block mt-8"><Button>Back home</Button></Link>
        </Card>
      )}
    </main>
  );

  async function label(l: "careless" | "didnt_know") {
    await api("label", { attemptId: film[0].id, label: l }).catch(() => {}); // a lost label must not stop the session finishing
    const rest = film.slice(1); setFilm(rest);
    if (!rest.length) { setPhase("summary"); finish(); }
  }
}
