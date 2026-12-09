from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from PIL import Image
import base64, io, os, shutil

root = Path(__file__).resolve().parents[1]
(root / 'tests/output').mkdir(exist_ok=True)
html = (root / 'docs/app/index.html').read_text()
mock = (root / 'tests/idb-double.js').read_text()

def png(color):
    buf = io.BytesIO(); Image.new('RGB', (420, 300), color).save(buf, 'PNG'); return buf.getvalue()

def uri(content): return 'data:image/png;base64,' + base64.b64encode(content).decode()

red, blue, green = png('#f7c8c8'), png('#c9d4ff'), png('#c1eed2')
legacy = {'image': {'src': uri(red), 'name': 'Legacy.png', 'width': 420, 'height': 300},
          'annotations': [{'id': 4, 'mark': {'type': 'pin', 'point': {'x': 100, 'y': 100}}, 'comment': 'Original mark', 'color': '#7454df', 'value': 0}],
          'nextId': 5, 'edited': True}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or None,headless=True,args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width':1536,'height':864}); errors=[]
    def launch(seed):
        page=ctx.new_page();page.set_default_timeout(6000);page.on('pageerror',lambda e:errors.append(str(e)))
        page.evaluate(mock,seed);page.set_content(html);expect(page.get_by_role('heading',name='Image Annotator')).to_be_visible();return page
    page=launch({'current':legacy})
    expect(page.get_by_text('Original mark',exact=True)).to_be_visible()
    page.wait_for_function("window.__dbSnapshot()['library-v1']?.ids.length === 1 && !('current' in window.__dbSnapshot())")
    legacy_id=page.evaluate("window.__dbSnapshot()['library-v1'].activeId")
    # Rename does not alter original pixels or marks.
    page.get_by_role('button',name='Rename image Legacy.png').click()
    dialog=page.get_by_role('dialog');dialog.get_by_role('textbox',name='Name').fill('First review');dialog.get_by_role('button',name='Rename',exact=True).click()
    expect(page.get_by_role('button',name='Select image First review')).to_be_visible()
    page.wait_for_function("id=>window.__dbSnapshot()['image:'+id].image.name==='First review'",arg=legacy_id)
    assert page.evaluate("id=>window.__dbSnapshot()['image:'+id].annotations[0].id",legacy_id)==4
    # Add button enters the new-image canvas, keeping the existing document.
    page.get_by_role('button',name='Add image',exact=True).click();expect(page.get_by_text('Drag and drop images here')).to_be_visible();expect(page.locator('.image-row')).to_have_count(1)
    page.locator('input[type=file]').set_input_files([{'name':'Blue.png','mimeType':'image/png','buffer':blue},{'name':'Green.png','mimeType':'image/png','buffer':green}])
    expect(page.locator('.image-row')).to_have_count(3);expect(page.get_by_role('button',name='Select image Green.png')).to_have_attribute('aria-pressed','true');expect(page.locator('.note-card')).to_have_count(0)
    def add_pin(comment):
        page.get_by_role('button',name='Pin tool').click();box=page.locator('.annotation-artboard').bounding_box();page.mouse.click(box['x']+box['width']/2,box['y']+box['height']/2)
        d=page.get_by_role('dialog');d.get_by_role('textbox',name='Comment').fill(comment);d.get_by_role('button',name='Save',exact=True).click();expect(d).to_have_count(0)
    add_pin('Green note');expect(page.locator('.note-card')).to_have_count(1)
    page.get_by_role('button',name='Select image Blue.png').click();expect(page.locator('.note-card')).to_have_count(0);add_pin('Blue note')
    page.get_by_role('button',name='Select image Green.png').click();expect(page.get_by_text('Green note',exact=True)).to_be_visible();page.get_by_role('button',name='Undo',exact=True).click();expect(page.locator('.note-card')).to_have_count(0)
    page.get_by_role('button',name='Select image Blue.png').click();expect(page.get_by_text('Blue note',exact=True)).to_be_visible()
    page.get_by_role('button',name='Select image Green.png').click();page.get_by_role('button',name='Redo',exact=True).click();expect(page.get_by_text('Green note',exact=True)).to_be_visible()
    page.get_by_role('button',name='Collapse image library').click();expect(page.locator('.image-library.collapsed')).to_be_visible();expect(page.get_by_role('button',name='Select image First review')).to_be_visible()
    page.get_by_role('button',name='Select image First review').click();expect(page.get_by_text('Original mark',exact=True)).to_be_visible();page.get_by_role('button',name='Expand image library').click()
    # Exercise file drop and clipboard event handlers with synthetic image files (not the OS clipboard).
    for event_type, filename in [('paste','Pasted.png'),('drop','Dropped.png')]:
        page.evaluate('''({kind,name,bytes})=>{const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],name,{type:'image/png'}));
            if(kind==='paste') document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
            else document.querySelector('.app-shell').dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));}''', {'kind':event_type,'name':filename,'bytes':base64.b64encode(red).decode()})
        expect(page.get_by_role('button',name='Select image '+filename)).to_have_attribute('aria-pressed','true')
    expect(page.locator('.image-row')).to_have_count(5)
    # Delete current document, verifying removal in the persisted data and correct neighbour selection.
    page.get_by_role('button',name='Delete image Dropped.png').click();d=page.get_by_role('dialog');d.get_by_role('button',name='Delete',exact=True).click();expect(page.locator('.image-row')).to_have_count(4)
    expect(page.get_by_role('button',name='Select image Pasted.png')).to_have_attribute('aria-pressed','true')
    page.get_by_role('button',name='Select image Blue.png').click();expect(page.get_by_text('Blue note',exact=True)).to_be_visible()
    page.wait_for_function("""()=>{let r=window.__dbSnapshot(), m=r['library-v1']; return m?.ids.length===4 && r['image:'+m.activeId]?.image.name==='Blue.png' && r['image:'+m.activeId].annotations[0]?.comment==='Blue note' && Object.keys(r).length===5}""")
    persisted=page.evaluate('window.__dbSnapshot()');page.screenshot(path=str(root/'tests/output/library.png'));page.close()
    # Fresh app instance receives the committed record snapshot, simulating reload at the storage boundary.
    page=launch(persisted);expect(page.locator('.image-row')).to_have_count(4);expect(page.get_by_role('button',name='Select image Blue.png')).to_have_attribute('aria-pressed','true');expect(page.get_by_text('Blue note',exact=True)).to_be_visible()
    page.get_by_role('button',name='Select image First review').click();expect(page.get_by_text('Original mark',exact=True)).to_be_visible()
    page.get_by_role('button',name='Select image Green.png').click();expect(page.get_by_text('Green note',exact=True)).to_be_visible()
    page.get_by_role('button',name='Keyboard shortcuts').click();expect(page.get_by_text('Toggle image library',exact=True)).to_be_visible();page.get_by_role('button',name='Close dialog').click()
    assert not errors,errors
    print('PASS: v3 migration, rename, multi-file import, isolated marks and undo/redo, collapse, paste/drop, delete, storage snapshots and fresh-instance restore, keyboard help (IndexedDB test double)')
    browser.close()
