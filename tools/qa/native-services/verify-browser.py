"""Exercise the actual portal against live, isolated services through a loopback test transport."""
import base64
import csv
import hashlib
import hmac
import json
import io
import zipfile
import os
import time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.parse import urlparse

from playwright.sync_api import Error as BrowserError, expect, sync_playwright

origin = 'http://127.0.0.1:21880'
pinned = 'https://abcdefghijklmnopqrst.supabase.co'
fixture = json.loads(Path(os.environ['QA_FIXTURE']).read_text(encoding='utf-8'))
assert fixture['email'].endswith('@example.invalid')
services = {'/auth/v1': 21681, '/rest/v1': 21682, '/storage/v1': 21683}
executable = os.environ.get('LEGALTECH_CHROMIUM')
options = {'executable_path': executable} if executable else {}
if os.environ.get('LEGALTECH_SINGLE_PROCESS_BROWSER') == '1':
    options['args'] = ['--disable-gpu', '--single-process', '--no-zygote']


def code(account=fixture):
    secret = account['totpSecret'].upper()
    key = base64.b32decode(secret + '=' * (-len(secret) % 8))
    data = hmac.new(key, (int(time.time()) // 30).to_bytes(8, 'big'), hashlib.sha1).digest()
    start = data[-1] & 15
    return f"{(int.from_bytes(data[start:start+4], 'big') & 0x7fffffff) % 1000000:06}"


def synthetic_word():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as doc:
        doc.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        doc.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        doc.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Documento de ensayo ficticio.</w:t></w:r></w:p></w:body></w:document>')
    return buffer.getvalue()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, **options)
    width = int(os.environ.get('LEGALTECH_BROWSER_WIDTH', '1280'))
    assert width in {320, 390, 1280}
    mobile = width <= 390
    context = browser.new_context(viewport={'width': width, 'height': 790 if mobile else 800},
                                  is_mobile=mobile, has_touch=mobile)
    page = context.new_page()
    errors, prevented, requests = [], [], []
    closing = False
    delay_initial_module = [True]
    interruptions = {'qa-before.docx': 'before', 'qa-after.docx': 'after'}
    page.on('pageerror', lambda error: errors.append(str(error)))

    def forward_request(route):
        url = urlparse(route.request.url)
        if route.request.url == origin + '/supabase-app.js' and delay_initial_module[0]:
            delay_initial_module[0] = False
            response = route.fetch()
            # Pause module initialization until the user has typed into the displayed form.
            barrier = "await new Promise(resolve => { window.releaseInitialLogin = resolve; document.documentElement.dataset.qaLoginReady = 'yes'; });\n"
            return route.fulfill(response=response, body=barrier + response.text())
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
        interruption = (interruptions.pop(url.path.rsplit('/', 1)[-1], None)
                        if prefix == '/storage/v1' and route.request.method == 'POST' else None)
        if interruption == 'before':
            return route.abort('connectionreset')
        reply = route.fetch(url=target, headers=headers, max_redirects=0, timeout=12000)
        requests.append((url.path, reply.status))
        if url.path.endswith('/qa-before.docx') and route.request.method == 'GET' and not reply.ok:
            assert (reply.status, reply.json().get('code')) == (400, 'NoSuchKey')
        if interruption == 'after' and reply.ok:
            return route.abort('connectionreset')
        return route.fulfill(response=reply, headers={**reply.headers, **cors})

    def forward(route):
        try:
            forward_request(route)
        except BrowserError:
            if not closing:
                errors.append('Falló una solicitud del transporte local')

    def open_view(view):
        if mobile:
            page.locator('#shell-menu').click()
            expect(page.locator('#shell-menu')).to_have_attribute('aria-expanded', 'true')
        page.locator(f'.workspace-nav button[data-open={view}]:visible').first.click()
        if mobile:
            expect(page.locator('#shell-menu')).to_have_attribute('aria-expanded', 'false')

    def fits_viewport(stage):
        if mobile:
            extent = page.evaluate('''() => [document.documentElement.scrollWidth, window.innerWidth]''')
            if max(extent) > width + 1:
                offenders = page.evaluate('''(limit) => [...document.querySelectorAll('body *')]
                    .map(el => [el, el.getBoundingClientRect()]).filter(([el, r]) => r.width && r.right > limit + 1)
                    .sort((a, b) => b[1].right - a[1].right).slice(0, 12)
                    .map(([el, r]) => [el.tagName, el.id, el.getAttribute('class'), Math.round(r.right)])''', width)
                raise AssertionError((stage, extent, width, offenders))

    try:
        page.route('**/*', forward)
        page.goto(origin + '/')
        expect(page.locator('#gate-form')).to_be_visible()
        fits_viewport('acceso inicial')
        page.fill('#gate-email', fixture['email'])
        page.fill('#gate-password', fixture['password'])
        page.click('#gate-submit')
        expect(page.locator('#login-form')).to_be_visible()
        login_submit = page.locator('#login-form button[type=submit]')
        expect(login_submit).to_be_disabled()
        page.locator('html[data-qa-login-ready]').wait_for(state='attached')
        page.fill('#password', fixture['password'])
        page.evaluate('() => window.releaseInitialLogin()')
        expect(login_submit).to_be_enabled()
        expect(page.locator('#password')).to_be_focused()
        assert page.locator('#email').evaluate('(field, email) => field.value === email', fixture['email'])
        login_submit.click()
        expect(page.locator('#mfa-form')).to_be_visible()
        expect(page.locator('#workspace')).to_be_hidden()
        page.fill('#mfa-code', code())
        page.locator('#mfa-form button[type=submit]').click()
        expect(page.locator('#workspace')).to_be_visible()
        expect(page.locator('#count-cases')).to_have_text('3')
        fits_viewport('resumen')
        enter = requests.index(('/rest/v1/rpc/lt21_enter_workspace', 200))
        assert any(path == '/rest/v1/lt6_cases' and status == 200 for path, status in requests[enter+1:])
        page.locator('button[data-open=cases].text-button').click()
        client_form = page.locator('#client-form')
        case_form = page.locator('#case-form')
        client_name = 'Cliente creado en portal QA'
        case_name = 'Expediente creado en portal QA'
        client_submit = client_form.locator('button[type=submit]')
        case_submit = case_form.locator('button[type=submit]')

        client_submit.click()
        assert page.locator('#client-name').evaluate('(input) => input.validity.valueMissing')
        page.fill('#client-name', '   ')
        client_submit.click()
        expect(page.locator('#notice')).to_have_text('Nombre demasiado corto')
        page.fill('#client-name', client_name)
        with page.expect_response(lambda resp: '/rest/v1/lt6_clients?' in resp.url
                                  and resp.request.method == 'POST') as created_client:
            client_submit.click()
        assert created_client.value.status == 201
        [client_row] = created_client.value.json()
        assert client_row['display_name'] == client_name
        expect(page.locator('#notice')).to_have_text('Cliente creado; tratamiento de datos pendiente.')
        page.select_option('#case-client', label=client_name)
        expect(page.locator('#case-client')).to_have_value(client_row['id'])

        case_submit.click()
        assert page.locator('#case-title').evaluate('(input) => input.validity.valueMissing')
        page.fill('#case-title', '   ')
        case_submit.click()
        expect(page.locator('#notice')).to_have_text('Datos de expediente inválidos')
        page.fill('#case-title', case_name)
        page.select_option('#case-specialty', 'administrativo')
        with page.expect_response(lambda resp: '/rest/v1/lt6_cases?' in resp.url
                                  and resp.request.method == 'POST') as created_case:
            case_submit.click()
        assert created_case.value.status == 201
        [case_row] = created_case.value.json()
        assert case_row['title'] == case_name
        expect(page.locator('#notice')).to_have_text('Expediente creado con acceso restringido.')
        case_list = page.locator('#case-list')
        expect(case_list).to_contain_text(f'{case_name} · administrativo')
        with page.expect_response(lambda resp: '/rest/v1/lt6_cases?' in resp.url
                                  and resp.request.method == 'GET') as reloaded:
            page.locator('#workspace-refresh').click()
        assert reloaded.value.status == 200
        assert {case['id'] for case in reloaded.value.json()} == {fixture['cid'], fixture['secondImportedCase'], fixture['incompleteCase'], case_row['id']}
        expect(case_list).to_contain_text(case_row['id'])
        original_case_name = case_name
        history_motive = 'Corrección del asunto con la constancia ficticia'
        case_name = 'Expediente con asunto corregido en portal QA'
        case_card = case_list.locator(':scope > .item').filter(has_text=case_row['id'])
        case_card.get_by_text('Gestionar asunto', exact=True).click()
        case_card.get_by_label('Nuevo asunto').fill(case_name)
        case_card.get_by_label('Motivo del cambio').fill(history_motive)
        case_card.get_by_role('button', name='Guardar asunto').click()
        expect(case_card).to_contain_text(f'{case_name} · administrativo')
        page.locator('#workspace-refresh').click()
        expect(page.locator('#notice')).to_have_text('Datos actualizados desde Supabase.')
        case_card.get_by_text('Gestionar asunto', exact=True).click()
        expect(case_card).to_contain_text(original_case_name + ' → ' + case_name)
        expect(case_card).to_contain_text(history_motive)
        imported_case = case_list.locator(':scope > .item').filter(has_text=fixture['secondImportedCase'])
        imported_case.get_by_text('Gestionar asunto', exact=True).click()
        expect(imported_case).to_contain_text('Este expediente es importado')
        expect(imported_case.get_by_role('button', name='Guardar asunto')).to_have_count(0)
        print('Asunto conectado: titular conserva historial y la fuente de la ficha importada no se modifica.')
        evidence = Path(os.environ['QA_FIXTURE']).with_name('browser-created.json')
        evidence.write_text(json.dumps({'clientId': client_row['id'], 'clientName': client_name,
                                        'caseId': case_row['id'], 'caseTitle': case_name, 'originalCaseTitle': original_case_name,
                                        'titleReason': history_motive}), encoding='utf-8')
        term_title = 'Término de ensayo sin revisión'
        term_date = '2020-02-18'
        open_view('terms')
        page.select_option('#deadline-case', case_row['id'])
        page.fill('#deadline-title', term_title)
        page.fill('#deadline-due', term_date)
        page.fill('#deadline-rule', 'Fecha ficticia sin efecto jurídico')
        page.locator('#deadline-form button[type=submit]').click()
        expect(page.locator('#notice')).to_have_text('Término registrado SIN validación jurídica.')
        open_view('agenda')
        agenda = page.locator('#agenda-panel')
        expect(agenda).to_be_visible()
        expect(page.locator('#agenda-updated')).to_contain_text('Hora de Bogotá')
        page.fill('#agenda-month', term_date[:7])
        page.select_option('#agenda-case', case_row['id'])
        page.select_option('#agenda-kind', 'termino')
        agenda_list = page.locator('#agenda-list')
        agenda.locator('#agenda-filter button[type=submit]').click()
        entry = agenda_list.locator('article').filter(has_text=term_title)
        expect(entry).to_have_count(1)
        expect(entry).to_contain_text(f'Término registrado · {term_date} · {case_name}')
        expect(entry).to_contain_text('Fecha registrada vencida')
        expect(entry).to_contain_text('Fecha propuesta · sin revisión de abogado')
        expect(page.locator('#agenda-overdue')).to_have_text('1')
        agenda.get_by_role('button', name=term_date + ' · 1 pendiente', exact=True).click()
        expect(page.locator('#agenda-list-label')).to_have_text('Pendientes del ' + term_date)
        expect(entry).to_be_visible()
        entry.get_by_role('button', name='Ver términos del expediente').click()
        expect(page.locator('#deadline-case')).to_have_value(case_row['id'])
        term = page.locator('#deadline-list .item').filter(has_text=term_title)
        expect(term).to_contain_text('Pendiente de revisión')
        term.get_by_role('button', name='Registrar revisión').click()
        expect(term).to_contain_text('Revisado por abogado')
        term.get_by_placeholder('Constancia de cumplimiento (mínimo 5 caracteres)').fill('Constancia de ensayo')
        with page.expect_response(lambda resp: '/rest/v1/lt6_deadlines?' in resp.url
                                  and resp.request.method == 'PATCH') as closed:
            term.get_by_role('button', name='Cerrar término').click()
        assert closed.value.ok
        expect(term.get_by_role('button', name='Cerrar término')).to_have_count(0)
        open_view('agenda')
        expect(page.locator('#agenda-overdue')).to_have_text('0')
        expect(entry).to_have_count(0)
        expect(agenda_list).to_contain_text('No hay pendientes')
        print('Agenda conectada: fecha vencida, advertencia, filtro, revisión de abogado y desaparición al cerrar con constancia.')
        today = datetime.now(ZoneInfo('America/Bogota')).date()
        board_dates = [
            ('QA vigente hoy', today, case_row['id']),
            ('QA vigente último día de la ventana', today + timedelta(days=6), case_row['id']),
            ('QA posterior a la ventana', today + timedelta(days=7), case_row['id']),
            ('QA vigente de otro expediente', today + timedelta(days=2), fixture['secondImportedCase']),
        ]
        for title, due, matter in board_dates:
            open_view('terms')
            page.select_option('#deadline-case', matter)
            page.fill('#deadline-title', title)
            page.fill('#deadline-due', due.isoformat())
            page.fill('#deadline-rule', 'Ensayo del tablero sin efecto jurídico')
            page.locator('#deadline-form button[type=submit]').click()
            expect(page.locator('#deadline-list .item').filter(has_text=title)).to_have_count(1)
        open_view('overview')
        overview = page.locator('#global-deadlines')
        expect(page.locator('#count-overdue')).to_have_text('0')
        expect(page.locator('#count-soon')).to_have_text('3')
        expect(page.locator('#count-unreviewed')).to_have_text('4')
        expect(overview.locator('.item')).to_have_count(4)
        expect(overview).to_contain_text('Posterior · '+(today+timedelta(days=7)).isoformat())
        expect(overview).not_to_contain_text('Término histórico QA')
        open_view('agenda')
        page.select_option('#agenda-case', case_row['id'])
        page.select_option('#agenda-kind', 'termino')
        page.locator('[data-agenda-scope=soon]').click()
        expect(page.locator('#agenda-soon')).to_have_text('2')
        expect(page.locator('#agenda-unreviewed')).to_have_text('3')
        expect(agenda_list.locator('article')).to_have_count(2)
        expect(agenda_list).not_to_contain_text('QA vigente de otro expediente')
        expect(agenda_list).not_to_contain_text('QA posterior a la ventana')
        expect(agenda_list).not_to_contain_text(term_title)
        open_view('terms')
        page.select_option('#deadline-case', case_row['id'])
        expect(page.locator('#deadline-list .item').filter(has_text=term_title)).to_contain_text('Cumplido')
        print('Tablero conciliado: cuatro vigentes, ventana hasta el día seis, filtro por expediente y 305 cierres excluidos.')
        open_view('tasks')
        task_filter = page.locator('#task-filter')
        expect(task_filter).to_be_visible()
        page.select_option('#task-scope', 'all')
        page.select_option('#task-status-filter', 'completada')
        page.fill('#task-query', 'Organizar constancia de ensayo')
        task_filter.get_by_role('button', name='Buscar tareas').click()
        task_row = page.locator('#task-results article')
        expect(task_row).to_have_count(1)
        expect(task_row).to_contain_text('Secretaría QA')
        task_row.get_by_role('button', name='Abrir tarea').click()
        history = page.locator('#task-history article')
        expect(history).to_have_count(3)
        expect(history.nth(0)).to_contain_text('Auxiliar QA')
        expect(history.nth(1)).to_contain_text('Reasignación a secretaría')
        expect(history.nth(2)).to_contain_text('Constancia de secretaría archivada')
        expect(history.nth(2)).to_contain_text('Versión 3 · Completada')
        print('Portal de tareas: búsqueda de la tarea cerrada y lectura del historial completo de reasignación.')
        open_view('agenda')
        hearing_panel = page.locator('#hearing-panel')
        expect(hearing_panel).to_be_visible()
        hearing_case = page.locator('#hearing-case')
        expect(hearing_case).to_be_enabled()
        hearing_case.select_option(fixture['cid'])
        page.locator('#hearing-new').click()
        expect(page.locator('#hearing-form')).to_be_visible()
        hearing_title = 'Audiencia registrada desde navegador QA'
        page.fill('#hearing-title', hearing_title)
        page.fill('#hearing-start', '2031-03-31T23:30')
        page.select_option('#hearing-responsible', fixture['account'])
        page.select_option('#hearing-citation', fixture['hearing']['citation'])
        page.fill('#hearing-note', 'Citación ficticia desde el portal')
        page.locator('#hearing-save').click()
        hearing_row = page.locator('#hearing-list article').filter(has_text=hearing_title)
        expect(hearing_row).to_have_count(1)
        expect(hearing_row).to_contain_text('2031-03-31 · 23:30 (Bogotá)')
        fits_viewport('audiencias')
        expect(page.locator('#hearing-history article')).to_have_count(1)
        with page.expect_download() as citation:
            page.locator('#hearing-history').get_by_role('button', name='Descargar citación').click()
        assert hashlib.sha256(citation.value.path().read_bytes()).hexdigest() == fixture['expected']
        page.fill('#hearing-start', '2031-04-01T00:30')
        page.fill('#hearing-note', 'Nueva fecha ficticia de audiencia')
        page.locator('#hearing-save').click()
        expect(hearing_row).to_have_count(1)
        expect(hearing_row).to_contain_text('2031-04-01 · 00:30 (Bogotá)')
        history = page.locator('#hearing-history article')
        expect(history).to_have_count(2)
        expect(history.nth(0)).to_contain_text('2031-03-31 · 23:30 (Bogotá)')
        expect(history.nth(1)).to_contain_text('Nueva fecha ficticia de audiencia')
        page.fill('#hearing-note', 'Cancelación ficticia de audiencia')
        page.locator('#hearing-cancel').click()
        expect(history).to_have_count(3)
        expect(history.nth(2)).to_contain_text('Versión 3 · Cancelada')
        expect(hearing_row).to_have_count(0)
        page.locator('#hearing-recent').click()
        expect(hearing_row).to_contain_text('Cancelada')
        hearing_row.get_by_role('button', name='Ver audiencia e historial').click()
        expect(history).to_have_count(3)
        print('Audiencia conectada: alta, citación verificada, cambio de fecha en Bogotá, cancelación y reapertura del historial.')
        open_view('documents')
        page.select_option('#document-case', case_row['id'])
        page.fill('#document-title', 'Archivo rechazado QA')
        for filename, mime, content, message in (
                ('qa-empty.pdf', 'application/pdf', b'', 'Selecciona un archivo que no esté vacío.'),
                ('qa-simple.gif', 'image/gif', b'GIF89a', 'Formato no admitido.'),
                ('qa-large.pdf', 'application/pdf', b'%PDF-'+b' '*(5*1024*1024-4), 'El archivo supera el límite de 5 MiB.')):
            page.locator('#document-file').set_input_files({'name': filename, 'mimeType': mime, 'buffer': content})
            begin_invalid = len(requests)
            page.locator('#document-form').get_by_role('button', name='Registrar y cargar').click()
            expect(page.locator('#notice')).to_contain_text(message)
            expect(page.locator('#notice')).to_have_class('error')
            assert not any(path.startswith('/storage/v1/') or path == '/rest/v1/lt6_documents'
                           for path, _ in requests[begin_invalid:])
        print('Archivos en navegador: formato, vacío y límite de tamaño explicados antes de crear un registro de carga.')
        open_view('office')
        expect(page.locator('#office-panel')).to_be_visible()
        page.select_option('#office-case', case_row['id'])
        word_bytes = synthetic_word()
        page.fill('#office-title', 'Word de ensayo demasiado grande')
        page.fill('#office-note', 'Comprobación ficticia de límite')
        page.locator('#office-file').set_input_files({
            'name': 'qa-large.docx', 'mimeType': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'buffer': b' '*((5*1024*1024)+1),
        })
        page.locator('#office-submit').click()
        expect(page.locator('#notice')).to_contain_text('El archivo supera el límite de 5 MiB.')
        expect(page.locator('#office-submit')).to_have_text('Guardar archivo')
        expect(page.locator('#office-file')).to_be_enabled()
        for stage in ('before', 'after'):
            title = 'Word de ensayo ' + stage
            page.fill('#office-title', title)
            page.select_option('#office-class', 'administrativo')
            page.fill('#office-note', 'Cotejo ficticio de recuperación desde el portal')
            page.locator('#office-file').set_input_files({
                'name': 'qa-' + stage + '.docx',
                'mimeType': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'buffer': word_bytes,
            })
            begin = len(requests)
            save = page.locator('#office-submit')
            save.click()
            expect(save).to_have_text('Reintentar guardado')
            expect(save).to_be_enabled()
            card = page.locator('#office-files article').filter(has_text=title)
            expect(card).to_have_count(0)
            expect(page.locator('#notice')).to_have_class('error')
            expect(page.locator('#notice')).to_contain_text('Reintenta el guardado')
            save.click()
            expect(page.locator('#notice')).to_have_text('Archivo guardado con su versión e historial.')
            expect(card).to_have_count(1)
            expect(card).to_contain_text('versión 1')
            files = requests[begin:]
            assert sum(item == ('/rest/v1/lt6_documents', 201) for item in files) == 1
            assert sum(item == ('/rest/v1/lt16_document_versions', 201) for item in files) == 1
            write_calls = [status for path, status in files
                           if path.startswith('/storage/v1/object/777-legaltech-v06/')
                           and path.endswith('/qa-' + stage + '.docx')]
            assert len(write_calls) == 1 and write_calls[0] in (200, 201), write_calls
            card.get_by_text('Versiones y archivos originales').click()
            with page.expect_download() as docx:
                card.get_by_role('button', name='Descargar versión 1').click()
            assert docx.value.path().read_bytes() == word_bytes
        assert not interruptions
        print('Word conectado: cortes antes y después de guardar, sin éxito prematuro, una versión y recuperación byte a byte.')
        open_view('import')
        cards = page.locator('#import-results article')
        expect(cards).to_have_count(3)
        docket = fixture['docket']
        dotted_docket = f'{docket[:5]}-{docket[5:7]}.{docket[7:9]} {docket[9:]}'
        page.fill('#import-query', dotted_docket)
        submit_search = page.locator('#import-search').get_by_role('button', name='Buscar procesos')

        def search_docket():
            with page.expect_response(lambda response: '/rest/v1/lt11_case_registry?' in response.url) as search:
                submit_search.click()
            assert search.value.ok

        search_docket()
        expect(cards).to_have_count(2)
        expect(cards.filter(has_text='Proceso importado de otra firma QA')).to_have_count(0)
        page.select_option('#import-status', 'por_buscar')
        search_docket()
        expect(cards).to_have_count(1)
        expect(cards.first).to_contain_text('Segundo expediente importado QA')
        cards.first.get_by_role('button', name='Abrir proceso').click()
        expect(page.locator('#import-detail-title')).to_contain_text('Segundo expediente importado QA')
        page.select_option('#import-status', '')
        page.fill('#import-query', docket[:-1]+'1')
        search_docket()
        expect(page.locator('#import-result-note')).to_contain_text('No hay asuntos')
        expect(page.locator('#import-detail')).to_be_hidden()
        print('Expedientes conectados: radicado con separadores, dos coincidencias, filtro, detalle y búsqueda sin resultado.')
        open_view('quality')
        quality_rows = page.locator('#quality-list article')
        expect(quality_rows).to_have_count(3)
        quality_submit = page.locator('#quality-search').get_by_role('button', name='Filtrar expedientes')
        page.select_option('#quality-filter', 'radicado_repetido')
        quality_submit.click()
        expect(quality_rows).to_have_count(2)
        for title in ('Expediente importado ficticio QA', 'Segundo expediente importado QA'):
            duplicate = quality_rows.filter(has_text=title)
            expect(duplicate).to_contain_text('Radicado compartido entre expedientes')
            duplicate.get_by_role('button', name='Revisar expediente').click()
            expect(page.locator('#quality-title')).to_have_text(title)
            expect(page.locator('#quality-facts')).to_contain_text('no identifica por sí solo un duplicado')
            page.locator('#quality-close').click()
        page.select_option('#quality-filter', 'sin_radicado')
        quality_submit.click()
        expect(quality_rows).to_have_count(1)
        quality_rows.first.get_by_role('button', name='Revisar expediente').click()
        expect(page.locator('#quality-title')).to_have_text('Expediente con radicado incompleto QA')
        expect(page.locator('#quality-facts')).to_contain_text('Radicado del informe · 99999-000')
        expect(page.locator('#quality-facts')).to_contain_text('Radicados completos · Sin completar')
        expect(page.locator('#quality-facts')).to_contain_text('No completes el radicado por inferencia.')
        page.select_option('#quality-state', 'revisar_origen')
        page.fill('#quality-locator', 'Hoja ficticia, fila 3')
        page.fill('#quality-note', 'Consultar la fuente: el radicado está incompleto')
        page.locator('#quality-confirm').check()
        page.locator('#quality-form button[type=submit]').click()
        expect(page.locator('#quality-history')).to_contain_text('radicado está incompleto')
        expect(quality_rows.first).to_contain_text('Sin radicado completo')
        page.select_option('#quality-filter', 'all')
        quality_submit.click()
        expect(quality_rows).to_have_count(3)
        print('Calidad de radicados: dos coincidencias separadas y un registro incompleto preservado tras dejar constancia.')
        qa_registry = quality_rows.filter(has_text='Expediente importado ficticio QA')
        qa_registry.get_by_role('button', name='Revisar expediente').click()
        profile = page.locator('#profile-form')
        current_profile = page.locator('#profile-current')
        expect(current_profile).to_contain_text('Todavía no se han registrado partes ni cuantía')
        page.locator('#profile-add-party').click()
        profile.get_by_label('Nombre exacto de la parte').fill('Parte ficticia original QA')
        page.select_option('#profile-amount-state', 'determinada')
        page.fill('#profile-amount', '1234.50')
        page.fill('#profile-locator', 'Hoja ficticia, fila 2')
        page.fill('#profile-note', 'Primera constancia de ensayo QA')
        page.locator('#profile-confirm').check()
        profile.get_by_role('button', name='Guardar ficha de partes y cuantía').click()
        expect(current_profile).to_contain_text('Versión 1')
        expect(current_profile).to_contain_text('COP 1234.50')

        profile.get_by_label('Nombre exacto de la parte').fill('Parte ficticia rectificada QA')
        page.fill('#profile-amount', '1250.75')
        page.fill('#profile-locator', 'Acta ficticia posterior, página 3')
        page.fill('#profile-note', 'Segunda constancia de ensayo QA')
        page.locator('#profile-confirm').check()
        profile.get_by_role('button', name='Guardar ficha de partes y cuantía').click()
        expect(current_profile).to_contain_text('Versión 2')
        page.locator('#quality-close').click()
        expect(profile).to_be_hidden()
        qa_registry.get_by_role('button', name='Revisar expediente').click()
        expect(current_profile).to_contain_text('Parte ficticia rectificada QA')
        expect(profile.get_by_label('Nombre exacto de la parte')).to_have_value('Parte ficticia rectificada QA')
        expect(page.locator('#profile-amount')).to_have_value('1250.75')
        page.get_by_text('Historial de la ficha', exact=True).click()
        history = page.locator('#profile-history article')
        expect(history).to_have_count(2)
        expect(history.nth(0)).to_contain_text('Acta ficticia posterior, página 3')
        expect(history.nth(1)).to_contain_text('Parte ficticia original QA')
        expect(history.nth(1)).to_contain_text('COP 1234.50')
        page.locator('#quality-source summary').click()
        expect(page.locator('#quality-source')).to_contain_text('Nombre sin modificar del informe QA')
        fits_viewport('ficha de expediente')
        print('Ficha conectada: alta y rectificación, reapertura, cuantía exacta, fuente original y dos versiones conservadas.')
        open_view('review-queue')
        pdf_card = page.locator('#review-queue-list article.operation-case').filter(has_text='Documento sintético para clasificar QA')
        expect(pdf_card).to_have_count(1)
        pdf_panel = pdf_card.locator('details').filter(has=page.get_by_text('Clasificación, correspondencia e historial', exact=True))
        pdf_id = fixture['imported']['id']
        for document_kind, matches_source, note in (
                ('auto', 'pendiente_cotejo', 'Primera clasificación de ensayo QA'),
                ('notificacion', 'radicado_coincide', 'Corrección de clasificación de ensayo QA')):
            pdf_panel.get_by_text('Clasificación, correspondencia e historial', exact=True).click()
            save_class = pdf_panel.get_by_role('button', name='Guardar clasificación')
            expect(save_class).to_be_disabled()
            with page.expect_download() as original:
                pdf_panel.get_by_role('button', name='Descargar y verificar PDF').click()
            assert hashlib.sha256(original.value.path().read_bytes()).hexdigest() == fixture['imported']['sha']
            expect(save_class).to_be_enabled()
            page.select_option('#classification-kind-'+pdf_id, document_kind)
            page.select_option('#classification-match-'+pdf_id, matches_source)
            page.fill('#classification-locator-'+pdf_id, 'PDF ficticio, página 1')
            page.fill('#classification-note-'+pdf_id, note)
            page.locator('#classification-confirm-'+pdf_id).check()
            save_class.click()
            expect(page.locator('#notice')).to_contain_text('Clasificación guardada')
            expect(pdf_card.locator('.operation-heading .quality-tag')).to_have_text(
                'Auto' if document_kind == 'auto' else 'Notificación')
        pdf_panel.get_by_text('Clasificación, correspondencia e historial', exact=True).click()
        revisions = pdf_panel.locator('article')
        expect(revisions).to_have_count(2)
        expect(revisions.nth(0)).to_contain_text('Auto → Notificación')
        expect(revisions.nth(1)).to_contain_text('Por clasificar → Auto')
        expect(pdf_panel).to_contain_text(fixture['imported']['sha'])
        expect(page.locator('#review-queue-with_review')).to_have_text('0')
        print('Clasificación conectada: original verificado, dos versiones con autor y SHA-256, sin registrar cotejo jurídico.')
        open_view('access')
        access_panel = page.locator('#access-report')
        expect(access_panel).to_be_visible()
        entries = page.locator('#access-list article')
        own_entries = entries.filter(has_text=fixture['email'])
        workspace_entry = own_entries.filter(has_text='Mesa de trabajo · MFA').first
        expect(workspace_entry).to_contain_text('Bogotá')
        expect(own_entries.filter(has_text='Portada · primera capa').first).to_be_visible()
        expect(entries.filter(has_text='qa-rol-3@example.invalid')).to_have_count(0)
        workspace_entry.get_by_text('Datos del registro').click()
        expect(workspace_entry).to_contain_text('Apertura de portada:')
        page.select_option('#access-stage', 'workspace_enter')
        page.locator('#access-search-button').click()
        expect(entries.filter(has_text='Portada · primera capa')).to_have_count(0)
        with page.expect_download() as audit_csv:
            page.locator('#access-download').click()
        exported = list(csv.DictReader(audit_csv.value.path().read_text(encoding='utf-8-sig').splitlines()))
        assert exported and all(row['Capa'] == 'Mesa de trabajo' for row in exported)
        assert fixture['email'] in {row['Correo'] for row in exported}
        assert 'qa-rol-3@example.invalid' not in {row['Correo'] for row in exported}
        assert all(row['Fecha UTC'] and row['Identificador'] for row in exported)

        open_view('team-access')
        directory = page.locator('#team-access-list article')
        admin_row = directory.filter(has_text=fixture['email'])
        expect(admin_row.get_by_role('button', name='Tu acceso está protegido')).to_be_disabled()
        staff = fixture['staff']
        target_email = staff['email']
        assert target_email == 'qa-rol-1@example.invalid'
        staff_page = page.context.new_page()
        staff_page.on('pageerror', lambda error: errors.append(str(error)))
        staff_page.route('**/*', forward)

        def begin_staff_login():
            staff_page.goto(origin + '/')
            expect(staff_page.locator('#gate-form')).to_be_visible()
            staff_page.fill('#gate-email', target_email)
            staff_page.fill('#gate-password', staff['password'])
            staff_page.click('#gate-submit')

        def complete_staff_login():
            expect(staff_page.locator('#login-form')).to_be_visible()
            staff_page.fill('#password', staff['password'])
            staff_page.locator('#login-form button[type=submit]').click()
            expect(staff_page.locator('#mfa-form')).to_be_visible()
            staff_page.fill('#mfa-code', code(staff))
            staff_page.locator('#mfa-form button[type=submit]').click()
            expect(staff_page.locator('#workspace')).to_be_visible()
            expect(staff_page.locator('#count-cases')).to_have_text('1')

        begin_staff_login()
        complete_staff_login()
        expect(staff_page.locator('.workspace-nav button[data-open=quality]')).to_be_hidden()
        if mobile:
            staff_page.locator('#shell-menu').click()
        staff_page.locator('.workspace-nav button[data-open=import]:visible').first.click()
        staff_cards = staff_page.locator('#import-results article')
        expect(staff_cards).to_have_count(1)
        staff_page.fill('#import-query', docket)
        staff_page.locator('#import-search').get_by_role('button', name='Buscar procesos').click()
        expect(staff_cards).to_have_count(1)
        expect(staff_cards.first).to_contain_text('Expediente importado ficticio QA')
        if mobile:
            staff_page.locator('#shell-menu').click()
        staff_page.locator('.workspace-nav button[data-open=events]:visible').first.click()
        staff_page.select_option('#event-case', fixture['cid'])
        staff_page.fill('#event-date', '2030-02-06')
        staff_page.fill('#event-summary', 'Notificación desde secretaría QA')
        staff_page.select_option('#event-evidence', fixture['hearing']['citation'])
        staff_page.get_by_role('button', name='Registrar actuación').click()
        staff_event = staff_page.locator('#event-list .item').filter(has_text='Notificación desde secretaría QA')
        expect(staff_event).to_have_count(1)
        with staff_page.expect_download() as support:
            staff_event.get_by_role('button', name='Descargar soporte').click()
        assert hashlib.sha256(support.value.path().read_bytes()).hexdigest() == fixture['expected']
        open_view('events')
        page.select_option('#event-case', fixture['cid'])
        lawyer_event = page.locator('#event-list .item').filter(has_text='Notificación desde secretaría QA')
        expect(lawyer_event.get_by_role('button', name='Descargar soporte')).to_be_visible()
        expect(page.locator('#event-list .item').filter(has_text='Notificación de prueba ficticia')).to_have_count(1)
        print('Cronología conectada: secretaría enlaza y descarga soporte, abogado ve el registro del mismo expediente.')
        if mobile:
            staff_page.locator('#shell-menu').click()
        staff_page.locator('.workspace-nav button[data-open=terms]:visible').first.click()
        staff_page.select_option('#deadline-case', fixture['cid'])
        staff_page.fill('#deadline-title', 'Propuesta vinculada desde secretaría QA')
        staff_page.locator('#deadline-notification').select_option(label='2030-02-06 · Notificación desde secretaría QA')
        expect(staff_page.locator('#deadline-origin')).to_have_attribute('required', '')
        staff_page.fill('#deadline-origin', '2030-02-07')
        staff_page.fill('#deadline-due', '2030-02-15')
        staff_page.fill('#deadline-rule', 'Ejemplo ficticio, requiere cotejo')
        staff_page.locator('#deadline-form').get_by_role('button', name='Registrar término').click()
        proposal = staff_page.locator('#deadline-list .item').filter(has_text='Propuesta vinculada desde secretaría QA')
        expect(proposal).to_contain_text('Fecha base propuesta: 2030-02-07')
        expect(proposal).to_contain_text('Notificación: 2030-02-06')
        expect(proposal).to_contain_text('Responsable: Abogado QA')
        expect(proposal).to_contain_text('Pendiente de revisión')
        expect(proposal.get_by_role('button', name='Registrar revisión')).to_have_count(0)
        expect(proposal.get_by_role('button', name='Cerrar término')).to_have_count(0)
        with staff_page.expect_download() as term_support:
            proposal.get_by_role('button', name='Descargar soporte').click()
        assert hashlib.sha256(term_support.value.path().read_bytes()).hexdigest() == fixture['expected']
        assistant = fixture['assistant']
        open_view('team')
        page.select_option('#member-case', fixture['cid'])
        page.select_option('#member-user', assistant['id'])
        page.locator('#member-form button[type=submit]').click()
        expect(page.locator('#member-list')).to_contain_text('Auxiliar QA')
        open_view('tasks')
        page.locator('#task-new').click()
        page.select_option('#task-case', fixture['cid'])
        page.select_option('#task-class', 'administrativo')
        page.select_option('#task-assignee', assistant['id'])
        handoff_title = 'Cotejar notificación de secretaría en relevo QA'
        page.fill('#task-title', handoff_title)
        page.fill('#task-description', 'Contrastar el soporte de la actuación notificada el 2030-02-06')
        page.fill('#task-due', '2030-02-15')
        page.fill('#task-note', 'El abogado asignó el cotejo ficticio')
        page.locator('#task-save').click()
        expect(page.locator('#task-history article').first).to_contain_text('Auxiliar QA')

        assistant_page = page.context.new_page()
        assistant_page.on('pageerror', lambda error: errors.append(str(error)))
        assistant_page.route('**/*', forward)
        assistant_page.goto(origin + '/')
        assistant_page.fill('#gate-email', assistant['email'])
        assistant_page.fill('#gate-password', assistant['password'])
        assistant_page.click('#gate-submit')
        expect(assistant_page.locator('#login-form')).to_be_visible()
        assistant_page.fill('#password', assistant['password'])
        assistant_page.locator('#login-form button[type=submit]').click()
        expect(assistant_page.locator('#mfa-form')).to_be_visible()
        assistant_page.fill('#mfa-code', code(assistant))
        assistant_page.locator('#mfa-form button[type=submit]').click()
        expect(assistant_page.locator('#count-cases')).to_have_text('1')

        def open_aux(view):
            if mobile:
                assistant_page.locator('#shell-menu').click()
            assistant_page.locator(f'.workspace-nav button[data-open={view}]:visible').first.click()

        open_aux('events')
        expect(assistant_page.locator('#event-list')).to_contain_text('Notificación desde secretaría QA')
        with assistant_page.expect_download() as handoff_support:
            assistant_page.locator('#event-list .item').filter(has_text='Notificación desde secretaría QA').get_by_role('button', name='Descargar soporte').click()
        assert hashlib.sha256(handoff_support.value.path().read_bytes()).hexdigest() == fixture['expected']
        open_aux('tasks')
        assigned_task = assistant_page.locator('#task-results article').filter(has_text=handoff_title)
        expect(assigned_task).to_contain_text('Pendiente')
        assigned_task.get_by_role('button', name='Abrir tarea').click()
        assistant_page.select_option('#task-state', 'completada')
        assistant_page.fill('#task-note', 'Auxiliar cotejó el PDF de secretaría en el ensayo')
        assistant_page.locator('#task-save').click()
        expect(assistant_page.locator('#task-history article').last).to_contain_text('Versión 2 · Completada')

        open_view('tasks')
        page.select_option('#task-scope', 'all')
        page.select_option('#task-status-filter', 'completada')
        page.fill('#task-query', handoff_title)
        page.locator('#task-filter').get_by_role('button', name='Buscar tareas').click()
        page.locator('#task-results article').filter(has_text=handoff_title).get_by_role('button', name='Abrir tarea').click()
        expect(page.locator('#task-history article').last).to_contain_text('Auxiliar cotejó el PDF de secretaría en el ensayo')

        page.locator('#workspace-refresh').click()
        open_view('terms')
        page.select_option('#deadline-case', fixture['cid'])
        reviewed_proposal = page.locator('#deadline-list .item').filter(has_text='Propuesta vinculada desde secretaría QA')
        expect(reviewed_proposal).to_contain_text('Pendiente de revisión')
        reviewed_proposal.get_by_role('button', name='Registrar revisión').click()
        expect(reviewed_proposal).to_contain_text('Revisado por abogado')
        staff_page.locator('#workspace-refresh').click()
        expect(proposal).to_contain_text('Revisado por abogado')
        expect(proposal.get_by_role('button', name='Cerrar término')).to_have_count(0)
        reviewed_proposal.get_by_text('Historial de fechas', exact=True).click()
        reviewed_proposal.get_by_label('Nueva fecha base').fill('2030-02-08')
        reviewed_proposal.get_by_label('Nuevo vencimiento propuesto').fill('2030-02-16')
        reviewed_proposal.get_by_label('Motivo de la rectificación').fill('Nueva constancia cotejada para este ensayo ficticio')
        reviewed_proposal.get_by_role('button', name='Guardar rectificación').click()
        expect(reviewed_proposal).to_contain_text('2030-02-16')
        expect(reviewed_proposal).to_contain_text('Pendiente de revisión')
        expect(reviewed_proposal).not_to_contain_text('Revisado por abogado')
        expect(reviewed_proposal).to_have_count(1)
        reviewed_proposal.get_by_text('Historial de fechas', exact=True).click()
        expect(reviewed_proposal).to_contain_text('Vencimiento: 2030-02-15 → 2030-02-16')
        expect(reviewed_proposal).to_contain_text('La revisión anterior quedó sin efecto.')
        staff_page.locator('#workspace-refresh').click()
        expect(proposal).to_contain_text('Pendiente de revisión')
        expect(proposal).to_contain_text('Fecha base propuesta: 2030-02-08')
        proposal.get_by_text('Historial de fechas', exact=True).click()
        expect(proposal).to_contain_text('Nueva constancia cotejada para este ensayo ficticio')
        expect(proposal.get_by_role('button', name='Guardar rectificación')).to_have_count(0)
        expect(proposal.get_by_role('button', name='Registrar revisión')).to_have_count(0)
        reviewed_proposal.get_by_role('button', name='Registrar revisión').click()
        expect(reviewed_proposal).to_contain_text('Revisado por abogado')
        reviewed_proposal.get_by_placeholder('Constancia de cumplimiento (mínimo 5 caracteres)').fill('Constancia de cierre revisada en el ensayo')
        reviewed_proposal.get_by_role('button', name='Cerrar término').click()
        expect(reviewed_proposal).to_contain_text('Cumplido')
        expect(reviewed_proposal).to_contain_text('Constancia de cierre revisada en el ensayo')
        expect(reviewed_proposal.get_by_role('button', name='Guardar rectificación')).to_have_count(0)
        print('Término conectado: rectificación devuelve el término a revisión, conserva fechas anteriores y no amplía permisos.')
        page.select_option('#tc-case', fixture['cid'])
        old_proposal = page.locator('#tc-history article').filter(has_text='Reposición ficticia que cruza el festivo nuevo')
        old_proposal.get_by_role('button', name='Abrir propuesta').click()
        expect(page.locator('#tc-detail')).to_contain_text('Calendario anterior')
        expect(page.locator('#tc-detail')).to_contain_text('2026-07-15')
        expect(page.locator('#tc-detail').get_by_role('button', name='Aprobar e incorporar a la agenda')).to_have_count(0)
        page.fill('#tc-title', 'Cotejo ficticio del festivo de Chiquinquirá')
        page.fill('#tc-court', 'Juzgado civil ficticio QA')
        page.fill('#tc-base', '2026-07-10')
        page.fill('#tc-days', '3')
        page.fill('#tc-basis', 'CGP artículos 118 y 318')
        page.fill('#tc-trigger', 'Constancia ficticia del viernes 10 de julio')
        page.fill('#tc-calendar-note', 'Ejemplo sin cierres adicionales')
        page.locator('#tc-scope').check()
        page.locator('#tc-calendar').check()
        page.get_by_role('button', name='Calcular y explicar el resultado').click()
        expect(page.locator('#tc-preview h3')).to_have_text('2026-07-16')
        page.locator('#tc-preview summary').click()
        expect(page.locator('#tc-preview tr').filter(has_text='2026-07-13')).to_contain_text('Chiquinquirá')
        print('Calendario conectado: el festivo aparece en el cómputo y un borrador anterior queda sin opción de aprobar.')
        page.get_by_text('Consultar avisos oficiales de cierre', exact=True).click()
        notice_form = page.locator('#tc-notices-form')
        closure_notices = page.locator('#tc-notices-result')
        def consult_closures(office, start, end):
            notice_form.locator('#tc-notices-office').fill(office)
            notice_form.locator('#tc-notices-from').fill(start)
            notice_form.locator('#tc-notices-to').fill(end)
            notice_form.get_by_role('button', name='Buscar avisos').click()
            expect(closure_notices).to_contain_text('Cobertura parcial')

        consult_closures('087584003004', '2026-09-15', '2026-09-18')
        expect(closure_notices).to_contain_text('Suspensión con excepciones')
        expect(closure_notices.get_by_role('link', name='CSJATA26-232')).to_be_visible()
        consult_closures('087584003002', '2026-09-15', '2026-09-18')
        expect(closure_notices).to_contain_text('No hay coincidencias')
        consult_closures('080013333004', '2026-09-18', '2026-09-21')
        expect(closure_notices.get_by_role('link', name='CSJATA26-235')).to_have_count(2)
        expect(closure_notices).to_contain_text('Cierre físico sin suspensión')
        consult_closures('', '2026-11-17', '2026-11-17')
        expect(closure_notices).to_contain_text('Terminación de la suspensión')
        expect(closure_notices.get_by_role('link', name='PCSJA26-12615')).to_have_count(0)
        expect(page.locator('#tc-preview h3')).to_have_text('2026-07-16')
        expect(page.locator('#tc-closures fieldset')).to_have_count(0)
        print('Avisos por despacho: consulta en navegador, alcance exacto y propuesta intacta.')
        open_view('team')
        page.select_option('#member-case', fixture['cid'])
        page.locator('#member-list .item').filter(has_text='Auxiliar QA').get_by_role('button', name='Retirar acceso').click()
        expect(page.locator('#member-list')).not_to_contain_text('Auxiliar QA')
        assistant_page.locator('#workspace-refresh').click()
        expect(assistant_page.locator('#count-cases')).to_have_text('0')
        staff_page.locator('#workspace-refresh').click()
        expect(staff_page.locator('#count-cases')).to_have_text('1')
        expect(proposal).to_contain_text('Cumplido')
        assistant_page.locator('#logout').click()
        expect(assistant_page.locator('#gate-form')).to_be_visible()
        assistant_page.close()
        print('Relevo conectado: secretaría registra, auxiliar coteja y documenta, abogado revisa y retira acceso del auxiliar sin afectar a secretaría.')
        open_view('team-access')
        account_row = directory.filter(has_text=target_email)
        expect(account_row).to_contain_text('Habilitado')
        dialog = page.locator('#team-access-dialog')
        for active, note, state, label in (
                (False, 'Suspensión de cuenta ficticia para auditoría', 'Desactivado', 'Acceso desactivado'),
                (True, 'Reactivación de cuenta ficticia para auditoría', 'Habilitado', 'Acceso habilitado')):
            account_row.get_by_role('button', name='Gestionar acceso').click()
            expect(dialog).to_contain_text(target_email)
            page.locator('#team-access-active').set_checked(active)
            page.fill('#team-access-note', note)
            page.locator('#team-access-confirm').check()
            dialog.get_by_role('button', name='Guardar estado').click()
            expect(dialog).to_be_hidden()
            expect(account_row).to_contain_text(state)
            change = page.locator('#team-access-history article').filter(has_text=note)
            expect(change).to_contain_text(label)
            expect(change).to_contain_text(target_email)
            expect(change).to_contain_text('Responsable · Abogado QA · ' + fixture['email'])
            if not active:
                staff_page.locator('#workspace-refresh').click()
                expect(staff_page.locator('#count-cases')).to_have_text('0')
                begin_staff_login()
                expect(staff_page.locator('#gate-notice')).to_contain_text('no tiene acceso vigente')
                expect(staff_page.locator('#login-form')).to_have_count(0)
            else:
                begin_staff_login()
                complete_staff_login()
                staff_page.locator('#logout').click()
                expect(staff_page.locator('#gate-form')).to_be_visible()
        begin_staff_login()
        expect(staff_page.locator('#login-form')).to_be_visible()
        staff_page.reload()
        expect(staff_page.locator('#gate-form')).to_be_visible()
        expect(staff_page.locator('#login-form')).to_have_count(0)
        staff_page.close()
        print('Cuenta conectada: suspensión corta acceso a datos y bloquea reingreso, reactivación exige ambas capas.')
        expect(page.locator('#team-access-history article')).to_have_count(2)
        print('Administración conectada: dos capas y horas en el informe, CSV filtrado, suspensión y reactivación con autor y motivo.')
        page.locator('#logout').click()
        expect(page.locator('#gate-form')).to_be_visible()
        assert not errors and not prevented, (errors, prevented)
        print(f'Navegador del portal a {width} px con servicios reales locales: dos accesos, código TOTP, expediente asignado, alta de cliente y expediente con validación de campos, y cierre.')
    finally:
        closing = True
        browser.close()
