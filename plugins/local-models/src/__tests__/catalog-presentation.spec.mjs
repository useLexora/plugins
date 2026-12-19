import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogTags, choiceBytes, formatCount, formatDate, initialSelection, quantization } from '../catalogPresentation.js'
import { localeFor } from '../locale.js'
import { downloadPresentation } from '../downloadPresentation.js'
import { modelGuidance } from '../modelPresentation.js'

test('localized discovery and progress preserve source metadata, file paths and action IDs', () => {
  const en = localeFor('en-US'), zh = localeFor('zh-CN')
  const metadata = { recipe: 'vision', tags: ['gguf', 'license:对话', 'zh'] }
  assert.deepEqual(catalogTags(metadata, en), ['Chat + images', 'GGUF', '对话', 'zh'])
  assert.equal(formatCount(12500, en), '12.5K')
  assert.equal(formatCount(12500, zh), '1.3 万')
  assert.equal(formatDate('2025-10-01T12:00:00', en), '10/1/2025')
  const job = { modelId: 'custom', state: 'preparing', mode: 'download', phase: 'download', lastReceivedAt: 1000 }
  const progress = downloadPresentation(job, 13000, en)
  assert.equal(progress.waiting, 'No data received for 12 seconds')
  assert.equal(progress.label, 'Waiting for data')
  const guidance = locale => modelGuidance({ id: job.modelId }, { job }, [], locale)
  assert.equal(guidance(en).action, 'cancel')
  assert.equal(guidance(en).actionLabel, 'Cancel task')
  assert.equal(guidance(zh).actionLabel, '取消任务')
  assert.equal(en.feedback('请填写 目录/对话.gguf 的完整 SHA-256（64 位十六进制字符）'), 'Enter the full SHA-256 for 目录/对话.gguf (64 hexadecimal characters).')
  assert.equal(en.feedback('未知错误原文'), '未知错误原文')
  assert.equal(en.t('清理 {name}？', { name: '模型{count}' }), 'Clear files for 模型{count}?')
})

test('model identity tags always contain a task and preserve known metadata after adding locally', () => {
  const metadata = { tags: ['gguf', 'license:apache-2.0', 'en', 'zh', 'region:us'], libraryName: 'gguf' }
  assert.deepEqual(catalogTags({ recipe: 'chat', ...metadata }), ['对话', 'GGUF', 'apache-2.0', 'en', 'zh'])
  assert.deepEqual(catalogTags({ runtime: 'vision', metadata }), ['对话＋图片', 'GGUF', 'apache-2.0', 'en', 'zh'])
  assert.deepEqual(catalogTags({ recipe: 'asr' }), ['语音转写'])
})

test('a sharded choice shows the size of its whole download, not just its first file', () => {
  const first = { path: 'model-00001-of-00002.gguf', bytes: 1024 }
  const second = { path: 'model-00002-of-00002.gguf', bytes: 512 }
  assert.equal(choiceBytes({ ...first, parts: [first, second] }), 1536)
  assert.equal(choiceBytes({ ...first, parts: [first, { ...second, bytes: null }] }), null)
  assert.equal(choiceBytes({ path: 'model.gguf', bytes: 0 }), 0)
})

test('file precision is extracted from file names, never invented for arbitrary files', () => {
  assert.equal(quantization('weights/model-Q4_K_M.gguf'), 'Q4_K_M')
  assert.equal(quantization('model.IQ3_XXS.gguf'), 'IQ3_XXS')
  assert.equal(quantization('model-F16.gguf'), 'F16')
  assert.equal(quantization('encoder.int8.onnx'), 'INT8')
  assert.equal(quantization('tokens.txt'), '')
  assert.equal(quantization('Qwen3-8B.gguf'), '')
})

test('initial file selection covers required roles without opting into optional files', () => {
  assert.deepEqual(initialSelection([
    { id: 'model', choices: [{ path: 'model-Q8_0.gguf' }, { path: 'model-Q4_K_M.gguf' }] },
    { id: 'projector', choices: [{ path: 'mmproj-F16.gguf' }] },
    { id: 'lexicon', optional: true, choices: [{ path: 'lexicon.txt' }] },
    { id: 'missing', choices: [] },
  ]), { model: 'model-Q4_K_M.gguf', projector: 'mmproj-F16.gguf', lexicon: '', missing: '' })
})
