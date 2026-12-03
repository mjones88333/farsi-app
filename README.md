# Farsi app

An offline, installable web app (PWA) built from the Learn Farsi vault. Lessons, spaced-repetition review and scripted role-plays run on the phone with no Claude and no internet.

## Run it

```bash
cd farsi-app
node tools/build-content.mjs   # vault + content/course.json -> app/content.json (lints too)
node tools/serve.mjs           # http://localhost:5173
node --test tests/matcher.test.mjs   # matcher tests
```

To put it on the phone, host the `app/` folder anywhere over HTTPS (GitHub Pages works), open it in Chrome on Android, and choose Install. After the first load it works offline.

## Public build vs full build

`node tools/build-content.mjs` makes the **public** build, safe to host and commit. It leaves out the Mistake Log, the Culture notes and tutor remarks about the learner that sit in vault word notes (lines like "He said -e").

`node tools/build-content.mjs --full` adds those back for private local use. Never commit a full build.

## How content flows

- `Learn Farsi/Vocabulary/*.md` supplies each word: romanization, meaning, register, status, correct uses. The app seeds spaced repetition from these.
- `content/course.json` is the hand-written layer: lessons, sentences, contrasts, role-plays, accepted spellings, traps from the Mistake Log, and Persian script used only for audio. Script is never displayed.
- Anything not taken from the vault gets `"review": true` so a native speaker can check it. The build prints the count.
- Rebuild after each tutoring session so new words appear in the app.

## Progress back to the vault

Settings, Export progress saves `farsi-progress-DATE.json`. Its `summaryMd` field is a readable table of word status and mistakes for the tutor to read at the start of a session.

## Audio

Uses the device's Persian text-to-speech voice when one exists. Android has no built-in Persian voice, and Google's engine doesn't offer one, so on most phones the speaker buttons stay hidden. The only system option is the third-party eSpeak NG engine, which sounds robotic. Recorded voices are the better route and are not built yet.
