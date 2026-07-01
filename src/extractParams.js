import { client, hasApiKey } from './anthropicClient';

// Structured-outputs schema: guaranteed-valid JSON for the baseline parameters.
const SCHEMA = {
  type: 'object',
  properties: {
    disease_name: { type: 'string', description: 'A concise name for the described pathogen.' },
    r0: { type: 'number', description: 'Basic reproduction number R0 (expected secondary infections per case).' },
    incubation_period_days: { type: 'number', description: 'Mean incubation/latent period in days.' },
    infectious_period_days: { type: 'number', description: 'Mean infectious period in days.' },
    mortality_rate: { type: 'number', description: 'Case fatality rate as a fraction between 0 and 1.' },
  },
  required: ['disease_name', 'r0', 'incubation_period_days', 'infectious_period_days', 'mortality_rate'],
  additionalProperties: false,
};

const SYSTEM_PROMPT = `You are an epidemiological parameter estimator for a science-fair disease simulator. Given a plain-English description of a hypothetical disease scenario, infer the most scientifically plausible baseline values for: R0, incubation period (days), infectious period (days), case fatality rate (0–1 fraction), and a concise disease name. If the description names a real disease, use accepted literature values. If it states explicit numbers, honor them. Otherwise estimate from the described characteristics. Keep values in sensible ranges (R0 0.5–20; periods 0.5–60 days; mortality 0–1).`;

const DEFAULT = {
  diseaseName: 'Unknown Pathogen',
  r0: 2.5,
  incubationPeriodDays: 5,
  infectiousPeriodDays: 9,
  mortalityRate: 0.02,
};

const clamp = (v, lo, hi, fallback) =>
  typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

// Returns a baseline parameter set. Always resolves — falls back to sensible
// defaults if there's no API key, the request fails, or the model declines.
export async function extractDiseaseParams(description) {
  const desc = (description || '').trim();
  if (!hasApiKey || !desc) {
    return { ...DEFAULT, diseaseName: desc ? 'Custom Pathogen' : DEFAULT.diseaseName };
  }
  try {
    const resp = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 512,
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: desc }],
    });
    if (resp.stop_reason === 'refusal') return { ...DEFAULT, diseaseName: 'Custom Pathogen' };
    const block = resp.content.find((b) => b.type === 'text');
    const data = JSON.parse(block.text);
    return {
      diseaseName: (data.disease_name || 'Custom Pathogen').slice(0, 60),
      r0: clamp(data.r0, 0.5, 20, DEFAULT.r0),
      incubationPeriodDays: clamp(data.incubation_period_days, 0.5, 60, DEFAULT.incubationPeriodDays),
      infectiousPeriodDays: clamp(data.infectious_period_days, 0.5, 60, DEFAULT.infectiousPeriodDays),
      mortalityRate: clamp(data.mortality_rate, 0, 1, DEFAULT.mortalityRate),
    };
  } catch {
    return { ...DEFAULT, diseaseName: 'Custom Pathogen' };
  }
}
