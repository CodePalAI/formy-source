/*
 * When the page is not inside Fireberry (opened directly, or Fireberry did
 * not answer), say so plainly. Plain DOM: this runs before, or instead of,
 * the app.
 */
export function renderHostProblem(root: HTMLElement | null, code: string): void {
  if (!root) return
  const text = code === 'not_framed'
    ? 'Formy for Fireberry נפתח מתוך פיירברי בלבד.'
    : code === 'host_timeout'
      ? 'פיירברי לא ענה. רעננו את הדף בפיירברי ונסו שוב.'
      : 'לא הצלחנו להתחבר לפיירברי. רעננו את הדף ונסו שוב.'
  root.innerHTML = ''
  const box = document.createElement('div')
  box.setAttribute('role', 'alert')
  box.style.cssText = 'font: 14px/1.5 Arimo, Arial, sans-serif; color: #414858; padding: 24px; text-align: center;'
  box.textContent = text
  root.appendChild(box)
}
