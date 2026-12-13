import { createClient, Client, InValue } from "@libsql/client";
import { clampMultiplier, DEFAULT_TIME_MULTIPLIER } from "./rules";

// Local development uses a SQLite file; production uses a hosted Turso database (same SQL).
let client: Client | null = null;
let ready: Promise<void> | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS skill_state (id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'unknown', level INTEGER NOT NULL DEFAULT 1, stage INTEGER NOT NULL DEFAULT 0, next_check INTEGER, mastered_at INTEGER, since INTEGER, traced INTEGER);
CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, session_id INTEGER, skill_id TEXT, mode TEXT NOT NULL, level INTEGER, prompt TEXT, answer TEXT, response TEXT, correct INTEGER NOT NULL, ms INTEGER, flags TEXT, label TEXT, explain_ms INTEGER, payload TEXT);
CREATE INDEX IF NOT EXISTS attempts_skill ON attempts(skill_id, ts);
CREATE INDEX IF NOT EXISTS attempts_session ON attempts(session_id);
CREATE TABLE IF NOT EXISTS fact_state (fact TEXT PRIMARY KEY, box INTEGER NOT NULL DEFAULT 0, last_ms INTEGER, due INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, started INTEGER NOT NULL, ended INTEGER, minutes INTEGER, active_ms INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS challenges (id INTEGER PRIMARY KEY AUTOINCREMENT, grade INTEGER NOT NULL, started INTEGER NOT NULL, finished INTEGER, questions TEXT NOT NULL, idx INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, passed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS rewards (id INTEGER PRIMARY KEY AUTOINCREMENT, grade INTEGER NOT NULL, amount REAL NOT NULL, earned INTEGER NOT NULL, paid INTEGER);
CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, created INTEGER NOT NULL, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS breaks (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER, ts INTEGER NOT NULL, seconds INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS breaks_session ON breaks(session_id);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT);
`;

// Columns added after the first release. Each is added only if it is missing, so an existing database
// upgrades itself on first use and keeps every row it already has.
const ADDED_COLUMNS: [table: string, column: string, type: string][] = [
  ["attempts", "calc", "INTEGER"],          // 1 if the on-screen calculator was opened for this answer
  ["skill_state", "example_at", "INTEGER"], // when the worked example was last completed for this learning period
  ["sessions", "left_at", "INTEGER"],       // set when an unfinished session is closed: the time of her last answer or break in it
  ["sessions", "last_seen", "INTEGER"],     // her last activity in the session, used to resume it and to tell "left early" from "in progress"
];
async function migrate(c: Client) {
  await c.executeMultiple(SCHEMA);
  for (const [table, column, type] of ADDED_COLUMNS) {
    const cols = await c.execute(`SELECT name FROM pragma_table_info('${table}')`);
    if (cols.rows.some((r) => r.name === column)) continue;
    // Two servers can start at the same moment and both try to add the column; the second one finding it there is fine.
    await c.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).catch((e) => { if (!/duplicate column/i.test(String(e?.message ?? e))) throw e; });
  }
}

export async function db(): Promise<Client> {
  if (!client) {
    client = createClient({ url: process.env.TURSO_DATABASE_URL || "file:local.db", authToken: process.env.TURSO_AUTH_TOKEN });
    ready = migrate(client);
  }
  // If the start-up check fails (a brief database outage), forget it so the next request tries again.
  // Without this, one failure would leave this server answering every request with an error until it was recycled.
  try { await ready; } catch (e) { client = null; ready = null; throw e; }
  return client!;
}

export async function all<T = Record<string, unknown>>(sql: string, args: InValue[] = []): Promise<T[]> {
  const r = await (await db()).execute({ sql, args });
  return r.rows as unknown as T[];
}
export async function one<T = Record<string, unknown>>(sql: string, args: InValue[] = []): Promise<T | undefined> {
  return (await all<T>(sql, args))[0];
}
export async function run(sql: string, args: InValue[] = []) {
  return (await db()).execute({ sql, args });
}

// ── Settings
export interface Settings {
  rewards: Record<string, number>;   // grade → amount earned for 100% on that grade's challenge
  currency: string;
  interests: string;                 // used to theme AI explanations
  autoRead: boolean;
  minutes: number;                   // standard session length
  shortMinutes: number;              // fallback session length
  ai: boolean;
  name: string;
  timeMultiplier: number;            // extra time on speed targets, 1.0 to 2.0
  calculator: boolean;               // on-screen calculator on applied problems
}
export const DEFAULT_SETTINGS: Settings = {
  rewards: { "3": 20, "4": 30, "5": 40, "6": 60, "7": 80, "8": 120 },
  currency: "$",
  interests: "",
  autoRead: false,
  minutes: 20,
  shortMinutes: 10,
  ai: true,
  name: "Amira",
  timeMultiplier: DEFAULT_TIME_MULTIPLIER,
  calculator: true,
};
export async function getSettings(): Promise<Settings> {
  const rows = await all<{ key: string; value: string }>("SELECT key, value FROM settings");
  const s: Settings = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows) (s as unknown as Record<string, unknown>)[r.key] = JSON.parse(r.value);
  s.timeMultiplier = clampMultiplier(s.timeMultiplier);
  return s;
}
export async function saveSettings(patch: Partial<Settings>) {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    const val = k === "timeMultiplier" ? clampMultiplier(v) : k === "calculator" ? !!v : v;
    await run("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [k, JSON.stringify(val)]);
  }
}

// ── Activity log
// A plain record of what happened on the site (logins, pages opened, sessions started and finished, and anything
// that went wrong), so the parent dashboard can show what took place without anyone having to remember.
export type EventKind = "login" | "login failed" | "home opened" | "session page opened" | "session started" | "session finished" | "server error" | "page error";
/** Never throws: a failed log entry must not break the request it describes. */
export async function logEvent(kind: EventKind, detail = "") {
  try {
    await run("INSERT INTO events(ts, kind, detail) VALUES(?,?,?)", [Date.now(), kind, detail.slice(0, 500)]);
    if (Math.random() < 0.02) await run("DELETE FROM events WHERE ts < ?", [Date.now() - 90 * 86_400_000]);
  } catch (e) { console.error("could not write activity log", kind, detail, e); }
}
export async function recentEvents(limit = 80) {
  return all<{ ts: number; kind: string; detail: string | null }>("SELECT ts, kind, detail FROM events ORDER BY id DESC LIMIT ?", [limit]);
}
