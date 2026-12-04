import React from 'react'
import { createRoot } from 'react-dom/client'
import { createHyperframesWorkbench } from '../web/.generated-workbench.mjs'

const Workbench = createHyperframesWorkbench(React)

function resolveInitialLocale() {
  const queryLang = new URLSearchParams(window.location.search).get('lang')
  const navLang = queryLang || navigator.language || 'zh-CN'
  return {
    getSnapshot: () => ({ active: navLang.toLowerCase().startsWith('en') ? 'en' : 'zh-CN' }),
    subscribe: () => () => {},
  }
}

function BootErrorFallback({ error }) {
  return React.createElement(
    'div',
    { style: { padding: '20px', fontFamily: 'system-ui, sans-serif', color: '#b91c1c' } },
    React.createElement('h3', { style: { marginTop: 0 } }, 'HyperFrames 工作台启动失败'),
    React.createElement('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '12px' } }, String(error?.stack || error || 'Unknown error'))
  )
}

const container = document.getElementById('root')
if (container) {
  const root = createRoot(container)
  try {
    root.render(React.createElement(Workbench, { locale: resolveInitialLocale(), workbench: true }))
  } catch (err) {
    root.render(React.createElement(BootErrorFallback, { error: err }))
  }
}
