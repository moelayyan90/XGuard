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
  const missing = cfg.blockers.find(code => code !== 'merchant_activation_pending');
  if (cfg.sandbox || missing) return { ready: false, authenticated: false, reason: cfg.sandbox ? 'sandbox' : missing };
  const previous = probes.get(env);
  if (previous && previous.until > Date.now()) return previous.result;
  const result = paypalCredentialCheck(env, { verifyPrepaidWebhook: true }).then(
    ({ credentials_valid, checkout_enabled, webhook_verified }) => {
      const reason = !webhook_verified ? 'paypal_webhook_unverified' : !checkout_enabled ? 'merchant_activation_pending' : null;
      return { ready: !reason && credentials_valid, authenticated: credentials_valid, webhook_verified, reason };
    },
    error => ({ ready: false, authenticated: false, reason: error.code || 'provider_unavailable' }),
  );
  probes.set(env, { until: Date.now() + 60000, result });
  return result;
}
