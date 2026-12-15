// dsh-guard-lite —— 极简守卫徽章与拦截列表（浏览器 bundle，中英双语）
window.__ModuleLoader__.load({
  id: 'dsh-guard-lite',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const React = require('react')
    const { useSyncExternalStore } = React

    const CSS = `
/* ---------- 版面 ---------- */
.dp-shell{height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-alias-bg-layer-2)}
.dp-shellbar{flex:none;display:flex;align-items:center;gap:10px;padding:14px 24px;border-bottom:.5px solid var(--dsw-alias-border-l2)}
.dp-shelltitle{font-size:16px;font-weight:500;line-height:24px}
.dp-shellback{width:28px;height:28px;flex:none;border-radius:var(--dsw-radius-md,8px);border:.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;font-family:inherit;transition:background .12s,color .12s}
.dp-shellback:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dp-shellbody{flex:1;min-height:0;overflow:auto;padding:22px 24px 44px;display:flex;flex-direction:column;gap:14px;align-content:start;width:100%;max-width:760px;margin:0 auto;box-sizing:border-box}
.dp-title{margin:0;font-size:18px;font-weight:600}
.dp-subtitle{margin:4px 0 0;font-size:13px;color:var(--dsw-alias-label-tertiary);max-width:640px;line-height:1.6}
.dp-hint{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.dp-card{border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-1);padding:14px 16px;display:flex;flex-direction:column;gap:10px}
.dp-card-head{display:flex;align-items:center;gap:8px}
.dp-card-title{margin:0;font-size:13px;font-weight:600;flex:1}
.dp-switch{position:relative;width:36px;height:20px;border-radius:10px;border:none;background:var(--dsw-alias-border-l2);cursor:pointer;transition:background .15s;flex:none;padding:0}
.dp-switch::after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-bg-base);transition:transform .15s,background .15s}
.dp-switch.dp-on{background:var(--dsw-alias-brand-primary)}
.dp-switch.dp-on::after{transform:translateX(16px);background:#fff}
.dp-btn{border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-radius:999px;padding:5px 12px;font-size:12px;cursor:pointer;font-family:inherit}
.dp-btn:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-label-tertiary)}
.dp-btn:disabled{opacity:.45}
.dp-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-border-l2)}
.dp-dot.dp-dot-block{background:var(--dsw-alias-state-danger-primary)}
.dp-badge-wrap{position:relative;display:inline-flex}
.dp-badge{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:600;border:.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;transition:background .12s,border-color .12s}
.dp-badge:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-label-tertiary)}
.dp-badge.dp-badge-off{opacity:.5}
.dp-popover{position:absolute;bottom:calc(100% + 8px);right:0;z-index:50;width:max-content;max-width:460px;min-width:280px;padding:12px 13px;border-radius:var(--dsw-radius-panel,12px);border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);box-shadow:var(--dsw-elevation-prominent,0 10px 30px rgba(0,0,0,.22));font-size:11px;color:var(--dsw-alias-label-primary);display:flex;flex-direction:column;gap:7px;overflow:auto;overscroll-behavior:contain}
.dp-popover.dp-pop-below{top:calc(100% + 8px);bottom:auto}
.dp-popover-row{display:flex;align-items:center;gap:6px}
.dp-popover-row>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:0 1 auto}
.dp-popover-row>b{font-weight:600}
.dp-error{color:var(--dsw-alias-state-danger-primary)}
.dp-block{display:flex;gap:6px;align-items:flex-start}
.dp-block-body{flex:1 1 0;min-width:0}
.dp-block-arg{font-weight:600;overflow-wrap:anywhere;word-break:break-word;white-space:pre-wrap}
.dp-block-meta{opacity:.55;font-size:10px;overflow-wrap:anywhere;word-break:break-word;white-space:pre-wrap}
`

    const DICT = {
      zh: {
        navTitle: '守卫',
        title: '守卫已开启',
        subtitle: '只拦工作区外的全局扫描与危险绝对路径删除；工作区内相对路径与临时目录只读扫描照常放行。开关仅在当前进程内生效。',
        engineOn: '守卫已开启',
        engineOff: '守卫已关闭',
        engineShort: '守卫',
        engineAria: '切换守卫开关',
        badgeOn: '守卫已启用 · 点击查看拦截详情',
        badgeOff: '守卫已关闭',
        badgeBlocked: '已拦截 {n}',
        badgeBlockedTitle: '最近拦截',
        badgeBlockedEmpty: '暂无拦截记录',
        openConfig: '打开守卫设置',
        openConfigFail: '打开配置失败：{msg}',
      },
      en: {
        navTitle: 'Guard',
        title: 'Guard is on',
        subtitle: 'Blocks only whole-disk scans and dangerous absolute-path deletes outside the workspace. Workspace-relative reads and bounded temp dirs stay allowed. The switch lasts for this process only.',
        engineOn: 'Guard on',
        engineOff: 'Guard off',
        engineShort: 'Guard',
        engineAria: 'Toggle guard',
        badgeOn: 'Guard on · click for block details',
        badgeOff: 'Guard off',
        badgeBlocked: '{n} blocked',
        badgeBlockedTitle: 'Recent blocks',
        badgeBlockedEmpty: 'No blocks yet',
        openConfig: 'Open guard settings',
        openConfigFail: 'Failed to open settings: {msg}',
      },
    }

    function interp(template, params) {
      if (!params) return template
      return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
    }

    function makeTranslator(ctx) {
      let face
      let unregister
      let unsub
      let snap = 0
      const listeners = new Set()
      const ensure = () => {
        if (face !== undefined) return
        const locale = ctx.get('locale')
        if (locale === undefined) return
        unregister = locale.register('dsh-guard-lite', DICT)
        face = locale.bind('dsh-guard-lite')
        unsub = locale.subscribe(() => {
          snap += 1
          for (const cb of listeners) cb()
        })
      }
      ctx.effect(() => () => {
        if (unsub !== undefined) unsub()
        if (unregister !== undefined) unregister()
      }, 'dsh-guard-lite-client: locale dicts')
      return {
        t(key, params) {
          ensure()
          if (face !== undefined) return face(key, params)
          return interp(DICT.zh[key] ?? key, params)
        },
        subscribe(cb) { listeners.add(cb); return () => listeners.delete(cb) },
        getSnapshot() { ensure(); return snap },
      }
    }

    function useGuardState() {
      const [info, setInfo] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      React.useEffect(() => {
        let alive = true
        const load = () => {
          if (document.hidden) return
          fetch('/api/guard-lite/status')
            .then((r) => r.json())
            .then((j) => { if (alive && j && j.ok) setInfo(j) })
            .catch(() => {})
        }
        load()
        const onVisible = () => { if (!document.hidden) load() }
        document.addEventListener('visibilitychange', onVisible)
        const timer = setInterval(load, 5000)
        return () => { alive = false; document.removeEventListener('visibilitychange', onVisible); clearInterval(timer) }
      }, [])
      const toggle = () => {
        if (info === null || busy) return
        setBusy(true)
        fetch('/api/guard-lite/toggle', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ enabled: !info.enabled }),
        }).then((r) => r.json()).then((j) => { setBusy(false); if (j && j.ok) setInfo(j) }).catch(() => setBusy(false))
      }
      return { info, toggle, busy }
    }

    function blockedRows(info) {
      return ((info && info.recent) || []).slice(0, 8)
    }

    function fullArg(e) {
      return ((e.tool || '?') + ' · ' + (e.arg || ''))
    }

    function blockRow(e, key) {
      const when = e.ts ? new Date(e.ts).toLocaleTimeString() : ''
      return React.createElement('div', {
        key: key + e.seq,
        className: 'dp-block',
        title: (e.tool || '') + ' ' + (e.arg || '') + (e.reason ? '\n' + e.reason : ''),
      },
        React.createElement('span', { className: 'dp-dot dp-dot-block', style: { flex: 'none', marginTop: 4 } }),
        React.createElement('div', { className: 'dp-block-body' },
          React.createElement('div', { className: 'dp-block-arg' }, fullArg(e)),
          React.createElement('div', { className: 'dp-block-meta' }, (e.reason || '') + (when ? ' · ' + when : '')),
        ),
      )
    }

    function GuardSettingsPage(props) {
      const t = props.translator.t
      const state = useGuardState()
      const info = state.info
      const enabled = info ? info.enabled : true
      const rows = blockedRows(info)
      return React.createElement('div', { className: 'dp-shell' },
        React.createElement('div', { className: 'dp-shellbar' },
          props.onBack ? React.createElement('button', { className: 'dp-shellback', onClick: props.onBack }, '←') : null,
          React.createElement('span', { className: 'dp-shelltitle' }, t('navTitle')),
        ),
        React.createElement('div', { className: 'dp-shellbody' },
          React.createElement('div', { className: 'dp-card' },
            React.createElement('div', { className: 'dp-card-head' },
              React.createElement('span', { className: 'dp-card-title' }, t('navTitle')),
              React.createElement('span', { className: 'dp-hint' }, enabled ? t('engineOn') : t('engineOff')),
              React.createElement('button', {
                type: 'button',
                role: 'switch',
                'aria-checked': enabled,
                'aria-label': t('engineAria'),
                className: 'dp-switch' + (enabled ? ' dp-on' : ''),
                disabled: info === null || state.busy,
                onClick: state.toggle,
              }),
            ),
            React.createElement('p', { className: 'dp-hint', style: { margin: 0 } }, t('subtitle')),
            rows.length > 0
              ? React.createElement('div', null, rows.map((e) => blockRow(e, 's')))
              : React.createElement('div', { className: 'dp-hint' }, t('badgeBlockedEmpty')),
          ),
        ),
      )
    }

    function GuardMainPanel(props) {
      const close = () => {
        const layout = typeof props.getLayout === 'function' ? props.getLayout() : undefined
        if (layout !== undefined && typeof layout.selectPanel === 'function') {
          try { layout.selectPanel(null); return } catch (e) { /* 回退：显式回对话 */ }
          try { layout.selectPanel('conversation'); return } catch (e) { /* ignore */ }
        }
      }
      return React.createElement(GuardSettingsPage, { translator: props.translator, onBack: close, wide: true })
    }

    function GuardBadge(props) {
      const t = props.translator.t
      const state = useGuardState()
      const info = state.info
      const [open, setOpen] = React.useState(false)
      const [configErr, setConfigErr] = React.useState('')
      const wrapRef = React.useRef(null)
      const popRef = React.useRef(null)
      const [placement, setPlacement] = React.useState({ below: false, maxHeight: 420 })
      const openKey = open ? 'open' : 'closed'
      useSyncExternalStore(props.translator.subscribe, props.translator.getSnapshot)
      React.useEffect(() => {
        if (!open) return undefined
        const close = (e) => { if (e.target.closest && !e.target.closest('.dp-badge-wrap')) setOpen(false) }
        document.addEventListener('click', close)
        return () => document.removeEventListener('click', close)
      }, [open])
      React.useEffect(() => {
        if (!open) return undefined
        const place = () => {
          const wrap = wrapRef.current
          const pop = popRef.current
          if (wrap === null || pop === null) return
          const rect = wrap.getBoundingClientRect()
          const contentHeight = pop.scrollHeight
          const spaceAbove = rect.top - 12
          const spaceBelow = window.innerHeight - rect.bottom - 12
          const wanted = Math.min(contentHeight, 460)
          let below = false
          if (spaceAbove < wanted && spaceBelow > spaceAbove) below = true
          const room = below ? spaceBelow : spaceAbove
          const maxHeight = Math.max(140, Math.min(room, 460))
          setPlacement((prev) => (prev.below === below && prev.maxHeight === maxHeight ? prev : { below, maxHeight }))
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
      }, [openKey])
      if (info === null) return null
      const enabled = info.enabled
      const blocked = typeof info.blocked === 'number' ? info.blocked : 0
      const rows = blockedRows(info)
      const openConfig = () => {
        setConfigErr('')
        const layout = typeof props.getLayout === 'function' ? props.getLayout() : undefined
        if (layout === undefined || typeof layout.selectPanel !== 'function') {
          setConfigErr(t('openConfigFail', { msg: 'layout service unavailable' }))
          return
        }
        try { layout.selectPanel('dsh-guard-lite'); setOpen(false) } catch (e) { setConfigErr(t('openConfigFail', { msg: e instanceof Error ? e.message : String(e) })) }
      }
      return React.createElement('div', { className: 'dp-badge-wrap', ref: wrapRef },
        React.createElement('div', {
          className: 'dp-badge' + (enabled ? '' : ' dp-badge-off'),
          title: enabled ? t('badgeOn') : t('badgeOff'),
          onClick: () => setOpen(!open),
        }, enabled ? ('🛡 ' + blocked) : '🛡 OFF'),
        open ? React.createElement('div', {
          className: 'dp-popover' + (placement.below ? ' dp-pop-below' : ''),
          ref: popRef,
          style: { maxHeight: placement.maxHeight },
        },
          React.createElement('div', { className: 'dp-popover-row' },
            React.createElement('b', null, '🛡 ' + t('navTitle')),
            React.createElement('span', { style: { marginLeft: 'auto', opacity: .7 } }, enabled ? (blocked > 0 ? t('badgeBlocked', { n: blocked }) : 'ON') : 'OFF'),
          ),
          rows.length > 0
            ? React.createElement('div', null,
                React.createElement('div', { className: 'dp-popover-row', style: { opacity: .6 } }, t('badgeBlockedTitle')),
                ...rows.map((e) => blockRow(e, 'b')),
              )
            : React.createElement('div', { className: 'dp-popover-row', style: { opacity: .5 } }, t('badgeBlockedEmpty')),
          React.createElement('div', { className: 'dp-popover-row', style: { borderTop: '1px solid var(--dsw-alias-border-l1)', paddingTop: 8, marginTop: 2, gap: 8 } },
            React.createElement('span', { className: 'dp-hint', style: { flex: 'none' } }, t('engineShort')),
            React.createElement('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': enabled,
              'aria-label': t('engineAria'),
              className: 'dp-switch' + (enabled ? ' dp-on' : ''),
              onClick: state.toggle,
            }),
            React.createElement('span', { style: { flex: 1 } }),
            React.createElement('button', { className: 'dp-btn', style: { padding: '5px 12px', fontSize: 12 }, onClick: openConfig }, '⚙ ' + t('openConfig')),
          ),
          configErr ? React.createElement('div', { className: 'dp-error', style: { fontSize: 10 } }, configErr) : null,
        ) : null,
      )
    }

    const inject = ['slots']
    function apply(ctx) {
      const slots = ctx.get('slots')
      if (slots === undefined) return
      const translator = makeTranslator(ctx)
      const getLayout = () => ctx.get('layout')
      const styleTag = document.createElement('style')
      styleTag.textContent = CSS
      styleTag.dataset.plugin = 'dsh-guard-lite'
      ctx.effect(() => {
        document.head.appendChild(styleTag)
        return () => styleTag.remove()
      }, 'dsh-guard-lite-client: styles')
      slots.inject('settings.section', () => slots.register(
        { name: 'settings.section', id: 'dsh-guard-lite', order: 30, label: () => translator.t('navTitle') },
        (props) => React.createElement(GuardSettingsPage, Object.assign({}, props, { translator })),
      ))
      slots.inject('main', () => slots.register(
        { name: 'main', key: 'dsh-guard-lite' },
        () => React.createElement(GuardMainPanel, { translator, getLayout }),
      ))
      slots.inject('conversation.input.right', () => slots.register(
        { name: 'conversation.input.right', id: 'dsh-guard-lite-badge', order: 40 },
        () => React.createElement(GuardBadge, { translator, getLayout }),
      ))
    }
    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})