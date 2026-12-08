import json
import os
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect
from reportlab.pdfgen import canvas

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

with TemporaryDirectory() as tmp:
    pdf = Path(tmp) / "review-sample.pdf"
    book = canvas.Canvas(str(pdf))
    for page in range(1, 13):
        book.drawString(65, 750, f"ActiveReader smoke test PDF page {page}. This sample has selectable text.")
        book.showPage()
    book.save()
    epub = Path(tmp) / "review-sample.epub"
    with ZipFile(epub, "w") as archive:
        files = {
            "mimetype": "application/epub+zip",
            "META-INF/container.xml": '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
            "book.opf": '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">active-reader-review</dc:identifier><dc:title>Review Sample</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>',
            "nav.xhtml": '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="one.xhtml">Chapter One</a></li><li><a href="two.xhtml">Chapter Two</a></li></ol></nav></body></html>',
            "one.xhtml": '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter One</title></head><body><h1>Chapter One</h1><p>' + ('A short sentence for this EPUB reading check. ' * 20) + '</p></body></html>',
            "two.xhtml": '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter Two</title></head><body><h1>Chapter Two</h1><p>' + ('A different sentence for this EPUB reading check. ' * 20) + '</p></body></html>',
        }
        for name, data in files.items():
            archive.writestr(name, data)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory="dist"))
    Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or shutil.which("chromium"), args=["--no-sandbox"])
        page = browser.new_page(viewport={'width': 1280, 'height': 1000})
        page.add_init_script("""localStorage.setItem('socsci-settings-storage', JSON.stringify({version:0,state:{enablePdfScanning:false,syncId:'legacy-key',enablePeriodicCheckpoints:false}}))""")
        page_errors = []
        firestore_requests = []
        unload_violations = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.on('console', lambda message: unload_violations.append(message.text) if 'Permissions policy violation: unload' in message.text else None)
        page.on("request", lambda request: firestore_requests.append(request.url) if 'firestore.googleapis.com' in request.url else None)
        url = f"http://127.0.0.1:{server.server_port}/"
        page.goto(url)
        expect(page.get_by_role("heading", name="Your Books")).to_be_visible()
        print("Dashboard rendered", flush=True)
        page.locator('input[type=file]').first.set_input_files(pdf)
        expect(page.locator(".react-pdf__Page canvas").first).to_be_visible(timeout=15000)
        # The neighbouring canvas is rendered before navigation and reused.
        cached_canvas = page.locator('.react-pdf__Page[data-page-number="2"] canvas')
        expect(cached_canvas).to_have_count(1, timeout=10000)
        cached_canvas.evaluate("canvas => { canvas.dataset.cached = 'yes' }")
        page.keyboard.press("ArrowRight")
        expect(page.locator('.react-pdf__Page[data-page-number="2"] canvas')).to_be_visible(timeout=10000)
        expect(cached_canvas).to_have_attribute('data-cached', 'yes')
        page.get_by_role('button', name='Show reader controls').click()
        slider = page.get_by_role('slider', name='Page slider')
        expect(slider).to_have_value('2')
        slider.press('End')
        expect(page.locator('.react-pdf__Page[data-page-number="12"] canvas')).to_be_visible(timeout=10000)
        slider.press('Home')
        expect(page.locator('.react-pdf__Page[data-page-number="1"] canvas')).to_be_visible(timeout=10000)
        bounds = slider.bounding_box()
        page.mouse.move(bounds['x'] + 12, bounds['y'] + bounds['height'] / 2)
        page.mouse.down()
        page.mouse.move(bounds['x'] + bounds['width'] * .7, bounds['y'] + bounds['height'] / 2, steps=10)
        page.mouse.up()
        page.wait_for_function("() => Number(JSON.parse(localStorage.getItem('socsci-storage')).state.library[0].progress) > 5")
        page.get_by_role('button', name='Go to page').click()
        page.get_by_role('spinbutton', name='Page number').fill('4')
        page.get_by_role('button', name='Go', exact=True).click()
        expect(page.locator('.react-pdf__Page[data-page-number="4"] canvas')).to_be_visible(timeout=10000)
        expect(slider).to_have_value('4')
        page.reload()
        page.get_by_role("heading", name=pdf.name).click()
        expect(page.locator('.react-pdf__Page[data-page-number="4"] canvas')).to_be_visible(timeout=10000)
        assert not firestore_requests, 'Legacy sync key started unauthenticated Firestore requests'
        print("PDF canvas reuse, Zen drag/keyboard slider, go-to-page, saved position and offline legacy key passed", flush=True)
        page.goto(url)
        page.locator('input[type=file]').first.set_input_files(epub)
        expect(page.frame_locator("#epub-viewer iframe").first.get_by_role("heading", name="Chapter One")).to_be_visible(timeout=15000)
        print("EPUB imported and first chapter rendered", flush=True)
        read_location = """() => JSON.parse(localStorage.getItem('socsci-storage')).state.library.find(book => book.format === 'EPUB').epubLocation"""
        initial = page.wait_for_function(f"() => ({read_location})() || false").json_value()
        page.keyboard.press("ArrowRight")
        saved = page.wait_for_function(f"initial => {{ const location = ({read_location})(); return location && location !== initial ? location : false; }}", arg=initial).json_value()
        assert saved.startswith("epubcfi("), saved
        expect(page.frame_locator("#epub-viewer iframe").first.get_by_role("heading", name="Chapter Two")).to_be_visible(timeout=10000)
        page.reload()
        page.get_by_role("heading", name=epub.name).click()
        expect(page.frame_locator("#epub-viewer iframe").first.get_by_role("heading", name="Chapter Two")).to_be_visible(timeout=15000)
        expect(page.get_by_text("Loading EPUB...")).to_have_count(0, timeout=15000)
        page.keyboard.press("ArrowLeft")
        expect(page.frame_locator("#epub-viewer iframe").first.get_by_role("heading", name="Chapter One")).to_be_visible(timeout=10000)
        page.wait_for_function(f"initial => ({read_location})() === initial", arg=initial)
        epub_slider = page.get_by_role('slider', name='Reading progress slider')
        expect(epub_slider).to_be_enabled(timeout=15000)
        epub_slider.press('End')
        expect(page.frame_locator('#epub-viewer iframe').first.get_by_role('heading', name='Chapter Two')).to_be_visible(timeout=10000)
        epub_slider.press('Home')
        expect(page.frame_locator('#epub-viewer iframe').first.get_by_role('heading', name='Chapter One')).to_be_visible(timeout=10000)
        assert not page_errors, page_errors
        assert not unload_violations, unload_violations
        print("EPUB position persisted and keyboard slider jumped to both ends", flush=True)
        normal = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, service_workers='block')
        normal.on('pageerror', lambda error: page_errors.append(str(error)))
        normal.add_init_script("""localStorage.setItem('socsci-settings-storage', JSON.stringify({version:0,state:{zenMode:false,enablePdfScanning:false,enablePeriodicCheckpoints:false,manualChapterMode:true}}))""")
        normal.goto(url)
        normal.locator('input[type=file]').first.set_input_files(pdf)
        expect(normal.locator('.react-pdf__Page[data-page-number="1"] canvas')).to_be_visible(timeout=15000)
        mobile_slider = normal.get_by_role('slider', name='Page slider')
        expect(mobile_slider).to_be_visible()
        normal.get_by_title('Dark Mode').click()
        expect(normal.locator('.pdf-dark-mode')).to_be_visible()
        normal.get_by_title('Light Mode').click()
        expect(normal.locator('.pdf-dark-mode')).to_have_count(0)
        mobile_bounds = mobile_slider.bounding_box()
        normal.touchscreen.tap(mobile_bounds['x'] + mobile_bounds['width'] * .6, mobile_bounds['y'] + mobile_bounds['height'] / 2)
        normal.wait_for_function("() => JSON.parse(localStorage.getItem('socsci-storage')).state.library[0].progress > 4")
        mobile_page = int(mobile_slider.input_value())
        expect(normal.locator(f'.react-pdf__Page[data-page-number="{mobile_page}"] canvas')).to_be_visible(timeout=10000)
        assert normal.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        assert not page_errors, page_errors
        normal.close()
        print('Normal PDF reader mobile touch slider and fitted layout passed', flush=True)
        phone = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, service_workers="block")
        phone.on("pageerror", lambda error: page_errors.append(str(error)))
        phone.add_init_script("""localStorage.setItem('socsci-settings-storage', JSON.stringify({version:0,state:{geminiApiKey:'test-only',enableAutoFallback:false,enablePdfScanning:false,imageGenProvider:'NONE'}}))""")
        responses = [200, 503, 200]
        def provider(route):
            status = responses.pop(0)
            activity = {"quiz":[{"question":"First question?", "options":["First","Second"],"answer":"A"},{"question":"Next question?", "options":["Alpha","Beta"],"answer":"Beta"}]}
            content = "{}" if len(responses) == 2 else json.dumps(activity)
            payload = {"candidates":[{"content":{"parts":[{"text":content}],"role":"model"},"finishReason":"STOP"}]} if status == 200 else {"error":{"message":"Unavailable","code":503}}
            route.fulfill(status=status, content_type="application/json", body=json.dumps(payload))
        phone.route("https://generativelanguage.googleapis.com/**", provider)
        phone.goto(url)
        phone.locator('input[type=file]').first.set_input_files(epub)
        expect(phone.frame_locator("#epub-viewer iframe").first.get_by_role("heading", name="Chapter One")).to_be_visible(timeout=15000)
        phone.get_by_title("Generate AI Activities").click()
        expect(phone.get_by_role("alert")).to_contain_text("no usable activities")
        phone.get_by_role("button", name="Retry generation").click()
        phone.get_by_role("button",name="First",exact=True).click()
        phone.get_by_role("button",name="Next",exact=True).click()
        expect(phone.get_by_text("Next question?",exact=True)).to_be_visible()
        phone.get_by_role("button",name="Previous activity").click()
        expect(phone.get_by_role("button",name="First",exact=True)).to_be_disabled()
        assert not responses
        assert phone.evaluate("JSON.parse(localStorage.getItem('socsci-storage')).state.favorites.length") == 2
        assert phone.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        assert not page_errors, page_errors
        print("Mobile AI malformed response, manual retry, 503 retry, saved activities, and question navigation passed", flush=True)
        scan = Path(tmp) / 'scan.pdf'
        blank = canvas.Canvas(str(scan))
        blank.rect(20, 30, 200, 300, fill=True)
        blank.showPage()
        blank.save()
        fallback = browser.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, service_workers='block')
        fallback.add_init_script("""localStorage.setItem('socsci-settings-storage', JSON.stringify({version:0,state:{geminiApiKey:'test-auto-key',geminiModel:'gemini-2.5-flash',enableAutoFallback:true,manualChapterMode:true,enablePdfScanning:false,imageGenProvider:'NONE'}}))""")
        fallback.on('pageerror', lambda error: page_errors.append(str(error)))
        fallback_calls = []
        pawan_calls = []
        fallback.route('https://api.pawan.krd/**', lambda route: (pawan_calls.append(route.request.url), route.abort()))
        def gemini_fallback_provider(route):
            req = route.request
            assert req.headers.get('x-goog-api-key') == 'test-auto-key'
            assert 'test-auto-key' not in req.url
            if req.method == 'GET':
                fallback_calls.append('list')
                route.fulfill(json={'models':[{'name':'models/gemini-3.5-flash-lite','supportedGenerationMethods':['generateContent']},{'name':'models/gemini-3.1-flash-lite','supportedGenerationMethods':['generateContent']},{'name':'models/gemini-3.8-flash-tts','supportedGenerationMethods':['generateContent']}]})
                return
            data = req.post_data_json
            parts = data['contents'][0]['parts']
            current_model = req.url.split('/models/')[1].split(':')[0]
            fallback_calls.append(current_model)
            if current_model == 'gemini-3.5-flash-lite':
                route.fulfill(status=503, json={'error':{'code':503,'message':'The service is overloaded'}})
                return
            assert current_model == 'gemini-3.1-flash-lite'
            if '"ok":true' in parts[0]['text']:
                assert len(parts) == 1
                result = {'ok': True}
            else:
                assert parts[1]['inlineData']['mimeType'] == 'image/jpeg' and parts[1]['inlineData']['data']
                result = {'quiz':[{'question':'Which shape is drawn?', 'options':['Rectangle','Circle'],'answer':'Rectangle'}]}
            route.fulfill(json={'candidates':[{'content':{'parts':[{'text':json.dumps(result)}]},'finishReason':'STOP'}]})
        fallback.route('https://generativelanguage.googleapis.com/**', gemini_fallback_provider)
        fallback.goto(url)
        fallback.locator('input[type=file]').first.set_input_files(scan)
        expect(fallback.locator('.react-pdf__Page canvas').first).to_be_visible(timeout=15000)
        assert not fallback_calls
        fallback.get_by_role('button',name='Generate AI Activities').click()
        expect(fallback.get_by_text('Which shape is drawn?',exact=True)).to_be_visible(timeout=20000)
        assert fallback_calls == ['gemini-3.5-flash-lite','gemini-3.5-flash-lite','list','gemini-3.1-flash-lite'], fallback_calls
        assert not pawan_calls, pawan_calls
        fallback.get_by_role('button',name='Close activities').click()
        fallback.get_by_role('button', name='Show reader controls').click()
        fallback.get_by_role('button', name='Back to library').click()
        fallback.get_by_role('button',name='Settings',exact=True).click()
        expect(fallback.get_by_label('Gemini model')).to_have_value('auto')
        fallback.get_by_role('button',name='Test Gemini connection').click()
        expect(fallback.get_by_text('Connection verified. Gemini generated valid JSON using gemini-3.1-flash-lite.')).to_be_visible(timeout=15000)
        fallback.get_by_role('button',name='Load available models').click()
        expect(fallback.get_by_text('2 text/vision models listed.',exact=False)).to_be_visible(timeout=10000)
        fallback.get_by_label('Gemini model').select_option('gemini-3.1-flash-lite')
        fallback.get_by_role('button',name='Save Changes').click()
        assert fallback.evaluate("JSON.parse(localStorage.getItem('socsci-settings-storage')).state.geminiModel") == 'gemini-3.1-flash-lite'
        assert not pawan_calls and not page_errors, (pawan_calls, page_errors)
        print('Gemini legacy model migration, repeated 503, same-key vision fallback, settings connection test, and no unconfigured provider traffic passed', flush=True)
        fallback.close()
        # Configure a fresh session so the persisted settings are loaded before mounting.
        scanner = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, service_workers='block')
        scanner.add_init_script("""localStorage.setItem('socsci-settings-storage', JSON.stringify({version:0,state:{visionProvider:'COSMOSRP',manualChapterMode:true,enablePdfScanning:false,imageGenProvider:'NONE'}}))""")
        scanner.on('pageerror', lambda error: page_errors.append(str(error)))
        calls = []
        def vision(route):
            parts = route.request.post_data_json["messages"][0]["content"]
            assert '"quiz"' in parts[0]['text'] and parts[1]['image_url']['url'].startswith('data:image/jpeg;base64,')
            calls.append(1)
            route.fulfill(json={"choices":[{"message":{"content":json.dumps({"quiz":[{"question":"Which shape?", "options":["Square","Circle"],"answer":"Square"}],"short_summary":"A square has four sides."})}}]})
        scanner.route('https://api.pawan.krd/**', vision)
        scanner.goto(url)
        scanner.locator('input[type=file]').first.set_input_files(scan)
        expect(scanner.locator(".react-pdf__Page canvas").first).to_be_visible()
        scanner.get_by_role('button',name='Generate AI Activities').dblclick()
        expect(scanner.get_by_text("Which shape?",exact=True)).to_be_visible(timeout=15000)
        assert calls == [1]
        assert scanner.evaluate("JSON.parse(localStorage.getItem('socsci-storage')).state.favorites.length") == 2
        assert not page_errors, page_errors
        print("Scanned PDF mobile vision generation, duplicate click protection, quiz and summary persistence passed", flush=True)
        browser.close()
    server.shutdown()
