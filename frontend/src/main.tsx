import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { installApiClient } from './apiClient.ts'
import { isAtlasProduction } from './cloud/config.ts'
import './index.css'

const launchTiming = window.desktopLaunchTiming
launchTiming?.mark('frontend-entry')

function renderApp(content: React.ReactNode) {
  launchTiming?.mark('react-render-requested')
  ReactDOM.createRoot(document.getElementById('root')!).render(content)
}

const hostname = window.location.hostname.toLowerCase()
const isHostedDesktopRenderer = hostname === 'web.seenary.app'
const isDesktopRuntime = Boolean(
  window.desktopUpdater &&
  window.desktopEnvironment &&
  window.desktopWindow
)

const useAtlas = isAtlasProduction
  || import.meta.env.VITE_ATLAS_STAGING === 'true' && ['localhost', '127.0.0.1'].includes(location.hostname)
const showCloudSaveIndicator = import.meta.env.VITE_ATLAS_STAGING === 'true'

if (hostname === 'www.web.seenary.app') {
  window.location.replace('https://web.seenary.app' + location.pathname + location.search + location.hash)
} else if (useAtlas) {
  if (new URLSearchParams(location.search).has('atlasReview')) {
    void import('./cloud/CloudLibrary.tsx').then(({ default: CloudLibrary }) => {
      function AtlasReview() {
        React.useEffect(() => launchTiming?.mark('atlas-review-screen-committed'), [])
        return <><a href="/">Back to Seenary</a><CloudLibrary /></>
      }
      renderApp(<AtlasReview />)
    })
  } else {
    installApiClient()
    launchTiming?.mark('api-client-installed')
    launchTiming?.mark('atlas-adapter-loading')
    void import('./cloud/rendererAdapter.ts').then(({ installAtlasRenderer }) => {
      installAtlasRenderer(window.legacyApi ?? window.api)
      launchTiming?.mark('atlas-adapter-installed')
      if (showCloudSaveIndicator) {
        void import('./cloud/CloudSaveIndicator.tsx').then(({ default: CloudSaveIndicator }) => {
          renderApp(<><App /><CloudSaveIndicator /></>)
        })
        return
      }
      renderApp(<App />)
    })
  }
} else if (isHostedDesktopRenderer && !isDesktopRuntime) {
  window.location.replace('https://seenary.app')
} else {
  installApiClient()
  launchTiming?.mark('api-client-installed')

  renderApp(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}
