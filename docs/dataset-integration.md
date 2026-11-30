# TARAM dataset integration

## Implementation plan

1. Inspect the local Hugging Face snapshots before writing adapters. Preserve the Expo UI, device storage, offline starter lessons, progress IDs, and FastAPI sync endpoint.
2. Normalize source rows into a private, versioned candidate manifest. Import them into the existing SQLite or PostgreSQL database. A language expert reviews candidates individually and can assign a locality only when the reviewed evidence supports it.
3. Publish approved, eligible vocabulary and assemble lessons from approved entries. Feed the reviewed dictionary and its review cards to the existing app without replacing the offline starter content.
4. Retrieve approved vocabulary and research knowledge for the tutor. Return cited responses and a fallback when the corpus cannot answer a question.
5. Inspect the PLD Parquet schema and evaluate the Whisper checkpoint on held-out audio where available. Keep speech-to-text separate from evaluating how a learner pronounces a word.

## Sources and boundaries

| Source inspected | Schema | How TARAM uses it |
| --- | --- | --- |
| [Google SMOL](https://huggingface.co/datasets/google/smol) `gatitos/en_bik.jsonl`, snapshot `fdaff3a1a019f89fa30a562a85d7c1d3e9150444` | 3,993 rows. `src`, `trgs[]`, `sl`, `tl`, `is_source_orig`. The card maps this particular `bik` subset to ISO `bcl`. | CC BY 4.0. English glosses and Central Bikol forms become vocabulary candidates. Each alternative gets its own provenance. No municipality is inferred from the subset. |
| [Bicolano Alpaca](https://huggingface.co/datasets/PLTAT/alpaca_bicolano), snapshot `5081ca91df056b79df257e7dbe1aab0d280356ff` | 51,760 rows. `instruction`, `input`, `output`. No row-level language, review, or dialect fields. | CC BY-NC 4.0. Conservative Bikol-marker screening produces research knowledge candidates. Expert review is required for language, instructional suitability, and factual grounding. Research knowledge is disabled on public tutor endpoints by default. |
| [PLD](https://huggingface.co/datasets/sapinsapin/pld), snapshot `3c6d9719da8ebc977eec1650c418d42fb759327c` | Inspected `test-00022-of-00023.parquet` with 428 rows. It contains `language`, `corpus_language`, `sentence`, `text_is_prompt`, `speech_type`, `duration`, and `audio` with bytes and a path, as well as speaker and session fields. | UP-DSP research terms. Require `language=bcl` and a usable reference field. Read prompts serve as weak references. The import retains the reference text, duration, and speech type. Speaker details, recording paths, and audio bytes are omitted. |

All raw files, prepared manifests, speaker data, databases, and model weights stay outside version control. The app distributes source attribution alongside released records. Published outputs come from reviewed records and use source permissions appropriate to their intended deployment.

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

### Enable the local Dictionary preview

```powershell
$env:TARAM_SQLITE_PATH = 'local-data/corpus.sqlite3'
python -m server.corpus_cli vocabulary-preview enable
```

This project-level decision lets the Dictionary show the pending, CC BY 4.0 SMOL entries under **Imported words**, with source links. It records the authorized snapshot in the selected database and leaves individual review decisions untouched. Learners can switch to **Reviewed words** to see verified entries for their selected track. Rejected entries are removed from the preview. Lessons and tutor responses still use approved material. Use `vocabulary-preview status` to check the setting and `vocabulary-preview disable` to remove it before sharing that database with a deployment that should serve reviewed content only.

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
| `GET /v1/corpus/vocabulary` | `track` plus optional `q`, `limit`, and `offset`. Returns approved translations and attribution. |
| `GET /v1/corpus/lessons` | `track`. Returns approved lesson cards with attribution and a content version for progress sync. |
| `POST /v1/corpus/tutor` | JSON `track` and `message`. Returns a cited vocabulary answer, a clarification, a reviewed knowledge excerpt, or `unsupported`. |
| `GET /v1/speech/status` | Reports whether a local checkpoint and dependencies are configured. |
| `POST /v1/speech/transcribe` | Binary audio body, up to 6 MiB and 30 seconds. Returns a Bikol transcript, model ID, and task. |

The dictionary searches reviewed vocabulary and has a bundled sample fallback when the server is unreachable. Reviewed lessons use the existing quiz and flashcard flow. The tutor ranks exact terms and phrases first, then relevant reviewed knowledge if research mode is enabled. It includes citations in its responses. Eligible Alpaca excerpts require `TARAM_NONCOMMERCIAL_RESEARCH=1`. Set `TARAM_OLLAMA_MODEL` to an installed local Ollama model if you want it to choose between retrieved knowledge excerpts. Ollama runs on `127.0.0.1:11434`. With no Ollama model configured, TARAM returns the highest-ranked reviewed excerpt. The bundled tutor remains available offline with sample labeling.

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
