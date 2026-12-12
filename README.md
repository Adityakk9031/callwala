# Callwala 📞

**An open-source AI assistant that makes phone calls for you.** Just say it, in English, Hindi or Hinglish: *"Book a car wash at 1 pm for my car."* Callwala finds car washes near you (Google Maps, OpenStreetMap, or your contacts), tells you who it will call and the most it can cost, and on your "yes" calls them one by one as a *disclosed* AI assistant until one confirms. You get a notification with the result, and a reminder 30 minutes before.

- **Talk to it:** tap the mic, long-press the power button (set Callwala as your assistant app), long-press the app icon ("Talk to Callwala"), or say the wake word while it's open.
- **It knows you:** your name, car and area are in your profile, so "my car" means your CLA.
- **Several places, one OK:** book mode stops at the first booking; ask mode ("ask 3 salons the price") calls them all and compares.
- **Later:** "call them at 10 tomorrow" sets a reminder; tap it and say yes.

When the person on the line needs **you** (a decision, a payment, "can I talk to the real person?"), Callwala says *"One moment, let me connect you to Aditya directly"* and rings your phone. Before you're connected you hear a one-line brief such as "Restaurant says 8pm is full, they offer 10pm". If you don't pick up within about 20s, it tells them you'll call back and marks the call **Needs you** with their exact question.

Built with Expo (React Native + TypeScript) and powered by [Speko](https://speko.ai).

<p align="center">
  <img src="docs/screenshots/01-home.png" alt="Home screen in mock mode: What should I call about, with example requests" width="24%">
  <img src="docs/screenshots/02-confirmation.png" alt="Task review before calling: who Callwala will call, in order, and the cost card showing $0.00 in mock mode" width="24%">
  <img src="docs/screenshots/03-running-task.png" alt="Running mock call with live transcript and the first place showing no answer" width="24%">
  <img src="docs/screenshots/04-booked-report.png" alt="Booked report: booking card, reference CW-4821, and what to do next" width="24%">
</p>
<p align="center"><sub>Screenshots from mock mode in the web preview: home, review and cost, a running call, and the booked report.</sub></p>

<p align="center">
  <img src="docs/screenshots/mock-run.gif" alt="GIF of a full mock run: request, review, live call transcript, booked report" width="300">
</p>
<p align="center"><sub>A full mock run: say it, review it, watch the call, get the report. No real calls were dialed for these pictures, and no real phone numbers or API keys are shown. (captured in mock mode via web preview)</sub></p>

---

## Callwala vs Meta Muse calling

|                         | Callwala | Meta Muse (calling feature) |
|-------------------------|----------|-----------------------------|
| Source code             | Open source (MIT) | Closed |
| Who can use it          | Anyone, any country, free app | Paid subscribers in the US (as of Nov 2026) |
| Whose account / bill    | Your own Speko key: you see the per-call cost before dialing | Meta's |
| Server in the middle    | **None.** The app talks to Speko directly; history stays on your phone | Meta's servers |
| Languages               | English, Hindi, Tamil, Telugu, Marathi, Kannada, Spanish, French, German, Japanese, Arabic (Speko routes each to the best model) | Check Meta's docs |
| Hand-off to you         | Warm transfer to your phone with a whisper brief | Check Meta's docs |
| Disclosure              | Always opens with "Hi, I'm an AI assistant calling on behalf of …" | Check Meta's docs |
| Results                 | Outcome, summary, key facts, transcript, recording, shareable image | Check Meta's docs |

> Check the Muse column against Meta's current docs before you publish it.

---

## Setup guide (about 10 minutes)

**⬇️ [Download callwala.apk](https://github.com/Adityakk9031/callwala/releases/latest/download/callwala.apk)** (always the latest version · [all releases](https://github.com/Adityakk9031/callwala/releases))

### Step 1: Create your Speko account

1. Sign up at **[platform.speko.ai](https://platform.speko.ai)**. New accounts get **$5 free credit**.
2. To call numbers in India (or anywhere outside US/Canada), add a **one-time top-up of $5 or more**.

### Step 2: Pick the number your calls come from

This is the caller ID the business sees. You have two options:

| | Buy your own number | Use Speko's shared number |
|---|---|---|
| How | Speko dashboard → **Phone Numbers** → buy one | Do nothing |
| Caller ID | Your number, every time | Speko's shared number |
| Limit | No daily cap | **10 calls/hour, 30/day** |
| Best for | Daily use | Trying it out |

Callwala doesn't need to be told which one: Speko dials from your own number if you have one, otherwise from the shared one.

### Step 3: Create a Speko API key

1. In the Speko dashboard, go to **Keys** and create a key. It starts with `sk_live_`.
2. **You don't need to build an agent.** Callwala creates and updates its own agent (`callwala-caller`) on your Speko account before it calls.

### Step 4: Get a Google Maps API key (optional, recommended)

It finds businesses near you *with their phone numbers*. Without it, Callwala uses free OpenStreetMap, which has few numbers for small shops. See [Get a Google Maps API key](#get-a-google-maps-api-key) below.

### Step 5: Install the app

1. Download **[callwala.apk](https://github.com/Adityakk9031/callwala/releases/latest/download/callwala.apk)** on your Android phone.
2. Open it and allow "Install unknown apps" for your browser/files app when Android asks.

### Step 6: Fill in Settings

Open Callwala and tap the **⚙️ gear icon** (top right of the home screen). Fill in, top to bottom:

1. **Speko API key** (required)
2. **Google Maps API key** (recommended)
3. **Your number** (required): your own mobile. When a business wants a human, the call is transferred here. This is *not* a Speko number; nothing needs to be bought for it.
4. **Your name**: the AI says "calling on behalf of …"

Tap **Save**, go back, and just talk: *"Book a table for 4 at 8 tonight."*

There's no server and no Callwala account: your calls, reports and chats are stored on your phone, and the app is free. You only pay Speko for the calls you make (and Google, if you go past its free Maps quota).

**What a call costs** (Speko rates as of Oct 2026): $0.09/min for the AI (speech-to-text, LLM and text-to-speech) plus about $0.057/min telephony to an Indian mobile, billed from when they answer. A typical 1-minute call is **about $0.15**, and the 3-minute cap is about $0.44. If Callwala transfers the call to you, your leg adds telephony on top. If nobody answers, there's no talk-time charge. Before any call, the app shows the most the whole job can cost.

## Get a Google Maps API key

Optional but recommended: without it Callwala searches OpenStreetMap (free, no key), which has few phone numbers for small businesses, especially in India.

1. Open **[console.cloud.google.com](https://console.cloud.google.com)** and create a project.
2. Turn on billing for the project (Google asks for a card; the monthly free usage covers personal use).
3. **APIs & Services → Library** → enable **Places API (New)**.
4. **APIs & Services → Credentials → Create credentials → API key**. It starts with `AIza`.
5. (Recommended) **Edit the key → API restrictions → Restrict key → Places API (New)**.
6. Paste it in Callwala → ⚙️ gear icon → **Google Maps API key** → Save. The app makes one tiny test search to check it.

The key stays in SecureStore on your phone and is only sent to `places.googleapis.com`.

## Safety rules (hard-coded)

- Opens **every** call with: *"Hi, I'm an AI assistant calling on behalf of &lt;name&gt;."*, spoken in the call's language.
- Speaks **only** the language you picked. If the other side answers in a different language, it apologises, says someone will call back and hangs up. The result is **Language mismatch**, with the language they spoke and a **Retry in &lt;language&gt;** button.
- **Never pretends to be human.** If asked, it says it's an AI. If they object, it apologises and hangs up.
- **Never handles payments, card numbers, bank details, OTPs, PINs or passwords.** It hands those to you or says you'll follow up.
- Every call is capped at **3 minutes**.
- Real calls always go through a **Confirm screen** showing the task, number, language and estimated cost.
- Your API key is stored encrypted on the phone (SecureStore) and is only ever sent to `api.speko.dev`.

## How Speko picks the best model per language

You don't pick speech or language models yourself. For each call Callwala sends the language as a per-call override (`intent.language` on `POST /v1/sessions/phone`, e.g. `hi-IN`, `ta-IN`, `es`, `ja`), together with the greeting (`firstMessage`) in that language. It leaves `voice` unset so the router picks a voice for the language. Then Speko's router picks the speech-to-text, LLM and text-to-speech providers from its own live benchmarks for that language and region:

- It scores each provider on quality (word or character error rate), latency and cost. The balanced weighting is 50% quality, 30% latency and 20% cost.
- It drops providers that are flagged or too slow (more than 3s to the first transcript).
- It keeps the runners-up ready, so if a provider fails mid-call it fails over automatically.

In Speko's Nov 2026 benchmarks, Hindi speech-to-text was led by Azure MAI-Transcribe-2 and Soniox stt-rt-v6, Tamil by Soniox stt-rt-v6, and Telugu by OpenAI gpt-live-transcribe. These change as new models ship, which is why Callwala leaves the choice to Speko.

After each call, the Result screen shows **Models used** (speech-to-text, LLM and text-to-speech), read from the session's `pipelineConfig` on `GET /v1/sessions/{id}`.

**Language suggestion:** New call suggests a language from the country code: +91 → Hindi, +34/+52 → Spanish, +81 → Japanese, +33 → French, +49 → German, +971/+966 → Arabic, +1/+44 → English. You can change it.

## Using it

| Screen | What it does |
|---|---|
| **Assistant** | Mic orb + chat. Say or type a request; Callwala answers out loud, shows the plan as a task card and asks "Shall I start?". Say "yes"/"haan" or tap **Yes, start** |
| **Task** | Who it will call (ratings, distance, from contacts), max total cost, "try at most N places"; then live progress: ringing → on the call (live transcript) → no answer / hung up / confirmed; **Stop** any time |
| **Tasks** | Inbox of every job with filters (All · To do · Upcoming · Booked · Not done) and a badge for urgent to-dos. Each task has a **report**: outcome label (Booked, Call them back, No answer…), one-line result, booking card (place, time, price, ref, Call, Directions), **what you need to do** checklist with Call buttons and reminders, key facts, a timeline of every call (tap for recording + transcript), your notes, Share report. Export all data as JSON |
| **Result** (per call) | Outcome, summary, key facts, transfer info, transcript, recording, **Save recording**, **Share as image**, models used |
| **Manual call** (keypad icon) | The old form: one number, your task, language, Contacts picker |
| **Settings** | Speko API key, Google Maps API key (recommended), your number (calls transfer to it) and your name. Everything else Callwala asks you by voice and remembers |

**Flexibility = fewer interruptions.** Say your limits ("12:30 to 2 is fine, under ₹800") and the agent decides within them. Callwala never invents leeway: if your exact time isn't free it notes the alternatives and moves on.

### Optional keys
| Key | What it unlocks | Cost |
|---|---|---|
| Google Maps API key (Places API New), in Settings under the Speko key | Finding businesses near you with phone numbers and ratings | ~1,000 free searches/month (phone numbers are the Enterprise tier), then Google bills you |
| Picovoice AccessKey + your "Hey Callwala" `.ppn` | Hands-free wake word while the app is open | Free for personal use |

Without a Places key, "find a car wash" searches OpenStreetMap (free, no key) and then your contacts. Without Picovoice, use the mic button or the assist gesture.

### Talking to it
- **Hindi, English or Hinglish.** Callwala answers in the language you just used — chat, voice, errors, notifications and the report.
- **Fast:** your voice is streamed to Speko while you talk, so the text is ready ~0.3 s after you stop. Tap **Done** to send sooner.
- **Contacts by sound:** "मम्मी को कॉल करो" finds a contact saved as Mummy, Mumma, Mom or Maa; "सुनील" finds "Sunil Sharma".
- **Later:** "abhi se 5 minute baad call karna", "call them in an hour", "kal 10 baje call karna". Say yes once; at that time Callwala places the call by itself — even with the app closed — and sends you the report.

### Known limits
- The wake word only listens while Callwala is open on screen (a true always-on wake word needs a native foreground service).
- Scheduled calls use an exact alarm + a short foreground service ("Callwala is working" notification). Some phones (Xiaomi, Oppo, Vivo…) still kill background apps: on the task screen, tap **Let Callwala run in the background**. If a call didn't start, the reminder notification places it with one tap.
- The app declares `USE_EXACT_ALARM` (fine for a sideloaded APK; a Play Store release would need to justify it or switch to `SCHEDULE_EXACT_ALARM`).
- Free map data (OpenStreetMap) has few phone numbers for small Indian businesses. Say a contact name or a number, or add a Google Places key.
- The shared Speko number allows 10 calls/hour and 30/day, so keep "places per task" small.

## Develop

```bash
npm install
cp .env.example .env          # fill in your key + numbers (dev only, never committed)
npx expo start                # press "a" for Android (dev build) or "w" for web (mock mode)
npm run typecheck
```

`.env` variables (prefilled into the app in dev only; `.env` is excluded from EAS uploads by `.easignore`):

| Variable | Used for |
|---|---|
| `SPEKO_API_KEY` | scripts (`npm run create-agent`, `npm run smoke`) |
| `EXPO_PUBLIC_SPEKO_API_KEY` | prefills Settings in **dev builds only** |
| `EXPO_PUBLIC_OWNER_NAME` | your name |
| `EXPO_PUBLIC_TRANSFER_TO_NUMBER` | **your** phone for Take over |
| `EXPO_PUBLIC_CALL_TO_NUMBER` | scripts only: the test phone `npm run smoke` rings (the app never uses it) |
| `EXPO_PUBLIC_GOOGLE_PLACES_KEY` | prefills the Places key in **dev builds only** |
| `EXPO_PUBLIC_PICOVOICE_KEY` | prefills the Picovoice key in **dev builds only** |

Scripts (each real call asks you to type `yes` first):

```bash
npm run create-agent             # creates/updates the "callwala-caller" agent (free)
npm run smoke                    # ~20s real test call to EXPO_PUBLIC_CALL_TO_NUMBER
npm run smoke -- --transfer      # test call that transfers to your number
npm run smoke -- --lang hi       # test call in Hindi (en hi ta te mr kn es fr de ja ar)
```

## Build the APK

```bash
npm i -g eas-cli
eas login
eas build -p android --profile preview    # produces an installable .apk
```

The APK can come with your name and Take-over number filled in. `.env` is never uploaded to EAS (see `.easignore`), so store those two in EAS instead:

```bash
eas env:create --environment preview --visibility plaintext --name EXPO_PUBLIC_OWNER_NAME --value "Aditya"
eas env:create --environment preview --visibility plaintext --name EXPO_PUBLIC_TRANSFER_TO_NUMBER --value "+91XXXXXXXXXX"
```

The Speko API key is **not** built into the APK: anything in an APK can be extracted. Paste it once in Settings; it's kept in SecureStore on the phone.

Contacts: Callwala asks for read-only Contacts access the first time you tap **Contacts**, and only reads the contact you pick. Write access is blocked in `app.json`.

## Architecture (no server)

```
Phone (Expo app) ──HTTPS + your key──▶ api.speko.dev
   │                                      ├─ router: /v1/chat/completions (plans your request; same key)
   │                                      ├─ POST /v1/agents            (one "callwala-caller" agent, auto-created)
   │                                      ├─ POST /v1/sessions/phone    (dial, per-call task/language/firstMessage)
   │                                      ├─ GET  /v1/calls/{id}        (status, transcript, transfers, report)
   │                                      ├─ GET  /v1/sessions/{id}     (models used: pipelineConfig stt/llm/tts)
   │                                      └─ GET  /v1/calls/{id}/recording (fresh signed link, expires in minutes)
   │                                      ├─ POST /v1/synthesize        (Callwala's spoken replies)
   │                                      └─ POST /v1/transcribe        (fallback speech-to-text)
   ├─ wss://router.speko.dev/v1/stt/stream ── live speech-to-text while you talk (same key)
   ├─ OpenStreetMap Overpass + Nominatim (free) / places.googleapis.com (optional key) ── finds businesses
   ├─ on-device: contacts, location, Porcupine wake word, notifications
   ├─ native job service (modules/callwala-jobs): exact alarm → runs the job queue with the app closed
   ├─ SecureStore: API keys, your phone number
   └─ AsyncStorage: calls, tasks + reports, chats
```

The job queue lives on the phone: scheduled calls fire from an exact alarm, running tasks keep going in a foreground service, and WorkManager (every ~15 min) is the safety net. Results always come from Speko by call ID.

## Contributing

Contributions are welcome, including from first-time open-source contributors. Start with an issue labelled [good first issue](https://github.com/Adityakk9031/callwala/labels/good%20first%20issue) and read [CONTRIBUTING.md](CONTRIBUTING.md): you can run the whole app for free in mock mode, no API key needed.

## License

MIT © 2026 Aditya. See [LICENSE](LICENSE).
