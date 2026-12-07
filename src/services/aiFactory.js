import { GoogleGenerativeAI } from "@google/generative-ai";
import { parseActivities } from './activityResponse';
import useSettingsStore from '../store/useSettingsStore';
import { generateWithPawan } from './pawanService';

// --- CONFIGURATION ---
const getGenAI = () => {
  const { geminiApiKey } = useSettingsStore.getState();
  const key = geminiApiKey || import.meta.env.VITE_GEMINI_API_KEY;
  if (!key) {
    throw new Error('Gemini API key is not configured. Please add it in Settings.');
  }
  return new GoogleGenerativeAI(key);
}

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
const tryProvider = async (provider, mode, data, promptPrefix) => {
  const textPrompt = `${promptPrefix} ${JSON_INSTRUCTION}`;

  if (provider === 'GEMINI') {
    const genAI = getGenAI();
    const model = genAI.getGenerativeModel({ model: import.meta.env.VITE_GEMINI_MODEL || "gemini-2.5-flash", generationConfig: { responseMimeType: "application/json" } }, { timeout: 45000 });

    let result;
    if (mode === 'VISION') {
      const images = Array.isArray(data) ? data : [data];
      const imageParts = images.map(img => ({
        inlineData: { data: img, mimeType: "image/jpeg" }
      }));
      result = await model.generateContent([textPrompt, ...imageParts]);
    } else {
      result = await model.generateContent([textPrompt, data]);
    }

    const response = await result.response;
    return response.text();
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

  const { enableAiFeatures, preferredAiProvider, enableAutoFallback, visionProvider } = useSettingsStore.getState();
  if (!enableAiFeatures) {
    throw new Error('Enable AI activities in Settings to generate a quiz.');
  }

  const { mode, data } = parsedInput || {};
  if (!(mode === 'TEXT' && typeof data === 'string' && data.trim()) &&
      !(mode === 'VISION' && Array.isArray(data) && data.length && data.every(image => typeof image === 'string' && image.trim()))) {
    throw new Error('This section contains no readable text or page images.');
  }

  // Determine provider order based on settings
  let providerChain = [];

  if (mode === 'VISION') {
    // Vision mode - use vision-capable models
    if (visionProvider === 'GEMINI') {
      providerChain = ['GEMINI'];
    } else if (visionProvider === 'COSMOSRP') {
      providerChain = ['COSMOSRP_2_5', 'COSMOSRP_2_1'];
    } else {
      // AUTO mode
      providerChain = ['GEMINI', 'COSMOSRP_2_5', 'COSMOSRP_2_1'];
    }
  } else {
    // Text mode - respect user preference
    if (preferredAiProvider === 'GEMINI') {
      providerChain = enableAutoFallback
        ? ['GEMINI', 'COSMOSRP_2_5', 'COSMOSRP_2_1', 'GPT_OSS']
        : ['GEMINI'];
    } else if (preferredAiProvider === 'COSMOSRP_2_5') {
      providerChain = enableAutoFallback
        ? ['COSMOSRP_2_5', 'COSMOSRP_2_1', 'GEMINI']
        : ['COSMOSRP_2_5'];
    } else if (preferredAiProvider === 'COSMOSRP_2_1') {
      providerChain = enableAutoFallback
        ? ['COSMOSRP_2_1', 'COSMOSRP_2_5', 'GEMINI']
        : ['COSMOSRP_2_1'];
    } else if (preferredAiProvider === 'GPT_OSS') {
      providerChain = enableAutoFallback
        ? ['GPT_OSS', 'GEMINI', 'COSMOSRP_2_5']
        : ['GPT_OSS'];
    }
  }

  const settings = useSettingsStore.getState();
  const configured = providerChain.filter(provider => provider !== 'GEMINI' || settings.geminiApiKey || import.meta.env.VITE_GEMINI_API_KEY);
  if (!configured.length) throw new Error('Add a Gemini API key or select an available provider in Settings.');
  const prompt = type === 'CHAPTER_END' ? 'Create a chapter review.' : 'Create study activities for this passage.';
  const failures = providerChain.includes('GEMINI') && !configured.includes('GEMINI')
    ? ['Gemini requires an API key in Settings'] : [];
  for (const provider of configured) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return parseActivities(await tryProvider(provider, mode, data, prompt));
      } catch (error) {
        const status = Number(error.status) || 0;
        const temporary = [408, 500, 502, 503, 504].includes(status);
        console.warn('Activity request failed', { provider, status, attempt: attempt + 1 });
        if (temporary && attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, 750));
          continue;
        }
        const reason = status === 429 ? 'quota or rate limit reached' :
          [400, 401, 403].includes(status) ? 'check the provider key and access in Settings' :
          status === 404 ? 'configured model unavailable' :
          error.name === 'AbortError' ? 'request timed out, try a shorter passage' :
          String(error?.message).startsWith('The provider returned') ? error.message : 'request failed, check connectivity and provider availability';
        failures.push(provider + ' — ' + reason);
        break;
      }
    }
  }
  throw new Error(failures.join(' • '));
};
