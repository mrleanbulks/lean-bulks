"""Desktop-independent smoke tests. Auth, database and storage calls use test fixtures."""
import functools
import http.server
from pathlib import Path
import sys
import tempfile
import threading

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check_layout(page):
    layout = page.evaluate("""() => {
      const width = document.documentElement.clientWidth;
      const overflow = document.documentElement.scrollWidth - width;
      const edge = Array.from(document.querySelectorAll('body *')).find(el =>
        el.getBoundingClientRect().right > width + 1 && getComputedStyle(el).position !== 'fixed');
      return {width, overflow, view: document.querySelector('main[hidden]') ? 'sign-in' :
        document.querySelector('.view.active')?.id,
        edge: edge && (edge.id || edge.className?.baseVal || edge.className || edge.tagName)};
    }""")
    assert layout["overflow"] <= 1, f"mobile overflow {layout}"
    assert page.locator("meta[name=viewport]").get_attribute("content").endswith("viewport-fit=cover")


def sign_in(page, email):
    expect(page.locator("#authSubmit")).to_be_enabled()
    page.locator("#authEmail").fill(email)
    page.locator("#authPassword").fill("mobile-fixture-password")
    page.locator("#authSubmit").click()
    expect(page.locator("#appShell"), f'app shell after sign-in ({email})').to_be_visible()
    check_layout(page)


def complete_quiz(page, known):
    quiz = page.locator("#quizPanel")
    expect(quiz).to_contain_text("STEP 1 OF 7")
    expect(page.locator("#appNav")).to_be_hidden()
    quiz.locator('[data-q="adult"]').select_option("no")
    quiz.locator('[data-q="screen"]').select_option("no")
    quiz.locator('[data-quiz="next"]').click()
    expect(quiz).to_contain_text("STEP 1 OF 7")
    quiz.locator('[data-q="adult"]').select_option("yes")
    quiz.locator('[data-q="screen"]').select_option("no" if known else "yes")
    for _ in range(5):
        quiz.locator('[data-quiz="next"]').click()
    expect(quiz).to_contain_text("STEP 6 OF 7")
    quiz.locator('[data-quiz="next"]').click()
    expect(quiz).to_contain_text("STEP 6 OF 7")
    quiz.locator('[data-q="weight"]').fill("182" if known else "157")
    if known:
        quiz.locator('[data-q="muscle"]').fill("76.3")
        quiz.locator('[data-q="fat"]').fill("19.2")
    else:
        quiz.locator('[data-q-unknown="muscleUnknown"]').click()
        quiz.locator('[data-q-unknown="fatUnknown"]').click()
    quiz.locator('[data-quiz="next"]').click()
    quiz.locator('[data-quiz="apply"]' if known else '[data-quiz="defer"]').click()
    expect(page.locator("#appNav"), 'navigation after onboarding').to_be_visible()
    expect(page.locator("#progress"), 'progress view after onboarding or deferral').to_be_visible()
    expect(page.locator("#saveStatus")).to_have_text("Saved to cloud")
    check_layout(page)


def test_mobile(browser, options, url):
    context = browser.new_context(**options)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())

    page.goto(url)
    expect(page.locator("#authSubmit")).to_be_enabled()
    expect(page.locator("#signupTab")).to_be_hidden()
    check_layout(page)
    manifest = page.request.get(url + "manifest.webmanifest").json()
    assert manifest["display"] == "standalone"
    assert manifest["scope"] == manifest["start_url"] == "./"
    assert page.locator("link[rel=apple-touch-icon]").get_attribute("href") == "icon-192.png"
    for icon in manifest["icons"]:
        assert page.request.get(url + icon["src"]).ok

    page.route("**/vendor/supabase.js", lambda route: route.fulfill(
        path=ROOT / "tests/supabase-fixture.js", content_type="text/javascript"))
    page.reload()
    sign_in(page, "amy@example.invalid")
    complete_quiz(page, known=True)
    expect(page.locator("#stats")).to_contain_text("182 lb")
    expect(page.locator("#stats")).to_contain_text("76.3 lb")
    expect(page.locator("#stats")).to_contain_text("19.2%")
    page.locator('[data-view=workout]').click()
    page.locator('[data-field=w]').first.fill("95")
    page.locator('[data-field=r]').first.fill("10")
    page.locator('[data-check]').first.click()
    page.locator("#finish").click()
    page.locator('[data-view=history]').click()
    expect(page.locator("#sessionHistory .listitem").first, 'finished workout in history').to_be_visible()
    check_layout(page)

    page.locator('[data-view=settings]').click()
    page.locator('#settings [data-extra=photos]').click()
    page.locator('input[name=image]').set_input_files(ROOT / "site/icon-192.png")
    page.locator("#photoForm button").click()
    expect(page.locator("#photoContent img").first, 'private gallery image after upload').to_be_visible()
    page.locator('[data-photo-delete]').click()
    expect(page.locator('[data-photo-delete]')).to_have_count(0)

    page.locator('[data-view=settings]').click()
    page.locator("#signOut").click()
    expect(page.locator("#authGate"), 'sign-in screen after log out').to_be_visible()
    sign_in(page, "ben@example.invalid")
    complete_quiz(page, known=False)
    expect(page.locator("#stats")).to_contain_text("157 lb")
    expect(page.locator("#stats")).to_contain_text("Not measured")
    expect(page.locator("#stats")).not_to_contain_text("182 lb")
    page.locator('[data-view=workout]').click()
    expect(page.locator("#progress"), 'progress view after onboarding or deferral').to_be_visible()
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    site = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "dist").resolve(strict=True)
    with tempfile.TemporaryDirectory() as directory:
        Path(directory, "lean-bulks").symlink_to(site, target_is_directory=True)
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=directory)
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            url = "http://127.0.0.1:" + str(server.server_port) + "/lean-bulks/"
            with sync_playwright() as playwright:
                with playwright.chromium.launch() as browser:
                    test_mobile(browser, {"viewport": {"width": 320, "height": 720}, "has_touch": True}, url)
                    print("PASS: 320-pixel Chromium")
                with playwright.webkit.launch() as browser:
                    test_mobile(browser, playwright.devices["iPhone 13"], url)
                    print("PASS: iPhone WebKit emulation")
            server.shutdown()
