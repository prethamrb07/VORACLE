import Anthropic from '@anthropic-ai/sdk';

// SECURITY: calling the Anthropic API directly from the browser exposes the API
// key to anyone who opens the page. `dangerouslyAllowBrowser` opts into that and
// makes the SDK send the `anthropic-dangerous-direct-browser-access` header that
// the API requires for direct browser (CORS) calls. Fine for a local science-
// fair demo; put this behind a backend proxy before any public deployment.
export const hasApiKey = !!import.meta.env.VITE_ANTHROPIC_API_KEY;

export const client = new Anthropic({
  apiKey: import.meta.env.VITE_ANTHROPIC_API_KEY,
  dangerouslyAllowBrowser: true,
  maxRetries: 1, // don't sit through long backoff chains on failure — fall back fast
  defaultHeaders: {
    'anthropic-dangerous-direct-browser-access': 'true',
  },
});
