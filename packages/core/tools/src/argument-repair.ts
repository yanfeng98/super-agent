/**
 * Model tool-argument repair at the JSON boundary: conservative repair of
 * malformed JSON text and schema-guided normalization before typed validation.
 * @module dsh-tools/argument-repair
 */

import { isPlainJsonRecord, validateJsonSchemaValue } from './json-schema.ts'
import type { JsonSchemaNode } from './json-schema.ts'

type JsonParseAttempt = { ok: true; value: unknown } | { ok: false }

function tryParse(text: string): JsonParseAttempt {
  try {
    const value: unknown = JSON.parse(text)
    return { ok: true, value }
  } catch (_invalidJsonText) {
    // Callers keep the original model input or try conservative repair.
    return { ok: false }
  }
}

function stripCodeFence(raw: string): string {
  const text = raw.trim()
  const fenced = /^```[A-Za-z0-9_-]*[ \t]*\n([\s\S]*?)\n```[ \t]*$/.exec(text)
  if (fenced !== null) return fenced[1] ?? ''
  return text
}

function stripCommentsAndEscapeControls(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string
    if (inString) {
      if (escaped) {
        out += char
        escaped = false
        continue
      }
      if (char === '\\') {
        out += char
        escaped = true
        continue
      }
      if (char === '"') {
        out += char
        inString = false
        continue
      }
      if (char === '\n') {
        out += '\\n'
        continue
      }
      if (char === '\r') {
        if (text[index + 1] === '\n') index += 1
        out += '\\n'
        continue
      }
      if (char === '\t') {
        out += '\\t'
        continue
      }
      const code = char.charCodeAt(0)
      if (code < 0x20) {
        out += `\\u${code.toString(16).padStart(4, '0')}`
        continue
      }
      out += char
      continue
    }
    if (char === '"') {
      out += char
      inString = true
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      index += 2
      while (index < text.length && text[index] !== '\n') index += 1
      if (index < text.length) out += '\n'
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2)
      if (end === -1) return out
      index = end + 1
      continue
    }
    out += char
  }
  return out
}

function stripTrailingCommas(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      continue
    }
    if (char === ',') {
      let next = index + 1
      while (next < text.length && /\s/.test(text[next] as string)) next += 1
      const following = text[next]
      if (following === '}' || following === ']') continue
    }
    out += char
  }
  return out
}

function parseJsonWithRepair(raw: string): JsonParseAttempt {
  const fenced = stripCodeFence(raw)
  for (const candidate of [
    fenced,
    stripTrailingCommas(stripCommentsAndEscapeControls(fenced)),
  ]) {
    const parsed = tryParse(candidate)
    if (parsed.ok) return parsed
  }
  return { ok: false }
}

/**
 * Parse one model tool-call argument string, applying conservative JSON repair
 * before falling back to the raw string for tool-owned diagnostics.
 * @param raw - raw argument text from the model call.
 * @returns the parsed value, repaired value, `{}` for empty input, or the raw string.
 */
export function parseToolCallArguments(raw: string): unknown {
  if (raw.length === 0) return {}
  const direct = tryParse(raw)
  if (direct.ok) return direct.value
  const repaired = parseJsonWithRepair(raw)
  return repaired.ok ? repaired.value : raw
}

function acceptsValue(schema: JsonSchemaNode, value: unknown): boolean {
  return validateJsonSchemaValue(schema, value, '').length === 0
}

function acceptsNull(schema: JsonSchemaNode): boolean {
  if (schema.type === 'null') return true
  if (schema.oneOf !== undefined) return schema.oneOf.some(branch => acceptsNull(branch))
  return schema.enum?.includes(null) === true || schema.const === null
}

function coerceNumber(schema: JsonSchemaNode, value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return value
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || Object.is(parsed, -0)) return value
  if (schema.type === 'integer' && !Number.isInteger(parsed)) return value
  return parsed
}

function camelCaseKey(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase())
}

function snakeCaseKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
}

function repairArray(schema: JsonSchemaNode, value: unknown): unknown {
  let candidate = value
  if (typeof candidate === 'string') {
    const parsed = parseJsonWithRepair(candidate)
    if (parsed.ok && Array.isArray(parsed.value)) candidate = parsed.value
  }
  if (!Array.isArray(candidate) || schema.items === undefined) return candidate
  const items = schema.items
  return candidate.map(item => repairValue(items, item))
}

function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true })
}

function repairObject(schema: JsonSchemaNode, value: unknown): unknown {
  let candidate = value
  if (typeof candidate === 'string') {
    const parsed = parseJsonWithRepair(candidate)
    if (parsed.ok && isPlainJsonRecord(parsed.value)) candidate = parsed.value
  }
  if (!isPlainJsonRecord(candidate)) return candidate
  const properties = schema.properties
  if (properties === undefined) return candidate
  const required = new Set(schema.required ?? [])
  const declared = new Set(Object.keys(properties))
  const entries = new Map(Object.entries(candidate))
  for (const key of declared) {
    if (entries.has(key)) continue
    for (const alias of [camelCaseKey(key), snakeCaseKey(key)]) {
      if (alias === key || declared.has(alias) || !entries.has(alias)) continue
      entries.set(key, entries.get(alias))
      entries.delete(alias)
      break
    }
  }
  const out: Record<string, unknown> = {}
  for (const [key, current] of entries) {
    const propertySchema = properties[key]
    if (propertySchema === undefined) {
      setOwn(out, key, current)
      continue
    }
    if (current === null && !required.has(key) && !acceptsNull(propertySchema)) continue
    setOwn(out, key, repairValue(propertySchema, current))
  }
  return out
}

function repairValue(schema: JsonSchemaNode, value: unknown): unknown {
  if (schema.oneOf !== undefined) {
    if (acceptsValue(schema, value)) return value
    for (const branch of schema.oneOf) {
      const repaired = repairValue(branch, value)
      if (acceptsValue(branch, repaired)) return repaired
    }
    return value
  }
  switch (schema.type) {
    case 'boolean': {
      if (typeof value !== 'string') return value
      const normalized = value.trim().toLowerCase()
      return normalized === 'true' ? true : normalized === 'false' ? false : value
    }
    case 'number':
    case 'integer':
      return coerceNumber(schema, value)
    case 'array':
      return repairArray(schema, value)
    case 'object':
      return repairObject(schema, value)
    default:
      return value
  }
}

/**
 * Repair one model argument object against a declared parameter schema. Repairs
 * are conservative and unambiguous: key aliases between snake_case and
 * camelCase, string-encoded numbers/booleans/JSON containers, and omitted
 * optional `null` placeholders. Invalid values that remain invalid are left for
 * {@link validateArgs} to report.
 * @param schema - compiled parameter object schema.
 * @param args - parsed model arguments.
 * @returns repaired arguments, or the original value when nothing applies.
 */
export function repairToolArguments(schema: JsonSchemaNode, args: unknown): unknown {
  if (acceptsValue(schema, args)) return args
  let candidate = args
  if (typeof candidate === 'string' && schema.type === 'object') {
    const parsed = parseJsonWithRepair(candidate)
    if (parsed.ok) candidate = parsed.value
  }
  return repairValue(schema, candidate)
}
