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
firm='33333333-3333-4333-8333-333333333333'
client_id='44444444-4444-4444-8444-444444444444'
client_user_id='55555555-5555-4555-8555-555555555555'
link_id='66666666-6666-4666-8666-666666666666'
expires=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(minutes=15)).isoformat()
html=re.search(r'<body[^>]*>([\s\S]*)</body>',Path('public/supabase.html').read_text(),re.I).group(1)
html=re.sub(r'<script\b[^>]*>[\s\S]*?</script>','',html,flags=re.I)
def jwt(level):
    return 'head.'+base64.urlsafe_b64encode(json.dumps({'aal':level}).encode()).decode().rstrip('=')+'.signature'
with sync_playwright() as pw:
    for width,height,admin in [(1280,800,False),(390,844,False),(320,740,False),(1280,800,True),(390,844,True)]:
        viewport={'width':width,'height':height}
        email='administrador@example.invalid' if admin else 'abogado@example.invalid'
        profile={'user_id':uid,'firm_id':firm,'role':'abogado',
                 'active':True,'display_name':'Administrador ficticio' if admin else 'Abogado ficticio'}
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
            elif p=='/rest/v1/rpc/lt21_open_portal': body={'event_id':eid,'user_id':uid,'email':email,'expires_at':expires,'body_html':html}
            elif p=='/auth/v1/user': body={'id':uid,'email':email,'factors':[{'id':'mock-factor','factor_type':'totp','status':'verified'}]}
            elif p=='/auth/v1/factors/mock-factor/challenge': body={'id':'mock-challenge'}
            elif p=='/auth/v1/factors/mock-factor/verify':
                if route.request.post_data_json['code'] != '222222':
                    return route.fulfill(status=400,json={'message':'Código ficticio rechazado'},headers=headers)
                body={'access_token':jwt('aal2')}
            elif p=='/rest/v1/rpc/lt21_enter_workspace': body={'event_id':eid,'user_id':uid,'firm_id':firm}
            elif p=='/rest/v1/lt6_staff': body=[profile]
            elif p=='/rest/v1/rpc/lt17_access_profile': body={'is_admin':admin,'marketing':False}
            elif p=='/rest/v1/lt6_clients' and admin:
                body=[{'id':client_id,'display_name':'Firma Cliente Ficticio'}]
            elif p in ['/rest/v1/rpc/lt23_accounts','/rest/v1/rpc/lt24_links']:
                assert admin and route.request.post_data_json['p_action']=='list',(p,route.request.method)
                if p.endswith('lt23_accounts'):
                    body=[{'user_id':client_user_id,'client_id':client_id,'email':'cuenta@example.invalid',
                           'display_name':'Cuenta Ficticia','active':True,'client_name':'Firma Cliente Ficticio',
                           'test_account':True}]
                else:
                    body=[{'id':link_id,'client_id':client_id,'email':'invitacion@example.invalid',
                           'display_name':'Invitación Ficticia','kind':'invite','state':'ready',
                           'expired':False,'own_request':False,'link_available':False}]
            elif p=='/rest/v1/rpc/lt34_times': body=None
            elif p=='/rest/v1/rpc/lt15_agenda_summary':
                body={**dict.fromkeys(['overdue','today_count','soon','unreviewed','undated','alerts'],0),
                      'today':route.request.post_data_json['p_from'],'days':[]}
            elif p=='/rest/v1/rpc/lt28_alerts':
                body={**dict.fromkeys(['total','unread','critical','snoozed','attention'],0),
                      'today':'2030-02-05','refreshed_at':'2030-02-05T12:00:00Z','mine':False}
            elif p.startswith('/rest/'): body=[]
            else: body={}
            return route.fulfill(status=200,body=json.dumps(body),content_type='application/json',headers=headers)
        page.route('**/*',mock)
        page.goto(origin+'/')
        expect(page.locator('#gate-form')).to_be_visible()
        expect(page.locator('#workspace')).to_have_count(0)
        page.fill('#gate-email',email)
        page.fill('#gate-password','clave-sintetica')
        page.click('#gate-submit')
        expect(page.locator('#login-form')).to_be_visible()
        expect(page.locator('#email')).to_have_value(email)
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
        page.fill('#mfa-code','222222')
        page.locator('#mfa-form button[type=submit]').click()
        expect(page.locator('#workspace')).to_be_visible()
        expect(page.locator('#notice')).to_contain_text('Acceso verificado')
        assert calls.index('/rest/v1/rpc/lt21_enter_workspace') < calls.index('/rest/v1/lt6_cases'),calls
        if viewport['width'] == 1280:  # El buscador rápido está oculto en la vista móvil.
            search_launch=page.locator('#shell-search')
            expect(search_launch).to_be_visible()
            search_launch.focus()
            page.keyboard.press('Enter')
            search_dialog=page.get_by_role('dialog', name='Buscar expediente', exact=True)
            expect(search_dialog).to_be_visible()
            expect(search_dialog.get_by_role('searchbox', name='Nombre o especialidad')).to_be_focused()
            page.keyboard.press('Escape')
            expect(search_dialog).to_be_hidden()
            expect(search_launch).to_be_focused()
        accounts=page.get_by_role('button', name='Accesos de clientes', exact=True)
        if admin:
            if width < 700:
                page.get_by_role('button',name='Abrir menú',exact=True).click()
            accounts.click()
            for launcher, name, close, field, entity in [
                ('Gestionar acceso','Gestionar acceso','Cerrar gestión de acceso',
                 'Constancia del cambio','Cuenta Ficticia'),
                ('Cancelar enlace','Cancelar enlace privado','Cerrar cancelación de enlace',
                 'Constancia de cancelación','Invitación Ficticia'),
            ]:
                trigger=page.get_by_role('button',name=launcher,exact=True)
                expect(trigger).to_be_visible()
                trigger.focus()
                page.keyboard.press('Enter')
                dialog=page.get_by_role('dialog',name=name,exact=True)
                expect(dialog).to_be_visible()
                expect(dialog).to_contain_text(entity)
                expect(dialog.get_by_role('button',name=close,exact=True)).to_be_focused()
                expect(dialog.get_by_role('textbox',name=field,exact=True)).to_have_value('')
                page.keyboard.press('Escape')
                expect(dialog).to_be_hidden()
                expect(trigger).to_be_focused()
            print(f'Chromium {width}px: ambos diálogos administrativos identificables por teclado, sin mutaciones.')
        else:
            expect(accounts).to_be_hidden()
        page.locator('#logout').click()
        expect(page.locator('#gate-form')).to_be_visible()
        expect(page.locator('#workspace')).to_have_count(0)
        assert not errs and not outside,(errs,outside)
        print(f"Chromium {viewport['width']}px: MFA ficticio rechazado y aceptado según el caso, acceso y cierre sin red externa.")
        page.close()
        browser.close()
