"""Test the actual manifest and isolated/main worlds using synthetic X data."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
html = '''<!doctype html><article data-testid="tweet"><div>
<div data-testid="User-Name"><a href="/alice">Alice</a></div></div></article>
<script>fetch('/i/api/graphql/test/HomeTimeline')</script>'''
# The redesigned post places the avatar across the header and body, and
# keeps the timestamp and actions inside two nested horizontal flex rows.
redesigned = """<!doctype html>
<style>
  article { display: flex; gap: 8px; width: 100%; font: 15px sans-serif; }
  .avatar-space { flex: 0 0 40px; }
  .content { display: flex; flex-direction: column; flex: 1; min-width: 0; gap: 2px; }
  .header, .metadata, .author-card, #post-author { display: flex; gap: 4px; min-width: 0; }
  .header { justify-content: space-between; }
  .author-card { margin-inline-start: -48px; margin-block-end: -20px; align-items: start; }
  .avatar { width: 40px; height: 40px; flex: none; margin-inline-end: 4px; background: #ddd; }
  .handle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #post-time, .actions { flex: none; white-space: nowrap; }
</style>
<article><div class="avatar-space"></div><div class="content">
  <div class="header">
    <div class="metadata">
      <div class="author-card"><div class="avatar"></div>
        <div id="post-author">
          <a class="handle" href="/alice">Alice With A Long Display Name</a>
          <a class="handle" href="/alice">@alice</a>
        </div>
      </div>
      <a href="/alice/status/123" id="post-time">2h</a>
    </div>
    <div class="actions">···</div>
  </div>
  <div class="body">A sample post.</div>
</div></article>
<script>fetch('/i/api/graphql/test/HomeTimeline')</script>"""
with TemporaryDirectory() as profile, sync_playwright() as p:
    context = p.chromium.launch_persistent_context(
        profile, channel='chromium', headless=True, locale='en-US',
        ignore_default_args=['--disable-extensions'],
        args=[f'--disable-extensions-except={root}', f'--load-extension={root}'])
    context.route('https://x.com/home', lambda route: route.fulfill(
        content_type='text/html', body=html))
    context.route('https://x.com/i/api/graphql/**', lambda route: route.fulfill(
        content_type='application/json', body='''{"user":{"rest_id":"1",
        "core":{"screen_name":"alice"},
        "relationship_counts":{"followers":12345,"following":8},
        "relationship_perspectives":{"following":true,"followed_by":true}}}'''))
    page = context.new_page()
    page.on('console', lambda message: print(message.text) if message.type == 'error' else None)
    page.on('pageerror', lambda error: print(str(error)))
    layouts = [html,
        redesigned,
        '<!doctype html><article><header><div><div><span><a href="/alice">Alice</a></span><span><a href="/alice">@alice</a></span></div><a href="/alice/status/123"><time>Now</time></a></div></header></article><script>fetch("/i/api/graphql/test/HomeTimeline")</script>']
    for refresh in range(3):
        html = layouts[refresh]
        if refresh == 0:
            page.goto('https://x.com/home')
        else:
            page.reload()
        page.wait_for_selector('.xx-account-info')
        page.wait_for_function("document.querySelector('.xx-account-info').textContent.includes('Mutual follow')")
        assert '12.3K followers' in page.locator('.xx-account-info').inner_text()
        assert '8 following' in page.locator('.xx-account-info').inner_text()
    html = redesigned
    page.reload()
    for width in (720, 320):
        page.set_viewport_size({"width": width, "height": 560})
        badge = page.get_by_text("12.3K followers", exact=True).locator("..")
        badge.wait_for()
        badge_box = badge.bounding_box()
        header_box = page.locator(".header").bounding_box()
        body_box = page.locator(".body").bounding_box()
        timestamp_box = page.locator("#post-time").bounding_box()
        assert badge_box["y"] >= header_box["y"] + header_box["height"]
        assert badge_box["y"] + badge_box["height"] <= body_box["y"]
        assert abs(badge_box["x"] - body_box["x"]) < 1
        assert badge_box["x"] + badge_box["width"] <= width
        assert timestamp_box["x"] + timestamp_box["width"] <= width
    context.close()
print('PASS: actual manifest, isolated content scripts, main-world bridge and local storage')
