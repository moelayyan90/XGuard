"""Local Workerd / Chromium regression checks. Intercept every request, including checkout."""

from pathlib import Path
import json
import os
import subprocess
import urllib.request
import urllib.error
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(os.environ.get("XGUARD_QA", ".live-build/visual"))
root.mkdir(parents=True, exist_ok=True)
proxy = urllib.request.build_opener(urllib.request.ProxyHandler({}))
errors = []
results = []
with subprocess.Popen(
    ["node", "apps/relay/test/trust-workerd.mjs", "--serve"],
    stdout=subprocess.PIPE,
    text=True,
) as process:
    try:
        assert process.stdout and "ready" in process.stdout.readline()
        with sync_playwright() as pw:
            b = pw.chromium.launch(
                executable_path=os.getenv("CHROME_BIN") or None, args=["--no-sandbox"]
            )
            pg = b.new_page()

            def route(handler):
                req = handler.request
                url = urlsplit(req.url)
                if url.hostname not in ("xguardgate.com", "api.xguardgate.com"):
                    errors.append("offsite " + str(url.hostname))
                    return handler.abort()
                path = url.path + ("?" + url.query if url.query else "")
                if path == "/baseline" and (root / "baseline.html").exists():
                    return handler.fulfill(
                        content_type="text/html",
                        body=(root / "baseline.html").read_text(),
                    )
                headers = {
                    "x-test-domain": "api"
                    if url.hostname == "api.xguardgate.com"
                    else "root",
                    "content-type": req.headers.get("content-type", "application/json"),
                }
                request = urllib.request.Request(
                    "http://127.0.0.1:8189" + path,
                    data=req.post_data_buffer,
                    method=req.method,
                    headers=headers,
                )
                try:
                    r = proxy.open(request, timeout=30)
                except urllib.error.HTTPError as exc:
                    r = exc
                with r:
                    handler.fulfill(
                        status=r.status,
                        headers={
                            k: v
                            for k, v in r.headers.items()
                            if k.lower()
                            not in [
                                "transfer-encoding",
                                "connection",
                                "content-encoding",
                                "content-length",
                            ]
                        },
                        body=r.read(),
                    )

            pg.route("**/*", route)
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on(
                "console",
                lambda m: (
                    errors.append(m.text)
                    if m.type == "error" and "402 (Payment Required)" not in m.text
                    else None
                ),
            )
            for width in [1440, 390, 320, 768]:
                pg.set_viewport_size({"width": width, "height": 950})
                paths = [
                    "/",
                    "/verify",
                    "/clearance",
                    "/trust-index",
                    "/trust-index/xguard",
                    "/claim?target=xguard",
                    "/audit",
                    "/enterprise",
                    "/checkout",
                    "/guides/live-facts-x402",
                ]
                if (root / "baseline.html").exists():
                    paths.insert(0, "/baseline")
                for path in paths:
                    r = pg.goto("https://xguardgate.com" + path)
                    assert r and r.status == 200, path
                    report = pg.evaluate("""() => ({
                      overflow:document.documentElement.scrollWidth - innerWidth,
                      clipped:[...document.querySelectorAll('a,button,.card-action')].filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.innerText),
                      images:[...document.images].filter(i=>!i.naturalWidth).length,
                      actions:[...document.querySelectorAll('.pricing a')].map(x=>x.innerText),
                      styles:document.querySelector('style')?.textContent,
                      width:document.querySelector('.sheet')?.offsetWidth,
                      hero:document.querySelector('.wordmark')?.offsetHeight
                    })""")
                    styles = report.pop("styles")
                    if path == "/baseline":
                        baseline = (styles, report["width"], report["hero"])
                    if path == "/":
                        if (root / "baseline.html").exists():
                            assert baseline == (styles, report["width"], report["hero"])
                        assert len(report["actions"]) == 7
                        for text in [
                            "USD 0.001",
                            "USD 0.100",
                            "Discovery is free",
                            "No subscription",
                            "USDC on Base",
                            "Try the Live Facts price check without sending a payment.",
                            "Prepaid checkout · USD 1 for 1,000 operations",
                            "Check prepaid availability",
                        ]:
                            assert text in pg.locator("body").inner_text(), text
                        for a in pg.locator(".pricing a").all():
                            a.click(trial=True, timeout=4000)
                    if path != "/baseline" and (
                        report["overflow"] > 0 or report["images"] or report["clipped"]
                    ):
                        errors.append([width, path, report])
                    results.append([width, path, report])
                    if width in (1440, 390) and path in [
                        "/",
                        "/baseline",
                        "/trust-index/xguard",
                        "/verify",
                        "/claim?target=xguard",
                    ]:
                        pg.evaluate("window.scrollTo({top:0,behavior:'instant'})")
                        pg.screenshot(
                            path=root
                            / (
                                str(width)
                                + "-"
                                + (
                                    path.strip("/").split("?")[0].replace("/", "-")
                                    or "home"
                                )
                                + ".png"
                            ),
                            full_page=True,
                        )
                    if width == 390 and path == "/clearance":
                        pg.locator("form button").click()
                        pg.wait_for_function(
                            "document.querySelector('output').innerText.includes('USD 0.500')",
                            timeout=7000,
                        )
                    if width == 390 and path.startswith("/claim"):
                        pg.fill("input[name=company]", "Local test")
                        pg.fill("input[name=email]", "owner@example.invalid")
                        pg.locator("form button").click()
                        pg.wait_for_function(
                            "document.querySelector('output').innerText.includes('review requested')",
                            timeout=7000,
                        )
            pg.goto("https://xguardgate.com/v2/audit?target=xguard&format=html")
            pg.pdf(path=root / "sample.pdf", format="A4", prefer_css_page_size=True)
            b.close()
    finally:
        process.terminate()
        (root / "results.json").write_text(
            json.dumps({"errors": errors, "screens": results}, indent=2)
        )
print(len(results), "viewports checked", len(errors), "errors")
assert not errors, errors[:4]
