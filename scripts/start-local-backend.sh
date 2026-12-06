#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."

python=${TARAM_BACKEND_PYTHON:-"$PWD/local-data/tts-pilot/venv/bin/python"}
if [ ! -x "$python" ]; then
  echo "Set TARAM_BACKEND_PYTHON to a Python with TARAM's server and speech dependencies." >&2
  exit 1
fi
export TARAM_SQLITE_PATH=${TARAM_SQLITE_PATH:-"$PWD/local-data/corpus.sqlite3"}
if [ ! -f "$TARAM_SQLITE_PATH" ]; then
  echo "Restore your TARAM corpus database at $TARAM_SQLITE_PATH first." >&2
  exit 1
fi
export TARAM_CORS_ORIGINS=${TARAM_CORS_ORIGINS:-"http://localhost:8081,http://127.0.0.1:8081"}
export TARAM_NONCOMMERCIAL_RESEARCH=1
export TARAM_PLD_AUDIO_DIR=${TARAM_PLD_AUDIO_DIR:-"$PWD/local-data/downloads/audio"}
export TARAM_PLD_PRONUNCIATION_DIR=${TARAM_PLD_PRONUNCIATION_DIR:-"$PWD/local-data/pld/pronunciation"}
export TARAM_COMMONS_PRONUNCIATION_DIR=${TARAM_COMMONS_PRONUNCIATION_DIR:-"$PWD/local-data/commons-pronunciation"}
export TARAM_LOCAL_RECORDINGS_DIR=${TARAM_LOCAL_RECORDINGS_DIR-"$PWD/local-data/tts-recordings"}
export TARAM_TTS_MODEL_DIR=${TARAM_TTS_MODEL_DIR:-"$PWD/models/mms-tts-bcl"}
export TARAM_ASR_MODEL_DIR=${TARAM_ASR_MODEL_DIR:-"$PWD/models/whisper-small-pld-bcl"}
exec "$python" -m uvicorn server.main:app --host 127.0.0.1 --port "${TARAM_BACKEND_PORT:-8000}"
