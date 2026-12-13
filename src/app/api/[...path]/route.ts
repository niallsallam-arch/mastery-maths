import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { passcodeFor, tokenFor, requireRole, currentRole, Role } from "@/lib/auth";
import * as E from "@/lib/engine";
import { getSettings, saveSettings, one, run, logEvent, recentEvents } from "@/lib/db";
import { explain, parentSummary, aiAvailable } from "@/lib/ai";
import { SKILL } from "@/lib/skills";
import { factTargetMs, flagLabels } from "@/lib/rules";

export const dynamic = "force-dynamic";
const ok = (d: unknown) => NextResponse.json(d);
const deny = () => NextResponse.json({ error: "unauthorised" }, { status: 401 });

/** A short name for the browser and device, for the activity log. */
function device(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "browser";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "device";
  return `${browser} on ${os}`;
}

// Every request goes through here, so anything that goes wrong is written to the activity log and
// answered with a readable error, never a blank failure.
async function handle(req: NextRequest, path: string[]) {
  try { return await handleRoute(req, path); }
  catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("api error", path.join("/"), e);
    await logEvent("server error", `${path.join("/")}: ${message} (${device(req)})`);
    return NextResponse.json({ error: "Something went wrong on the server." }, { status: 500 });
  }
}

async function handleRoute(req: NextRequest, path: string[]) {
  const route = path.join("/");
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  if (route === "login") {
    const role = body.role as Role;
    if (role !== "student" && role !== "parent") return deny();
    const expected = passcodeFor(role);
    if (process.env.NODE_ENV === "production" && !process.env[role === "student" ? "STUDENT_PASSCODE" : "PARENT_PASSCODE"]) return NextResponse.json({ error: "Passcodes not configured" }, { status: 500 });
    if (String(body.passcode || "").trim().toLowerCase() !== expected.toLowerCase()) {
      if (role === "student") await logEvent("login failed", device(req));
      return NextResponse.json({ error: "That passcode didn't work." }, { status: 401 });
    }
    if (role === "student") await logEvent("login", device(req));
    (await cookies()).set("m_auth", tokenFor(role), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 180, path: "/" });
    return ok({ role });
  }
  if (route === "logout") { (await cookies()).delete("m_auth"); return ok({}); }
  if (route === "me") return ok({ role: await currentRole() });

  if (route.startsWith("parent/")) {
    if ((await currentRole()) !== "parent") return deny();
    if (route === "parent/overview") {
      const [ov, settings, attempts, sessions, events] = await Promise.all([E.overview(), getSettings(), E.recentAttempts(200), E.recentSessions(12), recentEvents(80)]);
      return ok({ ...ov, settings, ai: aiAvailable(), sessions, events, attempts: attempts.map((a) => ({ ...a, flags: flagLabels(a.flags), skill: SKILL[a.skill_id]?.title ?? a.skill_id })) });
    }
    if (route === "parent/settings") { await saveSettings(body); return ok(await getSettings()); }
    if (route === "parent/paid") { await run("UPDATE rewards SET paid = ? WHERE id = ?", [Date.now(), body.id]); return ok({}); }
    if (route === "parent/summary") {
      const [ov, attempts] = await Promise.all([E.overview(), E.recentAttempts(400)]);
      const weekAgo = Date.now() - 7 * 86_400_000;
      const text = await parentSummary({ overview: { ...ov, rewards: undefined }, attempts: attempts.filter((a) => a.ts > weekAgo).map((a) => ({ skill: SKILL[a.skill_id]?.title ?? a.skill_id, mode: a.mode, correct: !!a.correct, seconds: Math.round(a.ms / 100) / 10, flags: flagLabels(a.flags), label: a.label })) });
      return ok({ text: text ?? "AI summaries need an ANTHROPIC_API_KEY." });
    }
    return deny();
  }

  const role = await currentRole();
  if (!role) return deny();
  const who = role === "student" ? "" : "parent login, "; // the parent can open the student pages too; the log says so
  // The page reports a request that failed in the browser (also ones saved up while offline).
  if (route === "log") { await logEvent("page error", `${who}${String(body.what ?? "").slice(0, 300)} (${device(req)})`); return ok({}); }
  switch (route) {
    case "state": {
      if (body.from === "home" || req.nextUrl.searchParams.get("from") === "home") await logEvent("home opened", `${who}${device(req)}`);
      const [ov, s] = await Promise.all([E.overview(), getSettings()]);
      return ok({ ...ov, settings: { name: s.name, autoRead: s.autoRead, minutes: s.minutes, shortMinutes: s.shortMinutes, currency: s.currency, rewards: s.rewards, factTargetMs: factTargetMs(s.timeMultiplier) } });
    }
    case "session/peek": { // page open: nothing is saved yet; a reload passes the session this tab was in, to carry it on
      const s = await getSettings();
      const minutes = body.short ? s.shortMinutes : s.minutes;
      const resume = await E.findResumable(Number(body.resumeId) || 0, minutes);
      await logEvent("session page opened", `${who}${minutes} min${resume ? `, carrying on session ${resume.sessionId}` : ""}, ${device(req)}`);
      return ok({ minutes, resume });
    }
    case "session/start": { // called on her first answer or first break
      const s = await getSettings();
      const minutes = body.short ? s.shortMinutes : s.minutes;
      const sessionId = await E.startSession(minutes);
      await logEvent("session started", `${who}session ${sessionId}, ${minutes} min`);
      return ok({ sessionId, minutes });
    }
    case "next": return ok(await E.nextItem(Number(body.sessionId) || 0, body.segment, typeof body.prefer === "string" ? body.prefer : undefined, typeof body.avoid === "string" ? body.avoid : undefined));
    case "example/done": await E.completeExample(String(body.skillId)); return ok({});
    case "break/start": {
      const sid = (await E.liveSession(Number(body.sessionId))) ?? Number(body.sessionId);
      return ok({ id: await E.startBreak(sid, body.kind === "prompted" ? "prompted" : "self"), sessionId: sid });
    }
    case "break/end": await E.endBreak(Number(body.id), Number(body.seconds)); return ok({});
    case "challenge/start": return ok({ id: await E.startChallenge(Number(body.grade)) });
    case "answer": {
      const sid = Number(body.sessionId) || undefined;
      const r = await E.submit(String(body.itemId), String(body.response ?? ""), Number(body.ms) || 0, body.calc === true, sid);
      // Keeps the saved clock current to her last answer. If the answer was moved to a newer session (the page had
      // been left open), the page's old clock does not belong to that session, so it is not saved against it.
      if (r?.sessionId && Number.isFinite(Number(body.activeMs))) await E.tickSession(r.sessionId, r.sessionId === sid ? Number(body.activeMs) : 0, false, true);
      return r ? ok(r) : NextResponse.json({ error: "expired" }, { status: 410 });
    }
    case "explain": {
      const s = await getSettings();
      if (!s.ai) return ok({ text: null });
      const a = await one<{ prompt: string; answer: string; response: string; payload: string }>("SELECT prompt, answer, response, payload FROM attempts WHERE id = ?", [Number(body.attemptId)]);
      if (!a) return ok({ text: null });
      try {
        return ok({ text: await explain({ prompt: a.prompt, answer: a.answer, response: a.response, steps: JSON.parse(a.payload).steps, interests: s.interests }) });
      } catch (e) { console.error(e); return ok({ text: null }); }
    }
    case "explain-time": return ok(await E.recordExplainTime(Number(body.attemptId), Number(body.ms)));
    case "gamefilm": return ok({ items: await E.gameFilm(Number(body.sessionId)) });
    case "label": await E.labelAttempt(Number(body.attemptId), body.label); return ok({});
    case "tick":
      await E.tickSession(Number(body.sessionId), Number(body.activeMs), !!body.end);
      if (body.end) await logEvent("session finished", `${who}session ${Number(body.sessionId)}, ${Math.round(Number(body.activeMs) / 60_000)} active min`);
      return ok({});
  }
  return NextResponse.json({ error: "not found" }, { status: 404 });
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) { return handle(req, (await ctx.params).path); }
export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) { return handle(req, (await ctx.params).path); }
