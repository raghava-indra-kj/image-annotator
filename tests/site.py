"""Static multi-page site and toolbar regression tests (Playwright Chromium)."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse
from PIL import Image
import base64, re, os, shutil

root = Path(__file__).resolve().parents[1]
output = root / 'tests/output'
output.mkdir(exist_ok=True)

def data_uri(path, mime):
    return 'data:' + mime + ';base64,' + base64.b64encode(path.read_bytes()).decode()

# Network and file navigation are blocked in the container. Inline the exact static
# assets only for browser rendering, and verify relative links against disk.
site = root / 'docs'
home = (site / 'index.html').read_text()
editor = (root / 'docs/app/index.html').read_text()
for href in re.findall(r'(?:href|src)="([^"]+)"', home):
    if href.startswith('./'):
        assert (site / href).is_file(), href
assert '../index.html' in editor
assert (site / 'index.html').is_file()
assert len(re.findall(r'href="\./app/index.html"', home)) == 4
mock = (root / 'tests/idb-double.js').read_text()
# Render a real, locally authored example website rather than a fabricated editor mockup.
# The fixture is illustrative only and does not populate a visitor's image library.
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or None, headless=True, args=['--no-sandbox'])
    demo = browser.new_page(viewport={'width': 1200, 'height': 760}, device_scale_factor=1)
    demo.set_content((root / 'tests/fixtures/demo-website.html').read_text())
    demo.evaluate('document.fonts.ready')
    demo_path = output / 'demo-website.png'
    demo.screenshot(path=str(demo_path))
    new_chat = demo.locator('.new-chat').bounding_box()
    attach = demo.locator('.attach-btn').bounding_box()
    send = demo.locator('.send-btn').bounding_box()
    image = {'src': data_uri(demo_path, 'image/png'), 'name': 'chatgpt-ui.png', 'width': 1200, 'height': 760}
    def region(number, box, comment, color, padding=5):
        return {'id': number, 'mark': {'type': 'rect', 'start': {'x': box['x']-padding, 'y': box['y']-padding}, 'end': {'x': box['x']+box['width']+padding, 'y': box['y']+box['height']+padding}}, 'comment': comment, 'color': color}
    legacy = {'image': image, 'annotations': [
        region(1, new_chat, 'Give New chat a subtle background so it stands out.', '#6844d4', 3),
        region(2, attach, 'Add a tooltip to the plus icon: Attach files.', '#07897e'),
        region(3, send, 'Increase the send button to 44px for easier clicking.', '#2b6ee7'),
    ], 'nextId': 4, 'edited': True}
    demo.close()
    page = browser.new_page(viewport={'width': 1536, 'height': 864})
    errors = []; page.on('pageerror', lambda error: errors.append(str(error)))
    page.evaluate(mock, {'current': legacy})
    page.set_content(editor)
    expect(page.locator('.annotation-artboard img')).to_be_visible()
    expect(page.locator('.note-card')).to_have_count(3)
    workspace = page.get_by_role('toolbar', name='Workspace controls')
    drawing = page.get_by_role('toolbar', name='Drawing tools')
    for label in ['Collapse image library', 'Toggle annotations panel', 'Keyboard shortcuts', 'Zoom out', 'Zoom in', 'Fit image to view']:
        expect(workspace.get_by_role('button', name=label, exact=True)).to_be_visible()
        assert drawing.get_by_role('button', name=label, exact=True).count() == 0
    for label in ['Select tool', 'Pan tool', 'Pin tool', 'Region tool', 'Draw tool', 'Marker color', 'Undo', 'Redo']:
        expect(drawing.get_by_role('button', name=label, exact=True)).to_be_visible()
    assert page.locator('button[title],input[title],a[title]').count() == 0
    assert page.locator('button:not([data-tooltip])').count() == 0
    for label, text in [('Collapse image library','Collapse image library (B)'), ('Pin tool', 'Pin (P)'), ('Copy Prompt', 'Copy Prompt'), ('Undo', 'Undo (Ctrl/⌘ Z)')]:
        control=page.get_by_role('button',name=label,exact=True)
        control.hover(force=True)
        tip=page.get_by_role('tooltip');expect(tip).to_have_text(text)
        b=tip.bounding_box(); assert b['x']>=0 and b['x']+b['width']<=1536 and b['y']>=0 and b['y']+b['height']<=864, b
        page.mouse.move(800,20);expect(tip).to_have_count(0)
    # Focus-visible tooltips and escape dismissal.
    page.keyboard.press('Tab')
    page.get_by_role('button',name='Keyboard shortcuts').focus()
    expect(page.get_by_role('tooltip')).to_have_text('Keyboard shortcuts (?)')
    page.keyboard.press('Escape');expect(page.get_by_role('tooltip')).to_have_count(0)
    page.get_by_role('button',name='Keyboard shortcuts').click()
    d=page.get_by_role('dialog');expect(d).to_be_visible();d.get_by_role('button',name='Close dialog').hover();expect(page.get_by_role('tooltip')).to_have_text('Close');d.get_by_role('button',name='Close dialog').click()
    page.mouse.move(800,20);page.locator('.workspace-controls').evaluate('(el)=>document.activeElement.blur()'); page.wait_for_timeout(200)
    page.screenshot(path=str(output/'editor-preview.png'))
    # Keep compact toolbar within mobile viewport, separate from the logo rail.
    for width,height in [(390,844),(320,700),(1024,768)]:
        page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(100)
        for el in [workspace,drawing]:
            b=el.bounding_box();assert b['x']>=0 and b['x']+b['width']<=width+1, (width,b)
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        if width==320:
            logo=page.locator('.brand-logo').bounding_box();b=workspace.bounding_box();assert b['x']>=logo['x']+logo['width'],(logo,b)
            page.screenshot(path=str(output/'editor-mobile.png'))
    assert not errors,errors
    # Capture exact application screenshot, not an invented mockup.
    Image.open(output/'editor-preview.png').convert('RGB').save(site/'landing/preview.webp',quality=88,method=6)
    shutil.copy2(site/'landing/preview.webp',root/'source/public/landing/preview.webp')
    rendered=home.replace('./landing/logo.png', data_uri(site/'landing/logo.png','image/png')).replace('./landing/preview.webp',data_uri(site/'landing/preview.webp','image/webp'))
    page2=browser.new_page(viewport={'width':1440,'height':900});page2.set_content(rendered)
    expect(page2.locator('h1')).to_have_text(re.compile(r'Show AI exactly\s*what to\s*change\.'))
    page2.wait_for_function('Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0)');page2.evaluate('document.fonts.ready')
    expect(page2.get_by_role('link',name='Start annotating')).to_have_attribute('href','./app/index.html')
    assert page2.locator('#example .example-notes li').count() == 3
    expect(page2.locator('.example-caption')).to_contain_text('Illustrative ChatGPT interface')
    for width,height in [(1440,900),(1280,720),(768,1024),(390,844),(320,700)]:
        page2.set_viewport_size({'width':width,'height':height})
        page2.wait_for_timeout(80)
        assert page2.evaluate('document.documentElement.scrollWidth === innerWidth'),width
        expect(page2.get_by_role('link',name='Start annotating')).to_be_visible()
        expect(page2.locator('.preview img')).to_be_visible()
        assert page2.locator('.preview img').evaluate('img=>img.naturalWidth')==1536
        # All navigation and product CTA targets resolve to existing local files or anchors.
        for link in page2.locator('a[href^="#"]').all():
            target=link.get_attribute('href')
            assert page2.locator(target).count()==1,target
        if width==1440:
            page2.screenshot(path=str(output/'landing-desktop.png'),full_page=True)
            page2.screenshot(path=str(output/'landing-hero.png'))
        if width==390:
            page2.screenshot(path=str(output/'landing-mobile.png'),full_page=True)
    assert not errors, errors
    print('PASS: top-right controls, edit-only bottom dock, custom hover/focus/dialog tooltips, narrow viewport, home/editor link targets and landing layout (static content rendering)')
    browser.close()
