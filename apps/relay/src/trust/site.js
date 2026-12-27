import { styles, frontPageAssets } from '../intelligence/front-page.js';
import { site, slugPattern } from './terms.js';
import { escape as e, human } from './brief.js';
import { entry, directory, observed, methodology } from './index.js';
const anchor = (path, label, cls = 'pilllink') =>
  '<a class="' + cls + '" href="' + e(path) + '">' + e(label) + '</a>';
const action = (path, label) => anchor(path, label, 'card-action');
const field = (label, key, type = 'text', value = '') =>
  '<label>' +
  label +
  '<input required maxlength="160" name="' +
  key +
  '" type="' +
  type +
  '" value="' +
  e(value) +
  '"></label>';
const select = (label, key, choices, value) =>
  '<label>' +
  label +
  '<select name="' +
  key +
  '">' +
  choices
    .map(
      ([id, name]) =>
        '<option value="' + id + '"' + (id === value ? ' selected' : '') + '>' + name + '</option>',
    )
    .join('') +
  '</select></label>';
const form = (path, body, cta, challenge) =>
  '<form method="post" data-gate="' +
  path +
  '">' +
  body +
  (challenge ? '<div class="cf-turnstile" data-size="compact" data-appearance="interaction-only" data-sitekey="' + e(challenge) + '"></div>' : '') +
  '<button class="card-action">' +
  cta +
  '</button><output aria-live="polite"></output></form>';
function requestForm(path, url, challenge) {
  const plan = url.searchParams.get('plan'),
    target = url.searchParams.get('target') || '';
  const name = slugPattern.test(target) ? target : '';
  const common = field('Company or team', 'company') + field('Work email', 'email', 'email');
  const note =
    '<label>Notes (optional)<textarea name="notes" maxlength="1000"></textarea></label><input type="hidden" name="website" value="">';
  const extras =
    path === '/claim'
      ? field('Endpoint or target slug', 'target', 'text', name) +
        select(
          'Service',
          'plan',
          [
            ['verified', 'XGuard-Verified'],
            ['team', 'CI/CD Gatekeeper'],
            ['clearance', 'Clearance agreement'],
          ],
          plan,
        ) +
        select(
          'Request',
          'purpose',
          [
            ['claim', 'Claim and verify ownership'],
            ['rescan', 'Request a new scan'],
            ['update', 'Update evidence'],
            ['dispute', 'Dispute this record'],
            ['invoice', 'Request billing or an invoice'],
          ],
          plan ? 'invoice' : 'claim',
        )
      : path === '/audit'
        ? select('Engagement', 'engagement', [
            ['sprint', '48–72h sprint'],
            ['pilot', 'Success-aligned pilot'],
          ])
        : field('Monthly agent actions', 'volume', 'number') +
          field('Compliance needs', 'compliance') +
          field('Timeline', 'timeline');
  return form(
    path === '/enterprise' ? '/v2/enterprise-intake' : '/v2' + path,
    common + extras + note,
    'Submit request',
    challenge,
  );
}
const details =
  'label{display:block;font-weight:700}input,textarea,select,button{font:inherit;color:inherit;max-width:100%}input,textarea,select{display:block;width:100%;border:1px solid #212123;border-radius:1em;padding:.8em;margin:.45em 0 1em;background:white}textarea{min-height:6em}form{max-width:42rem;margin:2em 0}button.card-action{background:#b4f66f;cursor:pointer;border:none;padding:1em 1.5em}output,pre{display:block;white-space:pre-wrap;overflow-wrap:anywhere;margin:1em 0}output a,article a{text-decoration:underline}.services{overflow-wrap:anywhere;padding-bottom:4.6cqw}.catalog-details .pilllink{white-space:normal}h1{font-size:clamp(28px,5cqw,52px);letter-spacing:-.045em;line-height:1.04}article p+p{margin-top:1em}.claim-actions{display:flex;flex-wrap:wrap;gap:.5em}';
function shell(title, description, url, content, challenge, interactive) {
  const page = site + url.pathname;
  const meta = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': url.pathname === '/trust-index' ? 'CollectionPage' : 'WebPage',
    name: title,
    description,
    url: page,
    publisher: { '@type': 'Organization', name: 'XGuard', url: site },
  }).replaceAll('<', '\\u003c');
  const provider = challenge ? ' https://challenges.cloudflare.com' : '';
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      e(title) +
      ' | XGuard</title><meta name="description" content="' +
      e(description) +
      '"><link rel="canonical" href="' +
      e(page) +
      '"><meta property="og:type" content="website"><meta property="og:url" content="' +
      e(page) +
      '"><meta property="og:title" content="' +
      e(title) +
      '"><meta property="og:description" content="' +
      e(description) +
      '"><meta property="og:image" content="' +
      site +
      frontPageAssets.sculpture +
      '"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="' +
      e(title) +
      '"><meta name="twitter:description" content="' +
      e(description) +
      '"><script type="application/ld+json">' +
      meta +
      '</script><style>' +
      styles +
      details +
      '</style>' +
      (interactive ? '<script src="/assets/trust.js" defer></script>' : '') +
      (challenge
        ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>'
        : '') +
      '</head><body><div class="stage"><img class="stage-art" src="' +
      frontPageAssets.backdrop +
      '" alt=""><div class="sheet"><header class="top"><a class="mini-brand" href="/"><span class="mini-badge">X</span> XGuard</a><nav>' +
      [
        ['/#services', 'Services'],
        ['/guides/live-facts-x402', 'Quickstart'],
        ['/#pricing', 'Pricing'],
        ['/trust-index', 'Trust Index'],
        ['/verify', 'Verify'],
        ['/install', 'Connect'],
      ]
        .map((a) => anchor(...a))
        .join('') +
      '</nav></header><main class="services"><h1>' +
      e(title) +
      '</h1><p>' +
      e(description) +
      '</p>' +
      content +
      '</main><footer class="foot">XGuard <nav>' +
      anchor('/clearance', 'Clearance') +
      anchor('/audit', 'Audit') +
      anchor('/claim', 'Claim') +
      anchor('/enterprise', 'Enterprise') +
      '</nav></footer></div></div></body></html>',
    {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy':
          "default-src 'none'; style-src 'sha256-kUvhEUc5RFtWyZuC9sthzDsfGQFTRxYCeWkXRyK5vlA='; script-src 'self'" +
          provider +
          "; img-src 'self'; connect-src 'self'" +
          provider +
          "; frame-src 'self'" +
          provider +
          "; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}
export const pages = ['/trust-index', '/clearance', '/claim', '/enterprise', '/audit', '/verify'];
const owner = (s) =>
  '<div class="claim-actions">' +
  anchor(s.claim, 'Claim, Update, or Dispute') +
  anchor(s.claim, 'Claim, Verify & Update') +
  '</div>';
export async function page(url, env) {
  const path = url.pathname;
  if (path === '/trust-index') {
    const rows = await directory(env);
    return shell(
      'Trust Index',
      methodology,
      url,
      anchor('/trust-index.json', 'Machine-readable index') +
        ' ' +
        anchor('/claim', 'Claim, Update, or Dispute') +
        '<p>Signed preview observations · ' +
        rows.length +
        ' sources</p><div class="catalog-details">' +
        rows
          .map(
            (s) =>
              '<article><h3><a href="/trust-index/' +
              s.slug +
              '">' +
              e(s.slug) +
              '</a></h3><p>' +
              s.status +
              ' · ' +
              s.score +
              '/100</p><p>' +
              e(s.checked) +
              '</p><p><a href="' +
              s.claim +
              '">Claim, Update, or Dispute</a></p></article>',
          )
          .join('') +
        '</div>',
    );
  }
  if (path.startsWith('/trust-index/')) {
    const s = await entry(path.slice(13), env);
    if (!s) return Response.json({ error: 'unknown_target' }, { status: 404 });
    const row = observed(s).observation;
    return shell(
      s.slug + ' · ' + s.score + '/100',
      s.status + ' · ' + s.kind + ' · ' + s.checked,
      url,
      owner(s) +
        '<p>' +
        e(methodology) +
        '</p><h2>Observed fields</h2><div class="catalog-details">' +
        Object.entries({ ...row.facts, ...row.checks })
          .map(
            ([k, v]) =>
              '<article><h3>' +
              e(human(k)) +
              '</h3><p>' +
              e(
                v === null ? 'Not measured' : v === true ? 'Observed' : v === false ? 'Criterion not met' : v,
              ) +
              '</p><p><a href="' +
              s.evidence +
              '">' +
              row.citations[0].utc +
              ' · Signed evidence</a></p></article>',
          )
          .join('') +
        '</div><p>Only the checks shown were measured. Security, ownership, pricing and contract continuity require separate evidence.</p>' +
        row.citations
          .map(
            (c) =>
              '<p><a href="' +
              e(c.source) +
              '">' +
              e(c.source) +
              '</a><br>' +
              e(c.utc) +
              ' · ' +
              e(c.hash) +
              '</p>',
          )
          .join('') +
        '<p><img alt="Readiness badge" src="/badge/' +
        s.slug +
        '.svg"></p>' +
        anchor('/badge/' + s.slug + '.json', 'JSON badge') +
        ' ' +
        anchor('/v2/audit?target=' + s.slug + '&format=html', 'Print executive brief') +
        ' ' +
        anchor('/audit', 'Request an audit') +
        '<pre>' +
        e(
          '<a href="' +
            s.profile +
            '"><img src="' +
            site +
            '/badge/' +
            s.slug +
            '.svg" alt="XGuard readiness"></a>',
        ) +
        '</pre>',
    );
  }
  if (path === '/verify')
    return shell(
      'Verify a receipt',
      'Paste an XGuard receipt ID or signed JSON. A valid signature proves integrity and issuer. A clearance records a decision, not execution or settlement.',
      url,
      form(
        '/v2/verify',
        '<label>Receipt ID or JSON<textarea name="receipt" required maxlength="23500">' +
          e(url.searchParams.get('id') || '') +
          '</textarea></label>',
        'Verify signature',
      ) + anchor('/api/intelligence/v1/proof-key', 'Receipt verification key'),
      null,
      true,
    );
  if (path === '/clearance')
    return shell(
      'Pre-action clearance',
      'Only ALLOW permits the matching action. Stop on BLOCK and request human approval on REVIEW. Payment checks require integer USD cents and an explicit spending limit.',
      url,
      '<p>For purchases, 0.5% of the first USD 1,000, 0.25% of the next USD 9,000 and 0.1% thereafter. USD 0.50 minimum. Fixed checks range from USD 0.50 to USD 10.</p>' +
        form(
          '/v2/clearance',
          '<label>Action JSON<textarea required name="query">{"action":"read","target":"xguard"}</textarea></label>',
          'Get price without payment',
        ) +
        action('/claim?plan=clearance', 'Request a clearance agreement') +
        ' ' +
        anchor('/openapi.json', 'OpenAPI'),
      null,
      true,
    );
  const [title, desc] = {
    '/claim': [
      'Claim, Update, or Dispute',
      'Owner review, corrections and rescan requests are free. A paid plan does not verify ownership or change a score.',
    ],
    '/audit': [
      'Pre-release audit',
      'Review published advisories, dependency health, OpenAPI changes, AI costs and agent discoverability. USD 1,500–4,000 per engagement.',
    ],
    '/enterprise': [
      'Audit & Liability Vault',
      'Request a signed-receipt retention plan, UTC replay exports, compliance documentation and support terms. USD 10,000–50,000 annually by invoice or wire.',
    ],
  }[path];
  return shell(
    title,
    desc,
    url,
    (path === '/audit' ? anchor('/v2/audit?target=xguard&format=html', 'View a two-page sample') : '') +
      requestForm(path, url, env.TURNSTILE_SITE_KEY) +
      '<p>Contact details go to the XGuard review queue. Leave credentials and customer data out of notes. Submitting this form does not charge you.</p>',
    env.TURNSTILE_SITE_KEY,
    true,
  );
}
export const client = String.raw`document.addEventListener('submit',async ev=>{
 ev.preventDefault();
 const f=ev.target, out=f.querySelector('output'), button=f.querySelector('button'),data=Object.fromEntries(new FormData(f));
 if(f.querySelector('.cf-turnstile')&&!data['cf-turnstile-response']){
   out.textContent='Wait for the security check to finish. If it does not load, allow challenges.cloudflare.com and reload.';
   return;
 }
 out.textContent='Checking…';button.disabled=true;
 try{
 const body=data.query?JSON.parse(data.query):data.receipt?(data.receipt.trim().startsWith('{')?JSON.parse(data.receipt):{id:data.receipt.trim()}):data;
 const r=await fetch(f.dataset.gate,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const v=await r.json();
 if(r.status===402&&v.accepts?.length){out.textContent='USD '+(Number(v.accepts[0].amount)/1000000).toFixed(3)+' · USDC on Base. No payment sent.';return}
 if(!r.ok){out.textContent=(v.error||v.error_code||'Request unavailable').replaceAll('_',' ');return}
 if(v.valid!==undefined){out.textContent=v.valid?'Valid signature\n'+JSON.stringify(v.receipt||v.payload,null,2):'Invalid signature or modified receipt.';return}
 out.textContent=v.status.replaceAll('_',' ')+' · '+v.id;
 if(v.checkout){const a=document.createElement('a');a.href=v.checkout;a.textContent=' Continue to secure checkout';out.append(a)}
 }catch(err){out.textContent=err instanceof SyntaxError?'Check the JSON format.':'Request unavailable. Please retry.'}finally{button.disabled=false;window.turnstile?.reset()}
});`;
export { details };
