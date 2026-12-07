import test from 'node:test';
import assert from 'node:assert/strict';
import { parseActivities } from '../src/services/activityResponse.js';

test('normalizes a letter answer from fenced JSON and ignores malformed optional tasks', () => {
  const response = { quiz: [{ question: 'Which?', options: ['One', 'Two'], answer: 'B' }], timeline: [null], concept_map: {} };
  const output = parseActivities('```json\n' + JSON.stringify(response) + '\n```');
  assert.equal(output.quiz[0].answer, 'Two');
  assert.deepEqual(output.timeline, []);
  assert.equal(output.concept_map, null);
});

test('rejects truncated, empty and unusable responses', () => {
  for (const raw of ['', '{', '{}', '{"quiz":[{"options":{}}]}']) assert.throws(() => parseActivities(raw));
});

test('keeps quiz text renderable when a provider supplies invalid optional fields', () => {
  const data = parseActivities(JSON.stringify({
    quiz: [null, { question: 'Question', options: ['one', 'two'], answer: 'Two', explanation: {} }],
    timeline: [{ events: [{ label: {}, order: 1 }, { label: 'Two', order: 2 }] }],
    short_summary: {},
    visual_concept: 'Imagine a tree.',
    summary_bullet_points: ['Roots absorb water.', {}]
  }));
  assert.equal(data.quiz.length, 2);
  assert.equal(data.quiz[0].answer, 'two');
  assert.equal(data.quiz[0].explanation, '');
  assert.equal(data.quiz[1].answer, 'Roots absorb water.');
  assert.deepEqual(data.timeline, []);
  assert.equal(data.short_summary, 'Roots absorb water.');
});

test('accepts a usable recap even when a provider omits the quiz', () => {
  const result = parseActivities('{"short_summary":"The river floods each spring."}');
  assert.equal(result.quiz.length, 0);
  assert.equal(result.short_summary, 'The river floods each spring.');
});
