# Taram

Android-first Central Bikol learning prototype for Canaman, Naga, and Goa (Partido). Each track includes First greetings, People and pets, and At home, with quizzes, spaced review, track comparison, an on-device dialect-aware tutor, and local pronunciation recording and playback.

## Run the app

```sh
npm ci
npm start
```

Open the project from an Android development environment that supports Expo SDK 57. Use `npm run android` to open an installed Android emulator or `npm run web` for a browser preview.

Use the globe in the header to change the app language to English, Tagalog, or Bikol. The choice is saved on the device and applies to menus, instructions, and tutor messages. Learners choose their Central Bikol lesson track separately. The Bikol interface text is a draft for native-speaker review.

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

`src/corpus.js` contains offline starter fixtures with draft status. Reviewed imports appear in the dictionary and curated lessons when the backend is configured. Learners can record and play back practice on the device, and can separately choose to send a take for transcription when Whisper is enabled.

The shared Central Bikol vocabulary in `src/vocabulary.js` uses the everyday spellings shown in the app and retains stress-marked source forms as search aliases. The references are Malcolm W. Mintz’s [Bikol Dictionary](https://doi.org/10.1515/9780824878917) and Jason William Lobel’s [Central Bikol (Naga) forms for cat and dog](https://zorc.net/RDzorc/BIKOL/AngryRegister-Bikol%5BLobel-2005%5D.pdf). Each entry remains a draft until local speakers check its use in the selected track.

`src/tutor.js` implements the offline sample tutor. It matches phrases and aliases, ranks meanings, and asks for clarification when candidates are close. `server/rag.py` retrieves approved entries from the database, ranks supporting passages, and returns cited answers. The fallback tutor labels its results as samples.

Pilot accounts, a staff review portal, and pronunciation scoring are future milestones. Language experts currently review candidates through a local administration CLI.
