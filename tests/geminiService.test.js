import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GEMINI_MODEL, generateGemini, listGeminiModels, normalizeGeminiModel } from '../src/services/geminiService.js';
import { buildProviderPlan, configuredKey } from '../src/services/providerPlan.js';

const alternative = 'gemini-3.1-flash-lite';
const ok = text => ({ candidates: [{ content: { parts: [{ thought: true, text: 'internal reasoning' }, { text }] }, finishReason: 'STOP' }] });
const model = name => ({ name: `models/${name}`, supportedGenerationMethods: ['generateContent'] });
const json = (status, payload, headers = {}) => new Response(JSON.stringify(payload), { status, headers });
const request = (key, fetchImpl, options = {}) => generateGemini({ key, fetchImpl, sleep: async () => {}, parts: [{ text: 'Create a quiz' }], ...options });

test('legacy Gemini default migrates to the current Auto selection', () => {
  assert.equal(normalizeGeminiModel('gemini-2.5-flash'), 'auto');
  assert.equal(normalizeGeminiModel('models/gemini-3.8-flash'), 'gemini-3.8-flash');
  assert.equal(normalizeGeminiModel('https://untrusted.example'), 'auto');
});

test('503 retries once, discovers alternatives, switches Gemini models and remembers the working model', async () => {
  const paths = [];
  let primaryAttempts = 0;
  const fetchImpl = async (url, init) => {
    assert.equal(init.headers['x-goog-api-key'], 'test-overload');
    assert.ok(!url.includes('test-overload'));
    paths.push(new URL(url).pathname);
    if (init.method === 'GET') return json(200, { models: [model(DEFAULT_GEMINI_MODEL), model(alternative), model('gemini-3.8-flash-tts')] });
    assert.equal(JSON.parse(init.body).generationConfig.responseMimeType, 'application/json');
    if (url.includes(DEFAULT_GEMINI_MODEL)) { primaryAttempts++; return json(503, { error: { message: 'Overloaded' } }); }
    assert.ok(url.includes(alternative));
    return json(200, ok('{"quiz":[]}'));
  };
  const result = await request('test-overload', fetchImpl);
  assert.equal(result.model, alternative);
  assert.equal(result.text, '{"quiz":[]}');
  assert.equal(primaryAttempts, 2);
  assert.equal(paths.length, 4);
  paths.length = 0;
  assert.equal((await request('test-overload', fetchImpl)).model, alternative);
  assert.equal(paths.length, 1);
  assert.ok(paths[0].includes(alternative));
});

test('invalid key returns an actionable error and never tries another model or leaks the key', async () => {
  let calls = 0;
  await assert.rejects(request('test-invalid-key', async () => {
    calls++;
    return json(400, { error: { message: 'API key not valid: test-invalid-key', details: [{ reason: 'API_KEY_INVALID' }] } });
  }), error => error instanceof Error && 'status' in error && error.status === 400 && 'kind' in error && error.kind === 'auth' && !error.message.includes('test-invalid-key') && error.message.includes('rejected the API key'));
  assert.equal(calls, 1);
});

test('ordinary 400 responses identify request failure instead of blaming the key', async () => {
  let calls = 0;
  await assert.rejects(request('test-bad-request', async () => { calls++; return json(400, { error: { message: 'Invalid request payload' } }); }), /rejected the request \(HTTP 400\)/);
  assert.equal(calls, 1);
});

test('explicit model stays pinned, and a long retry hint is not ignored', async () => {
  let calls = 0;
  await assert.rejects(request('test-pinned', async (url) => {
    calls++;
    assert.ok(url.includes(alternative));
    return json(503, { error: { message: 'Overloaded' } }, { 'Retry-After': '60' });
  }, { model: alternative }), /temporarily overloaded \(HTTP 503\).*Select Auto/);
  assert.equal(calls, 1);
});

test('unavailable model switches without retrying the rejected name; exhausted capacity is bounded', async () => {
  const calls = [];
  await assert.rejects(request('test-unavailable', async (url, init) => {
    if (init.method === 'GET') return json(200, { models: [model(DEFAULT_GEMINI_MODEL), model(alternative), model('gemini-3.8-flash')] });
    calls.push(url);
    return url.includes(DEFAULT_GEMINI_MODEL) ? json(404, { error: { message: 'Model not found' } }) : json(503, { error: { message: 'Overloaded' } });
  }), /HTTP 503.*Tried:/);
  assert.equal(calls.filter(url => url.includes(DEFAULT_GEMINI_MODEL)).length, 1);
  assert.equal(calls.length, 5);
});

test('model catalog filters out incompatible generation endpoints and old default', async () => {
  const list = await listGeminiModels('test-list', { fetchImpl: async () => json(200, { models: [model('gemini-2.5-flash'), model('gemini-3.8-flash-tts'), model('gemini-3.1-flash-image'), model(alternative), { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['countTokens'] }] }) });
  assert.deepEqual(list, [alternative]);
});

test('vision request is structured, and network failures are not silently retried', async () => {
  const parts = [{ text: 'Read this scan' }, { inlineData: { mimeType: 'image/jpeg', data: 'base64image' } }];
  const result = await request('test-vision', async (_, init) => {
    assert.deepEqual(JSON.parse(init.body).contents[0].parts, parts);
    return json(200, ok('{"short_summary":"A page"}'));
  }, { parts });
  assert.equal(result.text, '{"short_summary":"A page"}');
  let calls = 0;
  await assert.rejects(request('test-network', async () => { calls++; throw new Error('network failed'); }), /Could not reach Gemini/);
  assert.equal(calls, 1);
});

test('auto fallback does not send book content to unconfigured Pawan endpoints', () => {
  const settings = { preferredAiProvider: 'GEMINI', visionProvider: 'AUTO', enableAutoFallback: true };
  for (const mode of ['TEXT', 'VISION']) assert.deepEqual(buildProviderPlan(settings, mode, { geminiKey: 'key', pawanKey: '' }), ['GEMINI']);
  assert.deepEqual(buildProviderPlan(settings, 'TEXT', { geminiKey: 'key', pawanKey: 'pawan' }), ['GEMINI', 'COSMOSRP_2_5', 'COSMOSRP_2_1', 'GPT_OSS']);
  assert.deepEqual(buildProviderPlan({ ...settings, visionProvider: 'COSMOSRP' }, 'VISION', { geminiKey: '', pawanKey: '' }), ['COSMOSRP_2_5', 'COSMOSRP_2_1']);
  assert.equal(configuredKey('  ', 'your_gemini_api_key_here'), '');
  assert.equal(configuredKey(' my-key '), 'my-key');
});
