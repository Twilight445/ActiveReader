export function configuredKey(value, fallback = '') {
  const key = [value, fallback].find(item => typeof item === 'string' && item.trim() && !/^your[_-].*key/i.test(item.trim()));
  return key?.trim() || '';
}

/** Automatically send book data only to providers the user has configured.
 * A deliberately selected Pawan provider can still use its keyless option.
 */
export function buildProviderPlan(settings, mode, keys) {
  const { enableAutoFallback, preferredAiProvider, visionProvider } = settings;
  const { geminiKey, pawanKey } = keys;
  let chain;
  let explicitPawan = false;
  if (mode === 'VISION') {
    if (visionProvider === 'GEMINI') chain = ['GEMINI'];
    else if (visionProvider === 'COSMOSRP') {
      explicitPawan = true;
      chain = ['COSMOSRP_2_5', 'COSMOSRP_2_1'];
    } else {
      chain = !enableAutoFallback ? [geminiKey || !pawanKey ? 'GEMINI' : 'COSMOSRP_2_5'] : ['GEMINI', 'COSMOSRP_2_5', 'COSMOSRP_2_1'];
    }
  } else {
    switch (preferredAiProvider) {
      case 'COSMOSRP_2_5': chain = ['COSMOSRP_2_5', 'COSMOSRP_2_1', 'GEMINI']; break;
      case 'COSMOSRP_2_1': chain = ['COSMOSRP_2_1', 'COSMOSRP_2_5', 'GEMINI']; break;
      case 'GPT_OSS': chain = ['GPT_OSS', 'GEMINI', 'COSMOSRP_2_5']; break;
      default: chain = ['GEMINI', 'COSMOSRP_2_5', 'COSMOSRP_2_1', 'GPT_OSS'];
    }
    explicitPawan = chain[0] !== 'GEMINI';
    if (!enableAutoFallback) chain = chain.slice(0, 1);
  }
  return chain.filter(provider => provider === 'GEMINI' ? !!geminiKey : !!pawanKey || explicitPawan);
}
