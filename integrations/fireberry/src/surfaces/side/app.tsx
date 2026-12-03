import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PanelApp } from '../../app/PanelApp'
import type { FireberryUser } from '../../core/sdk'
import '../../ui/base.css'
import '../../ui/panel.css'

export function mount(element: HTMLElement, user: FireberryUser, open: boolean, openedAt: number): (open: boolean) => void {
  const root = createRoot(element)
  const render = (isOpen: boolean) => root.render(
    <StrictMode>
      <PanelApp user={user} open={isOpen} openedAt={openedAt} />
    </StrictMode>,
  )
  render(open)
  return render
}
