from playwright.sync_api import sync_playwright
from pathlib import Path
from PIL import Image
import io, os, shutil, base64
root=Path(__file__).resolve().parents[1]; sample=root/'tests/fixtures/courtyard.jpg'; output=root/'tests/output';output.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or None,headless=True,args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':1536,'height':864},accept_downloads=True)
    page=context.new_page(); page.set_default_timeout(6000); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content((root/'docs/app/index.html').read_text()); page.get_by_role('heading',name='Image Annotator',exact=True).wait_for(timeout=5000)
    assert page.title()=='Image Annotator'; assert page.locator('.empty-canvas').is_visible()
    assert page.get_by_text('Drag and drop images here').is_visible()
    assert page.get_by_role('button',name='Choose files').is_visible()
    assert page.locator('.inspector-copy').locator('button').count()==2
    page.screenshot(path=str(output/'empty.png'))
    assert page.get_by_text('Saved locally',exact=True).count()==0
    assert page.get_by_role('button',name='Copy Annotated Image',exact=True).is_disabled()
    assert page.get_by_role('button',name='Copy Prompt',exact=True).is_disabled()
    assert page.locator('.brand-logo').count()==1
    assert page.locator('link[rel=icon]').get_attribute('href').startswith('data:image/png;base64,')
    assert page.get_by_role('button',name='AI prompt',exact=True).count()==0
    assert page.get_by_role('button',name='Download ZIP',exact=True).count()==0
    assert page.get_by_role('button',name='Copy for AI',exact=True).count()==0
    page.locator('input[type=file]').set_input_files(str(sample)); page.locator('.annotation-artboard img').wait_for(); page.wait_for_timeout(350)
    page.screenshot(path=str(output/'desktop.png'))
    # Zoom is entered precisely and marks are authored in source pixels.
    zoom=page.get_by_role('textbox',name='Zoom percentage'); zoom.click();zoom.fill('175');print('before enter',zoom.input_value());zoom.press('Enter');page.wait_for_timeout(100)
    print('after enter',zoom.input_value());assert zoom.input_value()=='175'
    page.get_by_role('button',name='Fit image to view').click();page.wait_for_timeout(100)
    box=page.locator('.annotation-artboard').bounding_box(); print('desktop fit',box,zoom.input_value())
    def create(tool, comment, value, color, p1,p2=None):
        page.get_by_role('button',name=tool+' tool').click(); box=page.locator('.annotation-artboard').bounding_box();
        pos=lambda frac: (box['x']+box['width']*frac[0],box['y']+box['height']*frac[1]);a=pos(p1)
        if p2:
            page.mouse.move(*a); page.mouse.down();page.mouse.move(*pos(p2),steps=12);page.mouse.up()
        else: page.mouse.click(*a)
        dialog=page.get_by_role('dialog');dialog.wait_for(); assert dialog.locator('.swatches button').count()==24
        dialog.get_by_role('textbox',name='Comment').fill(comment)
        if value is not None: dialog.locator('input[type=number]').fill(str(value))
        dialog.get_by_role('button',name=color,exact=True).click();dialog.get_by_role('button',name='Save',exact=True).click();dialog.wait_for(state='hidden')
    create('Pin','Warm the sky',0,'Gold',(.26,.2))
    create('Region','Brighten this arch',-15,'Teal',(.63,.30),(.86,.80))
    create('Draw','Keep stair texture',None,'Rose',(.13,.78),(.34,.57))
    assert page.locator('.note-card').count()==3
    # selected mark color via dock; ensure white contrast and undo/redo work
    page.get_by_role('button',name='Select tool').click();page.get_by_role('button',name='Select annotation 2, Region').click();page.get_by_role('button',name='Marker color').click();
    pop=page.locator('.palette-popover'); assert pop.locator('.swatches button').count()==24;pop.get_by_role('button',name='White',exact=True).click()
    assert page.locator('[data-mark-id="2"] circle').last.get_attribute('fill')=='#ffffff'
    page.get_by_role('button',name='Undo',exact=True).click();assert page.locator('[data-mark-id="2"] circle').last.get_attribute('fill')=='#07897e';page.get_by_role('button',name='Redo',exact=True).click();
    # edit annotation, including negative values.
    page.get_by_role('button',name='Edit annotation 2').click();dialog=page.get_by_role('dialog');dialog.locator('input[type=number]').fill('-20.5');dialog.get_by_role('button',name='Save',exact=True).click();
    page.screenshot(path=str(output/'annotated.png'))
    # Author at an exact zoom and confirm the resulting source coordinate, then undo.
    zoom.click();zoom.fill('175.25');zoom.press('Enter');page.wait_for_timeout(100);assert zoom.input_value()=='175.25'
    stage=page.locator('.annotation-viewport').bounding_box(); art=page.locator('.annotation-artboard').bounding_box();sx=stage['x']+stage['width']/2;sy=stage['y']+stage['height']/2
    expected=((sx-art['x'])/(art['width']/1536),(sy-art['y'])/(art['height']/1024))
    page.get_by_role('button',name='Pin tool').click();page.mouse.click(sx,sy);d=page.get_by_role('dialog');d.get_by_role('textbox',name='Comment').fill('Exact zoom check');d.get_by_role('button',name='Save',exact=True).click();d.wait_for(state='hidden');
    mark=page.locator('[data-mark-id="4"] circle').last;assert abs(float(mark.get_attribute('cx'))-expected[0])<1 and abs(float(mark.get_attribute('cy'))-expected[1])<1
    page.get_by_role('button',name='Select tool').click();mb=mark.bounding_box();mx=mb['x']+mb['width']/2;my=mb['y']+mb['height']/2;page.mouse.move(mx,my);page.mouse.down();page.mouse.move(mx+40,my+25,steps=10);page.mouse.up();assert abs(float(mark.get_attribute('cx'))-expected[0]-40/1.7525)<1.5
    page.get_by_role('button',name='Undo',exact=True).click();page.get_by_role('button',name='Undo',exact=True).click();assert page.locator('.note-card').count()==3;page.get_by_role('button',name='Fit image to view').click()
    # Two separate clipboard actions; intercept the boundary and check actual formats and PNG.
    page.evaluate("""() => {
        window.__clipboard = null;
        Object.defineProperty(window, 'ClipboardItem', {configurable:true,value:class { constructor(formats){this.formats=formats;} }});
        Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{write:async items=>{const out={};for(const [type,value] of Object.entries(items[0].formats)){const blob=await value;out[type]=type==='image/png'?await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob);}):await blob.text();}window.__clipboard=out;},writeText:async text=>{window.__clipboard={'text/plain':text};}}});
    }""")
    page.get_by_role('button',name='Copy Annotated Image',exact=True).click();page.wait_for_function('window.__clipboard !== null');clip=page.evaluate('window.__clipboard');assert list(clip)==['image/png'];page.get_by_role('status').get_by_text('Image copied.',exact=True).wait_for()
    png=base64.b64decode(clip['image/png'].split(',',1)[1]); im=Image.open(io.BytesIO(png));assert im.size==(1536,1024) and im.format=='PNG'; (output/'copied-image.png').write_bytes(png)
    from PIL import ImageChops
    assert ImageChops.difference(im.convert('RGB'),Image.open(sample).convert('RGB')).getbbox() is not None
    page.get_by_role('button',name='Copy Prompt',exact=True).click();page.wait_for_function("window.__clipboard && 'text/plain' in window.__clipboard");clip=page.evaluate('window.__clipboard');page.get_by_role('status').get_by_text('Prompt copied.',exact=True).wait_for()
    expected_notes='1. Warm the sky\n   Value: 0\n2. Brighten this arch\n   Value: -20.5\n3. Keep stair texture';assert clip=={'text/plain':expected_notes},clip
    (output/'copied-notes.txt').write_text(clip['text/plain'])
    # IDs must match image badges even after deletion; multiline comments must stay attached to their ID.
    page.get_by_role('button',name='Edit annotation 2').click();d=page.get_by_role('dialog');d.get_by_role('button',name='Delete',exact=True).click();d.wait_for(state='hidden');
    page.get_by_role('button',name='Edit annotation 3').click();d=page.get_by_role('dialog');d.get_by_role('textbox',name='Comment').fill('Keep stair texture\nDo not change color');d.get_by_role('button',name='Save',exact=True).click();d.wait_for(state='hidden');
    page.get_by_role('button',name='Copy Prompt',exact=True).click();assert page.evaluate('window.__clipboard["text/plain"]')=='1. Warm the sky\n   Value: 0\n3. Keep stair texture\n   Do not change color'
    page.get_by_role('button',name='Undo',exact=True).click();page.get_by_role('button',name='Undo',exact=True).click();assert page.locator('.note-card').count()==3
    # Clipboard denial must not lose work or expose removed download actions.
    page.evaluate("""() => {navigator.clipboard.writeText=async()=>{throw Error('Denied')};navigator.clipboard.write=async()=>{throw Error('Denied')};}""")
    page.get_by_role('button',name='Copy Prompt',exact=True).click();d=page.get_by_role('dialog');d.wait_for();assert d.get_by_role('textbox',name='Annotation notes').input_value()==expected_notes;d.get_by_role('button',name='Close',exact=True).click();d.wait_for(state='hidden')
    page.get_by_role('button',name='Copy Annotated Image',exact=True).click();d=page.get_by_role('dialog');d.wait_for();preview=d.get_by_role('img',name='Numbered annotated image');preview.wait_for();page.wait_for_function('document.querySelector(".copy-preview").naturalWidth===1536');d.get_by_role('button',name='Close',exact=True).click();d.wait_for(state='hidden')
    # Hide panel, fit image, verify layout, reopen.
    page.get_by_role('button',name='Toggle annotations panel').click(); page.get_by_role('button',name='Fit image to view').click();page.wait_for_timeout(150);assert page.locator('.inspector').count()==0
    page.screenshot(path=str(output/'full-canvas.png'));page.get_by_role('button',name='Toggle annotations panel').click();page.wait_for_timeout(400)
    print('PASS core annotation and copy workflow')
    # Persistence needs a permitted origin; about:blank only exercises the session.
    # Drag and drop/pan via touch-friendly layout, mobile viewport check.
    page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(200);assert page.locator('.inspector').count()==0;assert page.locator('.image-library.collapsed').count()==1;page.get_by_role('button',name='Fit image to view').click();page.wait_for_timeout(100);page.screenshot(path=str(output/'mobile.png'));assert page.evaluate('document.documentElement.scrollWidth === innerWidth');
    # Narrow-screen color picker must remain within the viewport.
    page.set_viewport_size({'width':320,'height':700});page.wait_for_timeout(100);page.get_by_role('button',name='Marker color').click();box=page.locator('.palette-popover').bounding_box();assert box['x']>=0 and box['x']+box['width']<=320,(box, 'popover clipping');page.get_by_role('button',name='Close colors').click()
    assert not errors,errors
    print('PASS: desktop, precise zoom, pins/regions/freehand, 24 colors, contrast, undo/redo, edit, PNG-only clipboard, notes-only clipboard, stable IDs, clipboard-denial fallback, panel, mobile')
    browser.close()
