// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import PriceQuoteGenerator from '~/components/tools/PriceQuoteGenerator.vue'

const print = vi.hoisted(() => vi.fn())
vi.mock('~/lib/browser/print-document.js', () => ({
  printLocalDocument: (html: string) => print(html),
}))

// The generator took over the standalone VAT calculator's job
// (docs/seo/decision-log/2026-11-05-helpful-content-vat-merge.md): it adds VAT to prices
// entered before VAT, extracts it from prices that already include it, and leaves the
// amount unchanged at 0%. The known answers are the audit's.
async function quoteWith (price: number) {
  const wrapper = mount(PriceQuoteGenerator)
  const item = wrapper.findAll('li').find(li => li.find('input[placeholder="תיאור המוצר או השירות"]').exists())!
  await item.find('input[type="text"]').setValue('עבודה')
  await item.findAll('input[type="number"]')[1].setValue(String(price))
  return wrapper
}

const totals = (wrapper: VueWrapper) =>
  wrapper.find('dl').findAll('div').map(row => [row.find('dt').text(), row.find('dd').text()])

const press = async (wrapper: VueWrapper, label: string) => {
  const button = wrapper.findAll('button').find(candidate => candidate.text() === label)
  expect(button, label).toBeDefined()
  await button!.trigger('click')
}

const printed = async (wrapper: VueWrapper) => {
  await press(wrapper, 'הורדה / הדפסה כ-PDF')
  return String(print.mock.calls.at(-1)?.[0] ?? '')
}

describe('price quote generator: VAT', () => {
  beforeEach(() => print.mockClear())

  it('adds 18% to prices entered before VAT: 1,000 is 180 VAT and 1,180 in total', async () => {
    const wrapper = await quoteWith(1000)
    expect(totals(wrapper)).toEqual([
      ['סכום ביניים', '₪1,000.00'],
      ['מע״מ 18%', '₪180.00'],
      ['סך הכול כולל מע״מ', '₪1,180.00'],
    ])
    wrapper.unmount()
  })

  it('extracts the VAT from prices that include it: 1,180 is 1,000 plus 180 VAT', async () => {
    const wrapper = await quoteWith(1180)
    await press(wrapper, 'כוללים מע״מ')
    expect(totals(wrapper)).toEqual([
      ['סכום ביניים כולל מע״מ', '₪1,180.00'],
      ['לפני מע״מ', '₪1,000.00'],
      ['מע״מ 18%', '₪180.00'],
      ['סך הכול כולל מע״מ', '₪1,180.00'],
    ])
    expect(wrapper.find('thead').text()).toContain('מחיר כולל מע״מ')

    const html = await printed(wrapper)
    expect(html).toContain('<th>מחיר ליחידה כולל מע״מ</th>')
    expect(html).toContain('<span>לפני מע״מ</span><span>₪1,000.00</span>')
    expect(html).toContain('<span>מע״מ 18%</span><span>₪180.00</span>')
    expect(html).toContain('<span>סך הכול כולל מע״מ</span><span>₪1,180.00</span>')
    wrapper.unmount()
  })

  it('leaves the amount unchanged at 0%, and says when the zero rate applies', async () => {
    const wrapper = await quoteWith(1000)
    await press(wrapper, '0%')
    expect(totals(wrapper)).toEqual([
      ['סכום ביניים', '₪1,000.00'],
      ['מע״מ 0%', '₪0.00'],
      ['סך הכול כולל מע״מ', '₪1,000.00'],
    ])
    expect(wrapper.text()).toContain('שיעור אפס חל רק על העסקאות שבסעיף 30 לחוק')

    await press(wrapper, 'כוללים מע״מ')
    expect(totals(wrapper).at(-1)).toEqual(['סך הכול כולל מע״מ', '₪1,000.00'])
    wrapper.unmount()
  })

  it('states the rate with its source next to the rate field', async () => {
    const wrapper = await quoteWith(1000)
    expect(wrapper.text()).toContain('שיעור המע״מ הוא 18%, החל מ-1 בינואר 2025. לפי סעיף 2 לחוק מס ערך מוסף, השיעור נקבע בצו של שר האוצר.')
    expect(wrapper.find('a[href="https://he.wikisource.org/w/index.php?title=%D7%97%D7%95%D7%A7_%D7%9E%D7%A1_%D7%A2%D7%A8%D7%9A_%D7%9E%D7%95%D7%A1%D7%A3&oldid=3023702"]').exists()).toBe(true)
    expect(wrapper.find('a[href*="nevo.co.il"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('(נוסח לא רשמי, נקרא ב-21.11.2026)')
    wrapper.unmount()
  })

  it('takes a 10% discount off before the VAT: 1,000 less 100 is 162 VAT and 1,062 in total', async () => {
    const wrapper = await quoteWith(1000)
    await wrapper.find('input[aria-label="סכום או אחוז ההנחה"]').setValue('10')
    await press(wrapper, '%')
    expect(totals(wrapper)).toEqual([
      ['סכום ביניים', '₪1,000.00'],
      ['הנחה', '-₪100.00'],
      ['מע״מ 18%', '₪162.00'],
      ['סך הכול כולל מע״מ', '₪1,062.00'],
    ])
    const html = await printed(wrapper)
    expect(html).toContain('<span>מע״מ 18%</span><span>₪162.00</span>')
    expect(html).toContain('<span>סך הכול כולל מע״מ</span><span>₪1,062.00</span>')
    wrapper.unmount()
  })

  it('shows no VAT for an exempt dealer', async () => {
    const wrapper = await quoteWith(1000)
    await wrapper.find('input[type="checkbox"]').setValue(false)
    expect(totals(wrapper)).toEqual([
      ['סכום ביניים', '₪1,000.00'],
      ['סך הכול', '₪1,000.00'],
    ])
    expect(wrapper.text()).toContain('המחיר אינו כולל מע״מ (עוסק פטור)')
    const html = await printed(wrapper)
    expect(html).not.toContain('לפני מע״מ')
    expect(html).toContain('<div class="t-note">המחיר אינו כולל מע״מ (עוסק פטור)</div>')
    wrapper.unmount()
  })
})
