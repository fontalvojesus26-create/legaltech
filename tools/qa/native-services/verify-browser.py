"""Exercise the actual portal against live, isolated services through a loopback test transport."""
import base64
import hashlib
import hmac
import json
import os
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

origin = 'http://127.0.0.1:21880'
pinned = 'https://abcdefghijklmnopqrst.supabase.co'
fixture = json.loads(Path(os.environ['QA_FIXTURE']).read_text(encoding='utf-8'))
assert fixture['email'].endswith('@example.invalid')
services = {'/auth/v1': 21681, '/rest/v1': 21682, '/storage/v1': 21683}
executable = os.environ.get('LEGALTECH_CHROMIUM')
options = {'executable_path': executable} if executable else {}
if os.environ.get('LEGALTECH_SINGLE_PROCESS_BROWSER') == '1':
    options['args'] = ['--disable-gpu', '--single-process', '--no-zygote']


def code():
    secret = fixture['totpSecret'].upper()
    key = base64.b32decode(secret + '=' * (-len(secret) % 8))
    data = hmac.new(key, (int(time.time()) // 30).to_bytes(8, 'big'), hashlib.sha1).digest()
    start = data[-1] & 15
    return f"{(int.from_bytes(data[start:start+4], 'big') & 0x7fffffff) % 1000000:06}"


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, **options)
    page = browser.new_page(viewport={'width': 1280, 'height': 800})
    errors, prevented, requests = [], [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def forward(route):
        url = urlparse(route.request.url)
        if route.request.url.startswith(origin + '/'):
            return route.continue_()
        if not route.request.url.startswith(pinned + '/'):
            prevented.append(url.netloc)
            return route.abort()
        prefix = next((p for p in services if url.path.startswith(p + '/')), None)
        if not prefix:
            return route.abort()
        cors = {'access-control-allow-origin': origin,
                'access-control-allow-headers': 'apikey,authorization,content-type,prefer,range,x-upsert',
                'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS'}
        if route.request.method == 'OPTIONS':
            return route.fulfill(status=204, headers=cors)
        headers = {k: v for k, v in route.request.all_headers().items()
                   if k in {'apikey', 'authorization', 'content-type', 'prefer', 'range', 'x-upsert'}}
        target = f'http://127.0.0.1:{services[prefix]}' + url.path[len(prefix):]
        if url.query:
            target += '?' + url.query
        reply = route.fetch(url=target, headers=headers, max_redirects=0, timeout=12000)
        requests.append((url.path, reply.status))
        return route.fulfill(response=reply, headers={**reply.headers, **cors})

    try:
        page.route('**/*', forward)
        page.goto(origin + '/')
        expect(page.locator('#gate-form')).to_be_visible()
        page.fill('#gate-email', fixture['email'])
        page.fill('#gate-password', fixture['password'])
        page.click('#gate-submit')
        expect(page.locator('#login-form')).to_be_visible()
        page.fill('#password', fixture['password'])
        page.locator('#login-form button[type=submit]').click()
        expect(page.locator('#mfa-form')).to_be_visible()
        expect(page.locator('#workspace')).to_be_hidden()
        page.fill('#mfa-code', code())
        page.locator('#mfa-form button[type=submit]').click()
        expect(page.locator('#workspace')).to_be_visible()
        expect(page.locator('#count-cases')).to_have_text('1')
        enter = requests.index(('/rest/v1/rpc/lt21_enter_workspace', 200))
        assert any(path == '/rest/v1/lt6_cases' and status == 200 for path, status in requests[enter+1:])
        page.locator('#logout').click()
        expect(page.locator('#gate-form')).to_be_visible()
        assert not errors and not prevented, (errors, prevented)
        print('Navegador del portal con servicios reales locales: dos accesos, código TOTP, expediente asignado y cierre.')
    finally:
        browser.close()
