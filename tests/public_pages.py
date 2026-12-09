"""Verify every public page, local navigation, sitemap and responsive layout."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote
from xml.etree import ElementTree
from playwright.sync_api import sync_playwright, expect
import base64, re, shutil, os, mimetypes

root=Path(__file__).resolve().parents[1]
site=root/'docs'
output=root/'tests/output';output.mkdir(exist_ok=True)
base='https://image-annotator.do100x.com/'
class Inspect(HTMLParser):
    def __init__(self,text):
        super().__init__();self.urls=[];self.ids=set();self.canonical=[];self.h1=0;self.description=[];self.feed(text)
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if tag=='h1':self.h1+=1
        if 'id' in attrs:self.ids.add(attrs['id'])
        if tag=='link' and attrs.get('rel')=='canonical':self.canonical.append(attrs.get('href'))
        if tag=='meta' and attrs.get('name')=='description':self.description.append(attrs.get('content'))
        for key in ['href','src']:
            if key in attrs:self.urls.append(attrs[key])

pages=sorted(site.rglob('index.html'))
assert len(pages)==14
assert (site/'.nojekyll').is_file()
parsed={}
for page in [*pages,site/'404.html']:
    text=page.read_text();parsed[page.resolve()]=Inspect(text)
    assert 'pagead2.googlesyndication.com' not in text and 'googletagmanager.com' not in text, page
    if page.name=='index.html' and page.parent.name!='app':
        assert parsed[page.resolve()].h1==1,page
        assert len(parsed[page.resolve()].description)==1,page
        assert len(parsed[page.resolve()].canonical)==1,page
for page,doc in parsed.items():
    for url in doc.urls:
        parts=urlsplit(url)
        if parts.scheme or parts.netloc:continue
        target=(page.parent/unquote(parts.path)).resolve() if parts.path else page
        if target.is_dir():target=target/'index.html'
        assert target.is_file(),(page,url,target)
        assert target.is_relative_to(site.resolve()),(page,url)
        if parts.fragment and target in parsed:assert parts.fragment in parsed[target].ids,(page,url)
ns={'s':'http://www.sitemaps.org/schemas/sitemap/0.9'}
urls=[loc.text for loc in ElementTree.parse(site/'sitemap.xml').findall('.//s:loc',ns)]
expected={d.canonical[0] for p,d in parsed.items() if d.canonical and p.name=='index.html' and p.parent.name!='app'}
assert set(urls)==expected and len(urls)==len(expected)==13
assert f'Sitemap: {base}sitemap.xml' in (site/'robots.txt').read_text()
print('PASS: 14 pages, all internal links and anchors, 13 unique canonical sitemap URLs, no ad/analytics tags')

# This environment blocks network, file and intercepted-origin navigation.
# Render the exact HTML and local assets with set_content, and validate links on disk.
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or None,headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':900})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    def inline_assets(file):
        text=file.read_text()
        def style(match):
            href=match.group(1)
            return '<style>'+((file.parent/href).resolve()).read_text()+'</style>'
        text=re.sub(r'<link rel="stylesheet" href="([^"<>]+)">',style,text)
        def image(match):
            href=match.group(1)
            asset=(file.parent/href).resolve()
            if not asset.is_file():return match.group(0)
            mime=mimetypes.guess_type(asset)[0]
            return 'src="data:'+mime+';base64,'+base64.b64encode(asset.read_bytes()).decode()+'"'
        return re.sub(r'src="([^"<>]+)"',image,text)
    try:
        for file in pages:
            if file.parent.name=='app':continue
            rel=file.relative_to(site).as_posix()
            page.set_viewport_size({'width':1440,'height':900})
            page.set_content(inline_assets(file),wait_until='load')
            expect(page.locator('h1')).to_be_visible()
            page.evaluate('document.fonts.ready')
            assert page.evaluate('Array.from(document.images).every(i=>i.loading==="lazy"||i.naturalWidth>0)'),rel
            for width in [1440,768,390,320]:
                page.set_viewport_size({'width':width,'height':900})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),(rel,width)
            if rel=='guides/index.html':
                page.set_viewport_size({'width':1440,'height':900});page.screenshot(path=str(output/'guides-desktop.png'),full_page=True)
            if rel=='for/opencode/index.html':
                page.set_viewport_size({'width':390,'height':844});page.screenshot(path=str(output/'guide-mobile.png'),full_page=True)
            if rel=='faq/index.html':
                page.locator('summary').first.click();assert page.locator('details').first.evaluate('el=>el.open')
        assert not errors,errors
        print('PASS: all 13 public content pages rendered at four widths; FAQ expansion; link targets verified on disk. Live URL navigation blocked by environment.')
    finally:browser.close()
