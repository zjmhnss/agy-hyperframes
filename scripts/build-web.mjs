import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const normalize = value => value.replace(/\r\n/g, '\n')

function compactCssText(css) {
  let out = ''
  let quote = ''
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (quote) {
      out += ch
      if (ch === '\\' && i + 1 < css.length) { out += css[++i]; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; out += ch; continue }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      if (end < 0) break
      i = end + 1
      continue
    }
    out += ch
  }
  return out.split('\n').map(line => line.trim()).filter(Boolean).join('\n')
}

function compactWorkbenchKit(source) {
  const startMarker = '  const styles = `\n'
  const endMarker = '\n`;\n'
  const start = source.indexOf(startMarker)
  if (start < 0) return source
  const bodyStart = start + startMarker.length
  const end = source.indexOf(endMarker, bodyStart)
  if (end < 0) return source
  return source.slice(0, bodyStart) + compactCssText(source.slice(bodyStart, end)) + source.slice(end)
}

function replaceOrThrow(source, search, replacement, label) {
  if (!source.includes(search)) {
    throw new Error(`build-web: missing expected marker for [${label}]`)
  }
  return source.replace(search, replacement)
}

const AGY_RESPONSIVE_CSS = `
.agy-popout-btn{white-space:nowrap}
.media-workbench{overflow-x:hidden}
@media(max-width:860px){
  .media-workbench .dsh-header{height:auto;min-height:48px;flex-wrap:wrap;padding:8px 12px;gap:8px}
  .media-workbench .dsh-header-leading{flex-wrap:wrap;gap:6px;min-width:0;width:100%}
  .media-workbench .dsh-header-tabs{max-width:100%;overflow-x:auto}
  .media-workbench .w-header-actions{width:100%;flex-wrap:wrap;justify-content:flex-start;gap:6px}
  .media-workbench .w-body{padding:10px 12px}
  .media-workbench .media-director-main{grid-template-columns:1fr!important;gap:12px!important}
  .media-workbench .media-editor{grid-template-columns:1fr!important;gap:12px!important}
  .media-workbench .media-split-resizer{display:none!important}
  .media-workbench .media-stage-screen{max-width:100%!important;width:100%!important}
  .media-workbench .media-led-matrix{grid-template-columns:repeat(12,minmax(0,1fr))!important}
  .media-workbench .media-timeline-header{flex-wrap:wrap;gap:6px}
  .media-workbench .media-track-row{grid-template-columns:72px minmax(0,1fr)!important}
  .media-workbench .media-console-bar{flex-wrap:wrap;gap:8px}
  .media-workbench .media-asset-card{flex-wrap:wrap}
}
`

const kit = compactWorkbenchKit(normalize(readFileSync(join(root, 'templates/workbench-ui.js'), 'utf8')))
const libraryPanel = normalize(readFileSync(join(root, 'templates/panels/library.js'), 'utf8'))
const videoPanel = normalize(readFileSync(join(root, 'templates/panels/video.js'), 'utf8'))
let client = normalize(readFileSync(join(root, 'templates/client.js'), 'utf8'))

// 1. Replace __ENGINE__ and strip DSH module loader wrapper
client = client.replaceAll('__ENGINE__', 'hyperframes')
client = replaceOrThrow(
  client,
  "window.__ModuleLoader__.load({ id: 'dsh-hyperframes', factory: require => {",
  'export function createHyperframesWorkbench(React) {',
  'module-loader-head'
)
client = replaceOrThrow(
  client,
  "        const React = require('react'), { useState, useEffect, useRef } = React, h = React.createElement;\n        const W = createWorkbenchUI(React, require);",
  "        const { useState, useEffect, useRef } = React, h = React.createElement;\n        const W = createWorkbenchUI(React, null);",
  'react-require'
)
client = replaceOrThrow(
  client,
  "        const engine = 'hyperframes', title = engine === 'hyperframes' ? 'HyperFrames' : 'Remotion', route = 'api/dsh-' + engine + '/workbench';",
  `        const engine = 'hyperframes', title = 'HyperFrames', route = 'api/workbench';
        function getSidecarToken() {
            const injected = typeof window !== 'undefined' && window.__ANTIGRAVITY_SIDECAR_CONFIG__ && typeof window.__ANTIGRAVITY_SIDECAR_CONFIG__.token === 'string'
                ? window.__ANTIGRAVITY_SIDECAR_CONFIG__.token : '';
            if (injected) return injected;
            const search = (typeof window !== 'undefined' && (window.__ANTIGRAVITY_SIDECAR_SEARCH__ || window.location.search)) || '';
            return new URLSearchParams(search).get('token') || '';
        }
        function withTokenHeaders(extra = {}) {
            const token = getSidecarToken();
            return token ? { ...extra, 'x-sidecar-token': token } : { ...extra };
        }
        async function openExternalUrl(targetUrl) {
            try {
                const res = await fetch(new URL('api/open-external', document.baseURI), {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: withTokenHeaders({ 'content-type': 'application/json' }),
                    body: JSON.stringify({ url: targetUrl }),
                });
                if (res.ok) return true;
            } catch {}
            if (typeof window !== 'undefined' && typeof window.open === 'function') {
                window.open(targetUrl, '_blank', 'noopener,noreferrer');
                return true;
            }
            return false;
        }`,
  'route-and-token-helpers'
)

// 2. Patch api(), upload(), urlFor() to inject sidecar token & x-agy-media
client = replaceOrThrow(
  client,
  "const response = await fetch(new URL(route + '/actions', document.baseURI), { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-dsh-media': '1' }, body: JSON.stringify(body) });",
  "const response = await fetch(new URL(route + '/actions', document.baseURI), { method: 'POST', credentials: 'same-origin', headers: withTokenHeaders({ 'content-type': 'application/json', 'x-agy-media': '1' }), body: JSON.stringify(body) });",
  'api-fetch'
)
client = replaceOrThrow(
  client,
  "const response = await fetch(new URL(route + '/upload', document.baseURI), { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-dsh-media': '1', 'x-project-id': project.id, 'x-project-revision': String(project.revision), 'x-file-name': encodeURIComponent(file.name) }, body: file });",
  "const response = await fetch(new URL(route + '/upload', document.baseURI), { method: 'POST', credentials: 'same-origin', headers: withTokenHeaders({ 'content-type': 'application/octet-stream', 'x-agy-media': '1', 'x-project-id': project.id, 'x-project-revision': String(project.revision), 'x-file-name': encodeURIComponent(file.name) }), body: file });",
  'upload-fetch'
)
client = replaceOrThrow(
  client,
  "function urlFor(project, kind, extra = {}) { const url = new URL(route, document.baseURI); url.search = new URLSearchParams({ id: project.id, kind, ...extra }); return url.href; }",
  "function urlFor(project, kind, extra = {}) { const url = new URL(route, document.baseURI); const token = getSidecarToken(); const params = { id: project.id, kind, ...extra, ...(token ? { token } : {}) }; url.search = new URLSearchParams(params); return url.href; }",
  'urlFor'
)

// 3. Remove __stardustUpdatesGuard and add backend prefs sync + pop-out button + studio preview launcher
client = replaceOrThrow(
  client,
  '// Update protection: dsh-hyperframes\n__stardustUpdatesGuard(React, "dsh-hyperframes", { dirty, busy: busy || activeJob, retainOnClose: true });',
  `useEffect(() => {
                let alive = true;
                fetch(new URL('api/prefs', document.baseURI), { credentials: 'same-origin', headers: withTokenHeaders() })
                    .then(r => r.ok ? r.json() : null)
                    .then(data => {
                        if (!alive || !data || !data.prefs) return;
                        if (data.prefs.style) W.writeDshStyle(data.prefs.style);
                        if (data.prefs.font) W.writeDshFont(data.prefs.font);
                    })
                    .catch(() => {});
                const persistPrefs = (patch) => {
                    fetch(new URL('api/prefs', document.baseURI), {
                        method: 'POST',
                        credentials: 'same-origin',
                        headers: withTokenHeaders({ 'content-type': 'application/json' }),
                        body: JSON.stringify(patch),
                    }).catch(() => {});
                };
                const unsubStyle = W.subscribeDshStyle(next => persistPrefs({ style: next }));
                const unsubFont = W.subscribeDshFont(next => persistPrefs({ font: next }));
                return () => { alive = false; unsubStyle(); unsubFont(); };
            }, []);`,
  'prefs-sync'
)

// 4. Add Pop-out button in header actions & make Studio preview link use openExternalUrl
client = replaceOrThrow(
  client,
  "project ? h(W.Button,{icon:'download','data-tour':'media-export',disabled:running || dirty || !environment.ready,title:exportHint,onClick:()=>setExportReview(true)},t('导出 MP4','Export MP4')) : null)},",
  "project ? h(W.Button,{icon:'download','data-tour':'media-export',disabled:running || dirty || !environment.ready,title:exportHint,onClick:()=>setExportReview(true)},t('导出 MP4','Export MP4')) : null, (typeof window !== 'undefined' && window.parent !== window) ? h(W.Button,{size:'sm',variant:'ghost',icon:'external',className:'agy-popout-btn',title:t('在系统浏览器全宽打开导演台','Open director console in full browser'),onClick:()=>{ const target = new URL('/', document.baseURI); const tok = getSidecarToken(); if (tok) target.searchParams.set('token', tok); openExternalUrl(target.href); }},t('全宽','Pop out')) : null)},",
  'popout-button'
)

client = replaceOrThrow(
  client,
  "job.url?h('a',{className:'w-button',href:job.url,target:'_blank',rel:'noopener noreferrer'},h(W.Icon,{name:'external',size:16}),t('打开官方 Studio 预览','Open official Studio preview')):null,",
  "job.url?h(W.Button,{icon:'external',onClick:()=>openExternalUrl(job.url)},t('打开官方 Studio 预览','Open official Studio preview')):null,",
  'studio-preview-open'
)

// 5. Inject responsive CSS into mediaClientCss
client = replaceOrThrow(
  client,
  "const mediaClientCss = css + '\\n' + MEDIA_WORKBENCH_CSS;",
  "const mediaClientCss = css + '\\n' + MEDIA_WORKBENCH_CSS + '\\n' + " + JSON.stringify(compactCssText(AGY_RESPONSIVE_CSS)) + ';',
  'responsive-css'
)

// 6. Replace DSH branding text in user-facing error messages & labels
client = client
  .replaceAll('Reopen DSH and try again.', 'Reopen Antigravity and try again.')
  .replaceAll('Check the DSH logs', 'Check the Antigravity Sidecar logs')
  .replaceAll('重启 DSH', '重启 Antigravity')
  .replaceAll('restart DSH', 'restart Antigravity')
  .replaceAll("'dsh-hyperframes:fields-width'", "'agy-hyperframes:fields-width'")
  .replaceAll("'dsh-hyperframes:inspector-width'", "'agy-hyperframes:inspector-width'")
  .replaceAll("'dsh-hyperframes.tour.v1'", "'agy-hyperframes.tour.v1'")

// 7. Strip DSH plugin apply() footer and return Workbench directly
client = replaceOrThrow(
  client,
  `        function apply(ctx) { let locale; try {
            locale = ctx.get?.('locale') || ctx.locale;
        }
        catch { } W.register(ctx,{id:'dsh-'+engine+'.workbench',label:()=>title,icon:engine==='hyperframes'?'layers':'play',component:Workbench,inject:()=>({locale}),order:engine==='hyperframes'?65:66});
ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'dsh-hyperframes', order: engine === 'hyperframes' ? 62 : 63, label: () => title, inject: () => ({ locale }) }, Workbench)); }
        return { inject: ['slots', 'locale'], apply };
    } });`,
  `        return Workbench;
}`,
  'module-loader-tail'
)

const webDir = join(root, 'web')
mkdirSync(webDir, { recursive: true })

const generatedSource = [
  '// Generated by scripts/build-web.mjs — do not edit manually.',
  kit,
  libraryPanel,
  videoPanel,
  client,
].join('\n\n')

const generatedPath = join(webDir, '.generated-workbench.mjs')
writeFileSync(generatedPath, generatedSource, 'utf8')

await esbuild.build({
  entryPoints: [join(root, 'web-src/entry.mjs')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome114', 'es2022'],
  minify: true,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  outfile: join(webDir, 'workbench.js'),
})

copyFileSync(join(root, 'web-src/index.html'), join(webDir, 'index.html'))
console.log('Built web/workbench.js and web/index.html successfully.')
