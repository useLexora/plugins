import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Key, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { App, Alert, Button, Drawer, Dropdown, Form, Input, Modal, Select, Table, Tag, Tooltip, type TableColumnsType, type MenuProps } from 'antd'
import { OfficeTheme, useOfficeLocale } from './office-theme'
import { defaultLocale, type OfficeLocale } from './office-locale'
import { ClockCircleOutlined, CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, FolderOpenOutlined, HistoryOutlined, InboxOutlined, EllipsisOutlined, SearchOutlined, StarFilled, StarOutlined, UndoOutlined, UploadOutlined } from '@ant-design/icons'
import type { EditableDocument } from './lexora'
import { fileName, kindOf, KIND_LABEL, type OfficeDocument, type OfficeKind } from './office-library'
import { dateLabel, sizeLabel } from './office-ui'
import { OfficeFileBadge } from './office-home-icons'

export interface LibraryActions {
  pick(): Promise<void>
  resume(doc: EditableDocument): Promise<void>
  forget(doc: EditableDocument): Promise<void>
  open(doc: OfficeDocument): Promise<void>
  create(kind: OfficeKind, name?: string): Promise<void>
  import(): Promise<void>
  mutate(action: string, doc: OfficeDocument, extra?: Record<string, string | number | boolean>): Promise<void>
  export(doc: OfficeDocument, versionId?: string): Promise<void>
  run(action: () => Promise<void>): void
}

const scopes = [
  { id: 'all', label: '文档库', english: 'Library', icon: <FolderOpenOutlined aria-hidden="true" /> },
  { id: 'local', label: '本地文件', english: 'Local files', icon: <FolderOpenOutlined aria-hidden="true" /> },
  { id: 'recent', label: '最近使用', english: 'Recent', icon: <ClockCircleOutlined aria-hidden="true" /> },
  { id: 'favorite', label: '我的收藏', english: 'Favorites', icon: <StarOutlined aria-hidden="true" /> },
  { id: 'trash', label: '回收站', english: 'Trash', icon: <DeleteOutlined aria-hidden="true" /> },
] as const
const kinds = Object.keys(KIND_LABEL) as OfficeKind[]
const englishKinds: Record<OfficeKind, string> = { docx: 'Document', xlsx: 'Spreadsheet', pptx: 'Presentation', pdf: 'PDF' }
const versionLabels = new Map(Object.entries({ 初始版本: 'Initial version', 自动保存: 'Autosave', 恢复历史版本: 'Restored version', 复制文档: 'Duplicate' }))
const fileCount = (count: number) => count === 1 ? '1 file' : `${count} files`
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
type NamePrompt = { kind: OfficeKind; doc?: OfficeDocument }
type Confirmation = { title: () => string; description: () => string; confirm: () => string; danger?: boolean; perform(): Promise<void> }

function LibraryDropdown({ items, children }: { items: MenuProps['items']; children: ReactElement }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLSpanElement>(null)
  const focusFrame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(focusFrame.current), [])
  return <span className="office-menu-trigger" ref={trigger} onKeyDownCapture={event => {
    if (open && event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); setOpen(false)
      cancelAnimationFrame(focusFrame.current)
      focusFrame.current = requestAnimationFrame(() => trigger.current?.querySelector('button')?.focus({ preventScroll: true }))
    }
  }}><Dropdown autoFocus trigger={['click']} open={open} onOpenChange={setOpen} menu={{ items, onClick: ({ domEvent }) => { domEvent.preventDefault(); setOpen(false) } }}>{children}</Dropdown></span>
}


function Library({ documents, recent, actions, host, loading }: { documents: OfficeDocument[]; recent: EditableDocument[]; actions: LibraryActions; host: HTMLElement; loading: boolean }) {
  const { message } = App.useApp()
  const { language, locale } = useOfficeLocale()
  const { t } = locale
  const labels = language === 'en-US' ? englishKinds : KIND_LABEL
  const newTitle = (kind: OfficeKind) => t(`新建${KIND_LABEL[kind]}`, `New ${kind === 'pdf' ? 'PDF' : englishKinds[kind].toLowerCase()}`)
  const formatDate = (time: number) => dateLabel(time, language)
  const [scope, setScope] = useState<string>('all')
  const [hour] = useState(() => new Date().getHours())
  const greeting = hour < 12 ? t('早上好。', 'Good morning.') : hour < 18 ? t('下午好。', 'Good afternoon.') : t('晚上好。', 'Good evening.')
  const [kind, setKind] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('updated')
  const [selection, setSelection] = useState<Key[]>([])
  const [pending, setPending] = useState<Set<string>>(new Set())
  const busy = useRef(new Set<string>())
  const [namePrompt, setNamePrompt] = useState<NamePrompt>()
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [confirmError, setConfirmError] = useState('')
  const [versionId, setVersionId] = useState<string>()
  const scroller = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(800)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(entries => { if (entries[0].contentRect.width > 0) setWidth(Math.round(entries[0].contentRect.width)) })
    if (main.current) observer.observe(main.current)
    return () => observer.disconnect()
  }, [])
  const searchRef = useRef<import('antd').InputRef>(null)
  const filtered = useMemo(() => documents.filter(doc =>
    (scope === 'trash' ? doc.trashedAt !== null : doc.trashedAt === null)
    && (scope !== 'favorite' || doc.favorite) && (kind === 'all' || doc.kind === kind)
    && doc.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => scope === 'recent' || sort === 'opened' ? b.openedAt - a.openedAt : sort === 'name' ? a.name.localeCompare(b.name, language) : sort === 'size' ? b.versions[0].file.size - a.versions[0].file.size : b.updatedAt - a.updatedAt), [documents, scope, kind, query, sort, language])
  const local = scope === 'local'
  const localFiles = useMemo(() => recent.filter(doc => (kind === 'all' || kindOf(doc.name) === kind)
    && doc.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, language) : sort === 'size' ? b.size - a.size : b.openedAt - a.openedAt), [recent, kind, query, sort, language])
  const count = local ? localFiles.length : filtered.length
  const totalSize = local ? localFiles.reduce((sum, doc) => sum + doc.size, 0) : filtered.reduce((sum, doc) => sum + doc.versions[0].file.size, 0)
  const picked = filtered.filter(doc => selection.includes(doc.id))
  const versionDocument = documents.find(doc => doc.id === versionId)
  useEffect(() => { if (versionId && !versionDocument) setVersionId(undefined) }, [versionId, versionDocument])
  useEffect(() => {
    const ids = new Set(filtered.map(doc => doc.id))
    setSelection(previous => previous.every(id => ids.has(String(id))) ? previous : previous.filter(id => ids.has(String(id))))
  }, [filtered])
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (!host.hidden && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !namePrompt && !confirmation && !versionId) {
        event.preventDefault(); event.stopPropagation(); searchRef.current?.focus({ cursor: 'all' })
      }
    }
    host.addEventListener('keydown', handle)
    return () => host.removeEventListener('keydown', handle)
  }, [host, namePrompt, confirmation, versionId])
  const execute = async (key: string, action: () => Promise<void>, success?: () => string, onError?: (error: string) => void) => {
    if (busy.current.has(key)) return
    busy.current.add(key); setPending(new Set(busy.current))
    try { await action(); if (success) void message.success(success()) }
    catch (error) { if (onError) onError(errorText(error)); else void message.error(locale.message(errorText(error))) }
    finally { busy.current.delete(key); setPending(new Set(busy.current)) }
  }
  const changeScope = (next: string) => { setScope(next); setSelection([]); scroller.current?.scrollTo(0, 0) }
  const promptName = (prompt: NamePrompt) => { setNamePrompt(prompt); setName(prompt.doc ? prompt.doc.name.replace(/\.[^.]+$/, '') : t(`未命名${KIND_LABEL[prompt.kind]}`, `Untitled ${englishKinds[prompt.kind]}`)); setNameError('') }
  const submitName = () => {
    if (!namePrompt) return
    void execute('name', async () => {
      fileName(name, namePrompt.kind)
      if (namePrompt.doc) await actions.mutate('rename', namePrompt.doc, { name })
      else await actions.create(namePrompt.kind, name)
      setNamePrompt(undefined)
    }, namePrompt.doc ? () => t('已重命名', 'Renamed') : undefined, setNameError)
  }
  const confirm = (value: Confirmation) => { setConfirmError(''); setConfirmation(value) }
  const batch = async (docs: OfficeDocument[], action: string, extra?: Record<string, string | number | boolean>) => {
    const failed: OfficeDocument[] = []
    const errors: string[] = []
    for (const doc of docs) {
      try { await actions.mutate(action, doc, extra) }
      catch (error) { failed.push(doc); errors.push(`${doc.name}${t('：', ': ')}${locale.message(errorText(error))}`) }
    }
    setSelection(failed.map(doc => doc.id))
    return { failed, error: failed.length ? t(`已完成 ${docs.length - failed.length} 个，${failed.length} 个未完成。${errors.join('；')}`, `${docs.length - failed.length} completed, ${failed.length} failed. ${errors.join('; ')}`) : '' }
  }
  const batchSelected = async (action: string, extra?: Record<string, string | number | boolean>) => {
    const result = await batch(picked, action, extra)
    if (result.error) throw new Error(result.error)
  }
  const remove = (docs: OfficeDocument[], permanent = false) => {
    let remaining = docs
    confirm({
      title: () => permanent ? t('彻底删除文件？', 'Permanently delete files?') : t('移入回收站？', 'Move to Trash?'), confirm: () => permanent ? t('彻底删除', 'Delete permanently') : t('移入回收站', 'Move to Trash'), danger: true,
      description: () => permanent
        ? t(`将彻底删除 ${docs.length} 个文件及其历史版本，此操作无法撤销。`, `This will permanently delete ${fileCount(docs.length)} and all previous versions. This cannot be undone.`)
        : t(`将 ${docs.length} 个文件移入回收站。需要时可以恢复文件及其历史版本。`, `Move ${fileCount(docs.length)} to Trash. You can restore the files and their version history later.`),
      async perform() {
        const result = await batch(remaining, permanent ? 'delete' : 'trash')
        remaining = result.failed
        if (result.error) throw new Error(`${result.error} ${t('重试只处理未完成的文件。', 'Only the failed files will be retried.')}`)
      },
    })
  }
  const rowMenu = (doc: OfficeDocument) => doc.trashedAt !== null ? [
    { key: 'delete', label: t('彻底删除', 'Delete permanently'), icon: <DeleteOutlined aria-hidden="true" />, danger: true, onClick: () => remove([doc], true) },
  ] : [
    { key: 'rename', label: t('重命名', 'Rename'), icon: <EditOutlined aria-hidden="true" />, onClick: () => promptName({ kind: doc.kind, doc }) },
    { key: 'duplicate', label: t('复制', 'Duplicate'), icon: <CopyOutlined aria-hidden="true" />, onClick: () => void execute(doc.id, () => actions.mutate('duplicate', doc), () => t('已创建副本', 'Copy created')) },
    { key: 'export', label: t('导出', 'Export'), icon: <DownloadOutlined aria-hidden="true" />, onClick: () => void execute(doc.id, () => actions.export(doc)) },
    { type: 'divider' as const },
    { key: 'versions', label: t('版本', 'Version history'), icon: <HistoryOutlined aria-hidden="true" />, onClick: () => setVersionId(doc.id) },
    { type: 'divider' as const },
    { key: 'trash', label: t('移入回收站', 'Move to Trash'), icon: <DeleteOutlined aria-hidden="true" />, danger: true, onClick: () => remove([doc]) },
  ]
  const resetFilters = () => { setQuery(''); setKind('all'); setSelection([]) }
  const hasFilter = Boolean(query.trim()) || kind !== 'all'
  const empty = <div className="office-empty">
    <span className="office-empty-mark" aria-hidden="true">{scope === 'trash' ? <DeleteOutlined aria-hidden="true" /> : hasFilter ? <SearchOutlined aria-hidden="true" /> : <InboxOutlined aria-hidden="true" />}</span>
    <h2>{hasFilter ? t('没有找到文件', 'No files found') : local ? t('还没有打开过本地文件', 'No recent local files') : scope === 'trash' ? t('回收站是空的', 'Trash is empty') : scope === 'favorite' ? t('还没有收藏文件', 'No favorites yet') : t('从一份文件开始', 'Start with a file')}</h2>
    <p>{hasFilter ? t('试试其他名称，或清除当前筛选。', 'Try another name or clear the filters.') : local ? t('打开已有文件，直接在原位置编辑和保存。', 'Open an existing file to edit and save it in place.') : scope === 'trash' ? t('删除的文件会保留在这里，直到你彻底删除。', 'Deleted files stay here until you remove them permanently.') : scope === 'favorite' ? t('点击文件旁的星标，把常用文件留在这里。', 'Select the star next to a file to keep it here.') : t('创建文档、表格、演示文稿，或将已有文件导入文档库。', 'Create a document, spreadsheet, or presentation, or import a file into the library.')}</p>
    {hasFilter ? <Button onClick={resetFilters}>{t('清除筛选', 'Clear filters')}</Button> : local ? <Button icon={<FolderOpenOutlined aria-hidden="true" />} loading={pending.has('pick')} onClick={() => void execute('pick', actions.pick)}>{t('打开本地文件', 'Open local file')}</Button> : scope === 'all' || scope === 'recent' ? <Button aria-label={t('导入文件', 'Import files')} icon={<UploadOutlined aria-hidden="true" />} loading={pending.has('import')} onClick={() => void execute('import', actions.import)}>{t('导入文档库', 'Import to library')}</Button> : null}
  </div>
  return <div className="office-library">
    <main ref={main} className="office-library-main">
      <header className="office-home-hero"><h1>{greeting}<span>{t('有什么想做的吗？', 'What would you like to do?')}</span></h1></header>
      <section className="office-quick-cards" aria-label={t('创建或打开文件', 'Create or open a file')}>
        {kinds.map(item => <button type="button" className="office-quick-card" key={item} aria-label={newTitle(item)} onClick={() => promptName({ kind: item })}>
          <OfficeFileBadge kind={item} size={34} /><span className="office-quick-copy"><strong>{labels[item]}</strong><span>.{item}</span></span>
        </button>)}
        <button type="button" className="office-quick-card office-import-card" aria-label={t('打开本地文件', 'Open local file')} aria-busy={pending.has('pick')} disabled={pending.has('pick')} onClick={() => void execute('pick', actions.pick)}>
          <span className="office-import-mark"><FolderOpenOutlined aria-hidden="true" /></span><span className="office-quick-copy"><strong>{pending.has('pick') ? t('正在打开…', 'Opening…') : t('打开本地文件', 'Open local file')}</strong><span>{t('在原位置编辑和保存', 'Edit and save in place')}</span></span>
        </button>
      </section>
      <div className="office-library-navigation">
        <nav aria-label={t('文档库导航', 'Library navigation')}>{scopes.map(item => <button type="button" className="office-nav-item" key={item.id} aria-current={scope === item.id ? 'page' : undefined} onClick={() => changeScope(item.id)}>{item.icon}<span>{t(item.label, item.english)}</span></button>)}</nav>
        <Input ref={searchRef} className="office-search" prefix={<SearchOutlined aria-hidden="true" />} allowClear placeholder={t('搜索文件名称', 'Search by file name')} aria-label={t('搜索文件', 'Search files')} value={query} onChange={event => { setQuery(event.target.value); setSelection([]) }} />
      </div>
      <div className="office-library-tools">
        <div className="office-type-filters" role="group" aria-label={t('文件类型', 'File type')}>{[['all', t('全部', 'All')], ...Object.entries(labels)].map(([id, label]) => <button type="button" key={id} aria-pressed={kind === id} onClick={() => { setKind(id); setSelection([]) }}>{label}</button>)}</div>
        <div className="office-list-order">{!local && scope !== 'trash' && <Button size="small" type="text" aria-label={t('导入文件', 'Import files')} icon={<UploadOutlined aria-hidden="true" />} loading={pending.has('import')} onClick={() => void execute('import', actions.import)}>{t('导入文档库', 'Import to library')}</Button>}<Select variant="borderless" className="office-sort" aria-label={t('排序方式', 'Sort by')} value={scope === 'recent' ? 'opened' : sort} onChange={value => { setSort(value); if (scope === 'recent') setScope('all') }} options={[{ value: 'updated', label: local ? t('最近打开', 'Last opened') : t('最近修改', 'Last modified') }, { value: 'opened', label: t('最近打开', 'Last opened') }, { value: 'name', label: t('名称', 'Name') }, { value: 'size', label: t('文件大小', 'File size') }]} /><span>{t(`${count} 个文件`, fileCount(count))}</span></div>
      </div>
      <div className={`office-selection-bar ${picked.length ? 'has-selection' : ''}`}>
        {picked.length ? <><strong>{t(`已选择 ${picked.length} 个文件`, `${fileCount(picked.length)} selected`)}</strong><div className="office-actions">{scope === 'trash' ? <Button size="small" icon={<UndoOutlined aria-hidden="true" />} loading={pending.has('batch')} onClick={() => void execute('batch', () => batchSelected('restore'), () => t('已恢复所选文件', 'Selected files restored'))}>{t('恢复所选', 'Restore selected')}</Button> : <Button size="small" icon={<StarOutlined aria-hidden="true" />} loading={pending.has('batch')} onClick={() => void execute('batch', () => batchSelected('favorite', { value: true }), () => t('已收藏所选文件', 'Selected files added to Favorites'))}>{t('收藏所选', 'Add to Favorites')}</Button>}
          <Button size="small" danger icon={<DeleteOutlined aria-hidden="true" />} disabled={pending.has('batch')} onClick={() => remove(picked, scope === 'trash')}>{scope === 'trash' ? t('彻底删除', 'Delete permanently') : t('移入回收站', 'Move to Trash')}</Button><Button type="text" size="small" onClick={() => setSelection([])}>{t('取消选择', 'Deselect')}</Button></div></> : hasFilter ? <><span>{t(`${t(`${count} 个文件`, fileCount(count))}符合筛选`, count === 1 ? '1 matching file' : `${count} matching files`)}</span><Button type="text" size="small" onClick={resetFilters}>{t('清除筛选', 'Clear filters')}</Button></> : null}
      </div>
      <div className="office-table-area" ref={scroller}>
        {local ? <Table<EditableDocument> className="office-file-table" rowKey="id" tableLayout="fixed" pagination={false} dataSource={localFiles} loading={loading} locale={{ emptyText: empty }}
          onRow={doc => ({ 'data-document-id': doc.id, onDoubleClick: event => { if (!(event.target as HTMLElement).closest('button')) void execute(doc.id, () => actions.resume(doc)) } })}
          columns={([
            { title: t('文件名称', 'File name'), key: 'name', render: (_, doc) => <div className="office-file-identity"><OfficeFileBadge kind={kindOf(doc.name)} size={26} /><div className="office-file-label"><button type="button" className="office-file-name" title={doc.name} disabled={pending.has(doc.id)} onClick={() => void execute(doc.id, () => actions.resume(doc))}>{doc.name}</button><span className="office-local-location" title={doc.location}>{doc.location}{doc.recovery ? t(' · 有恢复草稿', ' · Recovery draft available') : ''}</span></div></div> },
            { title: t('最近打开', 'Last opened'), key: 'opened', width: 140, render: (_, doc) => <time>{formatDate(doc.openedAt)}</time> },
            { title: t('大小', 'Size'), key: 'size', width: 88, render: (_, doc) => sizeLabel(doc.size) },
            { title: t('操作', 'Actions'), key: 'actions', width: 100, className: 'office-row-actions', render: (_, doc) => <div className="office-row-buttons"><Button type="text" size="small" loading={pending.has(doc.id)} onClick={() => void execute(doc.id, () => actions.resume(doc))}>{t('打开', 'Open')}</Button><LibraryDropdown items={[{ key: 'forget', label: t('移除记录', 'Remove from list'), disabled: doc.recovery, onClick: () => void execute(doc.id, () => actions.forget(doc)) }]}><Button type="text" size="small" aria-label={t('更多操作', 'More actions')} disabled={pending.has(doc.id)} icon={<EllipsisOutlined aria-hidden="true" />} /></LibraryDropdown></div> },
          ] satisfies TableColumnsType<EditableDocument>).filter(column => (column.key !== 'size' || width > 670) && (column.key !== 'opened' || width > 510))} /> :
        <Table<OfficeDocument> className="office-file-table" rowKey="id" tableLayout="fixed" pagination={false} dataSource={filtered} loading={loading} locale={{ emptyText: empty }}
          rowSelection={{ selectedRowKeys: selection, onChange: keys => setSelection(keys), columnWidth: 40, columnTitle: undefined, getTitleCheckboxProps: () => ({ 'aria-label': t('选择所有文件', 'Select all files') }), getCheckboxProps: doc => ({ 'aria-label': t(`选择 ${doc.name}`, `Select ${doc.name}`), disabled: pending.has(doc.id) }) }}
          onRow={doc => ({ 'data-document-id': doc.id, onDoubleClick: event => { if (doc.trashedAt === null && !(event.target as HTMLElement).closest('button,input')) void execute(doc.id, () => actions.open(doc)) } })}
          columns={([
            { title: t('文件名称', 'File name'), key: 'name', render: (_, doc) => <div className="office-file-identity"><OfficeFileBadge kind={doc.kind} size={26} /><div className="office-file-label">{scope === 'trash' ? <strong title={doc.name}>{doc.name}</strong> : <button type="button" className="office-file-name" title={doc.name} disabled={pending.has(doc.id)} onClick={() => void execute(doc.id, () => actions.open(doc))}>{doc.name}</button>}<span className="office-mobile-size">{sizeLabel(doc.versions[0].file.size)}</span></div></div> },
            { title: scope === 'trash' ? t('删除时间', 'Deleted') : t('修改时间', 'Modified'), key: 'updated', width: 140, className: 'office-column-date', render: (_, doc) => <time title={new Date(scope === 'trash' ? doc.trashedAt! : doc.updatedAt).toLocaleString(language)}>{formatDate(scope === 'trash' ? doc.trashedAt! : doc.updatedAt)}</time> },
            { title: t('大小', 'Size'), key: 'size', width: 88, className: 'office-column-size', render: (_, doc) => sizeLabel(doc.versions[0].file.size) },
            { title: t('操作', 'Actions'), key: 'actions', width: 140, className: 'office-row-actions', render: (_, doc) => <div className="office-row-buttons">{scope === 'trash' ? <Button aria-label={t('恢复', 'Restore')} type="text" size="small" loading={pending.has(doc.id)} onClick={() => void execute(doc.id, () => actions.mutate('restore', doc), () => t('已恢复文件', 'File restored'))}>{t('恢复', 'Restore')}</Button> : <><Button aria-label={t('打开', 'Open')} aria-busy={pending.has(doc.id)} type="text" size="small" loading={pending.has(doc.id)} onClick={() => void execute(doc.id, () => actions.open(doc))}>{t('打开', 'Open')}</Button><Tooltip title={doc.favorite ? t('取消收藏', 'Remove from Favorites') : t('收藏', 'Add to Favorites')}><Button type="text" size="small" className={doc.favorite ? 'office-star-active' : ''} aria-label={doc.favorite ? t('取消收藏', 'Remove from Favorites') : t('收藏', 'Add to Favorites')} disabled={pending.has(doc.id)} icon={doc.favorite ? <StarFilled aria-hidden="true" /> : <StarOutlined aria-hidden="true" />} onClick={() => void execute(doc.id, () => actions.mutate('favorite', doc, { value: !doc.favorite }))} /></Tooltip></>}
              <LibraryDropdown items={rowMenu(doc)}><Button type="text" size="small" aria-label={t('更多操作', 'More actions')} disabled={pending.has(doc.id)} icon={<EllipsisOutlined aria-hidden="true" />} /></LibraryDropdown></div> },
          ] satisfies TableColumnsType<OfficeDocument>).filter(column => (column.key !== 'size' || width > 670) && (column.key !== 'updated' || width > 510))} />}
      </div>
      <footer className="office-library-footer"><span>{sizeLabel(totalSize)} · {t(`${count} 个文件`, fileCount(count))}</span><span>{local ? t('保存时更新原文件', 'Saving updates the original file') : t('自动保存到文档库 · 保留最近 12 个版本', 'Autosaved to the library · Last 12 versions kept')}</span></footer>
    </main>
    <Modal title={namePrompt?.doc ? t('重命名', 'Rename') : newTitle(namePrompt?.kind ?? 'docx')} open={Boolean(namePrompt)} getContainer={() => host} destroyOnHidden onCancel={() => { if (!pending.has('name')) setNamePrompt(undefined) }} onOk={submitName} confirmLoading={pending.has('name')} okText={namePrompt?.doc ? t('保存名称', 'Save name') : t('创建', 'Create')} cancelText={t('取消', 'Cancel')} cancelButtonProps={{ disabled: pending.has('name') }} maskClosable={!pending.has('name')} keyboard={!pending.has('name')} afterOpenChange={open => { if (open) host.querySelector<HTMLInputElement>('#office-file-name')?.select() }}>
      <p className="office-form-description">{namePrompt?.doc ? t('修改文档库中的名称，文件内容和版本保持不变。', 'Rename the file in your library without changing its contents or versions.') : t('文件会自动保存到文档库。', 'This file will be saved automatically to the library.')}</p>
      <Form layout="vertical" onFinish={submitName}><Form.Item label={t('文件名称', 'File name')} htmlFor="office-file-name" validateStatus={nameError ? 'error' : undefined} help={locale.message(nameError) || t('最多 100 个字符，不包含路径或特殊字符。', 'Up to 100 characters. No paths or special characters.')}><Input id="office-file-name" value={name} disabled={pending.has('name')} maxLength={105} suffix={`.${namePrompt?.kind ?? ''}`} onChange={event => { setName(event.target.value); setNameError('') }} onPressEnter={event => { event.preventDefault(); submitName() }} /></Form.Item></Form>
    </Modal>
    <Modal title={confirmation?.title()} open={Boolean(confirmation)} getContainer={() => host} destroyOnHidden onCancel={() => { if (!pending.has('confirm')) setConfirmation(undefined) }} okText={confirmation?.confirm()} cancelText={t('取消', 'Cancel')} okButtonProps={{ danger: confirmation?.danger }} confirmLoading={pending.has('confirm')} cancelButtonProps={{ disabled: pending.has('confirm') }} keyboard={!pending.has('confirm')} maskClosable={!pending.has('confirm')} onOk={() => void execute('confirm', async () => { await confirmation?.perform(); setConfirmation(undefined) }, undefined, setConfirmError)}>
      <p className="office-form-description">{confirmation?.description()}</p>{confirmError && <Alert type="error" title={locale.message(confirmError)} showIcon />}
    </Modal>
    <Drawer title={t('版本历史', 'Version history')} open={Boolean(versionId && versionDocument)} onClose={() => setVersionId(undefined)} getContainer={() => host} rootStyle={{ position: 'absolute' }} size={440} destroyOnHidden>
      {versionDocument && <><div className="office-drawer-document"><OfficeFileBadge kind={versionDocument.kind} size={34} /><div><strong>{versionDocument.name}</strong><span>{labels[versionDocument.kind]} · {sizeLabel(versionDocument.versions[0].file.size)}</span></div></div>
        <dl className="office-file-details"><div><dt>{t('创建于', 'Created')}</dt><dd>{new Date(versionDocument.createdAt).toLocaleString(language)}</dd></div><div><dt>{t('最近打开', 'Last opened')}</dt><dd>{versionDocument.openedAt ? new Date(versionDocument.openedAt).toLocaleString(language) : t('尚未打开', 'Not opened yet')}</dd></div></dl>
        <p className="office-version-help">{t('恢复历史版本后，当前版本仍会保留在历史记录中。', 'Restoring a version keeps the current version in the history.')}</p><div className="office-version-list">{versionDocument.versions.map((version, index) => <div className="office-version-row" key={version.id}>
          <span className={`office-version-dot ${index === 0 ? 'current' : ''}`} /><div className="office-version-content"><div className="office-version-title"><strong>{index === 0 ? t('当前版本', 'Current version') : language === 'en-US' ? versionLabels.get(version.label) ?? version.label : version.label}</strong>{index === 0 && <Tag color="success">{t('最新', 'Latest')}</Tag>}</div><span className="office-muted">{formatDate(version.createdAt)} · {sizeLabel(version.file.size)}</span><div className="office-actions"><Button aria-label={t('导出', 'Export')} size="small" type="text" icon={<DownloadOutlined aria-hidden="true" />} loading={pending.has(version.id)} onClick={() => void execute(version.id, () => actions.export(versionDocument, version.id))}>{t('导出', 'Export')}</Button>{index > 0 && <Button size="small" type="text" icon={<UndoOutlined aria-hidden="true" />} onClick={() => confirm({ title: () => t('恢复此版本？', 'Restore this version?'), description: () => t('当前版本将保留在历史记录中。其他页面需要重新打开此文件。', 'The current version will stay in the history. Reopen the file in other tabs to see the change.'), confirm: () => t('恢复版本', 'Restore version'), perform: () => actions.mutate('restoreVersion', versionDocument, { versionId: version.id }) })}>{t('恢复', 'Restore')}</Button>}</div></div>
        </div>)}</div></>}
    </Drawer>
  </div>
}

export function mountLibrary(host: HTMLElement, actions: LibraryActions, locale: OfficeLocale = defaultLocale) {
  const root = createRoot(host)
  let documents: OfficeDocument[] = []
  let recent: EditableDocument[] = []
  let loading = true
  const render = () => root.render(<OfficeTheme host={host} locale={locale}><Library host={host} actions={actions} documents={documents} recent={recent} loading={loading} /></OfficeTheme>)
  render()
  return { update(next: OfficeDocument[], local: EditableDocument[] = []) { documents = next; recent = local; loading = false; render() }, dispose() { root.unmount() } }
}
