import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert, Button, Dropdown, Tooltip, type MenuProps } from 'antd'
import { ArrowLeftOutlined, CheckOutlined, CloseOutlined, CopyOutlined, DownOutlined, DownloadOutlined, InfoCircleOutlined, LoadingOutlined, ReloadOutlined, SaveOutlined, WarningOutlined } from '@ant-design/icons'
import { OfficeTheme, useOfficeLocale } from './office-theme'
import { officeText, type OfficeLocale, type OfficeText } from './office-locale'
import { OfficeFileBadge } from './office-home-icons'
import type { OfficeKind } from './office-library'

export interface EditorChromeState {
  name: string
  kind: OfficeKind
  dirty: boolean
  saving: boolean
  failed: boolean
  loading: boolean
  location: string
  local: boolean
  writable: boolean
}

interface EditorChromeActions {
  back(): Promise<void>
  save(): Promise<void>
  reopen(): Promise<void>
  saveAs(): Promise<void>
  reveal(): Promise<void>
  copy(): Promise<void>
  error(error: unknown): void
}

function EditorChrome({ state, actions }: { state: EditorChromeState; actions: EditorChromeActions }) {
  const { locale: { t } } = useOfficeLocale()
  const [menuOpen, setMenuOpen] = useState(false)
  const [pending, setPending] = useState<string>()
  const busy = useRef(false)
  const mounted = useRef(true)
  const trigger = useRef<HTMLButtonElement>(null)
  const focusFrame = useRef(0)
  const menuFocusFrame = useRef(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; cancelAnimationFrame(focusFrame.current); cancelAnimationFrame(menuFocusFrame.current) } }, [])
  const perform = async (key: string, action: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    setPending(key)
    try { await action() } catch (error) { actions.error(error) }
    finally { busy.current = false; if (mounted.current) setPending(undefined) }
  }
  const menuPopupRef = useCallback((node: HTMLDivElement | null) => {
    cancelAnimationFrame(menuFocusFrame.current)
    if (menuOpen && node) {
      const focus = (frames: number) => {
        menuFocusFrame.current = requestAnimationFrame(() => {
          if (frames > 1) focus(frames - 1)
          else node.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: true })
        })
      }
      focus(3)
    }
  }, [menuOpen])
  const disabled = state.loading || !!pending
  const status = state.loading ? t('正在打开', 'Opening') : state.saving ? t('正在保存', 'Saving') : state.failed ? t('保存失败', 'Save failed') : state.dirty ? t('未保存', 'Unsaved') : t('已保存', 'Saved')
  const statusTip = state.failed ? t('修改尚未保存，可重试保存或另存为。', 'Changes are unsaved. Retry or use Save As.') : state.local ? state.dirty ? t('修改尚未写入原文件。', 'Changes have not been saved to the original file.') : state.location : t('自动保存到 Office 文档库。', 'Saved automatically to the Office library.')
  const items: MenuProps['items'] = [
    { key: 'saveAs', icon: <DownloadOutlined aria-hidden="true" />, label: t('另存为…', 'Save as…'), onClick: () => void perform('saveAs', actions.saveAs) },
    { key: 'copy', icon: <CopyOutlined aria-hidden="true" />, label: t('保存副本…', 'Save a copy…'), onClick: () => void perform('copy', actions.copy) },
    { type: 'divider' },
    { key: 'reopen', icon: <ReloadOutlined aria-hidden="true" />, label: t('重新打开', 'Reopen'), onClick: () => void perform('reopen', actions.reopen) },
  ]
  const restoreMenuFocus = () => {
    cancelAnimationFrame(focusFrame.current)
    focusFrame.current = requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  const closeMenu = () => { setMenuOpen(false); restoreMenuFocus() }
  const onMenuKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu() }
  }
  return <header className="office-document-bar" aria-label={t('文档操作', 'Document actions')} onKeyDownCapture={event => {
    if (event.key === 'Escape' && menuOpen) onMenuKeyDown(event)
  }}>
    <Tooltip title={t('Office 首页', 'Office home')}><Button type="text" className="office-chrome-icon" icon={<ArrowLeftOutlined aria-hidden="true" />} aria-label={t('Office 首页', 'Office home')} disabled={!!pending} onClick={() => void perform('back', actions.back)} /></Tooltip>
    <span className="office-document-separator" aria-hidden="true" />
    <Dropdown trigger={['click']} destroyOnHidden popupRender={menu => <div ref={menuPopupRef}>{menu}</div>} open={menuOpen} disabled={disabled} menu={{ items, onClick: () => setMenuOpen(false), onKeyDown: onMenuKeyDown }} onOpenChange={(open, info) => {
      setMenuOpen(open)
      if (!open && info.source === 'menu') restoreMenuFocus()
    }}>
      <Button ref={trigger} type="text" className="office-document-title" disabled={disabled} aria-label={t('文件菜单', 'File menu')} aria-haspopup="menu" aria-expanded={menuOpen} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setMenuOpen(true) }
      }}>
        <OfficeFileBadge kind={state.kind} size={20} />
        <span className="office-document-name" title={state.name}>{state.name}</span>
        <DownOutlined aria-hidden="true" className="office-document-caret" />
      </Button>
    </Dropdown>
    <Button type="text" className="office-document-location" onClick={() => void perform('reveal', actions.reveal)}>{state.local ? state.location : t('Office 文档库', 'Office library')}{!state.writable ? t(' · 原件只读', ' · Read-only original') : ''}</Button>
    <div className="office-document-save">
      <Tooltip title={statusTip}><span className="office-save-state" role="status" aria-live="polite" data-dirty={state.dirty} data-failed={state.failed}>
        {state.loading || state.saving ? <LoadingOutlined aria-hidden="true" /> : state.failed ? <WarningOutlined aria-hidden="true" /> : state.dirty ? <span className="office-dirty-dot" aria-hidden="true" /> : <CheckOutlined aria-hidden="true" />}
        <span>{status}</span>
      </span></Tooltip>
      <Tooltip title={state.failed ? t('重试保存 (Ctrl/⌘+S)', 'Retry save (Ctrl/⌘+S)') : t('保存 (Ctrl/⌘+S)', 'Save (Ctrl/⌘+S)')}><Button type="text" className="office-chrome-icon" icon={<SaveOutlined aria-hidden="true" />} aria-label={t('保存', 'Save')} loading={pending === 'save' || state.saving ? { icon: <LoadingOutlined aria-hidden="true" /> } : false} disabled={disabled || state.saving} onClick={() => void perform('save', actions.save)} /></Tooltip>
    </div>
  </header>
}

export function mountEditorChrome(host: HTMLElement, initial: EditorChromeState, actions: EditorChromeActions, locale: OfficeLocale) {
  const root = createRoot(host)
  const render = (state: EditorChromeState) => root.render(<OfficeTheme host={host} locale={locale}><EditorChrome state={state} actions={actions} /></OfficeTheme>)
  render(initial)
  return { update: render, dispose: () => root.unmount() }
}

interface NoticeAction { label: string; english: string; run(): Promise<void> }
interface OfficeNotice { id: number; text: OfficeText; error: boolean; success: boolean; actions: NoticeAction[] }

function Notice({ notice }: { notice: OfficeNotice }) {
  const { locale } = useOfficeLocale()
  const { t } = locale
  const [open, setOpen] = useState(true)
  const [pending, setPending] = useState<string>()
  const busy = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const perform = async (action: NoticeAction) => {
    if (busy.current) return
    busy.current = true; setPending(action.label)
    try { await action.run() }
    finally { busy.current = false; if (mounted.current) setPending(undefined) }
  }
  useEffect(() => {
    if (notice.error) return
    const timer = setTimeout(() => setOpen(false), 3000)
    return () => clearTimeout(timer)
  }, [notice])
  if (!open) return null
  return <div className="office-notice" role={notice.error ? 'alert' : 'status'} aria-live={notice.error ? 'assertive' : 'polite'}>
    <Alert type={notice.error ? 'error' : notice.success ? 'success' : 'info'} showIcon icon={notice.error ? <WarningOutlined aria-hidden="true" /> : notice.success ? <CheckOutlined aria-hidden="true" /> : <InfoCircleOutlined aria-hidden="true" />} message={officeText(locale, notice.text)} description={notice.actions.length ? <div className="office-notice-actions">{notice.actions.map(action => <Button key={action.label} size="small" disabled={!!pending} loading={pending === action.label ? { icon: <LoadingOutlined aria-hidden="true" /> } : false} onClick={() => void perform(action)}>{t(action.label, action.english)}</Button>)}</div> : undefined} closable={{ closeIcon: <CloseOutlined aria-hidden="true" />, 'aria-label': t('关闭提示', 'Dismiss notice'), onClose: () => setOpen(false) }} />
  </div>
}

export function mountOfficeNotices(host: HTMLElement, locale: OfficeLocale) {
  const root = createRoot(host)
  let nextId = 0
  return {
    show(text: OfficeText, error = false, actions: NoticeAction[] = [], success = false) {
      const notice = text ? { id: ++nextId, text, error, actions, success } : undefined
      root.render(<OfficeTheme host={host} locale={locale}>{notice && <Notice key={notice.id} notice={notice} />}</OfficeTheme>)
    },
    dispose: () => root.unmount(),
  }
}
