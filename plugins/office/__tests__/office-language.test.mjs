import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { repository } from './paths.mjs'

const { chromium, expect } = await import(pathToFileURL(path.join(repository, 'node_modules/@playwright/test/index.mjs')).href)

test('Office switches language in place while renaming, editing and confirming a close', async () => {
  const { outputFiles } = await build({
    absWorkingDir: path.resolve(import.meta.dirname, '..'), entryPoints: ['src/view.ts'], outfile: 'view.js', write: false,
    bundle: true, format: 'esm', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
    external: ['./docx-editor', './pdf-editor', './slides-editor', './sheets-editor', './sheets-import'],
  })
  const files = new Map(outputFiles.map(file => [`/${path.basename(file.path)}`, file.text]))
  files.set('/docx-editor', `export async function mountDocxEditor({ container, onDirty }) {
    const input = document.createElement('textarea')
    container.append(input)
    input.oninput = () => onDirty(true)
    return { save: async () => new TextEncoder().encode(input.value), dispose: () => input.remove() }
  }`)
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH })
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><style>body{height:100vh;margin:0}</style><body></body>' })
      const body = files.get(url.pathname)
      return body ? route.fulfill({ contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body }) : route.abort()
    })
    await page.goto('https://office.test/')
    await page.evaluate(async () => {
      const { render } = await import('/view.js')
      const local = { id: 'local', name: '我的文件.docx', kind: 'file', writable: true, location: 'My files', size: 10, openedAt: 1000 }
      const doc = { id: 'doc', name: '已有文件.docx', kind: 'docx', revision: 7, createdAt: 1000, updatedAt: 1000, openedAt: 1000, favorite: false, trashedAt: null,
        versions: [{ id: 'initial', createdAt: 1000, label: '初始版本', file: { id: 'file', name: '已有文件.docx', size: 1024 } }] }
      const listeners = new Set()
      window.abort = new AbortController()
      window.requests = []
      const context = {
        signal: window.abort.signal, environment: { language: 'en-US', colorScheme: 'light' },
        onEnvironmentChange(listener) { listeners.add(listener); return { dispose: () => listeners.delete(listener) } },
        onMessage: () => ({ dispose() {} }), onBeforeClose: listener => { window.canClose = listener; return { dispose() {} } },
        references: { onReveal: () => ({ dispose() {} }) }, setState: async () => {}, setDocumentInfo: async info => { window.info = info },
        commands: { execute: async (_, input) => {
          if (input.action === 'rename') { window.requests.push(input); doc.name = `${input.name}.docx` }
          return { ok: true, value: { documents: [structuredClone(doc)] } }
        } },
        documents: { list: async () => [local], resume: async () => local, read: async () => new Uint8Array(), backup: async () => local, close: async () => {} },
      }
      window.switchLanguage = language => {
        context.environment = { ...context.environment, language }
        for (const listener of listeners) listener(context.environment)
      }
      window.listenerCount = () => listeners.size
      await render(context, document.body)
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const change = language => page.evaluate(value => window.switchLanguage(value), language)
    const search = page.getByRole('textbox', { name: 'Search files' })
    await search.fill('文件')
    await page.getByRole('checkbox', { name: 'Select 已有文件.docx' }).check()
    await button('More actions').click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    const name = page.locator('#office-file-name')
    await name.fill('Mixed 名称')
    await change('zh-CN')
    await expect(page.getByRole('dialog', { name: '重命名' })).toBeVisible()
    await expect(name).toHaveValue('Mixed 名称')
    await expect(page.locator('.office-search input')).toHaveValue('文件')
    await expect(page.locator('.office-selection-bar')).toContainText('已选择 1 个文件')
    await button('保存名称').click()
    await expect(name).toBeHidden()
    assert.deepEqual(await page.evaluate(() => window.requests), [{ action: 'rename', id: 'doc', revision: 7, name: 'Mixed 名称' }])
    await button('本地文件').click()
    await button('我的文件.docx').click()
    const editor = page.locator('.office-editor-canvas textarea')
    await editor.fill('Draft 尚未保存')
    await expect(page.locator('.office-save-state')).toHaveText('未保存')
    await change('en-US')
    await expect(page.locator('.office-save-state')).toHaveText('Unsaved')
    await page.evaluate(() => { window.decision = window.canClose() })
    await expect(page.getByRole('dialog', { name: 'Save changes to 我的文件.docx?' })).toBeVisible()
    await change('zh-CN')
    await expect(page.getByRole('dialog', { name: '保存对 我的文件.docx 的修改？' })).toBeVisible()
    await button('取消').click()
    assert.equal(await page.evaluate(() => window.decision), false)
    await expect(editor).toHaveValue('Draft 尚未保存')
    assert.deepEqual(await page.evaluate(() => window.info), { title: '我的文件.docx', dirty: true })
    assert.equal(await page.evaluate(() => { window.abort.abort(); return window.listenerCount() }), 0)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})
