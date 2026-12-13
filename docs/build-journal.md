# Build journal: Mastery Maths with Claude Code

A running record of how this app was built with Claude, written so it can later become a guide for others. Each entry: what we did, why, and what was learned. Newest entries at the bottom.

Claude: at the end of any session that changes the project, add a dated entry here (what was done, decisions made, lessons for a first-time builder). Keep it plain English. No m-dashes.

---

## 2026-11-18 · 1. From podcast to product brief (Claude chat, in a Project)

**What happened.** Uploaded the transcript of Peter Attia's interview with the Alpha School founder and asked Claude to extract the mastery thesis for maths: age grade versus knowledge grade, the 100% bar, fact fluency and working memory, 20–30 hours per grade, game film, the waste meter, and motivation via "100 for 100".

**Decisions.** Build a private web app for one student. Answers are computed by code, never by the AI; the AI only explains. No chat box. Sessions of 20 minutes with a 10-minute fallback. Laptop browser. Hosted privately. Money as the reward.

**Lesson.** Answer the clarifying questions before any build starts (curriculum, device, hosting, AI use, motivation, time budget). Each answer changed the design.

## 2026-11-18 · 2. Phase 1 built in one session

**What happened.** Claude scaffolded a Next.js app and built: a skill map of 43 BC curriculum skills (Grades 3–8) with prerequisite links; problem generators; answer marking; the mastery engine; the session runner; grade challenges with rewards; and a parent dashboard.

**How it was checked.** 131 automated tests (400 generated problems per skill per difficulty level, each checked by an independent calculator), a scripted play-through of the whole engine, and screenshots of every screen.

**Lesson.** Ask for tests and screenshots as proof, not a description of what was built. One bug (a decimal being accepted where a fraction was asked for) was caught this way.

## 2026-11-18 · 3. Moving from chat to Claude Code

**Why.** A chat session's workspace is temporary and private to that conversation: you can't run the app yourself, and the code doesn't persist. Claude Code works on a real repository that persists, can be run and previewed, and deploys.

**Steps.**
1. Created an empty private GitHub repository (`mastery-maths`), with no README, so the existing code could be pushed into it.
2. Claude pushed the code and added `CLAUDE.md`, a project brief that Claude Code reads at the start of every session.
3. Opened the repository in Claude Code (see the next entry).

**Lesson.** `CLAUDE.md` is the project's memory. Anything a future session must know (rules, constraints, conventions, what's next) goes there, not in chat.

## 2026-11-19 · 4. Deploying to Vercel

**Before the session.** In the Claude Code desktop app, the Cloud option was greyed out until a cloud environment existed. Creating one fixed it: New environment → Cloud → Add environment. After that the repository could be opened in a cloud session.

**What happened.** Claude read `CLAUDE.md` and this journal, checked the code for anything that would affect a deploy, and wrote a plan. It then walked through the deploy one step at a time, waiting for a "done" before giving the next step. The app built first time, in 31 seconds, and is live at a private `vercel.app` address behind the two passcodes.

**Steps.**
1. Turso: signed up with GitHub, created a database called `mastery-maths` in AWS US East, copied the `libsql://` URL and created a read and write token with no expiry. The app creates its own tables on first use, so there was nothing to set up inside the database.
2. Anthropic Console: added a small credit balance with auto-reload off, set a monthly spend limit, and created an API key named `mastery-maths`.
3. Chose a short student passcode, a long parent passcode, and a random session secret generated with `openssl rand -hex 32`.
4. Vercel: Add New → Project, imported the repository (Vercel's GitHub app was given access to this one repository only), kept the Next.js preset, and overrode the Install Command to `npm install --legacy-peer-deps`.
5. Added seven environment variables on the same screen before deploying: `STUDENT_PASSCODE`, `PARENT_PASSCODE`, `SESSION_SECRET`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `CLAUDE_MODEL`.
6. Clicked Deploy.
7. Verified in a private browser window: the old development passcodes were rejected; the student login worked; the student could not open `/parent`; a deliberately wrong answer produced an AI explanation; and the parent dashboard showed that attempt afterwards. All five passed.

**What each piece is for.**
- Vercel runs the app but keeps no files between requests, so progress has to live in a hosted database. That is Turso's job.
- Environment variables hand secrets to the app without writing them in the code. The names must match exactly, because the code looks them up by name.
- The passcodes are the only lock on the site. The session secret is never typed by anyone: it signs the login cookie so a login cannot be forged. Changing it later logs everyone out.
- The Anthropic key is billed by usage, separately from a Claude subscription. If it is missing or out of credit the app still works and shows the built-in worked steps.
- Once the repository is connected, anything merged to `main` redeploys automatically.

**Lessons.**
- Secrets go from a private note straight into Vercel. They never go into the chat with Claude or into the repository.
- Set the environment variables before the first deploy. A build can succeed with them missing; the site only fails later, when someone tries to log in.
- A successful build proves the code compiled, nothing more. Each outside service needs its own check: a login for the passcodes, a saved attempt for the database, an explanation for the API key.
- Ask Claude to read the code for deploy problems before starting. It found two things the Vercel screens would not have flagged: the install command needed a flag, and the app would not complain about a missing session secret.
- A spend limit and a prepaid balance on the API account cap the cost if a key ever leaks.
- Going one step at a time, with a confirmation between each, meant nothing had to be undone.

## 2026-11-19 · 5. Grades become Levels on Amira's screens

**Why.** The home page listed Grade 3, Grade 4, Grade 5 and so on with a reward under each. A Grade 8 student could fairly read that as "I am being sent back to Grade 3" and switch off before starting. The work is the same; the label was the problem.

**What changed.** Everything Amira sees now says Level 1 to Level 6 in place of Grade 3 to Grade 8: the reward ladder, the "next up" line, the hours estimate, and the challenge start, pass and retake screens. The parent dashboard and the stored data still use real grades, because that is what matches the BC curriculum. One small file, `src/lib/level.ts`, holds the mapping, so it can be changed in one place.

**How it was checked.** Type check, the 131 tests, a production build, and a screenshot of the home page logged in as the student.

**Lesson.** Wording is a design decision. The same ladder motivates or deflates depending on what the rungs are called, and the person who knows the student is the one who spots it.

## 2026-11-19 · 6. A skill list for the teacher, and where things live

**What happened.** Asked where her interests, any learner settings, the teacher review and her current level should go. The answer was four different places, and only one of them is the app.

- Her interests go in the parent dashboard, in the settings box that themes the AI explanations.
- Learner settings are described to Claude in a session and built into the app. No personal or school records are stored in the repository.
- The teacher review runs the other way: the teacher needs something to review. Claude generated a list of the 43 skills by grade straight from the skill map in the code, with what each skill builds on, a blank column for notes, and four questions for the teacher. It was saved as a Google Doc in a private Drive folder, alongside a copy of this journal.
- Her current level is not entered anywhere. The first challenge finds it.

**Lessons.**
- Vercel runs the app and holds the secrets. It is not where content goes.
- Generate documents like the skill list from the code, so they cannot drift from what the app does.
- Keep one home for each thing. The repository holds the code and this journal; Drive holds copies for people who will never open GitHub. The Drive copy of the journal is refreshed when a new entry is added.

## 2026-11-19 · 7. Clearing test data before the first real session

**What happened.** The deploy checks in entry 4 included answering a question wrong on the live site. That answer landed inside the Level 1 challenge, which the app saves so it can be resumed. Left alone, Amira's first session would have opened part-way through a challenge she could no longer pass at 100%. The fix was to empty the progress tables in the Turso SQL console (`attempts`, `sessions`, `challenges`, `rewards`, `pending`, `skill_state`, `fact_state`), leaving `settings` alone.

**Lessons.**
- Testing on the live site writes to the real record. Either test with throwaway data you plan to clear, or clear it before the real user starts.
- In the Turso console, the Run button ran only the statement under the cursor. Each line has its own run arrow; check the tables afterwards to confirm they are empty.
- Never run those deletes once she has started. There is no undo.

## 2026-11-23 · 8. Learner settings

**What happened.** Asked for six adjustable supports in one update, starting in Plan mode so nothing changed until the plan was agreed. Claude read the code, asked two questions, wrote a plan, and built it after approval.

**What was built.**
1. Extra time. A parent setting, "Extra time on speed targets" (1.0 to 2.0, default 1.5), multiplies every speed target: the 3-second fact target and each skill's own target. Fact feedback now shows her time against her own recent best for that fact.
2. Breaks. A "Take a break" button on every question, a calm one-minute break screen she can leave early, and a single "Halfway. Want a 1-minute break?" offer mid-session. Breaks pause the session clock and are logged; the parent dashboard has a new table of recent sessions with the break count.
3. Chunked challenges. Challenges are split into blocks of up to 6 questions with a checkpoint between blocks. The checkpoint shows how many questions are done, not the score, and offers a break. The counter reads "Block 2 · question 3 of 6".
4. Worked example first. When a skill opens for practice, she first watches one solved problem, a step at a time, with a read-aloud button on each step. Then the first practice question is on that same skill.
5. Calculator on applied problems. Five skills (percents, circles, rates, Pythagoras) can show an on-screen calculator. Facts and arithmetic never do. The dashboard shows when it was used.
6. Reading level. The instructions given to the AI for explanations now ask for short common words and a quick definition of any maths term.

**Decisions made in the plan.**
- "Blocks of 6" would have left a 2-question final block on two levels, so blocks are balanced: 8 questions become 4 + 4, 14 become 5 + 5 + 4.
- When the break minute ends, the screen waits for her and does not jump back by itself.
- After a break on a fact question she gets a new fact, so fact times stay honest.
- The calculator never fills in the answer box.

**How it was checked.** 153 automated tests (131 before). New ones cover the time multiplier on mastery and fact fluency, the list of calculator skills, block boundaries, and the calculator's own arithmetic. Several drive the real engine against a throwaway database. Then a production build, and screenshots of each new screen from a local run.

**Lessons.**
- Start a large change in Plan mode. The plan surfaced two things worth deciding before any code existed: the awkward 2-question block, and what "extra time" should and should not touch.
- Be exact about what must not change. "Do not change the rushed threshold" and "never on arithmetic skills" each became a test, so a later change cannot quietly undo them.
- Changing a live database needs care. New columns are added only if missing, existing rows are never touched, and the upgrade was rehearsed on a copy shaped like the live one, with rows in it, before anything was pushed.
- Take screenshots from a scratch database, never the real one. Entry 7 is why.
- Looking at the screenshots found two things the tests did not: the first practice question could repeat the worked example, and the calculator had no bracket keys.
- Keep personal context out of the repository. Settings are described by what they do. The code, comments, commit messages and this journal say nothing about why.

## 2026-11-29 · 9. Dashboard times in Vancouver time, and a look at how session time is counted

**What changed.** Every date and time on the parent dashboard (recent sessions, recent answers, rewards) is now shown in Vancouver time whatever device it is viewed on, and labelled as such. Before, it used the clock of whoever was looking, so the same session read differently from another country.

**What was only looked at.** Asked Claude to check how "active minutes" are worked out and whether an unfinished session is saved, and to report back before touching any of that logic. The findings:
- A session is saved the moment the session page opens, before any question is answered.
- Active time counts one second at a time while the tab is visible, she is not on a break, and she has pressed a key or clicked within the last minute. It is sent to the database every 30 seconds.
- A session only gets an "ended" stamp if she reaches the summary screen. One that is closed early is kept, with its active time up to the last 30-second save.
- Reloading the page starts a new session from the fact sprint.
- The day streak is worked out on the server's clock, which is not Vancouver's.

**Lessons.**
- "Check and tell me before changing anything" is a useful instruction. It turns a vague worry into a list of facts and a list of choices.
- Time zones are a display question and a logic question. Fixing how a time is shown does not fix how days are counted.
- Do not trust a remembered rule about clocks. British Columbia stopped changing its clocks in 2026; the test caught the assumption that winter is still an hour behind summer.

## 2026-11-29 · 10. Fixing what the session check found

**What happened.** Entry 9 ended with a list of findings and five choices. Four were approved and built; the fifth (counting mouse movement as activity) was left until there are real sessions to look at.

**What changed.**
1. The day streak is counted in Vancouver days. Before, an evening session and the next afternoon's session could land on the same day on the server's clock and count as one.
2. The sessions table has a Status column: Finished, In progress, or Left early.
3. Nothing is saved when the session page opens. The session is created on her first answer, so opening and closing the page no longer leaves an empty row. Old empty rows are hidden from the table, not deleted.
4. A reload, or going Home and back, within 30 minutes carries on the same session with the clock where it was. Before, it started a new session and repeated the fact sprint. Active time is now also saved with every answer, not only every 30 seconds.

**How it was checked.** 160 automated tests (154 before), including one that walks through page open, first answer, reload and finish against a throwaway database. Then a run in a real browser on a database shaped like the live one: no row on page open, the same session after a reload at 12 minutes, and the right status on each row.

**Lessons.**
- Findings first, then choices, then code. Each fix here was one line in a list before it was a change.
- Decide what "a session" is before counting them. It used to mean "the page was opened". It now means "she answered something".
- Hide old data that no longer fits; do not delete it. The empty rows are still in the database if they are ever wanted.
- One new column made two features possible: knowing when she was last active is what allows both the resume and the status.

## 2026-12-05 · 11. Two sittings counted as one, and a flag that said the wrong thing

**What happened.** After her sessions on 3 December the dashboard did not match what she did. She sat down twice, about fifteen minutes apart, and the sessions table showed one session holding both sets of answers. Three wrong answers also carried the flag "skipped", which read as if she had skipped the questions. Asked Claude to look into both before changing anything.

**What the check found.**
- The resume rule from entry 10 carried on any unfinished session of the same length with activity in the last 30 minutes. It could not tell a reload from sitting down again, so the second sitting was added to the first.
- An unfinished session was never closed. "Left early" was worked out when the dashboard loaded, and no end time was stored or shown.
- The "last active" stamp was moved by the 30-second background save, so a tab left open kept a session alive for as long as it stayed open.
- Breaks are only logged when she presses the button or accepts an offer. A gap between answers is never counted as a break. That part was right.
- "skipped" meant she pressed "Got it" less than four seconds after the feedback screen appeared. The answer itself was saved, with what she typed, as wrong. The four seconds started before the explanation had finished loading.
- On a multiple-choice question the feedback screen showed a dash in place of her choice. The saved answer was right; only the screen was wrong.
- One point could not be settled from the code: the merged row should have shown the first sitting's start time. Not chased further, because the fix does not depend on it.

**What changed.**
1. Every Start is its own session. Only a reload of the session page carries on, and only in the same tab.
2. Starting a new session closes the one left open, stamped with the time of her last answer or break. The dashboard also closes anything quiet for 30 minutes. The sessions table has an Ended column.
3. Only answers and breaks count as activity. The background save no longer does.
4. The flag reads "explanation skipped" on the dashboard and in the weekly summary data. The stored value is unchanged, so old rows read correctly too.
5. "Got it" waits until the explanation is on screen, and the four seconds start from there.
6. The feedback screen shows her answer, typed or chosen.

**How it was checked.** 163 automated tests (160 before): two starts fifteen minutes apart give two sessions, each with its own answers and breaks; the first is closed at her last answer; the background save does not keep a session alive; a wrong answer keeps her response whatever happens on the explanation, and game film shows it. Then a browser run on a scratch database in the live layout, holding one merged row like the real one: the new column was added, the old rows kept, a reload carried on, and Home then Start made a new session. A multiple-choice miss did not come up in the browser run, so that screen fix rests on the code and the type check.

**Lessons.**
- A rule that guesses intent from timing will guess wrong. "Within 30 minutes" looked safe until two real sittings fell inside it. The tab itself knows whether it was reloaded; ask it.
- A label is read by someone who has not seen the code. "skipped" was accurate to the person who wrote it and misleading to the person reading the table.
- When the person asking cannot answer a question, stop asking it. The parent is not in the room during a session, so the app has to record what happened clearly enough that nobody needs to remember.
- Say what was not verified. One fix here was checked by reading, not by watching it run.

## 2026-12-13 · 12. Sessions she did that the dashboard did not show

**What happened.** The dashboard showed nothing after 3 December, while she and her mother were sure she had done at least one session since. Asked Claude for a full review of the code for anything that could stop finished work from registering. The live data cannot be seen from a Claude session, so the review worked from the code and from tests that act out what a real laptop does.

**What the review found.**
- The likely cause: a page left open. If the session page stays open (a laptop lid closed and opened days later), the page still holds the old session and its clock. Every answer given there was filed under the old session row, with the old start date. A test acted this out and the answer landed in the old row. The work was saved; it was listed under the wrong day.
- The Ended column from entry 11 showed a time with no date, so an old row that ended days later looked like one normal session.
- If the database was briefly unreachable while a server was starting, that server answered every request with an error until it was replaced. Two servers starting at once could hit the same problem when adding a new column.
- Several lost requests could strand her: a failed load of the next question left a blank screen, a question the server had already closed could be retried for ever, and a failed "finished" save left a completed session showing as left early.
- The home page showed the passcode box for any failure, including a dropped connection.
- Not a bug, but worth knowing: the active clock stops after 60 seconds with no key press or click, so time spent working on paper is not counted and a session can take longer than its planned minutes to reach the end screen.

**What changed.**
1. The server decides which session an answer belongs to. A session that is finished, closed or quiet for 30 minutes takes nothing more; the answer goes to a new session, dated today.
2. The page checks itself. After 30 minutes without an answer or break, her next key press starts it again as a new session.
3. Rows that already hold work from different sittings are split, one row per sitting, when the dashboard loads. Answers are only re-pointed, never removed, and the active time is shared out between the rows.
4. The Ended column shows the date when it differs from the start.
5. Lost requests are retried or stepped past, and a failed database start-up is forgotten so the next request tries again.
6. The home page says "Could not connect" when that is what happened.

**How it was checked.** 165 automated tests (163 before), including one that leaves a session three days and answers again, and one that splits a mixed row and confirms no answer is lost. Then the production build in a real browser on a scratch database: a page left 35 minutes started a new session on the next key press, and a seeded row holding three sittings came out as three rows on the right days.

**Lessons.**
- "The page was reloaded" is an assumption. Laptops sleep; a page can stay alive for days. Anything the page remembers has to be checked by the server before it is believed.
- When two people say it happened and the record says it did not, suspect the record first.
- A test that acts out the real-world sequence (close the lid, open it three days later) finds what reading the code does not.
- This is still a best explanation, not a confirmed one. The check is in the data: answers dated after 3 December in the recent answers table.

## 2026-12-13 · 13. The record still said no, so the app now keeps a log

**What happened.** After entry 12 went live, screenshots of the dashboard showed the truth of the data: the last answer saved was on 3 December at 4:52 pm. Nothing after that date had reached the database at all. The two sittings on 3 December were also two separate rows all along, 12 questions and 23.

**What that means.** The explanation in entry 12 (a page left open filing work under an old row) is a real fault and stays fixed, but it is not what happened here. There was no later work to move. Whatever happened on the days she sat down after 3 December, no answer was saved, and the code alone cannot say why: she may not have reached a question, a request may have failed, or the site may not have loaded. Nobody was watching and the app kept no record of anything except answers.

**What changed.** The dashboard has an activity log. It records each student login and failed login, the home page and session page being opened, each session started and finished, every error on the server, and every request that failed in her browser. A failure with no connection is kept in the browser and sent the next time a request works. The dashboard itself now shows an error as an error, not as a passcode box.

**How it was checked.** 166 automated tests (165 before). Then the production build in a browser: a wrong passcode, a login, a session started and a forced failed answer each appeared in the log with the time and the device.

**Lessons.**
- Look at the data before explaining it. Two rounds of fixes were built on a reading of the code; one screenshot of the answers table showed the premise was wrong.
- A confirmation is only as good as the question. "More than 23 answers on 3 December" was true, and meant two sittings that day, not later work.
- An app used by someone who is not the person checking it needs to say what happened. Answers were the only thing recorded, so a visit with no answers left no trace.
- Fixes for faults that were not the cause are still worth keeping, but say plainly that the cause is not yet found.
