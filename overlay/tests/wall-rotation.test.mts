// Lagezentrum fork: which page of a deck comes next.
// Run: node --import tsx --test tests/wall-rotation.test.mts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RECENT_MS, URGENT_EVERY_MS, following, type Candidate } from '../src/wall/rotation.ts';

const now = Date.UTC(2026, 11, 8, 8, 0, 0);
const long = now - 20 * 60_000;

function page(overrides: Partial<Candidate> = {}): Candidate {
  return { empty: false, urgent: false, shownAt: long, ...overrides };
}

test('pages take turns in order, and one without content is passed over', () => {
  const pages = [page({ shownAt: now }), page({ empty: true }), page(), page()];
  assert.deepEqual(following(pages, 0, 0, now), { index: 2, cursor: 2 });
  assert.deepEqual(following(pages, 2, 2, now), { index: 3, cursor: 3 });
});

test('a pressing page that has been away too long comes next, and the order carries on where it stood', () => {
  const warning = page({ urgent: true, shownAt: now - URGENT_EVERY_MS - 1000 });
  const pages = [page(), page({ shownAt: now }), page(), warning, page()];
  // Page 1 is up; by order page 2 would follow.
  const first = following(pages, 1, 1, now);
  assert.deepEqual(first, { index: 3, cursor: 1 });
  // The warning has been shown; now the order resumes with page 2.
  pages[3] = { ...warning, shownAt: now };
  assert.deepEqual(following(pages, 3, first.cursor, now), { index: 2, cursor: 2 });
});

test('a pressing page that was up within the last minutes waits for its turn', () => {
  const pages = [page({ shownAt: now }), page(), page({ urgent: true, shownAt: now - URGENT_EVERY_MS + 5000 })];
  assert.deepEqual(following(pages, 0, 0, now), { index: 1, cursor: 1 });
});

test('the order passes over a page that was up a moment ago, so it is not shown twice in a row', () => {
  // The warning (page 2) was shown out of turn a minute ago; the order stands at page 1.
  const pages = [page(), page({ shownAt: now }), page({ urgent: true, shownAt: now - 60_000 }), page()];
  assert.deepEqual(following(pages, 1, 1, now), { index: 3, cursor: 3 });
});

test('with two pages that have content they simply alternate', () => {
  const pages = [page({ shownAt: now - RECENT_MS / 2 }), page({ shownAt: now }), page({ empty: true })];
  assert.deepEqual(following(pages, 1, 1, now), { index: 0, cursor: 0 });
});

test('the only page with content stays up', () => {
  const pages = [page({ empty: true }), page({ shownAt: now }), page({ empty: true })];
  assert.deepEqual(following(pages, 1, 1, now), { index: 1, cursor: 1 });
});
