"""The keyboard-focusable canvas must not draw a full-workspace outline."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, shutil

root = Path(__file__).resolve().parents[1]
html = (root / 'docs/app/index.html').read_text()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or None, headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1536, 'height': 864})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content(html)
    page.locator('input[type=file]').set_input_files(str(root / 'tests/fixtures/courtyard.jpg'))
    canvas = page.get_by_role('region', name='Image annotation canvas')
    artboard = page.locator('.annotation-artboard')
    expect(artboard.locator('img')).to_be_visible()
    expect(canvas).to_have_attribute('tabindex', '0')
    page.get_by_role('button', name='Fit image to view', exact=True).click()

    def no_outline():
        assert canvas.evaluate('(e) => getComputedStyle(e).outlineStyle') == 'none'
        assert canvas.evaluate('(e) => getComputedStyle(e).outlineWidth') == '0px'

    # Pointer focus in blank canvas.
    canvas.click(position={'x': 5, 'y': 5})
    expect(canvas).to_be_focused()
    no_outline()

    # Tab navigation modality reproduces the purple line in the prior release.
    page.keyboard.press('Tab')
    canvas.focus()
    expect(canvas).to_be_focused()
    assert canvas.evaluate('(e) => e.matches(":focus-visible")')
    no_outline()
    before = artboard.evaluate('(e) => e.style.transform')
    page.keyboard.press('ArrowRight')
    page.wait_for_function('(before) => document.querySelector(".annotation-artboard").style.transform !== before', arg=before)
    no_outline()

    # Controls still have a focus indicator in keyboard modality.
    tool = page.get_by_role('button', name='Pan tool', exact=True)
    tool.focus()
    expect(tool).to_be_focused()
    assert tool.evaluate('(e) => e.matches(":focus-visible")')
    assert tool.evaluate('(e) => getComputedStyle(e).outlineStyle') == 'solid'

    # Pointer pan remains functional and doesn't draw a border.
    tool.click()
    box = canvas.bounding_box()
    x, y = box['x'] + 30, box['y'] + 30
    before = artboard.evaluate('(e) => e.style.transform')
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x+45, y+25, steps=6); page.mouse.up()
    expect(canvas).to_be_focused()
    no_outline()
    assert artboard.evaluate('(e) => e.style.transform') != before

    # Mark selection retains its contrasting visual indicator.
    page.get_by_role('button', name='Fit image to view', exact=True).click()
    page.get_by_role('button', name='Pin tool', exact=True).click()
    b = artboard.bounding_box()
    page.mouse.click(b['x']+b['width']*.5, b['y']+b['height']*.5)
    dialog = page.get_by_role('dialog')
    dialog.get_by_role('textbox', name='Comment').fill('Test pin')
    dialog.get_by_role('button', name='Save', exact=True).click()
    expect(dialog).to_have_count(0)
    page.get_by_role('button', name='Select tool', exact=True).click()
    marker = page.locator('g[role="button"][data-mark-id="1"]')
    page.keyboard.press('Tab')
    marker.focus()
    expect(marker).to_be_focused()
    page.keyboard.press('Enter')
    expect(marker.locator('.marker-selection-ring')).to_have_attribute('data-selected', 'true')
    assert marker.locator('.marker-selection-ring').evaluate('(e) => getComputedStyle(e).visibility') == 'visible'
    no_outline()
    assert not errors, errors
    browser.close()
print('PASS: no canvas outline on pointer/keyboard focus, keyboard and pointer panning, toolbar focus and marker selection retained')
