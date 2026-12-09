/* Offline single-file builder: reuses the React production runtime from the previous tested ZIP.
 * Unlike `pnpm build`, this uses the vendored HeroUI styles + local adapters. */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const files = [];
function walk(dir) {
    for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(p)) files.push(p);
    }
}
walk(src);
const modules = files.map(file => {
    const id = path.relative(src, file).split(path.sep).join('/').replace(/\.tsx?$/, '');
    const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        fileName: file, reportDiagnostics: true,
        compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, strict: true},
    });
    if (result.diagnostics?.length) throw Error(ts.formatDiagnosticsWithColorAndContext(result.diagnostics, {getCurrentDirectory:()=>root, getCanonicalFileName:x=>x, getNewLine:()=> '\n'}));
    return JSON.stringify(id) + ': function(require,module,exports) {\n' + result.outputText + '\n}';
});
const runtime = fs.readFileSync(path.join(src,'offline/react-runtime.js'),'utf8');
const js = `(()=>{ 'use strict';\nconst libs = ${runtime.trim()};\nconst modules = {${modules.join(',\n')}};\nconst cache = {};\nfunction load(id) {\n if (id === 'react') return libs.react;\n if (id === 'react/jsx-runtime') return libs.jsx;\n if (id === 'react-dom/client') return libs.client;\n if (id === '@heroui/react') id = 'offline/HeroControls';\n if (id === 'ui/Icon') id = 'offline/LocalIcon';\n if (id.endsWith('.css')) return {};\n if (cache[id]) return cache[id].exports;\n if (!modules[id]) throw new Error('Unknown module: '+id);\n const module = {exports:{}}; cache[id] = module;\n modules[id](specifier => {\n   if (!specifier.startsWith('.')) return load(specifier);\n   const parts = id.split('/').slice(0,-1);\n   for (const part of specifier.split('/')) { if (part === '..') parts.pop(); else if (part !== '.') parts.push(part); }\n   return load(parts.join('/'));\n },module,module.exports);\n return module.exports;\n}\nload('main');\n})();`;
const css = ['vendor/heroui.css','ui/styles/font.css','editor/viewport.css','ui/styles/globals.css'].map(p=>fs.readFileSync(path.join(src,p),'utf8').replace(/^@import ['"]\.\/font\.css['"];\s*/m,'')).join('\n');
const template=fs.readFileSync(path.join(root,'app/index.html'),'utf8');
const output=template.replace(/<script type="module" src="\/src\/main\.tsx"><\/script>/,()=>`<script>${js.replace(/<\/script/gi,'<\\/script')}</script>`).replace('</head>',()=>`<style>${css}</style>\n</head>`);
const dest = process.argv[2] || path.join(root,'dist/app/index.html');
fs.mkdirSync(path.dirname(dest),{recursive:true}); fs.writeFileSync(dest,output); console.log(`Built ${dest} (${Buffer.byteLength(output)} bytes)`);

// The public landing page uses ordinary static HTML and no editor runtime.
const siteRoot = path.dirname(path.dirname(dest));
const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
fs.mkdirSync(siteRoot, {recursive:true});
fs.writeFileSync(path.join(siteRoot,'index.html'), home);
fs.cpSync(path.join(root,'public'),siteRoot,{recursive:true});
fs.writeFileSync(path.join(siteRoot,'.nojekyll'),'');
console.log(`Built ${path.join(siteRoot,'index.html')}`);
