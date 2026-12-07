import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useSmartTrigger } from '../src/hooks/useSmartTrigger.js';

test('checkpoints do not interrupt the penultimate page; end of chapter takes precedence', () => {
  assert.deepEqual(useSmartTrigger(1, null), { show: false, type: null });
  assert.deepEqual(useSmartTrigger(9, 10), { show: false, type: null });
  assert.deepEqual(useSmartTrigger(5, 12), { show: true, type: 'MICRO' });
  assert.deepEqual(useSmartTrigger(5, 12, [{ page: 1 }, { page: 6 }]), { show: true, type: 'CHAPTER_END' });
  assert.deepEqual(useSmartTrigger(10, 10), { show: true, type: 'CHAPTER_END' });
});
