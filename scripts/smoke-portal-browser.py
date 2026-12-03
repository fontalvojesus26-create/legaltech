import base64, datetime, json, os, re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
origin=os.environ['PILOT_ORIGIN'].rstrip('/')
if not re.fullmatch(r'http://127\.0\.0\.1:[0-9]+', origin):
    raise ValueError('Usa exclusivamente un portal local para esta prueba.')
executable = os.environ.get('LEGALTECH_CHROMIUM')
launch = {'executable_path': executable} if executable else {}
if os.environ.get('LEGALTECH_SINGLE_PROCESS_BROWSER') == '1':
    launch['args'] = ['--disable-gpu', '--single-process', '--no-zygote']
target='https://abcdefghijklmnopqrst.supabase.co'
uid='11111111-1111-4111-8111-111111111111'
eid='22222222-2222-4222-8222-222222222222'
expires=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(minutes=15)).isoformat()
html=re.search(r'<body[^>]*>([\s\S]*)</body>',Path('public/supabase.html').read_text(),re.I).group(1)
html=re.sub(r'<script\b[^>]*>[\s\S]*?</script>','',html,flags=re.I)
def jwt(level):
    return 'head.'+base64.urlsafe_b64encode(json.dumps({'aal':level}).encode()).decode().rstrip('=')+'.signature'
with sync_playwright() as pw:
    for viewport in [{'width':1280,'height':800},{'width':390,'height':844},{'width':320,'height':740}]:
        browser=pw.chromium.launch(headless=True, **launch)
        page=browser.new_page(viewport=viewport)
        errs=[]; calls=[]; outside=[]
        page.on('pageerror',lambda e:errs.append(str(e)))
        def mock(route):
            u=route.request.url
            if u.startswith(origin+'/'): return route.continue_()
            if not u.startswith(target+'/'):
                outside.append(u)
                return route.abort()
            p=urlparse(u).path
            headers={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'}
            if route.request.method=='OPTIONS': return route.fulfill(status=204,headers=headers)
            calls.append(p)
            if p=='/auth/v1/token': body={'access_token':jwt('aal1'),'user':{'id':uid}}
            elif p=='/rest/v1/rpc/lt21_open_portal': body={'event_id':eid,'user_id':uid,'email':'abogado@example.invalid','expires_at':expires,'body_html':html}
            elif p=='/auth/v1/user': body={'id':uid,'email':'abogado@example.invalid','factors':[{'id':'mock-factor','factor_type':'totp','status':'verified'}]}
            elif p=='/auth/v1/factors/mock-factor/challenge': body={'id':'mock-challenge'}
            elif p=='/auth/v1/factors/mock-factor/verify':
                return route.fulfill(status=400,json={'message':'Código ficticio rechazado'},headers=headers)
            else: body={}
            return route.fulfill(status=200,json=body,headers=headers)
        page.route('**/*',mock)
        page.goto(origin+'/')
        expect(page.locator('#gate-form')).to_be_visible()
        expect(page.locator('#workspace')).to_have_count(0)
        page.fill('#gate-email','abogado@example.invalid')
        page.fill('#gate-password','clave-sintetica')
        page.click('#gate-submit')
        expect(page.locator('#login-form')).to_be_visible()
        expect(page.locator('#email')).to_have_value('abogado@example.invalid')
        expect(page.locator('#portal-lock')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), page.evaluate('''() => ({
            viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
            elements: [...document.querySelectorAll('body *')].map(e=>[e.id,e.className,e.getBoundingClientRect().right]).filter(x=>x[2]>innerWidth+1).slice(0,20)})''')
        page.fill('#password','clave-sintetica')
        page.locator('#login-form button[type=submit]').click()
        expect(page.locator('#mfa-form')).to_be_visible()
        expect(page.locator('#workspace')).to_be_hidden()
        page.fill('#mfa-code','111111')
        page.locator('#mfa-form button[type=submit]').click()
        expect(page.get_by_text('Código ficticio rechazado',exact=True)).to_be_visible()
        assert not [c for c in calls if c.startswith('/rest/') and c!='/rest/v1/rpc/lt21_open_portal'],calls
        assert not errs and not outside,(errs,outside)
        print(f"Chromium {viewport['width']}px: puerta, segunda capa y MFA rechazado; sin expedientes ni red externa")
        page.close()
        browser.close()
