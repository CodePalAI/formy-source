/*! Formy for CashCow storefronts · https://formy.co.il · docs/cashcow-integration-runbook.md */
/*
 * Injected into every page of a store that installed the Formy app (CashCow's
 * `store_loaded` client event). It asks Formy which forms this store shows and
 * renders them: a floating button, a popup, or a form inside the page.
 *
 * House rules, because this runs on someone else's shop:
 *  - never throw into the page, never block it, never load anything until a
 *    placement actually needs it;
 *  - everything lives in a Shadow DOM, so the store's CSS cannot break ours
 *    and ours cannot touch theirs;
 *  - no cookies, no tracking, one public config request (cached a minute);
 *  - never on the checkout.
 */
(function () {
  'use strict'

  var w = window
  var d = document

  if (w.FormyCashCow && w.FormyCashCow.loaded) return

  var api = { loaded: true, version: 1 }
  w.FormyCashCow = api

  var script = d.currentScript
  var scriptOrigin = originOf(script && script.src) || 'https://formy.co.il'
  var apiBase = (script && script.getAttribute('data-api')) || scriptOrigin + '/api'
  var STORAGE = 'formy:cc:'
  var PREVIEW_PARAM = 'formy_preview'
  var reduceMotion = safe(function () { return w.matchMedia('(prefers-reduced-motion: reduce)').matches }, false)
  var rendered = {}
  var config = null
  var openDialog = null

  function safe(fn, fallback) {
    try { return fn() } catch { return fallback }
  }

  function originOf(url) {
    return safe(function () { return new URL(url, w.location.href).origin }, null)
  }

  function store(key, value) {
    return safe(function () {
      if (value === undefined) return w.localStorage.getItem(STORAGE + key)
      if (value === null) w.localStorage.removeItem(STORAGE + key)
      else w.localStorage.setItem(STORAGE + key, value)
      return value
    }, null)
  }

  function session(key, value) {
    return safe(function () {
      if (value === undefined) return w.sessionStorage.getItem(STORAGE + key)
      if (value === null) w.sessionStorage.removeItem(STORAGE + key)
      else w.sessionStorage.setItem(STORAGE + key, value)
      return value
    }, null)
  }

  /* ── Where we are ─────────────────────────────────────────────────── */

  function readOrderData() {
    return safe(function () {
      var tag = d.getElementById('order_data')
      if (!tag) return null
      var data = JSON.parse(tag.textContent || 'null')
      return data && data.id ? data : null
    }, null)
  }

  function pageContext() {
    var info = w.cc_page_info || {}
    var path = (w.location.pathname || '/').replace(/\/+$/, '') || '/'
    var lower = path.toLowerCase()
    var type = String(w.cc_type || '').toLowerCase()
    var order = readOrderData()
    var product = type === 'product' || lower.indexOf('/p/') === 0
    return {
      path: safe(function () { return decodeURIComponent(path) }, path),
      home: info.is_homepage === true || String(info.is_homepage) === 'true' || path === '/',
      product: product,
      productId: product && w.cc_oid != null ? String(w.cc_oid) : null,
      category: type === 'category' || lower.indexOf('/c/') === 0 || lower.indexOf('/sc/') === 0,
      content: lower.indexOf('/page/') === 0,
      checkout: lower.indexOf('/checkoutcart') === 0 || lower.indexOf('/checkout') === 0,
      thankYou: !!order || lower.indexOf('/ordercompleted') === 0,
      order: order,
      mobile: w.isMobile === true || (d.body && d.body.classList.contains('cc-mobile-version'))
        || safe(function () { return w.matchMedia('(max-width: 640px)').matches }, false),
    }
  }

  function matches(placement, ctx, preview) {
    if (ctx.checkout) return false
    var pages = placement.pages || {}
    if (preview && placement.mode !== 'inline') return true
    if (pages.thank_you && ctx.thankYou) return true
    if (pages.scope === 'all') return placement.mode !== 'inline'
    if (ctx.thankYou) return false
    if (pages.home && ctx.home) return true
    if (pages.products && pages.products.enabled && ctx.product) {
      var ids = pages.products.ids || []
      if (!ids.length || (ctx.productId && ids.indexOf(ctx.productId) !== -1)) return true
    }
    if (pages.categories && pages.categories.enabled && ctx.category) return true
    if (pages.content && pages.content.enabled && ctx.content) {
      var paths = pages.content.paths || []
      if (!paths.length || paths.indexOf(ctx.path) !== -1) return true
    }
    return false
  }

  /* ── The form's address ───────────────────────────────────────────── */

  function formUrl(placement, ctx) {
    var url = safe(function () { return new URL(placement.url) }, null)
    if (!url) return null
    url.searchParams.set('utm_source', 'cashcow')
    url.searchParams.set('utm_medium', 'store')
    var prefill = placement.prefill || {}
    if (ctx.order) {
      if (prefill.order_id && ctx.order.id != null) url.searchParams.set(prefill.order_id, String(ctx.order.id))
      if (prefill.total && ctx.order.total_price != null) url.searchParams.set(prefill.total, String(ctx.order.total_price))
      if (prefill.products && ctx.order.products && ctx.order.products.length) {
        url.searchParams.set(prefill.products, ctx.order.products.map(function (item) {
          var qty = parseInt(item.quantity, 10)
          return (qty > 1 ? qty + ' × ' : '') + String(item.name || '').trim()
        }).filter(Boolean).join('\n'))
      }
    }
    return url.href
  }

  /* ── Look ─────────────────────────────────────────────────────────── */

  var CSS = [
    ':host{all:initial;font-family:var(--font-family-base,inherit);--fy-ease:cubic-bezier(.23,1,.32,1);--fy-drawer:cubic-bezier(.32,.72,0,1)}',
    '*,*::before,*::after{box-sizing:border-box}',
    '.fab{position:fixed;z-index:2147482000;bottom:var(--fy-bottom,20px);display:inline-flex;align-items:center;gap:8px;max-width:min(320px,calc(100vw - 32px));min-height:48px;padding:0 20px;border:0;border-radius:999px;background:var(--fy-accent);color:var(--fy-on-accent);font:600 15px/1.2 var(--font-family-base,system-ui,sans-serif);cursor:pointer;box-shadow:0 10px 24px -10px rgba(15,15,21,.45),0 2px 6px -2px rgba(15,15,21,.2);transition:transform 160ms var(--fy-ease),box-shadow 160ms var(--fy-ease),opacity 200ms var(--fy-ease)}',
    '.fab[data-side=end]{inset-inline-end:20px}.fab[data-side=start]{inset-inline-start:20px}',
    '.fab svg{width:18px;height:18px;flex:none}.fab span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.fab:active{transform:scale(.97)}',
    '@media (hover:hover) and (pointer:fine){.fab:hover{box-shadow:0 14px 30px -12px rgba(15,15,21,.5),0 3px 8px -2px rgba(15,15,21,.22)}}',
    '.fab:focus-visible,.close:focus-visible,.ribbon button:focus-visible{outline:2px solid #005fcc;outline-offset:3px}',
    '.fab[hidden]{display:none}',
    '.scrim{position:fixed;inset:0;z-index:2147483000;background:rgba(15,15,21,.36);opacity:0;transition:opacity 220ms var(--fy-ease)}',
    '.panel{position:fixed;z-index:2147483001;display:flex;flex-direction:column;overflow:hidden;background:#fff;color:#15151c;box-shadow:0 30px 60px -20px rgba(15,15,21,.45);opacity:0;transition:opacity 220ms var(--fy-ease),transform 260ms var(--fy-ease)}',
    '.panel[data-kind=sheet]{bottom:24px;width:min(440px,calc(100vw - 48px));height:min(720px,calc(100vh - 48px));border-radius:16px;transform:translateY(12px)}',
    '.panel[data-kind=sheet][data-side=end]{inset-inline-end:24px}.panel[data-kind=sheet][data-side=start]{inset-inline-start:24px}',
    '.panel[data-kind=modal]{top:50%;left:50%;width:min(560px,calc(100vw - 48px));height:min(760px,calc(100vh - 64px));border-radius:16px;transform:translate(-50%,-50%) scale(.96)}',
    '.panel[data-kind=drawer]{inset-inline:0;bottom:0;height:90vh;height:min(90vh,calc(100dvh - 24px));border-radius:16px 16px 0 0;transform:translateY(100%);transition:opacity 220ms var(--fy-ease),transform 320ms var(--fy-drawer)}',
    '[data-open] .scrim{opacity:1}[data-open] .panel{opacity:1}',
    '[data-open] .panel[data-kind=sheet],[data-open] .panel[data-kind=drawer]{transform:none}',
    '[data-open] .panel[data-kind=modal]{transform:translate(-50%,-50%)}',
    '[data-closing] .scrim,[data-closing] .panel{transition-duration:160ms}',
    '.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:52px;padding:6px 8px 6px 16px;border-bottom:1px solid #ededf2}',
    '.bar strong{overflow:hidden;font:600 15px/1.3 var(--font-family-base,system-ui,sans-serif);text-overflow:ellipsis;white-space:nowrap}',
    '.close{display:grid;flex:none;place-items:center;width:44px;height:44px;border:0;border-radius:12px;background:transparent;color:#52526a;cursor:pointer;transition:background-color 120ms ease,transform 160ms var(--fy-ease)}',
    '.close:active{transform:scale(.97)}',
    '@media (hover:hover) and (pointer:fine){.close:hover{background:#f7f7f9;color:#15151c}}',
    '.close svg{width:20px;height:20px}',
    'iframe{display:block;flex:1;width:100%;min-height:0;border:0;background:#fff}',
    '.loading{position:absolute;inset:52px 0 0;display:grid;place-items:center;background:#fff;transition:opacity 200ms var(--fy-ease)}',
    '.loading[data-done]{opacity:0;pointer-events:none}',
    '.loading span{width:28px;height:28px;border:3px solid #ededf2;border-top-color:var(--fy-accent,#2563eb);border-radius:50%;animation:fy-spin .8s linear infinite}',
    '@keyframes fy-spin{to{transform:rotate(360deg)}}',
    '.ribbon{position:fixed;z-index:2147483002;top:12px;left:50%;display:flex;align-items:center;gap:10px;padding:8px 8px 8px 14px;border-radius:999px;background:#15151c;color:#fff;font:500 13px/1.3 system-ui,sans-serif;transform:translateX(-50%);box-shadow:0 10px 24px -12px rgba(15,15,21,.6)}',
    '.ribbon button{min-height:32px;padding:0 12px;border:0;border-radius:999px;background:rgba(255,255,255,.14);color:#fff;font:inherit;cursor:pointer}',
    '@media (prefers-reduced-motion:reduce){.fab,.panel,.scrim,.close{transition:opacity 160ms linear!important;transform:none!important}.panel[data-kind=modal]{transform:translate(-50%,-50%)!important}.loading span{animation-duration:2.4s}}',
  ].join('')

  var INLINE_CSS = ':host{all:initial;display:block;margin:24px 0}iframe{display:block;width:100%;min-height:480px;border:0;background:transparent}'

  var ICON_FORM = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M4.5 2A1.5 1.5 0 0 0 3 3.5v13A1.5 1.5 0 0 0 4.5 18h11a1.5 1.5 0 0 0 1.5-1.5V7.621a1.5 1.5 0 0 0-.44-1.06l-4.12-4.122A1.5 1.5 0 0 0 11.378 2H4.5Zm2.25 8.5a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5Zm0 3a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5Z" clip-rule="evenodd"/></svg>'
  var ICON_CLOSE = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"/></svg>'

  function sheetFor(root, css) {
    var shadow = root.attachShadow({ mode: 'open' })
    var supportsAdopted = safe(function () { return 'adoptedStyleSheets' in shadow && 'replaceSync' in CSSStyleSheet.prototype }, false)
    if (supportsAdopted) {
      var sheet = new CSSStyleSheet()
      sheet.replaceSync(css)
      shadow.adoptedStyleSheets = [sheet]
    } else {
      var style = d.createElement('style')
      style.textContent = css
      shadow.appendChild(style)
    }
    return shadow
  }

  function host(kind) {
    var el = d.createElement('div')
    el.setAttribute('data-formy-cashcow', kind)
    var dir = (d.documentElement.getAttribute('dir') || 'rtl').toLowerCase() === 'ltr' ? 'ltr' : 'rtl'
    el.setAttribute('dir', dir)
    el.setAttribute('lang', d.documentElement.getAttribute('lang') || 'he')
    return el
  }

  function parseColor(value) {
    var text = String(value || '').trim()
    var hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)
    if (hex) {
      var h = hex[1].length === 3 ? hex[1].replace(/(.)/g, '$1$1') : hex[1]
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
    }
    var rgb = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(text)
    return rgb ? [+rgb[1], +rgb[2], +rgb[3]] : null
  }

  function readableOn(rgb) {
    var lum = rgb.map(function (c) {
      c /= 255
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
    })
    var l = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2]
    return (1.05 / (l + 0.05)) >= ((l + 0.05) / 0.05) ? '#ffffff' : '#15151c'
  }

  function applyAccent(el, appearance) {
    var chosen = appearance && appearance.color !== 'store' ? appearance.color : null
    var styles = safe(function () { return w.getComputedStyle(d.documentElement) }, null)
    var storeColor = styles ? styles.getPropertyValue('--brand-primary').trim() : ''
    var storeOn = styles ? styles.getPropertyValue('--brand-primary-contrast').trim() : ''
    var accent = chosen || storeColor || '#2563eb'
    var rgb = parseColor(accent)
    if (!rgb) { accent = '#2563eb'; rgb = [37, 99, 235] }
    el.style.setProperty('--fy-accent', accent)
    el.style.setProperty('--fy-on-accent', !chosen && storeOn ? storeOn : readableOn(rgb))
  }

  /* ── Crowded corners: CashCow's WhatsApp button and accessibility menus ── */

  var NEIGHBOURS = '.cc-wa,.cc-wa-left,#INDmenu-btn,#enable-toolbar-trigger,.nagish-button,#equalweb-toolbar-btn,.uwy .uai,[aria-label*="נגישות"]'

  function bottomOffset(side) {
    var lift = 20
    safe(function () {
      var rtl = (d.documentElement.getAttribute('dir') || 'rtl').toLowerCase() !== 'ltr'
      var wantRight = (side === 'end') !== rtl
      Array.prototype.forEach.call(d.querySelectorAll(NEIGHBOURS), function (el) {
        var r = el.getBoundingClientRect()
        if (!r.width || !r.height || r.bottom < w.innerHeight - 160) return
        var onRight = r.left + r.width / 2 > w.innerWidth / 2
        if (onRight !== wantRight) return
        lift = Math.max(lift, Math.round(w.innerHeight - r.top + 12))
      })
    })
    return lift
  }

  /* ── The dialog: a side sheet, a centred modal, or a bottom drawer ── */

  function focusables(shadow) {
    return Array.prototype.filter.call(shadow.querySelectorAll('button,iframe'), function (el) { return !el.hidden })
  }

  function openForm(placement, ctx, opts) {
    if (openDialog) openDialog.close(false)
    var src = formUrl(placement, ctx)
    if (!src) return

    var kind = ctx.mobile ? 'drawer' : (opts.modal ? 'modal' : 'sheet')
    var side = (placement.appearance && placement.appearance.side) || 'end'
    var title = (placement.form && placement.form.title) || 'טופס'
    var root = host('dialog')
    var shadow = sheetFor(root, CSS)
    var wrap = d.createElement('div')
    var id = 'formy-cc-' + placement.id

    wrap.innerHTML = '<div class="scrim"></div><div class="panel" role="dialog" aria-modal="true"><div class="bar"><strong></strong><button type="button" class="close"></button></div></div>'
    var panel = wrap.querySelector('.panel')
    panel.id = id
    panel.setAttribute('data-kind', kind)
    panel.setAttribute('data-side', side)
    panel.setAttribute('aria-label', title)
    wrap.querySelector('strong').textContent = title
    var close = wrap.querySelector('.close')
    close.innerHTML = ICON_CLOSE
    close.setAttribute('aria-label', 'סגירת הטופס')

    var frame = d.createElement('iframe')
    frame.title = title
    frame.src = src
    frame.setAttribute('allow', 'clipboard-write')
    panel.appendChild(frame)
    // Until the form paints, a quiet spinner rather than an empty white sheet.
    var loading = d.createElement('div')
    loading.className = 'loading'
    loading.setAttribute('role', 'status')
    loading.setAttribute('aria-label', 'טוענים את הטופס')
    loading.innerHTML = '<span aria-hidden="true"></span>'
    panel.appendChild(loading)
    frame.addEventListener('load', function () {
      loading.setAttribute('data-done', '')
      setTimeout(function () { if (loading.parentNode) loading.parentNode.removeChild(loading) }, 260)
    })
    shadow.appendChild(wrap)
    d.body.appendChild(root)

    var previousOverflow = d.documentElement.style.overflow
    d.documentElement.style.overflow = 'hidden'
    var trigger = opts.trigger || null
    if (trigger) trigger.setAttribute('aria-expanded', 'true')

    function onKey(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        dialog.close(true)
      } else if (event.key === 'Tab') {
        var items = focusables(shadow)
        var active = shadow.activeElement
        var index = items.indexOf(active)
        if (event.shiftKey && index <= 0) { items[items.length - 1].focus(); event.preventDefault() }
        else if (!event.shiftKey && index === items.length - 1) { items[0].focus(); event.preventDefault() }
      }
    }

    var dialog = {
      placement: placement,
      close: function (restoreFocus) {
        if (dialog.closed) return
        dialog.closed = true
        openDialog = null
        wrap.removeAttribute('data-open')
        wrap.setAttribute('data-closing', '')
        root.removeEventListener('keydown', onKey, true)
        d.documentElement.style.overflow = previousOverflow
        if (trigger) trigger.setAttribute('aria-expanded', 'false')
        setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root) }, reduceMotion ? 170 : 200)
        if (restoreFocus && trigger) safe(function () { trigger.focus() })
      },
    }
    openDialog = dialog

    root.addEventListener('keydown', onKey, true)
    close.addEventListener('click', function () { dialog.close(true) })
    wrap.querySelector('.scrim').addEventListener('click', function () { dialog.close(true) })

    w.requestAnimationFrame(function () {
      w.requestAnimationFrame(function () {
        wrap.setAttribute('data-open', '')
        safe(function () { close.focus({ preventScroll: true }) })
      })
    })
  }

  /* ── The three ways a form shows ──────────────────────────────────── */

  function renderButton(placement, ctx) {
    var root = host('button')
    var shadow = sheetFor(root, CSS)
    var appearance = placement.appearance || {}
    var side = appearance.side === 'start' ? 'start' : 'end'
    var button = d.createElement('button')
    button.type = 'button'
    button.className = 'fab'
    button.setAttribute('data-side', side)
    button.setAttribute('aria-haspopup', 'dialog')
    button.setAttribute('aria-expanded', 'false')
    // No aria-controls: the dialog lives in its own shadow root, where an id
    // reference from here cannot resolve.
    button.innerHTML = ICON_FORM + '<span></span>'
    button.querySelector('span').textContent = appearance.label || 'השאירו פרטים'
    applyAccent(root, appearance)
    root.style.setProperty('--fy-bottom', bottomOffset(side) + 'px')
    button.addEventListener('click', function () { openForm(placement, ctx, { trigger: button }) })
    shadow.appendChild(button)
    d.body.appendChild(root)
    return root
  }

  function popupAllowed(placement, preview) {
    if (preview) return !session('shown:' + placement.id)
    if (store('done:' + placement.id)) return false
    var frequency = placement.frequency || {}
    if (frequency.kind === 'session') return !session('shown:' + placement.id)
    var last = parseInt(store('shown:' + placement.id) || '0', 10)
    var days = Math.max(1, parseInt(frequency.days, 10) || 7)
    return !last || Date.now() - last > days * 86400000
  }

  function renderPopup(placement, ctx, preview) {
    if (!popupAllowed(placement, preview)) return null
    var trigger = placement.trigger || {}
    var fired = false
    var cleanup = []

    function fire() {
      if (fired) return
      fired = true
      cleanup.forEach(function (fn) { fn() })
      if (openDialog) return
      session('shown:' + placement.id, '1')
      if (!preview) store('shown:' + placement.id, String(Date.now()))
      openForm(placement, ctx, { modal: true })
    }

    if (preview) {
      setTimeout(fire, 800)
    } else if (trigger.kind === 'scroll') {
      var onScroll = function () {
        var max = d.documentElement.scrollHeight - w.innerHeight
        if (max <= 0 || (w.scrollY / max) * 100 >= (trigger.percent || 50)) fire()
      }
      w.addEventListener('scroll', onScroll, { passive: true })
      cleanup.push(function () { w.removeEventListener('scroll', onScroll) })
    } else if (trigger.kind === 'exit' && !ctx.mobile) {
      var onLeave = function (event) { if (!event.relatedTarget && event.clientY <= 0) fire() }
      d.addEventListener('mouseout', onLeave)
      cleanup.push(function () { d.removeEventListener('mouseout', onLeave) })
    } else {
      var timer = setTimeout(fire, Math.max(0, (trigger.seconds == null ? 8 : trigger.seconds)) * 1000)
      cleanup.push(function () { clearTimeout(timer) })
    }
    return { remove: function () { cleanup.forEach(function (fn) { fn() }) } }
  }

  var INLINE_ANCHORS = {
    thankYou: [['[data-formy-place]', 'append'], ['#order_data', 'after'], ['.order-completed', 'append'], ['.thank-you', 'append'], ['main', 'append'], ['#content', 'append']],
    product: [['[data-formy-place]', 'append'], ['[itemprop="description"]', 'after'], ['.product-description', 'after'], ['#product-description', 'after'], ['.product-desc', 'after'], ['.product-details', 'after']],
    content: [['[data-formy-place]', 'append'], ['.page-content', 'append'], ['#page-content', 'append'], ['.content-page', 'append'], ['article', 'append'], ['main', 'append'], ['#content', 'append']],
  }

  function inlineAnchor(ctx) {
    var list = ctx.thankYou ? INLINE_ANCHORS.thankYou : ctx.product ? INLINE_ANCHORS.product : ctx.content ? INLINE_ANCHORS.content : []
    for (var i = 0; i < list.length; i++) {
      var el = d.querySelector(list[i][0])
      if (el) return { el: el, where: list[i][1] }
    }
    return null
  }

  var resizerLoading = null

  function withResizer(callback) {
    if (w.iFrameResize) return callback(w.iFrameResize)
    if (!resizerLoading) {
      resizerLoading = []
      var tag = d.createElement('script')
      tag.src = scriptOrigin + '/widgets/iframeResize.min.js'
      tag.async = true
      tag.onload = function () { resizerLoading.forEach(function (fn) { safe(function () { fn(w.iFrameResize) }) }) }
      d.head.appendChild(tag)
    }
    resizerLoading.push(callback)
  }

  function renderInline(placement, ctx) {
    var anchor = inlineAnchor(ctx)
    if (!anchor) return null
    var src = formUrl(placement, ctx)
    if (!src) return null
    var root = host('inline')
    var shadow = sheetFor(root, INLINE_CSS)
    var frame = d.createElement('iframe')
    frame.title = (placement.form && placement.form.title) || 'טופס'
    frame.id = 'formy-cc-inline-' + placement.id
    frame.setAttribute('loading', 'lazy')
    frame.setAttribute('allow', 'clipboard-write')
    shadow.appendChild(frame)
    if (anchor.where === 'after' && anchor.el.parentNode) anchor.el.parentNode.insertBefore(root, anchor.el.nextSibling)
    else anchor.el.appendChild(root)

    var start = function () {
      frame.src = src
      var origin = originOf(src)
      withResizer(function (resize) {
        if (resize) resize({ checkOrigin: origin ? [origin] : false, heightCalculationMethod: 'lowestElement', warningTimeout: 0 }, frame)
      })
    }
    if ('IntersectionObserver' in w) {
      var io = new w.IntersectionObserver(function (entries) {
        if (entries.some(function (entry) { return entry.isIntersecting })) {
          io.disconnect()
          start()
        }
      }, { rootMargin: '400px 0px' })
      io.observe(root)
    } else {
      start()
    }
    return root
  }

  /* ── Preview: the merchant looking at their own store ─────────────── */

  function previewToken() {
    var fromUrl = safe(function () { return new URL(w.location.href).searchParams.get(PREVIEW_PARAM) }, null)
    if (fromUrl) {
      session('preview', fromUrl)
      safe(function () {
        var url = new URL(w.location.href)
        url.searchParams.delete(PREVIEW_PARAM)
        w.history.replaceState(w.history.state, '', url.pathname + url.search + url.hash)
      })
      return fromUrl
    }
    return session('preview')
  }

  function showRibbon() {
    var root = host('ribbon')
    var shadow = sheetFor(root, CSS)
    var ribbon = d.createElement('div')
    ribbon.className = 'ribbon'
    ribbon.setAttribute('role', 'status')
    ribbon.innerHTML = '<span></span><button type="button"></button>'
    ribbon.querySelector('span').textContent = 'תצוגה מקדימה של פורמי · רק אתם רואים את זה, והטפסים מוצגים בכל עמוד'
    var exit = ribbon.querySelector('button')
    exit.textContent = 'סיום'
    exit.addEventListener('click', function () {
      session('preview', null)
      w.location.reload()
    })
    shadow.appendChild(ribbon)
    d.body.appendChild(root)
  }

  /* ── Wiring ───────────────────────────────────────────────────────── */

  function clear() {
    Object.keys(rendered).forEach(function (key) {
      var item = rendered[key]
      if (item && item.remove) item.remove()
      else if (item && item.parentNode) item.parentNode.removeChild(item)
    })
    rendered = {}
  }

  function render() {
    if (!config || !config.placements || !d.body) return
    var ctx = pageContext()
    var preview = !!config.preview
    clear()
    config.placements.forEach(function (placement) {
      safe(function () {
        if (!matches(placement, ctx, preview)) return
        var node = placement.mode === 'button' ? renderButton(placement, ctx)
          : placement.mode === 'popup' ? renderPopup(placement, ctx, preview)
          : placement.mode === 'inline' ? renderInline(placement, ctx)
          : null
        if (node) rendered[placement.id] = node
      })
    })
  }

  function onMessage(event) {
    var data = event && event.data
    if (!data || data.type !== 'form-submitted' || !data.form || !config) return
    config.placements.forEach(function (placement) {
      if (placement.form && placement.form.slug === data.form.slug && originOf(placement.url) === event.origin) {
        store('done:' + placement.id, String(Date.now()))
      }
    })
  }

  function start() {
    var storeId = parseInt(w.store_id, 10)
    if (!storeId || storeId < 1) return
    var preview = previewToken()
    var url = apiBase + '/cashcow/storefront/v1/config?store=' + storeId + (preview ? '&preview=' + encodeURIComponent(preview) : '')

    w.fetch(url, { credentials: 'omit', mode: 'cors' })
      .then(function (response) { return response.ok ? response.json() : null })
      .then(function (body) {
        if (!body || !body.placements || !body.placements.length) return
        config = body
        if (body.preview) showRibbon()
        w.addEventListener('message', onMessage)
        render()
        safe(function () {
          if (w.ccpubsub && typeof w.ccpubsub.subscribe === 'function') {
            var lastPath = w.location.pathname
            w.ccpubsub.subscribe('pageview', function () {
              if (w.location.pathname !== lastPath) {
                lastPath = w.location.pathname
                render()
              }
            })
          }
        })
      })
      .catch(function () { /* The store comes first: stay quiet. */ })
  }

  api.__test = { pageContext: pageContext, matches: matches, formUrl: formUrl, readableOn: readableOn, parseColor: parseColor, popupAllowed: popupAllowed }

  if (!w.fetch || !d.documentElement.attachShadow) return

  var go = function () {
    if (w.requestIdleCallback) w.requestIdleCallback(start, { timeout: 2000 })
    else setTimeout(start, 1)
  }

  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', go)
  else go()
})()
