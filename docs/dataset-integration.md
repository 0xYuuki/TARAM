# TARAM dataset integration

## Implementation plan

1. Inspect the local Hugging Face snapshots before writing adapters. Preserve the Expo UI, device storage, offline starter lessons, progress IDs, and FastAPI sync endpoint.
2. Normalize source rows into a private, versioned candidate manifest. Import them into the existing SQLite or PostgreSQL database. A language expert reviews candidates individually and can assign a locality only when the reviewed evidence supports it.
3. Publish approved, eligible vocabulary and assemble lessons from approved entries. Feed the reviewed dictionary and its review cards to the existing app without replacing the offline starter content.
4. Retrieve vocabulary and research knowledge for the tutor. Return cited responses with a prototype label when using an imported draft.
5. Inspect the PLD Parquet schema and evaluate the Whisper checkpoint on held-out audio where available. Keep speech-to-text separate from evaluating how a learner pronounces a word.

## Sources and boundaries

| Source inspected | Schema | How TARAM uses it |
| --- | --- | --- |
| [Google SMOL](https://huggingface.co/datasets/google/smol) `gatitos/en_bik.jsonl`, snapshot `fdaff3a1a019f89fa30a562a85d7c1d3e9150444` | 3,993 rows. `src`, `trgs[]`, `sl`, `tl`, `is_source_orig`. The card maps this particular `bik` subset to ISO `bcl`. | CC BY 4.0. English glosses and Central Bikol forms become vocabulary candidates. Each alternative gets its own provenance. No municipality is inferred from the subset. |
| [Bicolano Alpaca](https://huggingface.co/datasets/PLTAT/alpaca_bicolano), snapshot `5081ca91df056b79df257e7dbe1aab0d280356ff` | 51,760 rows. `instruction`, `input`, `output`. No row-level language, review, or dialect fields. | CC BY-NC 4.0. Conservative Bikol-marker screening produces research knowledge candidates. In the noncommercial prototype, the tutor can show a cited example when a prompt matches a standalone dataset instruction. |
| [PLD](https://huggingface.co/datasets/sapinsapin/pld), snapshot `3c6d9719da8ebc977eec1650c418d42fb759327c` | Inspected `test-00022-of-00023.parquet` with 428 rows. It contains `language`, `corpus_language`, `sentence`, `text_is_prompt`, `speech_type`, `duration`, and `audio` with bytes and a path, as well as speaker and session fields. | UP-DSP research terms. Require `language=bcl` and a usable reference field. Read prompts serve as weak references. Speaker details and original paths are omitted. The local Naga export provides listening examples for research mode. |

All raw files, prepared manifests, speaker data, databases, and model weights stay outside version control. The app displays source attribution alongside imported and reviewed records. The local capstone prototype can use pending records with prototype labeling.

## Prepare and stage data

From the project root, use Python 3.12. Install the Parquet extra when processing PLD shards. The commands below use PowerShell and assume downloaded files are under `local-data/raw`. Substitute your actual cache paths if the downloads are still in Hugging Face's cache. For a different source snapshot pass its real `--revision`.

```powershell
python -m pip install -r server/requirements.txt -r server/requirements-data.txt
New-Item -ItemType Directory -Force local-data | Out-Null
$env:TARAM_SQLITE_PATH = 'local-data/corpus.sqlite3'
python -m server.corpus_cli prepare smol local-data/raw/en_bik.jsonl --output local-data/smol.jsonl
python -m server.corpus_cli prepare alpaca local-data/raw/alpaca_bicolano.json --output local-data/alpaca.jsonl
python -m server.corpus_cli prepare pld local-data/raw/pld --output local-data/pld.jsonl
python -m server.corpus_cli import local-data/smol.jsonl
python -m server.corpus_cli import local-data/alpaca.jsonl
python -m server.corpus_cli import local-data/pld.jsonl
```

The PLD input can be a directory of Parquet files, individual shards, or a metadata CSV with the original columns. Keep the exports in `local-data` or outside the repo. Use the same database configuration for the CLI and FastAPI. If `TARAM_DATABASE_URL` is set, both use PostgreSQL instead of `TARAM_SQLITE_PATH`.

The inspected snapshots produced 4,247 vocabulary candidates and 24,422 screened knowledge candidates. The separately downloaded PLD test shard produced 86 audio metadata candidates. Review status starts at `pending`. Imports deduplicate records and roll back on a malformed manifest. Alpaca's markers screen for likely Central Bikol. The reviewer decides whether the language, locality, and content fit TARAM.

### Import the downloaded corpus exports

The download scripts export SMOL and Alpaca to JSONL and write a separate Naga PLD selection as `audio_metadata.csv` with an `audio` folder alongside it. You can use those exports directly.

```powershell
$taramDownloads = Join-Path $env:USERPROFILE 'sentral-bikol-corpus/sentral-bikol-corpus/data'
$env:TARAM_SQLITE_PATH = 'local-data/corpus.sqlite3'
python -m server.corpus_cli prepare smol (Join-Path $taramDownloads 'bikol_vocabulary.jsonl') --output local-data/downloads/smol.jsonl
python -m server.corpus_cli prepare alpaca (Join-Path $taramDownloads 'data/bikol_alpaca.jsonl') --output local-data/downloads/alpaca.jsonl
python -m server.corpus_cli prepare-pld-export (Join-Path $taramDownloads 'data/audio_metadata.csv') --output local-data/downloads/pld-export.jsonl
python -m server.corpus_cli import local-data/downloads/smol.jsonl
python -m server.corpus_cli import local-data/downloads/alpaca.jsonl
python -m server.corpus_cli import local-data/downloads/pld-export.jsonl
```

`prepare-pld-export` is for the Naga export produced after filtering for `language=bcl`, excluding elicitation prompts, and selecting read and isolated examples. The CSV keeps the reference, duration, dialect label, and original path but omits the precise speech type and upstream revision. TARAM records the type as `unspecified` and identifies the batch as `local-naga-export-v1`. The prepared manifest keeps the reference, duration, and a checksum-derived `local_audio` filename. Keep the adjacent `audio` directory with the manifest for checksum verification at import and for language-expert playback. The original speaker identifiers, dialect labels, and paths are excluded from TARAM's database. The imported clips stay local under the PLD research terms.

The local SMOL and Alpaca exports matched the candidates already staged from the source snapshots. The Naga export added 100 verified FLAC recordings and their metadata. Together with the 86 test-shard metadata records, the local database has 186 PLD candidates. The Naga clips came from the training split. Use a held-out or independent reviewed set to evaluate speech recognition.

### Enable imported content in the local prototype

```powershell
$env:TARAM_SQLITE_PATH = 'local-data/corpus.sqlite3'
python -m server.corpus_cli vocabulary-preview enable
$env:TARAM_NONCOMMERCIAL_RESEARCH = '1'
$env:TARAM_PLD_AUDIO_DIR = 'local-data/downloads/audio'
```

Run FastAPI in the same shell, so it receives the research settings. **Learn → Dictionary → Imported words** shows the pending SMOL vocabulary with source links. **Learn** also has three imported lessons with flashcards and quizzes. **Practice** uses SMOL for vocabulary questions and offers **Try a Bikol writing example** to retrieve a cited Alpaca passage. Alpaca prototype excerpts require an exact match to a standalone instruction. The guided lesson under **Learn** uses a matching PLD recording when available. Its listening text shows the original prompt, which may differ from the words spoken. Transcription and pronunciation practice retain their separate controls.

The setting persists in the selected database. It does not change candidate review status or add expert approvals. **Reviewed words** remains available for independently reviewed entries. `vocabulary-preview status` checks the setting. `vocabulary-preview disable` turns off imported prototype content before deploying a copy of that database with reviewed content only. Keep the local audio directory and the two research settings out of public deployments.

## Review and publish

```powershell
python -m server.corpus_cli queue vocabulary --limit 10
python -m server.corpus_cli show <candidate-id>
python -m server.corpus_cli review <candidate-id> approved --reviewer linguist-01 --track shared --note 'Verified wording and gloss'
python -m server.corpus_cli review <candidate-id> rejected --reviewer linguist-01 --note 'Reason for rejection'
python -m server.corpus_cli vocabulary --track naga --query <search-term>
python -m server.corpus_cli lesson corpus-counting <translation-id-1> <translation-id-2> <translation-id-3> --track shared --title 'Counting' --description 'Practice three numbers.'
```

Replace angle-bracket placeholders with actual IDs or terms before running the commands. Use `queue knowledge` or `queue audio` to review those record types. Pass the last ID as `--after` to continue through a queue. Check the form, gloss, register, and locality for vocabulary. For knowledge, verify the prompt and answer, including any language or cultural claims. For audio, compare the source recording against the reference under the dataset's terms. Use `shared` for approved forms usable across the app's tracks. Assign a specific track only when a reviewer has evidence for it. Decisions and subsequent reversals are recorded. Lessons require three unique expressions and are withdrawn from future API responses if a constituent translation loses its approval. Devices can retain the last lesson catalog they downloaded while offline.

## Run the app and tutor

```powershell
$env:TARAM_CORS_ORIGINS = 'http://localhost:8081'
python -m uvicorn server.main:app --host 127.0.0.1 --port 8000
```

Set `EXPO_PUBLIC_API_URL` in the app's `.env` file or its build environment. Restart Metro after changing it. Use a device-reachable address for Android and list the exact origin of the web preview in `TARAM_CORS_ORIGINS`. Make the same deployment choice when configuring staff to use the CLI.

| Endpoint | Contract |
| --- | --- |
| `GET /v1/corpus/vocabulary` | `track` plus optional `q`, `letter`, `limit`, `offset`, and `view`. Filters by first Bikol letter, then returns a page of vocabulary with attribution and the total number of matching entries. Accented letters use their base letter. `#` selects other entries. |
| `GET /v1/corpus/lessons` | `track`. Returns approved lessons and, in prototype mode, imported flashcards. Includes source attribution and a content version for progress sync. |
| `POST /v1/corpus/tutor` | JSON `track` and `message`. Returns a cited answer, clarification, dataset excerpt, or `unsupported`. |
| `GET /v1/corpus/tutor/example` | Returns a demonstration prompt when the noncommercial prototype and its source data are available. |
| `GET /v1/corpus/listening` | `offset`. Returns one local Naga research clip, its prompt and attribution, and the clip count when configured. |
| `GET /v1/corpus/listening/{clip_id}` | Serves a local PLD recording with no speaker metadata. Use `clarity=1` for a level-normalized WAV. |
| `GET /v1/speech/status` | Reports whether a local checkpoint and dependencies are configured. |
| `GET /v1/speech/pronunciation` | Takes `text` and returns an exact-match speaker recording or a synthesized Central Bikol WAV. `X-Taram-Voice` identifies the source. |
| `GET /v1/speech/pronunciation/source` | Takes the same `text` and returns playback type, source, and available attribution. |
| `POST /v1/speech/transcribe` | Binary audio body, up to 6 MiB and 30 seconds. Returns a Bikol transcript, model ID, and task. |

The dictionary includes a bundled fallback when the server is unreachable. Corpus lessons use the existing quiz and flashcard flow. The tutor cites its responses and ranks vocabulary by exact terms and phrases. Eligible Alpaca excerpts require `TARAM_NONCOMMERCIAL_RESEARCH=1`. Set `TARAM_OLLAMA_MODEL` to an installed local Ollama model for choosing between reviewed knowledge excerpts. Ollama runs on `127.0.0.1:11434`. With no Ollama model configured, TARAM returns the highest-ranked reviewed excerpt. The bundled tutor remains available offline with sample labeling.

## Enable word and phrase playback

```powershell
python -m pip install -r server/requirements-speech.txt
hf download facebook/mms-tts-bcl config.json model.safetensors tokenizer_config.json special_tokens_map.json vocab.json --revision d0d98c002b26abd56d8a8b69fe3e131fc6bc5816 --local-dir models/mms-tts-bcl
$env:TARAM_NONCOMMERCIAL_RESEARCH = '1'
$env:TARAM_PLD_AUDIO_DIR = 'local-data/downloads/audio'
$env:TARAM_TTS_MODEL_DIR = 'models/mms-tts-bcl'
```

Start FastAPI with these settings and connect the app through `EXPO_PUBLIC_API_URL`. The speaker buttons in the Dictionary, lessons, quizzes, review, and tutor play the displayed Bikol expression. **Listen to each word** in the guided unit lets learners play the words in a phrase one at a time. **Slow audio** plays words and listening examples at 78% speed while preserving pitch. The word-audio endpoint trims long quiet edges, leaves short pauses, and normalizes levels with a peak limit.

The API looks for exact recordings in the local Naga export first, then an optional collection of isolated Central Bikol words extracted from a local PLD Parquet shard. The extraction skips name and place lists to avoid same-spelling matches with different stress. Prepare that collection after importing SMOL and installing `server/requirements-data.txt`.

```powershell
$env:TARAM_SQLITE_PATH = 'local-data/corpus.sqlite3'
python -m server.prepare_pronunciation local-data/pld/test-00022-of-00023.parquet local-data/pld/pronunciation
$env:TARAM_PLD_PRONUNCIATION_DIR = 'local-data/pld/pronunciation'
```

To add more human recordings, import clips from the [Lingua Libre Central Bikol catalog](https://commons.wikimedia.org/wiki/Category:Lingua_Libre_pronunciation-bcl). The importer checks each file's license and keeps its source link and creator. It prioritizes the beginner lesson and compares remaining recordings against the imported Dictionary. Exact matching preserves spelling accents and keeps longer phrases separate. TARAM links to each recording's attribution and license. Playback is converted to mono PCM, with brief trimming and a level adjustment. The resulting audio carries the source clip's license.

```powershell
$env:TARAM_SQLITE_PATH = 'local-data/corpus.sqlite3'
python -m server.prepare_commons_pronunciation local-data/commons-pronunciation --limit 60
$env:TARAM_COMMONS_PRONUNCIATION_DIR = 'local-data/commons-pronunciation'
```

The import can be resumed by running the same command. If Commons returns a rate limit, the importer saves the clips it already downloaded and reports `rateLimited`.

The [Meta MMS Central Bikol voice](https://huggingface.co/facebook/mms-tts-bcl) under CC BY-NC 4.0 supplies other expressions. TARAM marks this audio **AI voice · approximate** because stress or intonation can differ from a local speaker's. The model and recordings stay outside Git.

### Local capstone voice pilot

On Linux, place the backed-up MMS checkpoint in `models/mms-tts-bcl`, with `model.safetensors` and its config and tokenizer files directly inside. With the backend and speech dependencies installed, `bash scripts/start-local-backend.sh` starts the research preview on localhost using the original model. Set `TARAM_BACKEND_PYTHON` if you use a different Python environment. Recorded references still take priority.

The pilot keeps the dataset, checkpoints, and listening comparisons under `local-data/tts-pilot`. It uses the [VITS fine-tuning recipe](https://github.com/ylacombe/finetune-hf-vits/tree/6f3f51f4d667f5c3eef89484d151ffd39d2c2b89) at that revision in `upstream/finetune-hf-vits`, Meta's Bikol discriminator in `upstream/D_100000.pth`, and a separate Python 3.12 CUDA training environment in `train-venv`. Use PyTorch 2.6 with CUDA 12.4 and pin `transformers==4.51.3`, `accelerate==1.6.0`, `datasets[audio]==2.21.0`, `numpy<2`, `pyarrow==20.0.0`, and `matplotlib==3.9.4` for this older trainer. Add Cython, soundfile, SciPy, and this project's backend requirements. The runner checks the discriminator's SHA-256 before converting it. Use the server's regular Transformers 5 environment for screening the backed-up Whisper model and generating listening samples.

Run `python -m server.tts_pilot prepare --output local-data/tts-pilot/run-01 --asr /absolute/path/to/whisper-small-pld-bcl` in a speech-capable environment. It pairs the restored PLD clips with their read prompts, checks waveform quality and transcript agreement, and writes a training split, a validation split, and a separate evaluation list of 30 app expressions. Whisper is a filter for likely mismatches. Its output does not establish correct Bikol stress or pronunciation.

Run `bash scripts/run-tts-pilot.sh 6 smoke` on the local GPU before running `bash scripts/run-tts-pilot.sh 120 candidate`. Generate the blind listening page with `python -m server.tts_pilot review --items local-data/tts-pilot/run-01/evaluation.json --baseline models/mms-tts-bcl --candidate local-data/tts-pilot/run-01/candidate --output local-data/tts-pilot/run-01/listening`. Open `listening/index.html`, and keep the answer key separate from reviewers. Have two fluent Sentral Bikol listeners score the pairs independently. Only point `TARAM_TTS_MODEL_DIR` at the candidate if both prefer it overall and it introduces no new pronunciation errors in the beginner phrases.

### Record new Sentral Bikol training clips

Use the [92-line recording script](sentral-bikol-recording-script.csv) as a starter for the Naga course. Ask a fluent speaker to check local wording and stress before recording. The English column is a cue for the speaker. Only the Bikol line belongs in the audio. Use one speaker who agrees to this use of their voice, keep the same mic distance in a quiet room, and leave a short pause at both ends of each take. Use the fictional names in the script and keep recordings local. [Voice recording guidelines](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/record-custom-voice-samples)

From the Linux project root, initialize the local session and record a practice take. The microphone workflow uses FFmpeg and the default PulseAudio input.

```bash
source local-data/tts-pilot/venv/bin/activate
python -m server.tts_recordings init
python -m server.tts_recordings record --id BK001
```

Edit `local-data/tts-recordings/prompts.csv` if the speaker corrects a line. For the recorder, press **Enter** to start, **q** after the final pause, and **y** after checking the replay. Choose **r** to retake it or **s** to skip. `python -m server.tts_recordings record --limit 10` offers the next ten missing lines. To use a different microphone, get its source name with `pactl list short sources` and pass it as `--device SOURCE`. If you record in an audio editor instead, export one mono WAV per line to `local-data/tts-recordings/wav`, using names such as `BK001.wav`.

The local backend launcher reads that same session for pronunciation playback and for sound and tone feedback in **Ask TARAM**. It uses the WAV whose prompt matches the whole word or phrase, ignoring case and sentence punctuation while preserving written stress marks. Missing clips use the existing pronunciation sources. Use `TARAM_LOCAL_RECORDINGS_DIR` to point a local server to another session folder, or set it to an empty value to disable it. Keep personal recordings in the ignored local-data directory and use the recordings only on a server you intend to share them through.

Start by recording through `BK036`. This includes 30 training lines and six validation lines. The importer checks recorded takes for silence, clipping, duplicate audio, and audio format, then converts accepted takes to 16 kHz mono WAV and matches files to the Bikol text by ID. Listen for any transcript mismatch before importing. Lines `BK081` to `BK092` supply the separate listening test and stay out of training. Record those as well if you want human reference takes for the test.

```bash
export TARAM_TTS_RUN_DIR="$PWD/local-data/tts-pilot/run-02"
python -m server.tts_recordings prepare --output "$TARAM_TTS_RUN_DIR"
bash scripts/run-tts-pilot.sh 6 smoke
bash scripts/run-tts-pilot.sh 120 candidate
python -m server.tts_pilot review \
  --items "$TARAM_TTS_RUN_DIR/evaluation.json" \
  --baseline models/mms-tts-bcl \
  --candidate "$TARAM_TTS_RUN_DIR/candidate" \
  --output "$TARAM_TTS_RUN_DIR/listening"
```

Open `local-data/tts-pilot/run-02/listening/index.html`. Each run starts from the original model and uses the new session's recordings. The previous PLD pilot is in `run-01`. For another round of recording, leave the saved WAVs in place and choose a fresh output such as `run-03`. Review the results before changing the voice TARAM serves.

## Enable and evaluate Whisper

```powershell
python -m pip install -r server/requirements-speech.txt -r server/requirements-data.txt
hf download sapinsapin/whisper-small-pld-bcl config.json generation_config.json model.safetensors processor_config.json tokenizer_config.json tokenizer.json --revision 2f7d1a82105700632eda78637bad0ff6de3e11dc --local-dir models/whisper-small-pld-bcl
Set-Content -Encoding ascii models/whisper-small-pld-bcl/revision.txt '2f7d1a82105700632eda78637bad0ff6de3e11dc'
$env:TARAM_ASR_MODEL_DIR = 'models/whisper-small-pld-bcl'
python -m server.evaluate_asr --model-dir $env:TARAM_ASR_MODEL_DIR --pld local-data/pld/test-00022-of-00023.parquet --limit 8
```

Set `TARAM_ASR_MODEL_DIR` in the FastAPI process environment to enable transcription. The app sends a recording only when the learner taps the transcribe button. The endpoint processes the audio in memory and reports what Whisper heard. Pronunciation practice uses local recording and playback. WER and CER measure transcript errors and are reported only by the evaluation script. For capstone accuracy estimates, use `--reviewed-manifest` with an independent set of recordings and expert-verified transcripts. The JSONL manifest takes `language`, `reviewed`, `audio` (a path relative to the manifest), and `reference`. Report normalized word and character edits divided by their corresponding reference lengths.

The local smoke test sampled eight PLD read clips from distinct speakers in one published test shard. It measured **4.65% WER** (4 edits over 86 reference words) and **1.50% CER** (7 edits over 466 reference characters) against the dataset's weak read-prompt references. The [Apache 2.0 model card](https://huggingface.co/sapinsapin/whisper-small-pld-bcl) reports 11.15% WER and 4% CER for its held-out evaluation. The [PLD card](https://huggingface.co/datasets/sapinsapin/pld) reports speaker overlap between the train and test splits. The local result is a small integration check on the source dataset.

## Run checks

```powershell
python -m pip install -r server/requirements-test.txt
python -m unittest server.test_corpus
npm test
npx expo export --platform web
npx expo export --platform android
```
