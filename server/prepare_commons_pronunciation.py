import argparse
import io
import json
from pathlib import Path
from time import monotonic, sleep
from urllib.error import HTTPError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

from .db import connect
from .pronunciation_api import COMMONS_LICENSES, recording_key, reference_filename
from .pronunciation_audio import clear_speech


COMMONS = 'https://commons.wikimedia.org/w/api.php'
PREFIX = 'File:LL-Q33284 (bcl)-Kunokuno-'
AGENT = 'TARAM-Capstone/1.0 (local Central Bikol language learning)'
PRIORITY = ('Marhay na aga', 'Marhay na banggi', 'Marhay man, mabalos', 'Ano an ngaran mo', 'Ako si Maya',
            'aga', 'marhay', 'ngaran', 'mabalos', 'tubig', 'na', 'si', 'man', 'an', 'aki', 'saro', 'duwa', 'balos')


def fetch(url, limit):
    request = Request(url, headers={'User-Agent': AGENT})
    with urlopen(request, timeout=15) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError('Commons response is oversized')
    return data


def catalog():
    params = {'action': 'query', 'generator': 'categorymembers', 'gcmtitle': 'Category:Lingua Libre pronunciation-bcl',
              'gcmtype': 'file', 'gcmlimit': 200, 'format': 'json', 'prop': 'imageinfo', 'iiprop': 'url|extmetadata',
              'iiextmetadatafilter': 'LicenseShortName'}
    while True:
        result = json.loads(fetch(COMMONS + '?' + urlencode(params), 2_000_000))
        if 'error' in result:
            raise ValueError('Commons could not return recording metadata')
        yield from result.get('query', {}).get('pages', {}).values()
        if not result.get('continue'):
            return
        params.update(result['continue'])


def candidate(page):
    title = page.get('title', '')
    if not title.startswith(PREFIX) or not title.endswith('.wav') or not page.get('imageinfo'):
        return None
    info = page['imageinfo'][0]
    license_name = info.get('extmetadata', {}).get('LicenseShortName', {}).get('value')
    url = urlsplit(info.get('url', ''))
    if license_name not in COMMONS_LICENSES or url.scheme != 'https' or url.netloc != 'upload.wikimedia.org':
        return None
    expression = title.removeprefix(PREFIX).removesuffix('.wav')
    return expression, license_name, url.geturl(), 'https://commons.wikimedia.org/wiki/' + quote(title.replace(' ', '_'), safe=':')


def prepare(pages, folder, vocabulary, limit):
    import soundfile as sf

    folder.mkdir(parents=True, exist_ok=True)
    manifest = folder / 'sources.json'
    records = json.loads(manifest.read_text(encoding='utf-8')) if manifest.exists() else {}
    priority = {recording_key(word): index for index, word in enumerate(PRIORITY)}
    eligible = []
    for page in pages:
        if data := candidate(page):
            key = recording_key(data[0])
            if key and (key in priority or key in vocabulary):
                eligible.append((priority.get(key, len(priority)), key, data))

    added, failed = 0, 0
    rate_limited = False
    next_download = 0.0
    for _, key, (text, license_name, url, source_url) in sorted(eligible):
        asset = reference_filename(key).removesuffix('.flac') + '.wav'
        if asset in records and (folder / asset).is_file():
            continue
        sleep(max(0, next_download - monotonic()))
        next_download = monotonic() + 1
        try:
            raw = fetch(url, 4_000_000)
            samples, rate = sf.read(io.BytesIO(raw), dtype='float32', always_2d=True)
            mono = samples.mean(axis=1)
            clear_speech(mono, rate)
            sf.write(folder / asset, mono, rate, subtype='PCM_16')
        except (OSError, RuntimeError, ValueError) as error:
            failed += 1
            rate_limited = isinstance(error, HTTPError) and error.code == 429
            if rate_limited or failed >= 10:
                break
            continue
        records[asset] = {'expression': text, 'creator': 'Kunokuno', 'license': license_name, 'url': source_url}
        added += 1
        if added >= limit:
            break
    temporary = manifest.with_suffix('.tmp')
    temporary.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(manifest)
    return {'added': added, 'total': len(records), 'failed': failed, 'rateLimited': rate_limited}


def main():
    parser = argparse.ArgumentParser(description='Prepare licensed Central Bikol pronunciation clips from Lingua Libre')
    parser.add_argument('output', type=Path)
    parser.add_argument('--catalog', type=Path, help='Optional saved Commons API page objects')
    parser.add_argument('--limit', type=int, default=60, choices=range(1, 201), metavar='1…200')
    args = parser.parse_args()
    with connect() as (db, _):
        rows = db.execute("SELECT content FROM corpus_candidates WHERE source_id = 'smol' AND status <> 'rejected'")
        vocab = {recording_key(json.loads(content)['expression']) for content, in rows}
    pages = json.loads(args.catalog.read_text(encoding='utf-8')) if args.catalog else catalog()
    print(json.dumps(prepare(pages, args.output, vocab, args.limit)))


if __name__ == '__main__':
    main()
