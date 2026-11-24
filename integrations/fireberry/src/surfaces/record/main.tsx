import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PanelApp } from '../../app/PanelApp'
import { connectToHost, HostError } from '../../core/sdk'
import { renderHostProblem } from '../shared/host-problem'
import '../../ui/base.css'
import '../../ui/panel.css'

/*
 * The record component sits on an Account or Opportunity card (an admin
 * adds it from "עריכת עמוד"). It is the same app as the side panel, fixed
 * to its card, and the one place that can attach the signed PDF to the card
 * without a token (Fireberry's record storage works only here).
 */
const openedAt = performance.now()

connectToHost()
  .then((user) => {
    const root = document.getElementById('root')
    if (!root) return
    createRoot(root).render(
      <StrictMode>
        <PanelApp user={user} open openedAt={openedAt} />
      </StrictMode>,
    )
  })
  .catch((error: unknown) => {
    renderHostProblem(document.getElementById('root'), error instanceof HostError ? error.code : 'no_context')
  })
