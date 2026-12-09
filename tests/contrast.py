"""Verify all palette colors over matching, white and black backgrounds in SVG and PNG."""
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect
import base64, io, math, os, re, shutil

root = Path(__file__).resolve().parents[1]
output = root / 'tests/output'
output.mkdir(exist_ok=True)
colors = re.findall(r"\['[^']+', '(#[0-9a-f]{6})'\]", (root / 'source/src/editor/workspace.ts').read_text())
assert len(colors) == 24
width, height, tile = 2400, 1600, 400
image = Image.new('RGB', (width, height))
draw = ImageDraw.Draw(image)
annotations = []
for i, color in enumerate(colors):
    x, y = (i % 6) * tile, (i // 6) * tile
    draw.rectangle((x, y, x+399, y+399), fill=color)
    draw.rectangle((x+140, y+220, x+229, y+340), fill='#ffffff')
    draw.rectangle((x+230, y+220, x+319, y+340), fill='#000000')
    def point(dx, dy): return {'x': x+dx, 'y': y+dy}
    for mark in [{'type':'pin','point':point(75,75)},
                 {'type':'rect','start':point(190,65),'end':point(340,165)},
                 {'type':'freehand','points':[point(70,270), point(350,270)]}]:
        annotations.append({'id':len(annotations)+1,'mark':mark,'color':color,'comment':f'{mark["type"]} on {color}'})
# Verify later geometry is behind an existing badge, and a corner pin stays on the image.
annotations.append({'id':73,'mark':{'type':'freehand','points':[{'x':75,'y':175},{'x':75,'y':75},{'x':135,'y':75}]},'color':'#ffffff','comment':'Crosses earlier pin'})
annotations.append({'id':74,'mark':{'type':'pin','point':{'x':2399,'y':1599}},'color':'#ffffff','comment':'Corner pin'})
buffer = io.BytesIO(); image.save(buffer,format='PNG')
legacy = {'image':{'src':'data:image/png;base64,'+base64.b64encode(buffer.getvalue()).decode(),'name':'contrast-test.png','width':width,'height':height},'annotations':annotations,'nextId':75,'edited':True}

def luminance(hex_color):
    rgb = [int(hex_color[i:i+2],16)/255 for i in (1,3,5)]
    linear = [v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in rgb]
    return sum(v*w for v,w in zip(linear,(.2126,.7152,.0722)))

def contrast(a,b):
    lo,hi = sorted((luminance(a),luminance(b)))
    return (hi+.05)/(lo+.05)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or None, headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':1536,'height':1000})
    errors = []; page.on('pageerror',lambda e:errors.append(str(e)))
    page.evaluate((root/'tests/idb-double.js').read_text(), {'current':legacy})
    page.set_content((root/'docs/app/index.html').read_text())
    expect(page.locator('.note-card')).to_have_count(74)
    radius = max(width,height)*.016; halo = radius*.105; stroke = radius*.14
    for entry in annotations:
        id = entry['id']; color = entry['color']
        badge = page.locator(f'g[role=button][data-mark-id="{id}"]')
        text = badge.locator('text').get_attribute('fill')
        assert contrast(color,text)>=4.5, (color,text,contrast(color,text))
        rings=badge.locator('circle').evaluate_all('(els)=>els.slice(-3).map(el=>({fill:el.getAttribute("fill"),r:Number(el.getAttribute("r"))}))')
        assert [r['fill'] for r in rings]==['#000000','#ffffff',color]
        assert all(abs(r['r']-expected)<1e-6 for r,expected in zip(rings,[radius+2*halo,radius+halo,radius]))
        if entry['mark']['type']!='pin':
            geometry=page.locator(f'g[data-mark-id="{id}"]:not([role])')
            layers=geometry.locator('[stroke]').evaluate_all('(els)=>els.map(el=>({ink:el.getAttribute("stroke"),opacity:el.getAttribute("stroke-opacity")}))')
            assert [l['ink'] for l in layers]==['#000000','#ffffff',color]
            assert all(l['opacity'] in (None,'1') for l in layers)
    # Edge clamp must leave room for the complete border.
    corner=page.locator('g[role=button][data-mark-id="74"] circle').last
    assert float(corner.get_attribute('cx'))+radius+2*halo <= width
    assert float(corner.get_attribute('cy'))+radius+2*halo <= height
    page.evaluate('''() => {
      Object.defineProperty(window,'ClipboardItem',{configurable:true,value:class{constructor(formats){this.formats=formats}}});
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async items=>{const blob=await items[0].formats['image/png'];window.png=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob)})}}});
    }''')
    page.get_by_role('button',name='Copy Annotated Image',exact=True).click()
    page.wait_for_function('window.png')
    png=base64.b64decode(page.evaluate('window.png').split(',',1)[1]); (output/'contrast-copied.png').write_bytes(png)
    exported=Image.open(io.BytesIO(png)).convert('RGB'); assert exported.size==(width,height)
    def rgb(color): return tuple(int(color[j:j+2],16) for j in (1,3,5))
    def sample(x,y,color):
        actual=exported.getpixel((math.floor(x), math.floor(y)))
        assert actual==rgb(color), ((x,y),color,actual)
    for i,color in enumerate(colors):
        x,y=(i%6)*tile,(i//6)*tile
        # Badge's opaque fill, inner white rim, outer black rim.
        sample(x+75+radius*.8,y+75,color)
        sample(x+75+radius+halo*.5,y+75,'#ffffff')
        sample(x+75+radius+halo*1.5,y+75,'#000000')
        # Region border over matching background, away from the badge.
        sample(x+295,y+65,color)
        sample(x+295,y+65+stroke/2+halo*.5,'#ffffff')
        sample(x+295,y+65+stroke/2+halo*1.5,'#000000')
        # Freehand stroke traverses same-color, white and black backgrounds.
        for dx in (125,185,275):
            sample(x+dx,y+270,color)
            sample(x+dx,y+270+stroke+halo*.5,'#ffffff')
            sample(x+dx,y+270+stroke+halo*1.5,'#000000')
    page.get_by_role('button',name='Toggle annotations panel').click()
    page.get_by_role('button',name='Fit image to view').click()
    page.mouse.move(800,30); page.get_by_role('status').wait_for(state='hidden', timeout=10000); page.wait_for_timeout(150)
    page.screenshot(path=str(output/'contrast-editor.png'))
    assert not errors, errors
    browser.close()
print('PASS: 24/24 colors, 4.5:1+ label contrast, two-tone outlines, opaque strokes, corner pin, SVG/PNG parity, matching/white/black backgrounds')
