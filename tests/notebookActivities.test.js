import test from 'node:test';
import assert from 'node:assert/strict';
import { favoriteKey, notebookActivities } from '../src/services/notebookActivities.js';

test('keeps all generated activities and identifies them within a book', () => {
  const data = { quiz: [{ question: 'Which?' }], timeline: [{ type: 'timeline', events: ['one', 'two'] }],
    concept_map: { type: 'concept_map', title: 'Topic' }, short_summary: 'Summary' };
  const items = notebookActivities(data, 123);
  assert.equal(items.length, 4);
  assert.ok(items.every(item => item.bookId === '123'));
  assert.equal(new Set(items.map(item => favoriteKey(item))).size, 4);
  assert.notEqual(favoriteKey(items[0]), favoriteKey({ ...items[0], bookId: '124' }));
  assert.equal(favoriteKey(items[0]), favoriteKey({ ...items[0], bookId: 123 }));
});
