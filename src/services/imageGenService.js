import useSettingsStore from '../store/useSettingsStore';

// Helper: Generates a nice colored placeholder with text
const getFallbackUrl = (text) => {
  const shortText = encodeURIComponent(text.substring(0, 20) + "...");
  return `https://placehold.co/800x600/indigo/white?text=${shortText}`;
};

// --- FREEPIK IMPLEMENTATION ---
const generateFreepikImage = async (prompt) => {
  const { freepikApiKey } = useSettingsStore.getState();
  // Prefer store key, fall back to Env
  const apiKey = freepikApiKey || import.meta.env.VITE_FREEPIK_API_KEY;

  if (!apiKey) {
    console.warn('Freepik API Key missing.');
    return null;
  }

  // Use local proxy defined in vite.config.js to bypass CORS
  // Target: https://api.freepik.com/v1/ai/text-to-image

  try {
    const response = await fetch("/freepik-api/ai/text-to-image", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "x-freepik-api-key": apiKey
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        prompt: prompt,
        // The "Classic Fast" endpoint does NOT accept a 'model' parameter.
        // It uses the endpoint to determine the engine.
        image: { size: "square_1_1" }
      })
    });

    if (!response.ok) {
      console.warn('Freepik request failed', { status: response.status });
      return null;
    }

    const data = await response.json();
    const imageBase64 = data.data?.[0]?.base64;

    if (imageBase64) {
      return `data:image/png;base64,${imageBase64}`;
    }

    throw new Error("No image data returned from Freepik");

  } catch (error) {
    console.warn('Freepik image unavailable', { reason: error instanceof Error ? error.name : 'unknown' });
    return null;
  }
};

// --- MAIN EXPORT ---
const generateImage = async (prompt) => {
  const { imageGenProvider } = useSettingsStore.getState();


  if (imageGenProvider === 'NONE') return getFallbackUrl(prompt);

  // Default / Priority: FREEPIK
  if (imageGenProvider === 'FREEPIK' || !imageGenProvider || imageGenProvider === 'SUBNP') {
    const result = await generateFreepikImage(prompt);
    if (result) return result;
    console.warn('Freepik failed, returning fallback.');
    return getFallbackUrl(prompt);
  }

  return getFallbackUrl(prompt);
};
let lastImage;
export function generateImageBackground(prompt) {
  const { imageGenProvider, freepikApiKey } = useSettingsStore.getState();
  if (lastImage?.prompt === prompt && lastImage.provider === imageGenProvider && lastImage.key === freepikApiKey) return lastImage.result;
  const result = generateImage(prompt);
  lastImage = { prompt, provider: imageGenProvider, key: freepikApiKey, result };
  return result;
}
