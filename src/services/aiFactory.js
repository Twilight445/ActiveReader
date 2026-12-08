import { parseActivities } from './activityResponse';
import useSettingsStore from '../store/useSettingsStore';
import { generateWithPawan } from './pawanService';
import { generateGemini } from './geminiService';
import { buildProviderPlan, configuredKey } from './providerPlan';

// --- PROMPTS ---
const JSON_INSTRUCTION = String.raw`
Return ONLY valid JSON. No markdown.
Structure:
{
  "quiz": [
    {
      "type": "mcq",
      "question": "Question text",
      "options": ["A", "B", "C", "D"],
      "answer": "A"
    }
  ],
  "timeline": [
    {
      "type": "timeline",
      "events": [
        {"id": "e1", "label": "Event A", "order": 1},
        {"id": "e2", "label": "Event B", "order": 2}
      ],
      "question": "Arrange correctly"
    }
  ],
  "concept_map": {
    "type": "concept_map",
    "title": "Main Topic",
    "mermaid_code": "graph TD; A[\"Node A\"] -->|Label| B(\"Node B\"); style A fill:#f9f,stroke:#333,stroke-width:2px; style B fill:#bbf,stroke:#333,stroke-width:2px; classDef default fill:#fff,stroke:#333,stroke-width:1px;"
  },
  "mermaid_tips": "CRITICAL: 1. Use 'graph TD'. 2. ALL node texts MUST be in double quotes (e.g. A[\"Text\"]). 3. NO special chars like () [] {} inside the quotes. 4. Keep it simple.",
  "summary_bullet_points": ["Point 1", "Point 2"],
  "short_summary": "A list of bullet-pointed key facts and important details from this text, designed for exam review. Use symbols like • for bullets.",
  "visual_concept": "Description of a visual scene representing the key concept."
}
`;

// --- HELPER: Try a single provider ---
const tryProvider = async (provider, mode, data, textPrompt, settings, geminiKey) => {

  if (provider === 'GEMINI') {
    const parts = [{ text: textPrompt }];
    if (mode === 'VISION') {
      parts.push(...data.map(img => ({
        inlineData: { data: img, mimeType: "image/jpeg" }
      })));
    } else {
      parts.push({ text: data });
    }
    const result = await generateGemini({ key: geminiKey, model: settings.geminiModel, parts });
    return result.text;
  }
  else if (provider === 'COSMOSRP_2_5' || provider === 'COSMOSRP_2_1') {
    // Pawan CosmosRP models
    const images = (mode === 'VISION') ? (Array.isArray(data) ? data : [data]) : null;
    const textData = (mode === 'TEXT') ? data : "";
    return await generateWithPawan(
      provider,
      mode === 'TEXT' ? `${textPrompt}\n\n${textData}` : textPrompt,
      images,
      true // Use instructed version for more natural responses
    );
  }
  else if (provider === 'GPT_OSS') {
    // GPT-OSS doesn't support vision
    if (mode === 'VISION') {
      throw new Error('GPT-OSS does not support vision mode');
    }
    return await generateWithPawan(provider, `${textPrompt}\n\n${data}`, null, false);
  }

  throw new Error(`Unknown provider: ${provider}`);
};

// --- MAIN FUNCTION ---
/**
 * Generates activities from PDF content with automatic provider fallback.
 * @param {object} parsedInput - { mode: 'TEXT'|'VISION', data: string|string[] }
 * @param {string} type - 'MICRO' or 'CHAPTER_END'.
 */
export const generateActivities = async (parsedInput, type = 'MICRO') => {
  const { enableAiFeatures } = useSettingsStore.getState();
  if (!enableAiFeatures) {
    throw new Error('Enable AI activities in Settings to generate a quiz.');
  }

  const { mode, data } = parsedInput || {};
  if (!(mode === 'TEXT' && typeof data === 'string' && data.trim()) &&
      !(mode === 'VISION' && Array.isArray(data) && data.length && data.every(image => typeof image === 'string' && image.trim()))) {
    throw new Error('This section contains no readable text or page images.');
  }

  const prompt = type === 'CHAPTER_END' ? 'Create a chapter review with up to 12 quiz questions.' : 'Create study activities for this passage with up to 6 quiz questions.';
  return generateStudyResponse(mode, data, `${prompt} ${JSON_INSTRUCTION}`, parseActivities);
};

/** Shared route for activities and optional chapter detection. */
export async function generateStudyResponse(mode, data, prompt, parseResponse) {
  const settings = useSettingsStore.getState();
  const geminiKey = configuredKey(settings.geminiApiKey, import.meta.env.VITE_GEMINI_API_KEY);
  const pawanKey = configuredKey(settings.pawanApiKey, import.meta.env.VITE_PAWAN_API_KEY);
  const configured = buildProviderPlan(settings, mode, { geminiKey, pawanKey });
  if (!configured.length) throw new Error('Add a Gemini API key or select an available provider in Settings.');
  const failures = [];
  for (const provider of configured) {
    // Gemini already retries and switches models within one bounded request.
    for (let attempt = 0; attempt < (provider === 'GEMINI' ? 1 : 2); attempt++) {
      try {
        return parseResponse(await tryProvider(provider, mode, data, prompt, settings, geminiKey));
      } catch (error) {
        const status = Number(error.status) || 0;
        const temporary = [408, 500, 502, 503, 504].includes(status);
        if (provider !== 'GEMINI' && temporary && attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 250));
          continue;
        }
        // The Gemini transport constructs safe, specific messages; never log
        // raw provider responses or keys from any provider.
        const reason = provider === 'GEMINI' && error.kind ? error.message :
          status === 429 ? 'quota or rate limit reached (HTTP 429)' :
          status === 400 ? 'request rejected (HTTP 400); check model and context' :
          [401, 403].includes(status) ? `access denied (HTTP ${status}); check Pawan key and permissions in Settings` :
          status === 404 ? 'configured model unavailable (HTTP 404)' :
          temporary ? `provider temporarily unavailable (HTTP ${status})` :
          error.name === 'AbortError' ? 'request timed out, try a shorter passage' :
          String(error?.message).startsWith('The provider returned') ? error.message : 'request failed, check connectivity and provider availability';
        failures.push(provider === 'GEMINI' ? reason : provider + ' — ' + reason);
        break;
      }
    }
  }
  throw new Error(failures.join(' • '));
}
