# Taram

Android-first learning prototype with one Sentral Bikol course. It includes First greetings, People and pets, and At home, with quizzes, spaced review, a dictionary, a voice and text tutor, and pronunciation audio. The guided conversation is set in Naga. The course reuses the Naga IDs for lesson and audio compatibility, and saved progress on shared lessons carries over from the earlier track choices.

## Run the app

```sh
npm ci
npm start
```

Open the project from an Android development environment that supports Expo SDK 57. Use `npm run android` to open an installed Android emulator or `npm run web` for a browser preview.

Use the globe in the header to change the app language to English, Tagalog, or Bikol. The choice is saved on the device and applies to menus, instructions, and tutor messages. Learners choose their Central Bikol lesson track separately. The Bikol interface text is a draft for native-speaker review.

## Guided Naga lesson

After finishing, **Review what I missed** opens a short round of missed or assisted phrases, with repeated misses first. Unfinished review rounds can be opened from the lesson's entry in Progress. Each review answer updates the regular word-review schedule.

Choose **Start guided lesson** on the Learn screen to open **Meeting someone in Naga**. The unit includes three phrase cards, a listening question, a three-question vocabulary quiz, and a three-turn roleplay with playable prompts. Learn shows **Continue lesson** if you leave the guided lesson partway through and recommends the next unfinished lesson after you complete it. When words are due, the **Review** shortcut shows the count and opens the flashcards directly. Lesson text, questions, and typed roleplay are bundled for offline use. The listening question offers a text version. The optional microphone sends audio only when you choose **Transcribe recording**. The editable transcript must be submitted before the roleplay moves forward.

`src/data/naga-meeting.json` defines the unit, prompts, accepted forms, and feedback. FastAPI seeds it into the corpus database and serves `GET /v1/corpus/guided/naga-meeting-someone`. When the local PLD research audio is enabled, FastAPI matches the listening prompt to the downloaded Naga recording. The [dataset integration guide](docs/dataset-integration.md) describes how to set up the audio and Whisper. The app keeps quiz scores, conversation goal outcomes, and review scheduling on the device. Configured progress sync sends the existing aggregate score and lesson ID. The learner’s actual roleplay replies are temporary.

### Evaluate the reply matcher

```sh
node scripts/evaluate-roleplay.js
```

The matcher compares the reply with the current turn’s patterns. It checks negation and conflicting words, accepts listed variants, and uses word overlap and a single edit or transposition to flag close matches for clarification. The baseline checks only the first normalized pattern for that turn. Both use the same name slot rule for introductions.

On 51 project-authored text cases, the matcher chose the expected action in 46 cases (90.2%) and the baseline in 29 (56.9%). Each advanced incorrectly once. The matcher also asked for clarification or a retry for four acceptable replies, including a valid form it did not recognize and an introduction containing a one-letter initial. The name-slot test still accepted one name-shaped off-topic reply. The benchmark checks decisions on the three prototype turns and uses no Whisper output or learner data. Independent learner replies and language-expert labels would be needed to estimate general performance.

### Evaluate targeted review

Use commit `8223187` for the previous review flow and the current build for targeted review. Give both groups the same lesson and review time. One week later, ask learners to recall the same Bikol phrases from their meanings, before showing answers or playing recordings. Compare the percentage recalled correctly and use the same scoring rules for both groups.

```sh
npm test
npx expo export --platform android --output-dir dist/android
```

The Android export contains the app bundle. Use a native development or release build to test a fresh launch in airplane mode. The starter lessons are bundled with the app, and native progress and offline selections are stored in SQLite. The browser preview stores progress in browser storage.

## FastAPI backend

With Python 3.12 available, install the backend requirements and start FastAPI from the project root.

```sh
python -m pip install -r server/requirements.txt
python -m uvicorn server.main:app --host 127.0.0.1 --port 8000
```

Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the API address reachable from the client. For a browser preview, set the server's `TARAM_CORS_ORIGINS` to the Expo preview origin. For a physical Android device, use a development API address the device can reach or HTTPS for a hosted API. Restart Metro with `npm start -- --clear` after changing the app environment.

The server uses SQLite by default. Set `TARAM_DATABASE_URL` to a PostgreSQL connection URL to use PostgreSQL. A device-scoped token identifies prototype progress. Clients can retry the same attempt ID and payload safely. The same API serves the reviewed dictionary, lessons, and tutor. See the [dataset integration guide](docs/dataset-integration.md) for setup, source licenses, review, and speech evaluation.

## Corpus and tutor

`src/corpus.js` contains offline starter fixtures with draft status. Reviewed imports appear in the dictionary and curated lessons when the backend is configured. In the guided lesson, learners can choose to send a take for transcription when Whisper is enabled.

The shared Central Bikol vocabulary in `src/vocabulary.js` uses the everyday spellings shown in the app and retains stress-marked source forms as search aliases. The references are Malcolm W. Mintz’s [Bikol Dictionary](https://doi.org/10.1515/9780824878917) and Jason William Lobel’s [Central Bikol (Naga) forms for cat and dog](https://zorc.net/RDzorc/BIKOL/AngryRegister-Bikol%5BLobel-2005%5D.pdf). Each entry remains a draft until local speakers check its use in the selected track.

`src/tutor.js` implements the offline sample tutor. It matches phrases and aliases, ranks meanings, and asks for clarification when candidates are close. `server/rag.py` retrieves approved entries from the database, ranks supporting passages, and returns cited answers. The fallback tutor labels its results as samples.

**Ask TARAM** in Practice keeps the current conversation in memory. Type a message or, with Whisper enabled, tap the microphone and speak. After a pause of about 1.5 seconds or a tap on Stop, the server transcribes the temporary clip, then the chat shows what TARAM heard and replies automatically. Greeting someone can lead to a check-in and an introduction.

Ask TARAM can explain the Naga lesson phrases in the selected app language. **Hear tutor** plays the explanation using a matching device voice and the Bikol examples using TARAM's pronunciation audio. Read the explanation and play individual examples if a device voice is unavailable.

Ask TARAM gives feedback when you repeat a prompted phrase or when it recognizes a short phrase with an exact stored recording. If you have a reference, you can replay it and choose **Try again** or **Keep chatting**. For a prompted phrase the server also compares the transcript with the expected words. A written reference supports that word check even when audio is missing.

The sound comparison trims silence and aligns the clips. It reports `feedback.referenceMatch = round(100 × (1 − distance))`. Tone comparison uses the same alignment to compare voiced pitch contours, each centered on the speaker’s own median pitch. It reports `feedback.toneMatch = round(100 × max(0, 1 − mean_semitone_difference / 5))` when there is enough voiced audio. Install the optional speech requirements for tone feedback. Clips without a reliable comparison omit the corresponding score. Pace is a separate coaching cue. These scores describe similarity to one recording and have no validation as Bikol pronunciation grades. Synthesized audio is for demonstrations.

The chat also teaches three phrases from **Meeting someone in Naga**. Its lesson lookup ranks the original phrase, known aliases, and phrases inside supported translation requests. Ask for an example after discussing a lesson phrase, or tap **Show example**. **Try it** sets the phrase as the next practice target. Unsupported questions fall through to the existing corpus and sample lookup.

The tutor API accepts `lesson_help: true` to enable this lesson lookup and `context_card_id` to ask for a follow-up on a previously returned card. `server/test_corpus.py` covers direct questions, English, Tagalog and Bikol query forms, unsupported questions, and missing context. For capstone evaluation, compare against commit `7dfbf48` using a separate question set labeled by fluent speakers. Measure answer and clarification accuracy, whether the displayed source supports the answer, and response time.

Pilot accounts, a staff review portal, and validated pronunciation scoring are future milestones. Language experts currently review candidates through a local administration CLI.
