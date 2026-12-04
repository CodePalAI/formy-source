// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import WorkHoursCalculator from '~/components/tools/WorkHoursCalculator.vue'

// Known answers for the timesheet's overtime (helpful content package P01,
// /tools/work-hours-calculator). The week below is the worked example the
// 2026-11 audit read on Kol Zchut on 2026-11-04 (verdicts.json, its
// factChecks): a private-sector 5-day week of 8.6 hours a day, one of them the
// 7.6-hour short day, plus 3 hours on Friday. Its answer: 4 overtime hours, 1
// at 125% on the short day, then on Friday 2 at 125% and 1 at 150%. The
// 42-hour week and the 8.6 and 7.6 hour days are the 2017 extension order's;
// the 125% and 150% tiers are section 16 of the Hours of Work and Rest Law.
const HOURS = (net: number) => {
  const end = 8 * 60 + Math.round(net * 60)
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`
}

async function timesheet(days: Array<{ net: number, type?: 'regular' | 'short' | 'rest' }>) {
  const wrapper = mount(WorkHoursCalculator)
  const addDay = () => wrapper.findAll('button').find(button => button.text().includes('הוספת יום'))!.trigger('click')
  const sheet = () => wrapper.findAll('table').find(table => table.text().includes('יום / תיאור'))!
  let rows = sheet().findAll('tbody tr')
  while (rows.length < days.length) {
    await addDay()
    rows = sheet().findAll('tbody tr')
  }
  while (rows.length > days.length) {
    await rows.at(-1)!.findAll('button').at(-1)!.trigger('click')
    rows = sheet().findAll('tbody tr')
  }
  for (const [index, day] of days.entries()) {
    const row = rows[index]
    await row.find('select').setValue(day.type ?? 'regular')
    const [start, end] = row.findAll('input[type="time"]')
    await start.setValue('08:00')
    await end.setValue(HOURS(day.net))
    await row.find('input[type="number"]').setValue('0')
  }
  return wrapper
}

const total = (wrapper: VueWrapper, label: string) => {
  const box = wrapper.findAll('dl').at(-1)!.findAll('div').find(node => node.find('dt').text() === label)
  expect(box, label).toBeDefined()
  return box!.findAll('dd')[0].text()
}

const rowOvertime = (wrapper: VueWrapper) =>
  wrapper.findAll('table').find(table => table.text().includes('יום / תיאור'))!.findAll('tbody tr').map(row => row.findAll('td')[5].findAll('span')[0]?.text() ?? '')

describe('work hours calculator: one-week timesheet', () => {
  it('counts the short day and the hours beyond 42 in the week (the 2026-11-04 example)', async () => {
    const wrapper = await timesheet([
      { net: 8.6 }, { net: 8.6 }, { net: 8.6 }, { net: 8.6 }, { net: 8.6, type: 'short' }, { net: 3 },
    ])
    expect(total(wrapper, 'סך שעות נטו')).toBe('46')
    expect(total(wrapper, 'מתוכן שעות נוספות')).toBe('4')
    expect(rowOvertime(wrapper)).toEqual(['', '', '', '', '+1 נ\'', '+3 נ\''])
    // value hours: 42 regular + 1 and 2 at 125% + 1 at 150%
    expect(total(wrapper, 'שעות ערך לתשלום')).toBe('47.25')
    expect(wrapper.find('[role="note"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('counts Friday\'s two hours as overtime once the week\'s 42 regular hours are done (the page\'s example)', async () => {
    const wrapper = await timesheet([
      { net: 8.6 }, { net: 8.6 }, { net: 8.6 }, { net: 8.6 }, { net: 8.6, type: 'short' }, { net: 2 },
    ])
    expect(total(wrapper, 'מתוכן שעות נוספות')).toBe('3')
    expect(total(wrapper, 'שעות ערך לתשלום')).toBe('45.75')
    wrapper.unmount()
  })

  it('splits a long short day between 125% and 150% (the page\'s second case)', async () => {
    const wrapper = await timesheet([
      { net: 10 }, { net: 10 }, { net: 10 }, { net: 10 }, { net: 10, type: 'short' },
    ])
    expect(total(wrapper, 'סך שעות נטו')).toBe('50')
    expect(total(wrapper, 'מתוכן שעות נוספות')).toBe('8')
    expect(rowOvertime(wrapper)).toEqual(['+1.4 נ\'', '+1.4 נ\'', '+1.4 נ\'', '+1.4 נ\'', '+2.4 נ\''])
    // value hours: 42 regular + 7.6 at 125% + 0.4 at 150%
    expect(total(wrapper, 'שעות ערך לתשלום')).toBe('52.1')
    wrapper.unmount()
  })

  it('counts daily overtime only, and says so, in a sheet longer than a week', async () => {
    const wrapper = await timesheet(Array.from({ length: 8 }, () => ({ net: 8.6 })))
    expect(total(wrapper, 'מתוכן שעות נוספות')).toBe('0')
    expect(wrapper.text()).toContain('בדוח של יותר משבוע (יותר מ-7 שורות), המחשבון סופר רק שעות נוספות יומיות')
    expect(wrapper.find('[role="note"]').text()).toBe('בדוח הזה, של יותר משבוע, המחשבון סופר רק שעות נוספות יומיות. שעות מעבר ל-42 בשבוע לא נספרות כאן.')
    wrapper.unmount()
  })
})
