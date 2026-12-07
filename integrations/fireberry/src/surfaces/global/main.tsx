import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { GlobalApp } from '../../app/GlobalApp'
import { connectToHost, HostError } from '../../core/sdk'
import { renderHostProblem } from '../shared/host-problem'
import '../../ui/base.css'
import '../../ui/panel.css'
import '../../ui/global.css'

/* The Formy page in Fireberry's top menu ("עוד ← עריכת תפריט" adds it). */
connectToHost()
  .then((user) => {
    const root = document.getElementById('root')
    if (!root) return
    createRoot(root).render(
      <StrictMode>
        <GlobalApp user={user} />
      </StrictMode>,
    )
  })
  .catch((error: unknown) => {
    renderHostProblem(document.getElementById('root'), error instanceof HostError ? error.code : 'no_context')
  })
