/**
 * Model-facing `memory` tool over the committed workspace memory repository.
 *
 * @module @deepseek-ai/dsh-memory-session/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { MemoryWriter } from '@deepseek-ai/dsh-memory'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'

/** Model-facing memory tool name. */
export const MEMORY_TOOL_NAME = 'memory'

interface MemoryToolOutput {
  operation: 'list' | 'search' | 'read' | 'write' | 'delete'
  revision?: string | null
  notes?: { path: string; description: string }[]
  matches?: { path: string; description: string; excerpt: string }[]
  path?: string
  description?: string
  content?: string
  action?: 'created' | 'updated' | 'deleted'
}

const OPERATIONS = ['list', 'search', 'read', 'write', 'delete'] as const

const NOTE_SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    path: { type: 'string', required: true },
    description: { type: 'string', required: true },
  },
} as const

const MEMORY_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    operation: { type: 'string', required: true, enum: [...OPERATIONS] },
    revision: { oneOf: [{ type: 'string' }, { type: 'null' }] },
    notes: { type: 'array', items: NOTE_SUMMARY_SCHEMA },
    matches: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true },
          description: { type: 'string', required: true },
          excerpt: { type: 'string', required: true },
        },
      },
    },
    path: { type: 'string' },
    description: { type: 'string' },
    content: { type: 'string' },
    action: { type: 'string', enum: ['created', 'updated', 'deleted'] },
  },
} as const

const TOOL_DESCRIPTION =
  'Read and update the user\'s durable workspace memory repository. Committed notes persist across sessions; '
  + 'only committed HEAD is visible. Notes are Markdown files with YAML frontmatter containing a non-empty '
  + '`description` (for example `---\\ndescription: Short summary\\n---\\nBody`). Paths are repository-relative '
  + 'and end in `.md`; notes under `system/` are projected into sessions as reference context, while other '
  + 'paths are listed by path and description. Operations: list committed notes; search committed notes with '
  + 'query terms; read one committed note by path; write (create or replace) a complete note with path and '
  + 'content; delete one committed note by path. Writes and deletes commit immediately and return the new '
  + 'revision. Content that looks like a recognized credential is rejected and never echoed.'

function requireText(value: string | undefined, field: string, operation: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ToolArgsError([`${field} is required for the ${operation} operation`])
  }
  return value
}

function toolWriter(ctx: Context, agent: Agent): MemoryWriter {
  const boundary = ctx.agents.turnBoundaryOf(agent.session)
  const turnId = boundary.openTurnStartSeq === null ? undefined : String(boundary.lastTurn)
  return {
    kind: 'tool',
    sessionId: String(agent.session.id),
    ...turnId === undefined ? {} : { turnId },
  }
}

function presentTitle(args: {
  readonly operation: string
  readonly path?: string
  readonly query?: string
}): string {
  switch (args.operation) {
    case 'list': return 'List memory notes'
    case 'search': return args.query === undefined ? 'Search memory' : `Search memory: ${args.query}`
    case 'read': return args.path === undefined ? 'Read memory note' : `Read memory note: ${args.path}`
    case 'write': return args.path === undefined ? 'Write memory note' : `Write memory note: ${args.path}`
    case 'delete': return args.path === undefined ? 'Delete memory note' : `Delete memory note: ${args.path}`
    default: return 'Memory'
  }
}

function presentKind(operation: string): 'read' | 'search' | 'edit' | 'delete' | 'other' {
  switch (operation) {
    case 'list':
    case 'read': return 'read'
    case 'search': return 'search'
    case 'write': return 'edit'
    case 'delete': return 'delete'
    default: return 'other'
  }
}

/**
 * Register the `memory` tool on the calling plugin's tool scope.
 * @param ctx - plugin context carrying tools, memory, working directory, and agents services.
 */
export function registerMemoryTool(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: MEMORY_TOOL_NAME,
    host: 'independent',
    description: TOOL_DESCRIPTION,
    parameters: {
      operation: {
        type: 'string',
        required: true,
        enum: [...OPERATIONS],
        description: 'Operation to perform: list, search, read, write, or delete.',
      },
      path: {
        type: 'string',
        description: 'Repository-relative .md note path. Required for read, write, and delete.',
      },
      query: {
        type: 'string',
        description: 'Non-empty search terms matched case-insensitively across path, description, and body. Required for search.',
      },
      content: {
        type: 'string',
        description: 'Complete Markdown note including YAML frontmatter with a non-empty description. Required for write.',
      },
    },
    output: {
      schema: MEMORY_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec): Promise<MemoryToolOutput> {
      const agent = exec.agent
      if (agent === undefined) {
        throw new ToolContextUnavailableError('memory tool requires an owning agent session')
      }
      let cwd: string
      try {
        cwd = ctx.workingDirectory.get(agent.session)
      } catch (error) {
        if (agent.session.header.cwd === undefined) {
          throw new ToolContextUnavailableError(
            `memory tool could not resolve the session working directory: ${ctx.memory.mask(error instanceof Error ? error.message : String(error))}`,
          )
        }
        cwd = agent.session.header.cwd
      }
      switch (args.operation) {
        case 'list': {
          const result = await ctx.memory.list(cwd, exec.signal)
          return { operation: 'list', revision: result.revision, notes: [...result.notes] }
        }
        case 'search': {
          const query = requireText(args.query, 'query', 'search')
          const result = await ctx.memory.search(cwd, query, exec.signal)
          return { operation: 'search', revision: result.revision, matches: [...result.matches] }
        }
        case 'read': {
          const path = requireText(args.path, 'path', 'read')
          const result = await ctx.memory.read(cwd, path, exec.signal)
          return {
            operation: 'read',
            revision: result.revision,
            path: result.path,
            description: result.description,
            content: result.content,
          }
        }
        case 'write': {
          const path = requireText(args.path, 'path', 'write')
          const content = requireText(args.content, 'content', 'write')
          const result = await ctx.memory.write(cwd, { path, content }, toolWriter(ctx, agent), { signal: exec.signal })
          return {
            operation: 'write',
            revision: result.revision,
            path: result.path,
            action: result.action,
          }
        }
        case 'delete': {
          const path = requireText(args.path, 'path', 'delete')
          const result = await ctx.memory.delete(cwd, path, toolWriter(ctx, agent), { signal: exec.signal })
          return {
            operation: 'delete',
            revision: result.revision,
            path: result.path,
            action: result.action,
          }
        }
        default:
          throw new ToolArgsError([`unknown memory operation ${JSON.stringify(String(args.operation))}`])
      }
    },
    presentCall: args => ({
      card: 'generic',
      title: presentTitle(args),
      kind: presentKind(args.operation),
      ...args.path === undefined ? {} : { rawInput: args.path },
    }),
  }))
}
