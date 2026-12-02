import json

from .corpus_ingest import tokens
from .db import query


def phrase(value):
    return ' '.join(tokens(value))


def lesson_reply(lesson, message, context_card_id):
    cards = {card['id']: card for card in lesson['cards']}
    tutor = lesson['tutor']
    text = phrase(message)
    if text in {phrase(request) for request in tutor['exampleRequests']}:
        if context_card_id in cards:
            return {'kind': 'guided_example', 'cardId': context_card_id}
        return {'kind': 'guided_context_needed'}

    subject = text
    for prefix in sorted(tutor['lookupPrefixes'], key=len, reverse=True):
        if subject.startswith(prefix + ' '):
            subject = subject[len(prefix) + 1:]
            break
    for suffix in sorted(tutor['lookupSuffixes'], key=len, reverse=True):
        if subject.endswith(' ' + suffix):
            subject = subject[:-len(suffix) - 1]
            break

    matches = []
    for card_id, card in cards.items():
        expression = phrase(card['expression'])
        aliases = {phrase(alias) for alias in tutor['aliases'][card_id]}
        rank = next((rank for rank, matched in enumerate((
            text == expression, text in aliases, subject == expression, subject in aliases,
        )) if matched), None)
        if rank is not None:
            matches.append((rank, card_id))
    if matches:
        best = min(rank for rank, _ in matches)
        choices = [card_id for rank, card_id in matches if rank == best]
        return {'kind': 'guided_answer', 'cardId': choices[0]} if len(choices) == 1 else {'kind': 'guided_clarify', 'cardIds': choices}
    return None


def retrieve_lesson_reply(db, mark, track, message, context_card_id):
    row = query(db, mark, 'SELECT payload FROM guided_lessons WHERE id = ?', ('naga-meeting-someone',)).fetchone()
    if row:
        lesson = json.loads(row[0])
        if track == lesson['trackId'] and 'tutor' in lesson:
            return lesson_reply(lesson, message, context_card_id)
    return None
