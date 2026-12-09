"""Regression coverage for stroke weight, compatibility, storage and full-resolution PNG."""
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect
import base64, io, math, os, shutil

root = Path(__file__).resolve().parents[1]
output = root / 'tests/output'
output.mkdir(exist_ok=True)
html = (root / 'docs/app/index.html').read_text()
mock = (root / 'tests/idb-double.js').read_text()
width, height = 1200, 800
image = Image.new('RGB', (width, height), '#ffffff')
ImageDraw.Draw(image).rectangle((width//2, 0, width, height), fill='#000000')
buffer = io.BytesIO(); image.save(buffer, 'PNG')
legacy = {
    'image': {'src': 'data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode(), 'name': 'Line weights.png', 'width': width, 'height': height},
    'annotations': [{'id': 1, 'mark': {'type': 'freehand', 'points': [{'x': 180, 'y': 100}, {'x': 1020, 'y': 100}]}, 'color': '#7454df', 'comment': 'Legacy line'}],
    'nextId': 2, 'edited': True,
}
radius = max(width, height) * .016
base_stroke = radius * .14
base_halo = radius * .105
factors = {'thin': .6, 'medium': 1, 'thick': 1.5}

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or None, headless=True, args=['--no-sandbox'])
    context = browser.new_context(viewport={'width': 1536, 'height': 864})
    errors = []
    def launch(seed):
        page = context.new_page(); page.on('pageerror', lambda error: errors.append(str(error)))
        page.evaluate(mock, seed); page.set_content(html)
        expect(page.locator('.annotation-artboard img')).to_be_visible()
        return page
    page = launch({'current': legacy})
    toolbar = page.get_by_role('toolbar', name='Drawing tools')
    weight_button = toolbar.get_by_role('button', name='Line weight', exact=True)
    def layers(id, shape='polyline'):
        return page.locator(f'g[data-mark-id="{id}"]:not([role]) {shape}').evaluate_all('(els)=>els.map(e=>({color:e.getAttribute("stroke"), width:Number(e.getAttribute("stroke-width"))})).filter(e=>e.color)')
    def check(id, weight, shape='polyline'):
        factor = factors[weight]
        core = base_stroke * factor * (2 if shape == 'polyline' else 1)
        halo = base_halo * factor
        found = layers(id, shape)
        assert len(found) == 3 and [item['color'] for item in found[:2]] == ['#000000', '#ffffff'], found
        assert all(math.isclose(item['width'], expected, abs_tol=1e-5) for item, expected in zip(found, [core+4*halo,core+2*halo,core])), (id,weight,found)
    check(1, 'medium')
    assert weight_button.get_attribute('data-tooltip') == 'Line weight: thin'
    def choose(weight):
        weight_button.click()
        popover = page.locator('.weight-popover')
        expect(popover).to_be_visible()
        popover.get_by_role('button', name=weight.title() + ' line', exact=True).click()
        expect(popover).to_have_count(0)
    def draw(tool, id, start, end, weight):
        page.get_by_role('button', name=tool + ' tool', exact=True).click()
        box = page.locator('.annotation-artboard').bounding_box()
        def point(xy): return (box['x'] + box['width']*xy[0]/width, box['y'] + box['height']*xy[1]/height)
        page.mouse.move(*point(start)); page.mouse.down(); page.mouse.move(*point(end), steps=12)
        # Live geometry uses the same selected core/halo before release.
        shape = 'polyline' if tool == 'Draw' else 'rect'
        preview = page.locator(f'.annotation-layer > g:not([data-mark-id]) {shape}[stroke]').evaluate_all('(els)=>els.map(e=>Number(e.getAttribute("stroke-width")))')
        assert len(preview) == 3 and math.isclose(preview[-1], base_stroke*factors[weight]*(2 if tool=='Draw' else 1), abs_tol=1e-5), preview
        page.mouse.up()
        dialog = page.get_by_role('dialog')
        expect(dialog.get_by_role('button', name=weight.title()+' line', exact=True)).to_have_attribute('aria-pressed','true')
        dialog.get_by_role('textbox', name='Comment').fill(weight.title()+' '+tool.lower())
        dialog.get_by_role('button', name='Save', exact=True).click()
        expect(dialog).to_have_count(0)
        check(id,weight,shape)
    draw('Draw',2,(180,250),(1020,250),'thin')
    choose('medium'); draw('Draw',3,(180,400),(1020,400),'medium')
    choose('thick'); draw('Draw',4,(180,550),(1020,550),'thick')
    # The control also changes a region's boundary; the number is unaffected.
    choose('thin'); draw('Region',5,(180,650),(1020,745),'thin')
    page.get_by_role('button', name='Select tool', exact=True).click()
    page.get_by_role('button', name='Select annotation 2, Freehand').click()
    badge_before = page.locator('g[role=button][data-mark-id="2"] circle').last.get_attribute('r')
    choose('thick'); check(2,'thick')
    page.get_by_role('button', name='Undo', exact=True).click(); check(2,'thin')
    page.get_by_role('button', name='Redo', exact=True).click(); check(2,'thick')
    assert page.locator('g[role=button][data-mark-id="2"] circle').last.get_attribute('r') == badge_before
    # Editing a saved line in its annotation dialog is another way to change weight.
    page.get_by_role('button', name='Edit annotation 2').click(); dialog=page.get_by_role('dialog')
    dialog.get_by_role('button', name='Thin line', exact=True).click()
    dialog.get_by_role('button', name='Save', exact=True).click(); expect(dialog).to_have_count(0); check(2,'thin')
    page.evaluate('''() => {
        Object.defineProperty(window,'ClipboardItem',{configurable:true,value:class{constructor(formats){this.formats=formats}}});
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async items=>{const blob=await items[0].formats['image/png'];window.png=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob)})},writeText:async text=>{window.notes=text}}});
    }''')
    page.get_by_role('button',name='Copy Annotated Image',exact=True).click(); page.wait_for_function('window.png')
    png=base64.b64decode(page.evaluate('window.png').split(',',1)[1]); exported=Image.open(io.BytesIO(png)).convert('RGB')
    assert exported.size==(width,height)
    # Compare colored-pixel and contrasting-border widths on both halves of the image.
    # The three horizontal lines are authored via the actual pointer input pipeline.
    def rgb(color): return tuple(int(color[j:j+2],16) for j in (1,3,5))
    for x in (450, 750):
        sizes=[]
        for id, y, weight in ((2,250,'thin'),(3,400,'medium'),(4,550,'thick')):
            color=layers(id)[-1]['color']; c=rgb(color)
            pixels=[exported.getpixel((x,yy)) for yy in range(y-22,y+23)]
            sizes.append(pixels.count(c))
            # Subpixel rasterization can blend a thin rim; require a contrasting neutral pixel.
            neutral = [r for r,g,b in pixels if r == g == b]
            assert (min(neutral) <= 115 if x < width/2 else max(neutral) >= 150), (id,x,pixels)
        assert sizes[0] < sizes[1] < sizes[2], sizes
    page.get_by_role('button',name='Copy Prompt',exact=True).click(); page.wait_for_function('window.notes')
    assert page.evaluate('window.notes') == '1. Legacy line\n2. Thin draw\n3. Medium draw\n4. Thick draw\n5. Thin region'
    page.wait_for_function('''()=>{const r=window.__dbSnapshot(), m=r['library-v1'];const a=r['image:'+m?.activeId]?.annotations;return a?.length===5 && a[1].strokeWeight==='thin' && a[2].strokeWeight==='medium' && a[3].strokeWeight==='thick' && a[4].strokeWeight==='thin'}''')
    saved=page.evaluate('window.__dbSnapshot()')
    page.close(); page=launch(saved)
    for id, weight in [(1,'medium'), (2,'thin'),(3,'medium'),(4,'thick')]: check(id, weight)
    check(5,'thin','rect')
    toolbar=page.get_by_role('toolbar',name='Drawing tools'); weight_button=toolbar.get_by_role('button',name='Line weight',exact=True)
    for screen_width in (1536, 1024, 390, 320):
        page.set_viewport_size({'width':screen_width,'height':864}); page.wait_for_timeout(100)
        weight_button.click(); popover=page.locator('.weight-popover'); expect(popover).to_be_visible()
        box=popover.bounding_box(); assert box['x']>=0 and box['x']+box['width']<=screen_width+1, (screen_width,box)
        dock=toolbar.bounding_box(); assert dock['x']>=0 and dock['x']+dock['width']<=screen_width+1, (screen_width,dock)
        if screen_width == 1536:
            page.mouse.move(900,30); page.screenshot(path=str(output/'line-weight.png'))
        page.keyboard.press('Escape'); expect(popover).to_have_count(0)
    assert not errors,errors
    browser.close()
print('PASS: thin default, live preview, three weights, old annotations, region borders, selected/edit changes, undo/redo, stable badges, PNG pixel widths, unchanged prompts, test-double restore and mobile popover')
