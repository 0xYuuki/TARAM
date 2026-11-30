import csv
import hashlib
import json
import math
import re
import unicodedata
from collections import Counter
from pathlib import Path, PurePosixPath
from tempfile import NamedTemporaryFile


SOURCES = {
    'smol': {
        'title': 'Google SMOL Gatitos', 'url': 'https://huggingface.co/datasets/google/smol',
        'license': 'CC-BY-4.0', 'license_url': 'https://creativecommons.org/licenses/by/4.0/',
        'visibility': 'public', 'revision': 'fdaff3a1a019f89fa30a562a85d7c1d3e9150444', 'kind': 'vocabulary',
    },
    'alpaca': {
        'title': 'PLTAT Bicolano Alpaca', 'url': 'https://huggingface.co/datasets/PLTAT/alpaca_bicolano',
        'license': 'CC-BY-NC-4.0', 'license_url': 'https://creativecommons.org/licenses/by-nc/4.0/',
        'visibility': 'noncommercial', 'revision': '5081ca91df056b79df257e7dbe1aab0d280356ff', 'kind': 'knowledge',
    },
    'pld': {
        'title': 'UP Diliman DSP Laboratory Philippine Language Dataset',
        'url': 'https://huggingface.co/datasets/sapinsapin/pld', 'license': 'up-dsp-research',
        'license_url': 'https://huggingface.co/datasets/sapinsapin/pld#license-source-and-citation',
        'visibility': 'research', 'revision': '3c6d9719da8ebc977eec1650c418d42fb759327c', 'kind': 'audio',
    },
}
MARKERS = set('asin kan nin saindo saimong sako dai bako saro sarong kun digdi duman kaini manungod hilingon minasunod tataramon magpoon'.split())
CONTACT = re.compile(r'https?://|\bwww\.|\b[^\s@]+@[^\s@]+\.[a-z]{2,}\b|(?:\+63|\b09)[\d -]{9,14}\b', re.I)
REVISION = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}')
LOCATOR = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,150}#[1-9][0-9]*\.[1-9][0-9]*')
PLD_COLUMNS = {'language', 'sentence', 'text_is_prompt', 'speech_type', 'duration', 'source_file'}
PLD_EXPORT_REVISION = 'local-naga-export-v1'
PLD_EXPORT_COLUMNS = {'audio_path', 'sentence', 'dialect', 'duration'}
PLD_EXPORT_DIALECTS = {'bicol - naga', 'bicolano - naga', 'bicolano - naga city'}
PLD_EXPORT_AUDIO = re.compile(r'[0-9a-f]{64}\.flac')


def clean(value, maximum, *, optional=False, digits=False):
    if not isinstance(value, str):
        raise ValueError('Expected text')
    value = ' '.join(unicodedata.normalize('NFC', value).split())
    if optional and not value:
        return ''
    if len(value) > maximum or not any(c.isalpha() or (digits and c.isdigit()) for c in value):
        raise ValueError('Missing or oversized text')
    if any(unicodedata.category(c).startswith('C') for c in value):
        raise ValueError('Unexpected control character')
    return value


def normalize(text):
    return unicodedata.normalize('NFC', ' '.join(text.split()).casefold())


def fingerprint(*values):
    encoded = json.dumps(values, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
    return hashlib.sha256(encoded).hexdigest()[:32]


def tokens(text):
    return re.findall(r'[^\W\d_]+', normalize(text), re.UNICODE)


def pld_metadata(row):
    if row.get('language') != 'bcl':
        return None
    prompt = row.get('text_is_prompt')
    if (prompt is not False and prompt not in ('false', 'False')) or row.get('speech_type') not in ('read', 'isolated', 'digits'):
        return None
    duration = float(row['duration'])
    if not math.isfinite(duration) or not 0.3 <= duration <= 30:
        return None
    return {
        'reference_text': clean(row['sentence'], 750, digits=True),
        'duration': duration,
        'speech_type': row['speech_type'],
        'reference_kind': 'read_prompt',
    }


def project(source, row):
    if source == 'smol':
        if row.get('sl') != 'en' or row.get('tl') not in {'bik', 'bcl'}:
            return []
        if not isinstance(row.get('trgs'), list) or not isinstance(row.get('is_source_orig'), bool):
            raise ValueError('Invalid SMOL row shape')
        meaning = clean(row['src'], 180)
        result = []
        for target in row['trgs']:
            try:
                expression = clean(target, 180)
            except ValueError:
                continue
            if not CONTACT.search(expression + ' ' + meaning):
                result.append({'expression': expression, 'meaning': meaning, 'translation_language': 'en',
                               'source_language': row['sl'], 'source_target': row['tl'], 'source_original': row['is_source_orig']})
        return result

    if source == 'alpaca':
        value = {key: clean(row.get(key), 4000, optional=key == 'input') for key in ('instruction', 'input', 'output')}
        if CONTACT.search(' '.join(value.values())):
            return []
        if any(len(set(tokens(value[key])) & MARKERS) < 2 for key in ('instruction', 'output')):
            return []
        if value['input'] and not set(tokens(value['input'])) & MARKERS:
            return []
        return [value]

    metadata = pld_metadata(row)
    if not metadata or CONTACT.search(metadata['reference_text']):
        return []
    # The identifier is used locally to deduplicate recordings, never carried into the manifest.
    clean(row['source_file'], 140, digits=True)
    return [metadata]


def json_lines(path):
    with path.open(encoding='utf-8-sig') as source:
        for line in source:
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                yield None


def parquet_rows(path, columns):
    try:
        from pyarrow.parquet import ParquetFile
    except ImportError as error:
        raise ValueError('Install server/requirements-data.txt to read Parquet') from error
    with ParquetFile(path) as file:
        missing = set(columns) - set(file.schema_arrow.names)
        if missing:
            raise ValueError(f'PLD is missing columns: {", ".join(sorted(missing))}')
        for batch in file.iter_batches(batch_size=128, columns=list(columns)):
            yield from batch.to_pylist()


def read_rows(source, path):
    if source == 'smol':
        if path.name not in ('en_bik.jsonl', 'bikol_vocabulary.jsonl'):
            raise ValueError('SMOL expects the Gatitos en_bik.jsonl subset or its bikol_vocabulary.jsonl export')
        yield from json_lines(path)
    elif source == 'alpaca':
        if path.suffix.lower() == '.jsonl':
            yield from json_lines(path)
            return
        with path.open(encoding='utf-8-sig') as file:
            rows = json.load(file)
        if not isinstance(rows, list):
            raise ValueError('Alpaca expects a JSON array')
        yield from rows
    elif path.suffix.lower() == '.csv':
        with path.open(encoding='utf-8-sig', newline='') as file:
            rows = csv.DictReader(file)
            if not PLD_COLUMNS.issubset(rows.fieldnames or []):
                raise ValueError('PLD metadata CSV is missing documented columns')
            yield from rows
    else:
        yield from parquet_rows(path, PLD_COLUMNS)


def candidates(source, paths, revision, stats):
    if not REVISION.fullmatch(revision):
        raise ValueError('Invalid source revision')
    seen = set()
    for path in paths:
        if not LOCATOR.fullmatch(f'{path.name}#1.1'):
            raise ValueError('Use a simple input filename without spaces or private identifiers')
        for line, row in enumerate(read_rows(source, path), start=1):
            stats['rows'] += 1
            try:
                if not isinstance(row, dict):
                    raise ValueError('Expected a record')
                values = project(source, row)
            except (KeyError, TypeError, ValueError, OverflowError):
                stats['invalid'] += 1
                continue
            if not values:
                stats['filtered'] += 1
            for offset, content in enumerate(values):
                normalized = {k: normalize(v) if isinstance(v, str) else v for k, v in content.items()}
                if source == 'smol':
                    identity = (normalized['expression'], normalized['meaning'])
                elif source == 'pld':
                    identity = (row['source_file'],)
                else:
                    identity = tuple(normalized.values())
                key = fingerprint(source, revision, *identity)
                if key in seen:
                    stats['duplicates'] += 1
                    continue
                seen.add(key)
                stats['candidates'] += 1
                yield {'id': key, 'source': source, 'revision': revision,
                       'locator': f'{path.name}#{line}.{offset + 1}', 'kind': SOURCES[source]['kind'],
                       'language': 'bcl', 'content': content}


def prepare(source, paths, output: Path, revision=None):
    stats = Counter(rows=0, invalid=0, filtered=0, duplicates=0, candidates=0)
    return write_manifest(candidates(source, paths, revision or SOURCES[source]['revision'], stats), output, stats)


def pld_export_rows(path, asset_dir, stats):
    source_root = path.parent.resolve()
    seen = set()
    with path.open(encoding='utf-8-sig', newline='') as stream:
        rows = csv.DictReader(stream)
        if not PLD_EXPORT_COLUMNS.issubset(rows.fieldnames or []):
            raise ValueError('PLD export CSV is missing audio_path, sentence, dialect, or duration')
        for line, row in enumerate(rows, start=2):
            stats['rows'] += 1
            try:
                if normalize(row['dialect'] or '') not in PLD_EXPORT_DIALECTS:
                    stats['filtered'] += 1
                    continue
                duration = float(row['duration'])
                reference = clean(row['sentence'], 750, digits=True)
                if not math.isfinite(duration) or not 0.3 <= duration <= 30 or CONTACT.search(reference):
                    stats['filtered'] += 1
                    continue
                filename = PurePosixPath(row['audio_path'].replace('\\', '/'))
                if not re.fullmatch(r'bikol_[0-9]{5}\.flac', filename.name):
                    raise ValueError('Invalid PLD export clip name')
                audio = (source_root / 'audio' / filename.name).resolve()
                if not audio.is_relative_to(source_root / 'audio') or not 4 < audio.stat().st_size <= 6 * 1024 * 1024:
                    raise ValueError('Invalid PLD export clip location or size')
                data = audio.read_bytes()
                if not data.startswith(b'fLaC'):
                    raise ValueError('Invalid PLD export audio format')
            except (OSError, ValueError, TypeError, AttributeError):
                stats['invalid'] += 1
                continue
            asset = hashlib.sha256(data).hexdigest() + '.flac'
            if asset in seen:
                stats['duplicates'] += 1
                continue
            seen.add(asset)
            cache = asset_dir / asset
            if not cache.exists() or cache.read_bytes() != data:
                with NamedTemporaryFile(dir=asset_dir, delete=False) as file:
                    file.write(data)
                    temporary = Path(file.name)
                try:
                    temporary.replace(cache)
                finally:
                    temporary.unlink(missing_ok=True)
            stats['candidates'] += 1
            yield {'id': fingerprint('pld', PLD_EXPORT_REVISION, asset), 'source': 'pld', 'revision': PLD_EXPORT_REVISION,
                   'locator': f'audio_metadata.csv#{line}.1', 'kind': 'audio', 'language': 'bcl',
                   'content': {'reference_text': reference, 'duration': duration, 'speech_type': 'unspecified',
                               'reference_kind': 'read_prompt', 'local_audio': asset}}


def prepare_pld_export(path, output):
    stats = Counter(rows=0, invalid=0, filtered=0, duplicates=0, candidates=0)
    asset_dir = output.parent / 'audio'
    asset_dir.mkdir(parents=True, exist_ok=True)
    return write_manifest(pld_export_rows(path, asset_dir, stats), output, stats)


def write_manifest(records, output, stats):
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n', dir=output.parent, delete=False) as stream:
            temporary = Path(stream.name)
            for candidate in records:
                stream.write(json.dumps(candidate, ensure_ascii=False, separators=(',', ':')) + '\n')
        temporary.replace(output)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()
    return dict(stats)
