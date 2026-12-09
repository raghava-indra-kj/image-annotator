/* Publish a completed Vite or offline build without exposing source/test files.
 * Run only after a successful build. Preserve GitHub Pages' custom domain. */
const fs = require('node:fs');
const path = require('node:path');
const source = path.resolve(__dirname, '..');
const dist = path.join(source, 'dist');
const docs = path.resolve(source, '..', 'docs');
for (const required of ['index.html', 'app/index.html', 'guides/index.html', 'privacy/index.html', 'sitemap.xml']) {
    if (!fs.existsSync(path.join(dist, required))) throw new Error(`Missing ${required}; build the full site first.`);
}
const customDomain = path.join(docs, 'CNAME');
const cname = fs.existsSync(customDomain) ? fs.readFileSync(customDomain) : null;
const stage = path.join(path.dirname(docs), '.docs-stage');
fs.rmSync(stage, { recursive: true, force: true });
fs.cpSync(dist, stage, { recursive: true });
fs.writeFileSync(path.join(stage, '.nojekyll'), '');
if (cname !== null) fs.writeFileSync(path.join(stage, 'CNAME'), cname);
fs.rmSync(docs, { recursive: true, force: true });
fs.renameSync(stage, docs);
console.log(`Published complete static build to ${docs}`);
