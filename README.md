---
title: "Image Annotator"
category: "Developer tools"
---

# Image Annotator — v6.2

A static, browser-based image annotation utility. Import screenshots, mark areas with numbered pins, regions or freehand strokes, and copy the marked PNG and matching notes separately. No server, authentication, advertising or analytics is required or included.

## Quick start

Open `docs/index.html` or serve the `docs/` folder from an HTTPS static host. For local HTTP testing, run `python -m http.server 8000 --directory docs` and open `http://localhost:8000/`. Local-file storage and clipboard permissions vary by browser; HTTPS is recommended for production.

The prebuilt editor in `docs/app/index.html` now supports adjustable line weight for regions and freehand marks. The homepage and all 14 pages retain the v6.0 design and content, with an updated editor preview and a brief line-weight instruction in the guide.

The canvas no longer displays a full-workspace focus outline during pointer or keyboard interaction. Keyboard panning, annotation selection rings, and focus indicators on interactive controls remain available.

## Included pages

| Path | Purpose |
|---|---|
| `/` | Landing page |
| `/app/` | Image editor |
| `/guides/` | Step-by-step user guide |
| `/faq/` | Frequently asked questions |
| `/about/` | Project information |
| `/contact/` | Maintainer information and reporting guidance |
| `/privacy/` | Privacy policy draft describing the current ad-free build |
| `/terms/` | Terms of use draft |
| `/for/chatgpt/` | Annotating chat interfaces for ChatGPT |
| `/for/claude/` | Refining Claude artifacts |
| `/for/antigravity/` | Responsive UI fixes with Google Antigravity |
| `/for/opencode/` | Visual coding feedback for OpenCode |
| `/for/claude-code/` | Scoped frontend tasks for Claude Code |
| `/for/developers/` | Visual bug reports and acceptance criteria |

Public content pages have unique descriptions, canonical URLs, Open Graph metadata and a shared responsive stylesheet. The site includes `robots.txt`, `sitemap.xml`, a `404.html` page and `.nojekyll`. The sitemap lists the 13 public content pages, with the editor accessible through all main CTAs. Relative links work when deployed at a project subpath as well as at a custom domain; canonical and sitemap URLs intentionally use `https://image-annotator.do100x.com/`. Update them if the final production hostname changes.

The guides describe manual copy-and-paste workflows, not official integrations. Platform-specific notes link to the relevant documentation. The ChatGPT demonstration uses an illustrative local interface, not an official screenshot or a live embedded AI client.

## Publish on GitHub Pages without a build

1. Create a public GitHub repository, for example `image-annotator`. Extract the archive into a new local directory; the root should contain `docs/`, `source/`, `tests/`, and this README.
2. Push the files to the new repository. Do not copy them into the existing `react-foundation` template repo unless that is deliberately your intended project repository.

```sh
git init
git add .
git commit -m "Publish Image Annotator v6.2"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/image-annotator.git
git push -u origin main
```

For an existing repository, use its configured remote, pull/merge any existing changes and commit the updated files instead of reinitializing or force-pushing. GitHub Pages supports publishing from the root or `/docs`; this package uses `/docs` so source, test fixtures and development files are not published.

3. In the repository, open Settings → Pages → Build and deployment. Choose **Deploy from a branch**, select **main**, choose **/docs**, and save.
4. After deployment succeeds, open the generated Pages URL and test the landing page, editor, guides, clipboard and storage restoration. No GitHub Actions workflow or npm installation is necessary for the included prebuilt release. `.nojekyll` disables Jekyll processing.

### Custom domain

The intended domain is `image-annotator.do100x.com`. Before changing DNS, check your current host and whether visitors have existing images saved at another origin. Verify ownership in GitHub's Pages domain settings where possible. Then set the custom domain in the repository's Pages settings and save it. For a branch deployment GitHub will create `docs/CNAME`; do not delete it. Pull the resulting commit into your local clone.

At your DNS provider, configure a CNAME record with name `image-annotator` and target `YOUR_USERNAME.github.io` (no protocol or repository path). Replace conflicting records for this subdomain only if you intend to move it from the existing host. Keep the apex domain's existing records unchanged. When GitHub validates the domain, enable **Enforce HTTPS**.

If you use a DNS proxy, use DNS-only mode during GitHub domain verification/HTTPS provisioning as appropriate. Do not change DNS before you are ready to move the live site. The package intentionally does not contain an active `CNAME` file so you can preview on the default Pages URL first.

Official guidance:
- https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
- https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site
- https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages

### Hosting and future monetization

GitHub Pages is primarily for project showcases and restricts running online businesses or commercial SaaS on its free hosting service. It does not categorically forbid every monetization method, but do not assume an ad-supported commercial service is permitted. Check the applicable policy or use a commercial-friendly static host (for example Cloudflare Pages) when moving to a revenue-generating website. You may keep the repository on GitHub and publish the same `docs/` directory from another host. Keep the production hostname unchanged where possible so local browser storage stays available.

Policy: https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features

## Future releases and editable source

`source/` contains React/TypeScript/Vite, a static homepage, and supporting public HTML pages under `source/public/`. Edit those files rather than only the deployed files if you want changes to survive a rebuild. Public pages are served as actual HTML documents, not SPA routes requiring fallback rewrites. Vite's `base` remains `./` for project subpath compatibility.

With Node.js 22.12+ and pnpm:

```sh
cd source
pnpm install
pnpm dev
pnpm build
pnpm publish:docs
cd ..
git add docs source
git commit -m "Update Image Annotator"
git push
```

`pnpm build` creates a complete multi-page site under `source/dist/`. `pnpm publish:docs` replaces the generated `docs/` directory from that build and preserves `docs/CNAME` if it exists. It checks for required files before replacing the existing output. Review the diff before committing. An alternative `pnpm build:offline` builds the standalone editor using the vendored React runtime and local HeroUI/Lucide adapters, then copies the entire static public directory. The public pages themselves use static HTML/CSS, inline SVG and the existing embedded DM Sans typography. You can also directly edit both `docs/` and corresponding `source/public/` files for content-only changes without running the build.

**Build limitation:** The shipped editor uses the previously tested vendored React production runtime, compiled HeroUI styles and local component/icon adapters, rather than running the installed official `@heroui/react` and `lucide-react` packages. The regular source build imports those packages. Registry access was blocked in the prior build environment and the official package-based build remains unverified. The prebuilt `docs/` site does not require those packages to deploy. Third-party notices are in `source/licenses/`.

## Local data and editor behavior

The library uses IndexedDB (`markframe-workspace`, `workspace` store) and retains the original image, thumbnail, image name, notes and mark geometry on the same browser origin. Existing v2/v3 workspace data can migrate on the same origin. Changing the host, protocol, browser profile or device does not migrate browser data. Browser storage is not a backup; users should copy important results to a safe location. Clearing site data or deleting a library item can remove work. Use one editor tab at a time to avoid conflicting edits. Undo history and zoom are session-only.

All 24 colors, exact zoom, keyboard shortcuts, contrasting badge outlines and number text, pin/region/freehand marks, and the two clipboard actions remain available.

Choose **Thin**, **Medium**, or **Thick** from the line-weight control next to the color picker. Thin is the default for new regions and freehand marks. The weights scale the previous stroke and its black/white outlines by 0.6×, 1×, and 1.5× respectively. They are measured relative to the original image dimensions, independent of viewport zoom. The numbered badge and pin geometry are unaffected. Select a saved region or drawing to adjust its weight using the toolbar, or edit the annotation. Changes can be undone and redone. Each annotation’s weight is saved with its other data and reproduced when copying its PNG; older annotations without a stored weight retain their original medium appearance. The current new-mark weight preference is session-only. For image copy, browser permissions and supported clipboard APIs are required; fallback dialogs are provided.

## Before applying for AdSense (future work)

No publisher IDs, ads.txt placeholders, third-party ad scripts, consent banners or ad slots are included. This is deliberate: the current site is ad-free. Before introducing ads:

- Replace the maintainer-profile-only contact page with a verified monitored support address or a real project issue tracker. A support email/repository URL was not supplied; no fake contact method was invented. Provide a private contact method for privacy/security concerns.
- Review the privacy and terms drafts for the actual publisher identity, hosting provider, applicable laws and actual data practices. Update the privacy policy before introducing analytics or advertisements.
- Choose a host that permits your monetization model. Add the correct AdSense account/site verification, real publisher ID and authorized ads.txt record at the domain Google requires, plus applicable consent controls. Do not load advertising scripts on the editor if you want to retain its current isolation from ad/analytics scripts.
- Publish useful original guides and ensure navigation, accessibility, and content are accurate. Check AdSense policies and submit the site for review. These supporting pages are not a guarantee of approval.

AdSense readiness: https://support.google.com/adsense/answer/7299563

## Tests

Install Python Playwright and Pillow and a compatible Chromium browser. From the project root run:

```sh
python tests/public_pages.py
python tests/site.py
python tests/smoke.py
python tests/library.py
python tests/contrast.py
python tests/stroke_weight.py
python tests/canvas_focus.py
```

`public_pages.py` verifies all 14 pages, internal paths, anchors, sitemap consistency, absence of ad/analytics script tags, responsive content pages at four screen widths, and FAQ expansion. `site.py` checks the editor toolbar and landing page; it regenerates the illustrative preview in `docs/landing/preview.webp` and `source/public/landing/preview.webp`. `smoke.py`, `library.py` and `contrast.py` cover core annotation features, clipboard payloads, local storage logic, and contrast respectively. `stroke_weight.py` covers all three weights, previews, editing, undo/redo, old annotation compatibility, PNG pixels, saved record restoration, prompt integrity and narrow viewports. `canvas_focus.py` checks the canvas during pointer and keyboard focus, panning, toolbar focus rings, and marker selection. Test output is generated locally and ignored by Git.

The browser environment blocks normal navigation including intercepted test origins, so public pages are rendered using their exact HTML and local assets and links are checked on disk. A live GitHub Pages deployment, real DNS/HTTPS, real OS clipboard permission and persistent browser-origin IndexedDB storage are not verified. The library suite uses a storage double. Test status for this release is recorded in `TEST-RESULTS.md`.
