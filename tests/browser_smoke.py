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
    for page in range(1, 4):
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
        page.add_init_script("""localStorage.setItem('socsci-settings-storage', JSON.stringify({version:0,state:{enablePdfScanning:false}}))""")
        page_errors = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        url = f"http://127.0.0.1:{server.server_port}/"
        page.goto(url)
        expect(page.get_by_role("heading", name="Your Books")).to_be_visible()
        print("Dashboard rendered", flush=True)
        page.locator('input[type=file]').first.set_input_files(pdf)
        expect(page.locator(".react-pdf__Page canvas").first).to_be_visible(timeout=15000)
        page.keyboard.press("ArrowRight")
        expect(page.locator('.react-pdf__Page[data-page-number="2"] canvas')).to_be_visible(timeout=10000)
        page.reload()
        page.get_by_role("heading", name=pdf.name).click()
        expect(page.locator('.react-pdf__Page[data-page-number="2"] canvas')).to_be_visible(timeout=10000)
        print("PDF imported, navigated, and reopened on saved page", flush=True)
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
        assert not page_errors, page_errors
        print("EPUB position persisted across reload and navigation", flush=True)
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
