import type { CSSProperties, ReactNode } from 'react'

/*
 * The round trip's grammar. A stop's state is what happened at it:
 *  - ahead: not reached yet (hollow gray ring);
 *  - current: where the person is acting now (navy ring);
 *  - waiting: where we wait on the customer (navy ring, like current);
 *  - done: reached (filled green, a drawn check);
 *  - attention: reached but a person must decide (filled amber);
 *  - error: failed (filled red).
 * `segment` colours the spine below the stop once the next stop is reached.
 */

export type StopState = 'ahead' | 'current' | 'waiting' | 'done' | 'attention' | 'error'

export function Stop({ state, title, time, meta, index = 0, segmentDone, children, actions, label, level = 2, compact }: {
  state: StopState
  title: ReactNode
  time?: ReactNode
  meta?: ReactNode
  index?: number
  segmentDone?: boolean
  children?: ReactNode
  actions?: ReactNode
  /** What a screen reader hears for the node: "הושלם", "ממתין"… */
  label?: string
  /** Each stop is a section people can jump to by heading (IS 5568, 2.4.10). */
  level?: 2 | 3
  /** A stop still ahead, on one line: its title, then its line in gray. */
  compact?: boolean
}) {
  const style = { '--i': index } as CSSProperties
  const Heading = level === 3 ? 'h3' : 'h2'
  return (
    <li className={`stop ${compact ? 'stop--compact' : ''}`} data-state={state} data-segment={segmentDone ? 'done' : undefined} style={style}>
      <span className="stop-node">
        {state === 'done' && <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>}
        {state === 'attention' && <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true"><path d="M8 4.5v4.2M8 11.4v.1" /></svg>}
        {state === 'error' && <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true"><path d="M5 5l6 6M11 5l-6 6" /></svg>}
      </span>
      <div>
        <div className="stop-head">
          <Heading className="stop-title"><span className="sr-only">{label ?? stateLabel(state)}</span>{' '}{title}</Heading>
          {compact && meta && <span className="stop-inline-meta"> · {meta}</span>}
          {time && <span className="stop-time">{time}</span>}
        </div>
        {!compact && meta && <div className="stop-meta">{meta}</div>}
        {actions && <div className="stop-actions">{actions}</div>}
      </div>
      {children && <div className="stop-content">{children}</div>}
    </li>
  )
}

function stateLabel(state: StopState): string {
  switch (state) {
    case 'done': return 'הושלם:'
    case 'current': return 'עכשיו:'
    case 'waiting': return 'ממתין:'
    case 'attention': return 'דורש החלטה:'
    case 'error': return 'נכשל:'
    default: return 'בהמשך:'
  }
}

export function Track({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ol className="track" aria-label={label}>
      {children}
    </ol>
  )
}
