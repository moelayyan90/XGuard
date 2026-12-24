import { site } from './terms.js';
export const escape = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const human = (s) => s.replaceAll('_', ' ');
export function brief(row, evidenceURL) {
  const url = evidenceURL || site + '/v2/evidence/' + row.slug,
    claim = site + '/claim?target=' + row.slug;
  const lines = Object.entries(row.checks).map(
    ([k, v]) => human(k) + ' — ' + (v === null ? 'not measured' : v ? 'observed' : 'criterion not met'),
  );
  const facts = Object.entries(row.facts).map(([k, v]) => human(k) + ' · ' + v);
  const recommendations = Object.keys(row.checks)
    .filter((k) => row.checks[k] !== true)
    .map((k) => 'Recheck ' + human(k) + ' with the owner and record a dated response.');
  const pages = [
    {
      title: row.name + ' · Executive brief',
      sections: [
        [
          'Readiness snapshot',
          [
            row.score + '/100 · ' + row.kind + ' · ' + row.citations[0].utc,
            'Measured checks receive equal weight. Unmeasured fields are excluded.',
          ],
        ],
        ['Public evidence', facts],
        ['Checks', lines],
        [
          'Scope',
          [
            'This is a dated metadata observation. It cannot establish security, availability, solvency, identity or legal compliance. No private systems were accessed.',
          ],
        ],
      ],
    },
    {
      title: 'Decision and follow-up',
      sections: [
        [
          'Before acting',
          [
            ...recommendations,
            'Confirm the exact version, amount and counterparty independently. Repeat checks immediately before a release or payment.',
          ],
        ],
        [
          'Optional pre-release review',
          [
            'With authorized project files, compare OpenAPI revisions, pinned dependencies, publisher metadata and published OSV advisories. Model text-token spend using the supplied workload. These checks are outside this snapshot unless shown on page 1.',
            '48–72h sprint or scoped pilot · USD 1,500–4,000. Agree scope and timing before invoicing.',
          ],
        ],
        ['Sources and integrity', row.citations.flatMap((c) => [c.source, c.utc + ' · SHA-256 ' + c.hash])],
        ['Review', ['Preview signature · ES256 · ' + row.signature, url, claim]],
      ],
    },
  ];
  const markdown = pages
    .map(
      (p, i) =>
        '# ' +
        p.title +
        '\n\n' +
        p.sections
          .map(([h, items]) => '## ' + h + '\n\n' + items.map((x) => '- ' + x).join('\n'))
          .join('\n\n') +
        '\n\nXGuard · ' +
        (i + 1) +
        ' / 2',
    )
    .join('\n\n<div style="break-before:page"></div>\n\n');
  const html =
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>' +
    escape(row.slug) +
    ' — XGuard</title><style>@page{size:A4;margin:17mm}body{font:10.5pt/1.34 Arial;color:#212123;margin:0}article{max-width:176mm;margin:auto;overflow-wrap:anywhere}article+article{break-before:page}h1,b{color:#5420cd}h1{font-size:22pt;margin:6mm 0}h2{font-size:13pt;margin:5mm 0 1mm}p{margin:1mm 0}header{border-bottom:2pt solid #ff8e4b;padding:3mm 0}a{color:#25116b}section:last-child{font-size:9pt}@media screen{article{padding:28px}}</style>' +
    pages
      .map(
        (p, i) =>
          '<article><header><b>XGUARD</b> &nbsp; / &nbsp; PUBLIC EVIDENCE &nbsp; · &nbsp; ' +
          (i + 1) +
          ' / 2</header><h1>' +
          escape(p.title) +
          '</h1>' +
          p.sections
            .map(
              ([h, items]) =>
                '<section><h2>' +
                escape(h) +
                '</h2>' +
                items
                  .map(
                    (x) =>
                      '<p>' +
                      (/^https:\/\//.test(x)
                        ? '<a href="' + escape(x) + '">' + escape(x) + '</a>'
                        : escape(x)) +
                      '</p>',
                  )
                  .join('') +
                '</section>',
            )
            .join('') +
          '</article>',
      )
      .join('') +
    '</html>';
  return { target: row.slug, evidence: url, claim, markdown, html };
}
