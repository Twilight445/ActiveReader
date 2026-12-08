import useSettingsStore from '../store/useSettingsStore';
import { configuredKey } from './providerPlan';

/**
 * Pawan.krd API Service
 * Supports CosmosRP-2.5, CosmosRP-2.1 (both with vision), and GPT-OSS-20B
 */

// Model configurations
const MODELS = {
    COSMOSRP_2_5: {
        name: 'cosmosrp-2.5',
        baseUrl: 'https://api.pawan.krd/cosmosrp-2.5/v1',
        instructedUrl: 'https://api.pawan.krd/cosmosrp-2.5-it/v1',
        vision: true,
        temperature: { min: 0.6, max: 1.0, recommended: 0.7 },
        contextSize: 16384,
        quality: 'Excellent, optimized for roleplay'
    },
    COSMOSRP_2_1: {
        name: 'cosmosrp-2.1',
        baseUrl: 'https://api.pawan.krd/cosmosrp-2.1/v1',
        instructedUrl: 'https://api.pawan.krd/cosmosrp-2.1-it/v1',
        vision: true,
        temperature: { min: 0.6, max: 1.5, recommended: 1.2 },
        contextSize: 16384,
        quality: 'Excellent, optimized for roleplay'
    },
    GPT_OSS: {
        name: 'gpt-oss-20b',
        baseUrl: 'https://api.pawan.krd/gpt-oss-20b/v1',
        vision: false,
        temperature: { min: 0.3, max: 1.0, recommended: 0.8 },
        contextSize: 32768,
        quality: 'Excellent for general tasks',
        thinking: true,
        toolCalling: true
    }
};

/**
 * Generate content using Pawan API (OpenAI-compatible endpoint)
 * @param {string} modelKey - COSMOSRP_2_5, COSMOSRP_2_1, or GPT_OSS
 * @param {string} textPrompt - The text prompt
 * @param {Array<string>} images - Optional array of base64 images for vision models
 * @param {boolean} useInstructed - Use instructed version (more natural responses)
 * @returns {Promise<string>} - The generated response
 */
export const generateWithPawan = async (
    modelKey,
    textPrompt,
    images = null,
    useInstructed = false
) => {
    const { pawanApiKey } = useSettingsStore.getState();
    const apiKey = configuredKey(pawanApiKey, import.meta.env.VITE_PAWAN_API_KEY);

    const model = MODELS[modelKey];
    if (!model) {
        throw new Error(`Unknown model: ${modelKey}`);
    }

    // Check if vision is requested but not supported
    if (images && !model.vision) {
        throw new Error(`Model ${model.name} does not support vision`);
    }

    // Build base URL
    const baseUrl = useInstructed && model.instructedUrl
        ? model.instructedUrl
        : model.baseUrl;

    const endpoint = `${baseUrl}/chat/completions`;

    // Cosmos vision endpoints accept at most two images.
    const selected = images?.slice(-2) || [];
    const content = selected.length ? [
        { type: 'text', text: textPrompt },
        ...selected.map(image => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + image } }))
    ] : textPrompt;

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model: model.name,
                messages: [{ role: 'user', content }],
                temperature: model.temperature.recommended,
                max_tokens: 4000
            }),
            signal: controller.signal
        });
        if (!response.ok) throw Object.assign(new Error('Provider request failed'), { status: response.status });
        const data = await response.json();
        const text = data.choices?.[0]?.message?.content;
        if (typeof text !== 'string' || !text.trim()) {
            throw new Error('The provider returned an empty response. Try a shorter passage.');
        }
        if (text.includes('Discord Keys Discontinued')) {
            throw Object.assign(new Error('Provider key rejected'), { status: 401 });
        }
        return text;
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Get model configuration
 * @param {string} modelKey - Model key
 * @returns {object} - Model configuration
 */
export const getModelConfig = (modelKey) => {
    return MODELS[modelKey] || null;
};

/**
 * Get all available models
 * @returns {object} - All model configurations
 */
export const getAllModels = () => {
    return MODELS;
};

/**
 * Check if Pawan API is available (has API key or can use free tier)
 * @returns {boolean}
 */
export const isPawanAvailable = () => {
    // Pawan API can work without a key (limited to 8k context)
    return true;
};
