# Farsi app

An offline, installable web app (PWA) built from the Learn Farsi vault. Lessons, spaced-repetition review and scripted role-plays run on the phone with no Claude and no internet.

Live at https://mjones88333.github.io/farsi-app/. Open it in Chrome on Android and choose Install.

## Commands

```bash
node tools/build-content.mjs                 # vault + content/units/*.json -> app/content.json, with lint
node tools/build-content.mjs --full          # private build with the Mistake Log and culture notes. Never commit it.
node tools/serve.mjs                         # http://localhost:5173
node tools/review-sheet.mjs [unit]           # printable sheet for a native speaker -> review/<unit>.html
node tools/import-progress.mjs <export.json> # dry run: what an app export would change in the vault
node tools/import-progress.mjs <export.json> --write
node --test tests/*.test.mjs
```

## Where things live

- `content/units/uNN.json`: one file per unit. It holds the unit's lessons, sentences, role-plays, grammar notes and the word overlay (Persian script for audio, accepted spellings, traps).
- `content/glossary.json`: the minimums the build enforces and the list of allowed spelling variants.
- `Learn Farsi/Vocabulary/*.md`: each word's romanization, meaning, register, status and correct uses. The app seeds spaced repetition from these.
- Anything not taken from the vault gets `"review": true` so a native speaker checks it first.

## What the build enforces

Per unit: 5 or 6 lessons, no more than 7 new words per lesson, 30 to 42 words, at least 2 sentences per lesson, at least 2 role-plays, each role-play with a wrong branch. The same word spelled two ways across units fails the build. A unit marked `"pilot": true` gets warnings instead of errors for the count rules.

It also warns when a taught word never appears in a sentence or role-play.

## Writing a unit

Copy a finished unit (`content/units/u05.json` is a good model) and keep the same shape. Set `"review": true` at the top of the file and every new item and host line is flagged for a native speaker.

A unit holds `grammar` notes, `items` (one per word: `rom`, `en`, `fa`, optional `faAccept`, `note`, `register`), `lessons` (5 or 6, each with `teach`, `sentences`, `contrasts`) and `dialogues` (at least 2). A checkpoint unit sets `"checkpointUnit": true`, has no items, and one lesson with a `checkpoint` field.

Rules the tests and build catch, in the order they usually bite:

- A word's `rom` can appear in only one unit. Two real words that share a folded spelling (maa and maah, bad and ba'd) go in `allowVariants`.
- Two words must not share the same `fa`, including through `faAccept`. The tests fail with the pair named.
- A taught word must appear as its own token in a sentence or role-play. Write `ghashang-e`, not `ghashange`.
- No colons or other punctuation in romanization, and no Persian script in anything shown.
- Every typed role-play node needs a `fa` answer. Nodes without a `hint` show no Hint button, which is how the checkpoint scenes work.

`tests/course.test.mjs` builds every lesson, checkpoint and role-play and plays each one through, so a broken unit shows up as a test failure, not a bug on the phone.

## Public build vs full build

The default build is **public**, safe to host and commit. It leaves out the Mistake Log, the Culture notes and tutor remarks about the learner that sit in vault word notes (lines like "He said -e"). `--full` adds them back for private use.

## Typing answers in Farsi script

Typed answers accept Finglish or Farsi script. The app never shows script, it only grades what you type. Script answers come from each word's and sentence's `fa` field, plus extra spellings in `content/script-answers.json` (written forms, the other common spelling, shorter answers). Every typed role-play node needs an entry there, and the build warns if one is missing.

The matcher ignores spacing, ZWNJ, vowel marks and Arabic look-alike letters (ي ك), and treats the -id/-in and -tan/-toon endings as the same. Keep that list tiny: an earlier -and/-an fold made the written *nakonad* match the command *nakon*, which let a truncated answer through. A test now guards that.

## Checkpoints

A lesson with a `checkpoint` field is a quiz drawn from the covered units: `{ "covers": ["u1"], "size": 12, "pass": 0.8 }`. First-try accuracy decides the pass. A passed checkpoint stays passed.

## Progress back to the vault

In the app: Notes, Settings, Export progress. Then `import-progress.mjs` on the file. It raises word status and correct uses (never lowers them, and reports where the app disagrees), and adds typed, tile and role-play mistakes to the Mistake Log. It skips rows already there. Run it without `--write` first.

## Audio

Android has no built-in Persian voice. Install the eSpeak NG engine, set it as the phone's speech engine, then turn on the toggle under Notes, Settings. The Voice diagnostics panel there shows what Chrome sees. The toggle makes eSpeak the voice for the whole phone, so switch the engine back to Google when you're done studying.
