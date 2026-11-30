# Taram

Android-first Central Bikol learning prototype for Canaman, Naga, and Goa (Partido). It includes one starter unit per track, a quiz, spaced review, track comparison, an on-device dialect-aware tutor, and local pronunciation recording and playback.

## Run the app

```sh
npm ci
npm start
```

Open the project from an Android development environment that supports Expo SDK 57. Use `npm run android` to open an installed Android emulator or `npm run web` for a browser preview.

```sh
npm test
npx expo export --platform android --output-dir dist/android
```

The Android export contains the app bundle. Use a native development or release build to test a fresh launch in airplane mode. The starter lessons are bundled with the app, and native progress and offline selections are stored in SQLite. The browser preview stores progress in browser storage.

## Optional progress sync

With Python 3.12 available, install the backend requirements and start FastAPI from the project root.

```sh
python -m pip install -r server/requirements.txt
python -m uvicorn server.main:app --host 127.0.0.1 --port 8000
```

Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the API address reachable from the client. For a browser preview, set the server's `TARAM_CORS_ORIGINS` to the Expo preview origin. For a physical Android device, use a development API address the device can reach or HTTPS for a hosted API. Restart Metro with `npm start -- --clear` after changing the app environment.

The server uses SQLite by default. Set `TARAM_DATABASE_URL` to a PostgreSQL connection URL to use PostgreSQL. A device-scoped token identifies prototype progress. Clients can retry the same attempt ID and payload safely. Keep the development API private and use sample data until the pilot accounts and consent workflow are ready.

## Corpus and tutor

`src/corpus.js` contains prototype fixtures with draft status. The initial expressions are shared placeholders across the three tracks. Recordings and dialect-specific expressions need native-speaker review and reuse permission before study use. `audioUri` is reserved for reviewed audio. Practice recordings are temporary and stay on the device.

`src/tutor.js` implements the project's algorithm. It matches complete phrases and partial aliases, ranks possible meanings with lesson context, asks for clarification when candidates are close, and returns the entry for the requested track. The default tutor filters for published entries. The demo enables draft records and labels its results as samples.

The first milestone uses local profiles and a starter corpus. Pilot accounts and assessments, a staff review portal, automated pronunciation scoring, and the full release corpus remain later milestones.
