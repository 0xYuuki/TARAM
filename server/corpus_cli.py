import argparse
import json
from pathlib import Path

from .corpus_ingest import SOURCES, prepare, prepare_pld_export
from .corpus_store import (TRACKS, get_candidate, import_candidates, initialize_corpus, list_vocabulary, review, review_queue,
                           save_lesson, set_vocabulary_preview, vocabulary_preview_enabled)
from .db import connect


def printable(value):
    print(json.dumps(value, ensure_ascii=False, indent=2))


def arguments():
    parser = argparse.ArgumentParser(description='Prepare, import, and review local TARAM corpus data')
    commands = parser.add_subparsers(dest='command', required=True)
    prep = commands.add_parser('prepare')
    prep.add_argument('source', choices=SOURCES)
    prep.add_argument('inputs', nargs='+', type=Path)
    prep.add_argument('--output', required=True, type=Path)
    prep.add_argument('--revision', help='Actual source snapshot revision when different from the documented revision')
    pld_export = commands.add_parser('prepare-pld-export', help='Prepare a local Naga audio_metadata.csv export and FLAC clips')
    pld_export.add_argument('input', type=Path)
    pld_export.add_argument('--output', required=True, type=Path)
    load = commands.add_parser('import')
    load.add_argument('manifest', type=Path)
    queue = commands.add_parser('queue')
    queue.add_argument('kind', choices=('vocabulary', 'knowledge', 'audio'))
    queue.add_argument('--limit', type=int, choices=range(1, 101), default=10, metavar='1–100')
    queue.add_argument('--after', default='')
    show = commands.add_parser('show')
    show.add_argument('id')
    validate = commands.add_parser('review')
    validate.add_argument('id')
    validate.add_argument('decision', choices=('approved', 'rejected'))
    validate.add_argument('--reviewer', required=True, help='Internal reviewer identifier')
    validate.add_argument('--track', choices=('shared', *TRACKS), default='shared')
    validate.add_argument('--note', default='')
    vocabulary = commands.add_parser('vocabulary')
    vocabulary.add_argument('--track', choices=TRACKS, default='naga')
    vocabulary.add_argument('--query', default='')
    preview = commands.add_parser('vocabulary-preview', help='Control the project-authorized SMOL preview on this database')
    preview.add_argument('action', choices=('enable', 'disable', 'status'))
    lesson = commands.add_parser('lesson')
    lesson.add_argument('id', help='Stable lesson ID starting with corpus-')
    lesson.add_argument('translation_ids', nargs='+')
    lesson.add_argument('--track', choices=('shared', *TRACKS), default='shared')
    lesson.add_argument('--title', required=True)
    lesson.add_argument('--description', required=True)
    return parser


def main():
    parser = arguments()
    args = parser.parse_args()
    try:
        if args.command == 'prepare-pld-export':
            printable(prepare_pld_export(args.input, args.output))
            return
        if args.command == 'prepare':
            paths = []
            for path in args.inputs:
                if args.source == 'pld' and path.is_dir():
                    paths.extend(sorted(path.glob('*.parquet')))
                else:
                    paths.append(path)
            if not paths:
                raise ValueError('No input files found')
            printable(prepare(args.source, paths, args.output, args.revision))
            return
        with connect() as (db, mark):
            initialize_corpus(db, mark)
            result = execute(db, mark, args)
        printable(result)
    except (ValueError, OSError) as error:
        parser.exit(2, f'{error}\n')


def execute(db, mark, args):
    if args.command == 'import':
        with args.manifest.open(encoding='utf-8-sig') as stream:
            return import_candidates(db, mark, stream, args.manifest.parent / 'audio')
    if args.command == 'queue':
        return review_queue(db, mark, args.kind, args.limit, args.after)
    if args.command == 'show':
        result = get_candidate(db, mark, args.id)
        if not result:
            raise ValueError('Candidate not found')
        return result
    if args.command == 'review':
        return review(db, mark, args.id, args.decision, args.reviewer, args.track, args.note)
    if args.command == 'vocabulary':
        return list_vocabulary(db, mark, args.track, args.query)
    if args.command == 'vocabulary-preview':
        if args.action != 'status':
            set_vocabulary_preview(db, mark, args.action == 'enable')
        return {'enabled': vocabulary_preview_enabled(db, mark)}
    save_lesson(db, mark, args.id, args.track, args.title, args.description, args.translation_ids)
    return {'lesson': args.id, 'items': len(args.translation_ids)}


if __name__ == '__main__':
    main()
