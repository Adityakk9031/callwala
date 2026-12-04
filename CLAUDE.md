# Callwala — rules for Claude

Callwala is an Expo (React Native + TypeScript) Android app: an open-source
alternative to Meta Muse's calling feature, running on Speko. The user gives a
task + phone number + language; Callwala phones that number as a disclosed AI
assistant, completes the task, and shows summary, outcome, key facts,
transcript and recording.

## HARD RULES (never break these)

### Money
- The owner's Speko balance is ~$55. **Before ANY real call** (app, script,
  MCP tool, curl — anything that dials), show the estimated cost and wait for
  an explicit "yes" from the owner in chat. No exceptions, no "quick test".
- Build and test all UI in **MOCK MODE** (toggle in Settings): fakes call
  progress + a sample report, zero cost. Mock mode is the default during dev.
- Max call length: **3 minutes** (enforce via Speko max-duration setting
  where available, and in the prompt).

### Honesty / safety of the calling agent
- The agent ALWAYS opens with: "Hi, I'm an AI assistant calling on behalf of
  <name>." — spoken in the call language (translations in `LANGUAGES` in
  src/lib/speko/agent.ts).
- It speaks only the selected language. If the other side speaks another
  language: apologise, say someone will call back, end the call; outcome
  `language_mismatch` + `detected_language`.
- It never pretends to be human. If asked "are you a human/bot/AI?", it
  confirms it is an AI. If the other party objects to talking to an AI, it
  apologises, says goodbye and hangs up.
- It never handles payments, card numbers, OTPs, PINs or passwords. If asked
  for any, it says it can't share those and that <name> will follow up.

### Take over (transfer to the user)
- Uses Speko's built-in `transfer_call` tool on the agent (warm, `screening: false`
  so the owner joins the live call on answer, `ringingTimeout` 30s, fallback
  `return_to_assistant`). The agent calls it ONCE and never ends the call while
  the owner's phone rings (a real call showed retries + hang-up broke it). Destination = the user's number from Settings.
- Transfer when: outside the user's flexibility, a decision/detail is missing,
  payment/OTP/personal data requested, they ask for the real person, or stuck
  after one clarifying question. Agent says "One moment, let me connect you to
  <name> directly."
- No answer in ~20s: agent says the person will call back, thanks them, ends
  the call. Outcome = `needs_you`, with the business's question shown.
- A transfer adds a second billed leg to the user's number. A real transfer
  test needs its own "yes".
- While the owner is bridged in, Speko's transcript has no turns (agent not listening) and the
  recording keeps only the business side. So after a completed transfer the app transcribes the
  whole recording (Speko /v1/transcribe accepts the Ogg/Opus file) and Speko's LLM re-judges the
  outcome (`src/lib/heard.ts`). Book mode stops only when a booking is confirmed (incl. one the
  owner confirmed during the transfer); if not confirmed, the next place is called after the call ends.

### App flow (voice-first, owner-approved Dec 2026)
- The home screen is a voice assistant: the owner says/types a request, Callwala
  plans it (Speko LLM router; free local parser in mock mode), finds who to call
  (Google Places, contacts, or a given number) and asks once.
- **One confirmation per task** before any real call: it shows the task, who
  will be called in order, the call language and the **max total cost** (every
  allowed call at the 3-min cap, incl. a transfer leg). Calls start only from an
  explicit tap on "Yes, start calling" or a spoken "yes"/"haan" to Callwala's
  cost question. Scheduled ("call tomorrow at 10") tasks are confirmed (with cost) when
  created; at that time a reminder fires and tapping it places the call.
- Book mode stops at the first place that confirms; ask mode calls all, compares.

## Architecture: no server
- The app calls the Speko REST API directly with the user's own key.
  (If `@spekoai/sdk` needs Node APIs, use plain `fetch` against documented
  REST endpoints.)
- API key: entered in Settings, stored with `expo-secure-store`. Never logged,
  never sent anywhere except Speko (api.speko.dev, router.speko.dev for the
  planner LLM). Never commit keys; `.env` is dev-only and gitignored.
- Zero setup (owner request, Dec 2026): the only required key is Speko. Settings shows the Speko key, then the Google Maps key (recommended),
  then the owner's call-transfer number and name; everything else is
  under Advanced.
  Business search is keyless (OpenStreetMap Overpass + Nominatim) with contacts
  as fallback; the agent asks missing details by voice and remembers them
  (name, car, area) in the profile.
- Optional keys, also SecureStore: Google Places (only sent to
  places.googleapis.com) and Picovoice AccessKey (on-device wake word).
- Voice uses Speko too: mic PCM (expo-audio stream) is streamed live to the Router's
  `wss://router.speko.dev/v1/stt/stream` (language auto-detected, text ready ~0.3 s after you
  stop; the recorded WAV → /v1/transcribe is the fallback); replies via /v1/synthesize
  (ElevenLabs eleven_v4_turbo, the call voice) played on the speaker (phone TTS as fallback).
- Reply language follows the user's last message: Hindi/Hinglish → Hindi in Devanagari
  (chat, spoken replies, errors, notifications, the report), English → English (`src/lib/lang.ts`).
- Contacts are matched by sound (`src/lib/names.ts`): Devanagari is transliterated, spellings
  normalised, family words expanded ("मम्मी" finds "Mummy"/"Mom"/"Maa").
- "Call them in 5 minutes / 1 hour" → the planner returns `callInMinutes`; the app computes
  the time (never the LLM).
- Local data (AsyncStorage): `callwala.calls.v1` (every call: ID, task, number,
  language, status, summary, facts, transcript, transfer, cost, models) and
  `callwala.tasks.v1` (every job: request, candidates, status, and a REPORT —
  disposition label, one-line headline, booking {place, when, price, ref},
  key facts, timeline, next steps {text, kind, priority, due, phone, done},
  your notes). Reports are written by Speko's LLM from the real calls, with a
  rule-based fallback; next steps with a due time get local reminders.
  Max 300 tasks kept (open to-dos are never dropped). Export = Tasks → ⬇.
- UI like ChatGPT/Claude: one chat screen + sidebar (New chat, saved chats
  grouped by day in `callwala.chats.v1`, Tasks & jobs, Settings). Each app launch
  starts a new chat; a chat is saved once you speak in it; tasks remember their chat.
- Local job queue (no server). A confirmed scheduled call gets an exact Android alarm
  (local native module `modules/callwala-jobs`: AlarmManager → foreground service →
  headless JS task `CallwalaJobs` registered in `index.js` → `runHeadlessJobs()`), so it is
  placed on time with the app closed, and the report + notification follow. Starting a
  task also starts that service, so leaving the app mid-call doesn't pause it. Backups:
  the in-app check every 30 s, WorkManager (expo-background-task, ~15 min), and the
  reminder notification (tap = place the call). Alarms survive reboots.
- The task runner polls a running call every 2 s. Results always come from Speko by call
  ID. Progress, results and reminders are local notifications (expo-notifications). When a
  task finishes, its result is also posted (and spoken) in the chat it came from.
- Wake word ("Hey Callwala" via Porcupine) listens only while the app is open
  and Hands-free is on; system-wide entry is the Android assist gesture.
- Recordings: play via Speko's link; "Save recording" downloads the file
  (links expire after 7 days).

## Order of work
1. Step 0 smoke test (`scripts/smoke-call.ts`) must pass before building the app.
2. Then the app, then EAS preview APK, then README.
