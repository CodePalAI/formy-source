// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import Form101EmployerPacket from '../../components/pages/templates/Form101EmployerPacket.vue'
import { FORM_101_PACKET_REF, form101EmployerPacket } from '../../data/seo/form-101-employer-packet.js'

const route = vi.hoisted(() => ({ hash: '' }))
mockNuxtImport('useRoute', () => () => route)

const mountPacket = () => mount(Form101EmployerPacket, {
  attachTo: document.body,
  global: {
    stubs: {
      NuxtLink: { props: ['to'], template: '<a :href="to.path" :data-to="JSON.stringify(to)"><slot /></a>' },
      TrackClick: { props: ['name', 'properties'], template: '<span :data-event="name" :data-template="properties.template"><slot /></span>' },
      UIcon: true,
    },
  },
})

describe('Form101EmployerPacket', () => {
  it('renders a labelled section with one H2 and a list of separate templates', () => {
    const wrapper = mountPacket()
    const section = wrapper.get('section')
    expect(section.attributes('id')).toBe('form-101-employer-packet')
    const heading = wrapper.get('h2')
    expect(section.attributes('aria-labelledby')).toBe(heading.attributes('id'))
    expect(heading.text()).toBe(form101EmployerPacket.heading)
    expect(wrapper.findAll('h1')).toHaveLength(0)
    expect(wrapper.findAll('h2')).toHaveLength(1)
    expect(wrapper.findAll('h3').map(h3 => h3.text())).toEqual([
      form101EmployerPacket.routes.heading,
      form101EmployerPacket.itemsHeading,
      form101EmployerPacket.sendAll.heading,
    ])
    expect(wrapper.text()).toContain('Formy אינה ברשימת המערכות שאושרו לשנת 2026')
    expect(wrapper.text()).toContain('תיבת אישור, וחתימה לבחירה')
  })

  it('shows the two official routes as a table with header cells, and the consequence beside it', () => {
    const wrapper = mountPacket()
    const routes = wrapper.get('#form-101-employer-routes')
    const table = routes.get('table')
    expect(table.get('caption').text()).toBe(form101EmployerPacket.routes.caption)
    expect(table.findAll('thead th').map(th => th.text())).toEqual([...form101EmployerPacket.routes.headers])
    expect(table.findAll('tbody th[scope="row"]').map(th => th.text())).toEqual(form101EmployerPacket.routes.rows.map(row => row[0]))
    expect(routes.text()).toContain('"טופס לקוי"')
    // Every official source opens the gov.il file itself, in a new tab.
    const sources = routes.findAll('a[href^="https://www.gov.il/"]')
    expect(sources).toHaveLength(form101EmployerPacket.routes.sources.length)
    for (const source of sources) {
      expect(source.attributes('target')).toBe('_blank')
      expect(source.attributes('rel')).toBe('noopener')
    }
  })

  it('lists what bulk send does for the other documents as terms and details', () => {
    const wrapper = mountPacket()
    const sendAll = wrapper.get('#form-101-send-all')
    expect(sendAll.findAll('dt').map(dt => dt.text())).toEqual(form101EmployerPacket.sendAll.facts.map(fact => fact.term))
    expect(sendAll.findAll('dd').map(dd => dd.text())).toEqual(form101EmployerPacket.sendAll.facts.map(fact => fact.detail))
    expect(wrapper.findAll('li').length).toBe(
      form101EmployerPacket.items.length
      + form101EmployerPacket.routes.checks.length
      + form101EmployerPacket.routes.sources.length
      + form101EmployerPacket.sendAll.links.length,
    )
  })

  it('links every template on a clean URL and carries the season ref in navigation state', () => {
    const wrapper = mountPacket()
    const links = wrapper.findAll('a[data-to]').map(link => ({
      href: link.attributes('href'),
      to: JSON.parse(link.attributes('data-to')!),
      text: link.text(),
    }))
    expect(links).toHaveLength(form101EmployerPacket.items.length + form101EmployerPacket.sendAll.links.length + 1)
    for (const link of form101EmployerPacket.sendAll.links) {
      expect(links).toContainEqual({
        href: link.path,
        to: { path: link.path, ...(link.hash ? { hash: link.hash } : {}), state: { ref: FORM_101_PACKET_REF } },
        text: link.label,
      })
    }
    for (const item of form101EmployerPacket.items) {
      expect(links).toContainEqual({
        href: `/templates/${item.slug}`,
        to: { path: `/templates/${item.slug}`, state: { ref: FORM_101_PACKET_REF } },
        text: item.title,
      })
    }
    for (const link of links) {
      expect(link.href).not.toContain('?')
      expect(link.to.state).toEqual({ ref: FORM_101_PACKET_REF })
    }
    const events = wrapper.findAll('[data-event]')
    expect(events.map(event => event.attributes('data-event'))).toEqual(
      form101EmployerPacket.items.map(() => 'form101_employer_packet_clicked'),
    )
    expect(events.map(event => event.attributes('data-template'))).toEqual(
      form101EmployerPacket.items.map(item => item.slug),
    )
  })

  it.each([['#form-101-employer-packet', 1], ['#form-101-employer-routes', 1], ['#form-101-send-all', 1], ['', 0], ['#form-101-pdf-download', 0]])('scrolls to itself after an in-app link with hash "%s"', async (hash, calls) => {
    route.hash = hash
    const scroll = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    const wrapper = mountPacket()
    await nextTick()
    expect(scroll).toHaveBeenCalledTimes(calls)
    wrapper.unmount()
    Element.prototype.scrollIntoView = original
    route.hash = ''
  })
})
