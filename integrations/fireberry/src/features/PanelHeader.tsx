import type { ReactNode } from 'react'
import { objectInfo } from '../core/objects'
import { FormyMark, IconBriefcase, IconUser } from '../ui/icons'
import { Skeleton } from '../ui/primitives'

/*
 * The panel's header: the record's name (or "Formy" off a card), its
 * object and status in gray, and the Formy menu.
 */
export function PanelHeader({ title, sub, objectType, lead, menu }: {
  title: string | null
  sub?: string | null
  objectType: number | null
  /** The gray line when there is no object: the workspace, or what Formy does. */
  lead?: string
  menu?: ReactNode
}) {
  const info = objectInfo(objectType)
  return (
    <header className="panel-header">
      <span className="record-glyph" aria-hidden="true">{objectType === 4 ? <IconBriefcase /> : objectType === 1 ? <IconUser /> : <FormyMark size={18} />}</span>
      <div className="panel-header-title">
        {title ? <h1 className="panel-header-name" title={title}>{title}</h1> : <Skeleton width={160} height={14} />}
        <div className="panel-header-sub">
          <span>{info ? info.label : (lead ?? 'טפסים חתומים מתוך פיירברי')}</span>
          {sub && <><span className="dot" aria-hidden="true" /><span>{sub}</span></>}
        </div>
      </div>
      {menu ?? <span style={{ inlineSize: 32 }} aria-hidden="true" />}
    </header>
  )
}
