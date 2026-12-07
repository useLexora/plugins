import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

const source = new URL('../plugins/auto-title/', import.meta.url)
const { activate, migrate } = await import(process.env.AUTO_TITLE_ENTRY ? pathToFileURL(process.env.AUTO_TITLE_ENTRY) : new URL('extension.ts', source))
const manifest = JSON.parse(await readFile(new URL('extension.json', source), 'utf8'))
const action = manifest.contributes.agent.actions[0]
const user = text => ({ role: 'user', text })
const assistant = text => ({ role: 'assistant', text })
const initialData = prompt => JSON.parse(prompt.slice(prompt.indexOf('\n') + 1))
const model = { providerId: 'test-provider', modelId: 'test-model' }
const truncated = () => { throw new Error('EXTENSION_MODEL_TRUNCATED') }
const task = (id, titleSource = 'fallback') => ({ id, title: `original-${id}`, titleSource, revision: 0 })

async function fixture({ stored = {}, version = manifest.dataVersion, updateOnGoalChange = false, oldHost = false } = {}) {
  let execute
  const calls = []
  const writes = []
  let reads = 0
  const reload = async () => {
    if (version !== manifest.dataVersion) {
      stored = migrate(structuredClone(stored), version, manifest.dataVersion)
      version = manifest.dataVersion
    }
    await activate({
      configuration: { get: async () => ({ enabled: true, model, updateOnGoalChange }), onChange() {} },
      conditions: { register() {} },
      storage: {
        get: async () => structuredClone(stored),
        set: async value => { await Promise.resolve(); stored = structuredClone(value) },
      },
      agent: { registerAction: (id, callback) => { assert.equal(id, action.id); execute = callback } },
    })
  }
  await reload()
  return {
    reload, calls, writes, get stored() { return structuredClone(stored) }, get reads() { return reads },
    fire(t, type, { texts = [], messageId = 'first', answer = () => '简短标题', signal = new AbortController().signal } = {}) {
      assert.ok(action.triggers.includes(type), `undeclared trigger: ${type}`)
      const revision = t.revision
      const generate = async (request, preferences) => {
        calls.push(structuredClone({ request, preferences }))
        return { text: await answer(request, preferences), model }
      }
      return execute({
        cause: { type, data: { conversationId: t.id, branchId: 'branch', runId: `run-${messageId}`, messageId, triggeringMessageId: messageId } },
        signal,
        task: {
          get: async () => ({ id: t.id, title: t.title, titleSource: t.titleSource }),
          messages: async () => { reads++; return structuredClone(texts) },
          rename: async ({ title }) => {
            writes.push({ id: t.id, title })
            if (revision !== t.revision || ['manual', 'legacy'].includes(t.titleSource))
              return { applied: false }
            Object.assign(t, { title, titleSource: 'generated', revision: revision + 1 })
            return { applied: true }
          },
        },
        models: { generateText: oldHost ? request => generate(request) : generate },
      })
    },
  }
}

const created = 'task:created'
const reply = 'task:reply:started'
const completed = 'task:turn:completed'

test('插件只声明后台命名事件，不提供任务菜单入口', () => {
  assert.deepEqual(manifest.contributes.agent.actions.flatMap(action => action.triggers).sort(), [created, reply, completed].sort())
  assert.ok(!manifest.contributes.menus?.some(menu => menu.target === 'task.actions'))
})

test('首次请求：等待问候，选最早的任务文本，不带其他用户文本、助手或现有标题；同输入不再评估', async () => {
  const f = await fixture({ updateOnGoalChange: true })
  const t = task('privacy')
  await f.fire(t, created)
  const intro = [user('您好！'), assistant('private-answer'), user('Hi!'), user('... 👋')]
  await f.fire(t, reply, { texts: intro })
  assert.equal(f.calls.length, 0)
  const texts = [...intro, user('修图'), assistant('private-second-answer'), user('follow-up-not-for-model')]
  assert.equal((await f.fire(t, reply, { texts, messageId: 'next' })).status, 'completed')
  await f.fire(t, reply, { texts, messageId: 'next' })
  await f.fire(t, completed, { texts, messageId: 'next' })
  assert.equal(f.calls.length, 1)
  const [{ request, preferences }] = f.calls
  assert.deepEqual(initialData(request.prompt), { userRequest: '修图' })
  for (const secret of ['private-answer', 'private-second-answer', 'follow-up-not-for-model', 'original-privacy', 'currentTitle'])
    assert.ok(!JSON.stringify(request).includes(secret))
  assert.equal(request.maxTokens, 1024)
  assert.deepEqual(request.model, model)
  assert.deepEqual(preferences, { reasoning: 'off' })
  assert.equal(t.titleSource, 'generated')
})

test('初始任务识别不依赖中文或长度；模型判为无目标后跨重载等待新的有效输入', async () => {
  const f = await fixture()
  const t = task('new-input')
  await f.fire(t, created)
  const texts = [user('how is your afternoon going?')]
  await f.fire(t, reply, { texts, answer: () => '' })
  await f.reload()
  await f.fire(t, reply, { texts })
  const followup = [...texts, assistant('private small talk'), user('OK.')]
  await f.fire(t, reply, { texts: followup, messageId: 'ok' })
  await f.fire(t, reply, { texts: [...followup, user('SQL')], messageId: 'sql' })
  assert.deepEqual(f.calls.map(c => initialData(c.request.prompt)), [{ userRequest: texts[0].text }, { userRequest: 'SQL' }])
  assert.equal(t.titleSource, 'generated')
  assert.ok(!JSON.stringify(f.stored).includes(texts[0].text))
})

test('首次连续截断：两次调用后跨重载及十轮新输入不重放，其他任务和升级前数据保留', async () => {
  const f = await fixture({ stored: { pendingTasks: ['other', 'paused'], retained: { untouched: 7 } }, version: 1, updateOnGoalChange: true })
  const t = task('paused')
  const texts = [user('整理收据'), assistant('private-reply')]
  await assert.rejects(f.fire(t, reply, { texts, answer: truncated }), /^Error: EXTENSION_MODEL_TRUNCATED$/)
  assert.deepEqual(f.calls.map(c => c.request.maxTokens), [1024, 2048])
  assert.deepEqual(f.calls.map(c => c.preferences), [{ reasoning: 'off' }, { reasoning: 'off' }])
  assert.deepEqual(f.calls[1].request, { ...f.calls[0].request, maxTokens: 2048 })
  assert.deepEqual(f.stored.pendingTasks, ['other'])
  assert.deepEqual(f.stored.retained, { untouched: 7 })
  for (let i = 0; i < 10; i++) {
    if (i === 0 || i === 5) await f.reload()
    texts.push(user(`后续任务 ${i}`))
    for (const type of [reply, completed])
      await f.fire(t, type, { texts, messageId: `extra-${i}`, answer: truncated })
  }
  assert.equal(f.calls.length, 2)
  assert.equal(f.reads, 1)
  assert.equal(f.writes.length, 0)
  assert.equal(t.title, 'original-paused')
  const other = task('other')
  assert.equal((await f.fire(other, reply, { texts: [user('整理发票')] })).status, 'completed')
})

test('仅截断触发一次提额，旧一参宿主仍接受同一模型；非截断、空和非法结果不得当作截断', async () => {
  const f = await fixture({ oldHost: true })
  const t = task('budget')
  const texts = [user('总结报告')]
  await f.fire(t, created)
  await assert.rejects(f.fire(t, reply, { texts, messageId: 'failed', answer: () => { throw new Error('EXTENSION_MODEL_FAILED') } }), /EXTENSION_MODEL_FAILED/)
  await f.fire(t, reply, { texts, messageId: 'failed' })
  assert.equal(f.calls.length, 1)
  await assert.rejects(f.fire(t, reply, { texts, messageId: 'invalid', answer: () => 'a\nb' }), /TITLE_INVALID/)
  assert.equal(f.calls.length, 2)
  assert.equal(f.writes.length, 0)
  const answer = request => request.maxTokens === 1024 ? truncated() : '报告摘要'
  assert.equal((await f.fire(t, reply, { texts, messageId: 'try-again', answer })).status, 'completed')
  assert.deepEqual(f.calls.map(c => c.request.maxTokens), [1024, 1024, 1024, 2048])
  assert.ok(f.calls.every(c => c.preferences === undefined && c.request.model.providerId === model.providerId && !('reasoning' in c.request)))
})

test('模型返回明显的执行计划时拒绝保存，不从答复猜标题也不再次请求模型', async () => {
  const f = await fixture()
  const t = task('not-a-title')
  await f.fire(t, created)
  for (const [i, answer] of ['我先查看变更内容和当前测试状态。', 'I’ll check the report first.'].entries()) {
    await assert.rejects(f.fire(t, reply, { texts: [user('核对报表')], messageId: `test-${i}`, answer: () => answer }), /TITLE_INVALID/)
  }
  assert.deepEqual(f.calls.map(c => c.request.maxTokens), [1024, 1024])
  assert.equal(f.writes.length, 0)
  assert.equal(t.titleSource, 'fallback')
})

test('目标更新使用当前标题和有限对话；连续截断后保留原标题并停止更新，不影响其他任务', async () => {
  const f = await fixture({ updateOnGoalChange: true })
  const t = task('update', 'generated')
  const texts = [user('翻译'), assistant('译文'), user('改为整理词汇')]
  await assert.rejects(f.fire(t, completed, { texts, answer: truncated }), /EXTENSION_MODEL_TRUNCATED/)
  assert.deepEqual(JSON.parse(f.calls[0].request.prompt), { currentTitle: t.title, messages: texts })
  await f.reload()
  for (let i = 0; i < 10; i++)
    await f.fire(t, completed, { texts, messageId: `turn-${i}` })
  assert.equal(f.calls.length, 2)
  assert.equal(f.writes.length, 0)
  assert.equal(t.title, 'original-update')
  const other = task('other', 'generated')
  await f.fire(other, completed, { texts, messageId: 'updated', answer: () => '整理词汇' })
  assert.equal(other.title, '整理词汇')
  await f.fire(other, completed, { texts, messageId: 'updated' })
  assert.equal(f.calls.length, 3)
})

test('旧 fallback 不补做首次命名；所有命名事件均保留手动和历史标题', async () => {
  const f = await fixture({ updateOnGoalChange: true })
  const texts = [user('优化查询')]
  await f.fire(task('old'), reply, { texts })
  assert.equal(f.calls.length, 0)
  for (const source of ['manual', 'legacy']) {
    const t = task(source, source)
    for (const type of [created, reply, completed])
      await f.fire(t, type, { texts })
    assert.equal(t.titleSource, source)
    assert.equal(t.revision, 0)
  }
  assert.equal(f.calls.length, 0)
  assert.equal(f.writes.length, 0)
})

test('并行重复事件只发一个请求；模型等待期间用户改名，宿主拒绝过期写入，插件不覆盖或重试', async () => {
  const f = await fixture()
  const t = task('concurrent')
  const other = task('other-concurrent')
  await Promise.all([f.fire(t, created), f.fire(other, created)])
  assert.deepEqual(new Set(f.stored.pendingTasks), new Set([t.id, other.id]))
  const entered = Promise.withResolvers(), result = Promise.withResolvers()
  const texts = [user('整理文档')]
  const inflight = f.fire(t, reply, { texts, answer: async () => { entered.resolve(); return result.promise } })
  await entered.promise
  assert.equal((await f.fire(t, reply, { texts })).status, 'skipped')
  assert.equal(f.calls.length, 1)
  Object.assign(t, { titleSource: 'manual', title: '最新的手动标题', revision: t.revision + 1 })
  result.resolve('过期自动标题')
  assert.equal((await inflight).status, 'skipped')
  assert.equal(t.title, '最新的手动标题')
  assert.equal(f.writes.length, 1)
  await f.fire(t, reply, { texts, messageId: 'next' })
  assert.equal(f.calls.length, 1)
})

test('旧调用取消后不再提额，也不影响新调用结果及其他任务存储', async () => {
  const f = await fixture()
  const t = task('cancel'), other = task('unrelated')
  await Promise.all([f.fire(t, created), f.fire(other, created)])
  const entered = Promise.withResolvers(), result = Promise.withResolvers()
  const controller = new AbortController()
  const texts = [user('整理收据')]
  const inflight = f.fire(t, reply, { texts, signal: controller.signal, answer: async () => { entered.resolve(); return result.promise } })
  await entered.promise
  controller.abort()
  assert.equal((await f.fire(t, reply, { texts, messageId: 'next' })).status, 'completed')
  result.reject(new Error('EXTENSION_MODEL_TRUNCATED'))
  await assert.rejects(inflight, { name: 'AbortError' })
  assert.deepEqual(f.calls.map(c => c.request.maxTokens), [1024, 1024])
  assert.deepEqual(f.stored.pendingTasks, [other.id])
  assert.equal(f.writes.length, 1)
})
