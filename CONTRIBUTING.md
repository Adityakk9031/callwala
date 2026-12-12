# Contributing to Callwala

Thanks for helping! Callwala is an open-source Android app where an AI phones businesses for you. Everyone is welcome, including first-time open-source contributors. If you get stuck, open an issue or ask in your pull request.

Please follow our [Code of Conduct](CODE_OF_CONDUCT.md): be kind and respectful to everyone.

## Where to start

- Browse issues labelled **[good first issue](https://github.com/Adityakk9031/callwala/labels/good%20first%20issue)**: small, well-scoped tasks.
- Issues labelled **[help wanted](https://github.com/Adityakk9031/callwala/labels/help%20wanted)** are bigger pieces of work.
- Comment "I'd like to work on this" on an issue before you start, so two people don't do the same thing.
- Have your own idea? Open an issue first so we can agree on the approach before you write code.

## Run it locally (free, no API key)

You need **Node.js 20+** and **git**.

```bash
git clone https://github.com/Adityakk9031/callwala.git
cd callwala
npm install
npx expo start --web
```

This opens the app in your browser. Then turn on **mock mode**: tap the **gear icon** (top right) and switch on **Mock mode**. The badge on the home screen changes from LIVE to **MOCK**. (The switch only appears when you run the app from source; it's hidden in the public APK.) Mock mode fakes the planning, the call progress and the report, so you can work on almost all of the UI **without a Speko key and without spending money**.

### On an Android phone or emulator

Callwala has a local native module (`modules/callwala-jobs`, for exact alarms and the background service), so it doesn't run in Expo Go. Build a dev client instead (needs the Android SDK):

```bash
npx expo run:android
```

### Real calls (optional)

Real calls need your own Speko key (see the [setup guide](README.md#setup-guide-about-10-minutes)) and **cost real money** on your Speko account. Most contributions don't need them. If yours does, keep tests short; calls are capped at 3 minutes.

## Before you open a pull request

```bash
npm run typecheck
```

It must pass. There's no test suite yet ([help us add one](https://github.com/Adityakk9031/callwala/issues)), so also try your change in mock mode and describe what you tested in the PR.

Every pull request runs the **PR checks** on GitHub: install, typecheck, tests, and a scan for API keys and private files. For contributors outside the project, the checks start once the maintainer approves the run, so don't worry if they show as waiting at first.

- Keep each PR focused on one thing.
- Explain **what** changed and **why**. Add a screenshot or short recording for UI changes.
- Match the existing style: TypeScript, functional React components, the colours and spacing from `src/lib/theme.ts`, and the UI pieces in `src/components/ui.tsx`.
- Write user-facing text in plain, short sentences. Anything the assistant says back should have both English and Hindi versions (`tr(en, hi)` in `src/lib/lang.ts`).

## Rules that must not be broken

These protect the people Callwala calls and the people who use it. PRs that weaken them won't be merged.

1. **The agent always says it's an AI.** Every call opens with "Hi, I'm an AI assistant calling on behalf of …" in the call language (`LANGUAGES` in `src/lib/speko/agent.ts`). If asked, it confirms it's an AI. It never pretends to be human.
2. **No money, OTPs or passwords.** The agent never handles payments, card numbers, OTPs, PINs or passwords.
3. **No call without consent.** The user sees who will be called and the maximum cost, and confirms before any real call is placed.
4. **No secrets in the repo.** Never commit API keys, `.env`, keystores or `credentials.json`. Keys are entered in the app and stored with `expo-secure-store`.
5. **No server.** The app talks to Speko (and optionally Google Places) directly. User data stays on the phone.

## Project layout

| Path | What's there |
|---|---|
| `src/app/` | Screens (expo-router). `(tabs)/index.tsx` is the voice assistant home screen |
| `src/components/` | Shared UI: task cards, reports, sidebar, `ui.tsx` building blocks |
| `src/lib/speko/` | Speko API client, the calling agent's prompt and tools, call mapping, cost estimates |
| `src/lib/runner.ts` | The task runner: finds places, places calls one by one, decides when to stop |
| `src/lib/intent.ts`, `mock.ts` | Turning a request into a plan (Speko LLM, or a free local parser in mock mode) |
| `src/lib/places.ts` | Business search: Google Places, OpenStreetMap, contacts |
| `src/lib/voice.ts`, `stt.ts` | Microphone, live speech-to-text and spoken replies |
| `src/lib/lang.ts`, `names.ts` | Reply language, and matching contact names by sound |
| `modules/callwala-jobs/` | Native Android module: exact alarms and the foreground service for scheduled calls |
| `scripts/` | Developer scripts (create the Speko agent, smoke-test call) |

## Reporting bugs

Use the **Bug report** template. Include your Android version, the Callwala version (Settings or the release you installed), what you did, and what happened. **Never paste your API key or other people's phone numbers** into an issue.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
