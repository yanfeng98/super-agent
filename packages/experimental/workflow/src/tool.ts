/**
 * The single model-facing workflow tool. One `action` discriminator submits
 * and drives a run; every action returns a typed structured result, never a
 * throw across the model boundary.
 *
 * @module @deepseek-ai/dsh-workflow/tool
 */

import { defineTool, ToolArgsError, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  DELEGATION_CATEGORY_IDS,
  DELEGATION_CATEGORY_PARAMETER_DESCRIPTION,
} from '@deepseek-ai/dsh-tool-subagent/category'
import type { WorkflowRuntime } from './service.ts'

const WORKFLOW_ACTIONS = ['define', 'start', 'attach', 'snapshot', 'verify', 'retry', 'cancel', 'send', 'amend'] as const

/** Tool surface: definition, run id, verification, recovery, and steering arguments. */
const PARAMETERS = {
  action: {
    type: 'string',
    required: true,
    enum: [...WORKFLOW_ACTIONS],
    description: 'Operation. `define` validates a definition without starting; `start` idempotently creates or reuses a run and delegates ready nodes; `attach` rebinds to one of this session\'s live runs and resumes unfinished work; `snapshot` reads current status; `verify` records your real-check evidence for one or more nodes; `retry` re-attempts failed or cancelled nodes while reusing completed results; `cancel` stops a running run with a recorded reason; `send` steers a node child in place or revives a finished resident child with its prior result as context; `amend` re-runs changed or added nodes and their dependents while keeping unchanged completed results.',
  },
  definition: {
    type: 'object',
    additionalProperties: false,
    description: 'The workflow definition. Required for `define`, `start`, and `amend`; optional for `attach`, where it must match the run being rebound.',
    properties: {
      key: {
        type: 'string',
        required: true,
        description: 'Stable key for this definition. Starting the same key and definition again reuses the run instead of forking a duplicate.',
      },
      name: {
        type: 'string',
        required: true,
        description: 'Human-readable name of the run.',
      },
      nodes: {
        type: 'array',
        required: true,
        description: 'Nodes of one phase. Each prompt must be self-contained; data travels through named workflow handoff files, not through dependency edges.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: 'Unique id within this definition.' },
            prompt: { type: 'string', required: true, description: 'Complete self-contained task for this node, in English.' },
            category: {
              type: 'string',
              enum: [...DELEGATION_CATEGORY_IDS],
              description: DELEGATION_CATEGORY_PARAMETER_DESCRIPTION,
            },
            writesFiles: {
              type: 'boolean',
              description: 'Set true when this node writes files. Its changes run in an isolated worktree created from a pinned local commit, so parallel write nodes cannot collide and the source checkout is untouched. Omit for read-only nodes, which need no worktree.',
            },
            dependsOn: {
              type: 'array',
              description: 'Ids of nodes that must be verified before this one starts. An edge orders work and carries no data.',
              items: { type: 'string' },
            },
            label: { type: 'string', description: 'Optional short label for status and child naming.' },
            load_skills: {
              type: 'array',
              description: 'Optional skill names recorded on the node. Skill-only edits are excluded from node fingerprints, so `amend` does not re-run a node for a change to this field alone.',
              items: { type: 'string' },
            },
          },
        },
      },
      decisions: {
        type: 'array',
        description: 'Questions only the person can decide — scope, spend, or irreversible steps. `start` asks them from the main session before any dependent node runs; a missing answer stops the run.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: 'Stable question id echoed in the answer.' },
            question: { type: 'string', required: true, description: 'The specific decision to ask.' },
            header: { type: 'string', description: 'Optional short heading.' },
            options: {
              type: 'array',
              description: 'Optional choices; omit for a free-text answer.',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  label: { type: 'string', required: true, description: 'Short option label.' },
                  description: { type: 'string', description: 'One sentence on the tradeoff.' },
                },
              },
            },
          },
        },
      },
    },
  },
  runId: { type: 'string', description: 'Run id for `attach`, `snapshot`, `verify`, `retry`, `cancel`, `send`, and `amend`, returned by `start`.' },
  nodeIds: { type: 'array', description: 'Optional node-id subset for `retry`. Omit it to retry every failed or cancelled node.', items: { type: 'string' } },
  prompts: {
    type: 'array',
    description: 'Optional edited prompts for `retry`; each id must be in the retry batch.',
    items: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', required: true, description: 'Node id whose prompt is replaced.' },
        prompt: { type: 'string', required: true, description: 'Replacement self-contained prompt.' },
      },
    },
  },
  reason: { type: 'string', description: 'Required non-empty reason for `cancel`, recorded in the run log.' },
  nodeId: { type: 'string', description: 'Node id to steer or revive with `send`.' },
  message: { type: 'string', description: 'Required non-empty correction or context to deliver to the node child with `send`.' },
  key: { type: 'string', description: 'Definition key to read the latest run with `attach` or `snapshot` when no runId is given.' },
  nodes: {
    type: 'array',
    description: 'Verification items for `verify`: one per node whose deliverable you checked.',
    items: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', required: true, description: 'Node id whose deliverable was checked.' },
        evidence: { type: 'string', required: true, description: 'The real check you performed and its outcome, such as a test or build command.' },
        result: { type: 'string', description: 'The checked result of the node, replacing its bare report.' },
      },
    },
  },
} as const

/** Uniform output of every workflow action. */
const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: { type: 'string', required: true },
    runId: { type: 'string' },
    key: { type: 'string' },
    name: { type: 'string' },
    status: { type: 'string' },
    reused: { type: 'boolean' },
    fingerprint: { type: 'string' },
    nodeCount: { type: 'number' },
    decisions: { type: 'array', items: { type: 'string' } },
    found: { type: 'boolean' },
    reason: { type: 'string' },
    nodeId: { type: 'string' },
    changedNodes: { type: 'array', items: { type: 'string' } },
    messageId: { type: 'string' },
    revived: { type: 'boolean' },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          status: { type: 'string', required: true },
          childName: { type: 'string' },
          verified: { type: 'boolean' },
          result: { type: 'string' },
        },
      },
    },
  },
} as const

const DESCRIPTION = 'Drive one dependency-ordered workflow run for a phase of a large job. '
  + '`define` validates a graph of self-contained node prompts and delegation categories before anything starts. '
  + '`start` is idempotent by key, launches ready nodes as in-process subagents with category guidance appended to each child\'s initial prompt, and changes no model, provider, effort, or permissions. '
  + 'A run interrupted by a session restart pauses; `start` with the same key and definition or `attach` resumes it and reuses completed node results. '
  + 'A node with `writesFiles` runs in its own worktree from a pinned local commit; read-only nodes run in the source checkout. Parallel write nodes cannot collide, branches are never auto-merged, and the workspace-write boundary follows each node\'s worktree. '
  + 'A node report is a claim, not proof: perform a real check (test, build, or artifact read) yourself and call `verify` with evidence before the run counts as done. '
  + '`retry` re-attempts failed or cancelled nodes, or a named subset with optional edited prompts, and reuses completed results; `cancel` stops a running run and records your reason. '
  + '`send` steers a running node child in place or wakes a finished resident child with its prior result as context, and refuses a child that cannot be continued. '
  + '`amend` accepts a revised definition, re-runs changed or added nodes and their transitive dependents while keeping unchanged completed results, and ignores skill-only edits. '
  + 'This tool never commits or merges; every commit still requires the person\'s explicit approval.'

/**
 * Build the action-discriminated workflow tool over one runtime.
 * @param runtime - owning workflow runtime.
 * @param toolName - model-visible tool name from configuration.
 * @returns the tool definition for `ctx.tools.register`.
 */
export function defineWorkflowTool(runtime: WorkflowRuntime, toolName: string): ToolDefinition {
  return defineTool({
    name: toolName,
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({ card: 'generic', title: toolName, rawInput: args }),
    async execute(args, exec) {
      switch (args.action) {
        case 'define': return runtime.define(args.definition)
        case 'start': return runtime.startRun(args, exec.agent, exec.signal)
        case 'attach': return await runtime.attach(args, exec.agent, exec.signal)
        case 'snapshot': return runtime.snapshot(args, exec.agent)
        case 'verify': return await runtime.verify(args, exec.agent, exec.signal)
        case 'retry': return await runtime.retry(args, exec.agent, exec.signal)
        case 'cancel': return runtime.cancel(args, exec.agent)
        case 'send': return await runtime.send(args, exec.agent, exec.signal)
        case 'amend': return await runtime.amend(args, exec.agent, exec.signal)
        default: throw new ToolArgsError([`unsupported workflow action: ${String(args.action)}`])
      }
    },
  })
}
