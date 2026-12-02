import deployment from '../../deployment-state.json' with { type: 'json' };
import { paypalConfig, paypalCredentialCheck } from '../action/paypal.js';

export const prepaidPack = Object.freeze({
  id: 'intelligence-credits-1000', name: 'XGuard intelligence credit pack',
  card_amount_cents: 100, units: 1000, currency: 'USD',
});

export const prepaidWriter = deployment.payment_state_write_version >= 8;

const probes = new WeakMap();
export async function prepaidMerchant(env) {
  const cfg = paypalConfig(env);
  if (cfg.sandbox || !cfg.ready) return { ready: false, reason: cfg.sandbox ? 'sandbox' : cfg.blockers[0] };
  const previous = probes.get(env);
  if (previous && previous.until > Date.now()) return previous.result;
  const result = paypalCredentialCheck(env).then(
    ({ credentials_valid, checkout_enabled }) => ({ ready: credentials_valid && checkout_enabled }),
    error => ({ ready: false, reason: error.code || 'provider_unavailable' }),
  );
  probes.set(env, { until: Date.now() + 60000, result });
  return result;
}
