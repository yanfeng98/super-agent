import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import ToolRuntime, { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonSchemaNode } from '@deepseek-ai/dsh-tools'
import { parseToolCallArguments, repairToolArguments } from '../src/argument-repair.ts'

const signal = new AbortController().signal

async function setup(): Promise<Context> {
  const ctx = new Context()
  provideWorkingDirectoryFixture(ctx)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  return ctx
}

describe('parseToolCallArguments', () => {
  it('parses valid JSON, maps empty input to {}, and preserves unrepaired input', () => {
    expect(parseToolCallArguments('{"a":1}')).toEqual({ a: 1 })
    expect(parseToolCallArguments('')).toEqual({})
    expect(parseToolCallArguments('{invalid')).toBe('{invalid')
  })

  it('repairs trailing commas, comments, raw control characters, and code fences', () => {
    expect(parseToolCallArguments('{"text":"hi",}')).toEqual({ text: 'hi' })
    expect(parseToolCallArguments('{"text":"hi"} // trailing note')).toEqual({ text: 'hi' })
    expect(parseToolCallArguments('{\n  // note\n  "text": "line1\nline2",\n}')).toEqual({ text: 'line1\nline2' })
    expect(parseToolCallArguments('```json\n{"text":"hi",}\n```')).toEqual({ text: 'hi' })
  })
})

describe('schema-guided argument repair', () => {
  const schema: JsonSchemaNode = {
    type: 'object',
    properties: {
      file_path: { type: 'string' },
      offset: { type: 'number' },
      replace_all: { type: 'boolean' },
      tags: { type: 'array', items: { type: 'string' } },
    },
    required: ['file_path'],
  }

  it('maps snake_case/camelCase aliases and coerces unambiguous scalar or container encodings', () => {
    expect(repairToolArguments(schema, {
      filePath: 'a.txt',
      offset: '12',
      replaceAll: 'true',
      tags: '["a","b"]',
    })).toEqual({ file_path: 'a.txt', offset: 12, replace_all: true, tags: ['a', 'b'] })
  })

  it('drops optional null placeholders but keeps invalid values for validation', () => {
    expect(repairToolArguments(schema, { file_path: 'a.txt', offset: null })).toEqual({ file_path: 'a.txt' })
    expect(repairToolArguments(schema, { file_path: 42 })).toEqual({ file_path: 42 })
    expect(repairToolArguments(schema, { offset: 'not-a-number' })).toEqual({ offset: 'not-a-number' })
  })
})

describe('repair through the tool pipeline', () => {
  it('executes a typed tool with repaired arguments', async () => {
    const ctx = await setup()
    let seen: unknown
    ctx.tools.register(defineTool({
      name: 'patch_file',
      description: 'test',
      parameters: {
        file_path: { type: 'string', required: true },
        offset: { type: 'number' },
        replace_all: { type: 'boolean' },
        limit: { type: 'number' },
      },
      output: { schema: { type: 'json' }, render: () => [] },
      async execute(args) {
        seen = args
        return null
      },
    }))
    try {
      const result = await executeToolFixture(ctx, {
        signal,
        callId: brandString<ToolCallId>('repair-1'),
        name: 'patch_file',
        arguments: { filePath: 'a.txt', offset: '2', replaceAll: 'true', limit: null },
      })
      expect(result.isError).toBe(false)
      expect(seen).toEqual({ file_path: 'a.txt', offset: 2, replace_all: true })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('repairs malformed JSON arguments before tool validation in a raw call batch', async () => {
    const ctx = await setup()
    ctx.tools.register(defineTool({
      name: 'echo',
      description: 'echo',
      parameters: { text: { type: 'string', required: true } },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args) { return args.text },
    }))
    try {
      const batch = await ctx.tools.execute({
        signal,
        calls: [
          { type: 'tool-call', id: brandString<ToolCallId>('ok'), name: 'echo', arguments: '{"text": "repaired",}' },
          { type: 'tool-call', id: brandString<ToolCallId>('bad'), name: 'echo', arguments: '{"text": ' },
        ],
      })
      expect(batch.results[0]?.result).toMatchObject({ isError: false, value: 'repaired' })
      expect(batch.results[1]?.result).toMatchObject({ isError: true, error: { info: { code: 'INVALID_ARGS' } } })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('still reports violations for values that repair cannot make valid', async () => {
    const ctx = await setup()
    ctx.tools.register(defineTool({
      name: 'typed',
      description: 'typed',
      parameters: { path: { type: 'string', required: true } },
      output: { schema: { type: 'json' }, render: () => [] },
      async execute() { return null },
    }))
    try {
      const result = await executeToolFixture(ctx, {
        signal,
        callId: brandString<ToolCallId>('bad-type'),
        name: 'typed',
        arguments: { path: 42 },
      })
      expect(result.isError).toBe(true)
      expect(result.content[0]?.type === 'text' ? result.content[0].text : '').toContain('must be a string')
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
