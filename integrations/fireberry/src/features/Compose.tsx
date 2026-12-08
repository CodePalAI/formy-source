import { useMemo } from 'react'
import { knownValues, missingFields, missingSentence, type CardSnapshot } from '../core/card'
import type { Template } from '../core/types'
import { PhonePreview } from '../preview/PhonePreview'
import { IconAlert, IconChevronDown, IconDoc } from '../ui/icons'
import { MenuButton } from '../ui/primitives'

/*
 * The compose station: the form this card needs, why, and the customer's
 * phone showing it with her own details already in it.
 */

export function ComposeStation({ template, reason, templates, onSelect, snapshot, recipientName, senderName, canManage }: {
  template: Template
  reason: string
  templates: Template[]
  onSelect: (template: Template) => void
  snapshot: CardSnapshot | null
  recipientName: string | null
  senderName: string | null
  canManage: boolean
}) {
  const missing = useMemo(() => (snapshot ? missingFields(template, snapshot) : []), [template, snapshot])
  const known = useMemo(() => (snapshot ? knownValues(template, snapshot) : {}), [template, snapshot])
  const others = templates.filter((item) => item.enabled && item.form)
  const hiddenCount = Object.values(known).filter((value) => value.mode === 'hide').length

  return (
    <div>
      <div className="form-pick">
        <span className="form-pick-icon" aria-hidden="true"><IconDoc /></span>
        <div>
          <span className="form-pick-title">{template.title}</span>
          <span className="form-pick-reason">{reason}</span>
        </div>
        {others.length > 1 && (
          <MenuButton
            label="בחירת טופס"
            items={others.map((item) => ({
              id: String(item.id || item.starter_key),
              label: item.title,
              description: item.mapping_health === 'broken' ? 'צריך לתקן את המיפוי' : item.mapping_health === 'warning' ? 'שדה אחד או יותר לא ממופה' : undefined,
              checked: key(item) === key(template),
              onSelect: () => onSelect(item),
            }))}
            trigger={({ toggle, ref, open: _open, ...aria }) => (
              <button ref={ref} type="button" className="btn btn--link" onClick={toggle} {...aria}>
                <span className="btn-label">טופס אחר</span>
                <IconChevronDown />
              </button>
            )}
          />
        )}
      </div>

      {template.mapping_health === 'broken' && (
        <div className="note note--danger" style={{ marginBlockStart: 10 }} role="status">
          <IconAlert />
          <div>
            <strong>יש שדה בטופס שכבר לא קיים בפיירברי.</strong>{' '}
            {canManage ? 'אפשר לתקן את המיפוי בעמוד Formy (בתפריט "עוד").' : 'מי שמנהל את Formy בארגון יכול לתקן את זה בעמוד Formy.'}
          </div>
        </div>
      )}

      <p className="asks-line">{missingSentence(missing)}</p>

      <figure className="preview-wrap" style={{ margin: 0 }}>
        <PhonePreview
          template={template}
          known={known}
          recipientName={recipientName}
          senderName={senderName}
          loading={!snapshot}
        />
        <figcaption className="preview-caption">
          {previewCaption(recipientName, hiddenCount, missing.length)}
        </figcaption>
      </figure>
    </div>
  )
}

export function key(template: Template): string {
  return template.id > 0 ? `id:${template.id}` : `starter:${template.starter_key}`
}

function previewCaption(name: string | null, hidden: number, asked: number): string {
  // The person's name stays on one line (no-break spaces).
  const parts = [name ? `כך הטופס ייראה בטלפון של ${name.replace(/ /g, '\u00a0')}.` : 'כך הטופס ייראה בטלפון של הלקוח.']
  if (hidden > 0) parts.push(hidden === 1 ? 'פרט אחד שכבר בכרטיס לא יישאל שוב.' : `${hidden} פרטים שכבר בכרטיס לא יישאלו שוב.`)
  if (asked > 0) parts.push('בקו מקווקו: מה שחסר בכרטיס.')
  return parts.join(' ')
}
