/** Archive worktree-local game checkpoints and activity on native DSH lifecycle events. */
import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-subprocess'
import { readProjectSettings } from './project-settings.ts'
import { CHECKPOINT_PATH } from './recovery.ts'
import { checkpointBounds, createSessionArchive, MAX_STATE_BYTES, sessionStateDecoder } from './session-state.ts'
import { workspaceRelativePath } from './workspace-path.ts'

const LOG_DIRECTORY = 'production/session-logs/'
const digest = (source: string) => createHash('sha256').update(source).digest('hex')

async function workspace(ctx: Context, session: Session, cwd: string, signal: AbortSignal) {
  const agent = ctx.agents.get(session.id)
  const policy = ctx.get('sandboxPolicy')?.resolve({ session })
  function current() {
    return agent?.session === session && ctx.workingDirectory.get(session) === cwd
      && Boolean(ctx.tools.get('game_studio_checkpoint', agent))
  }
  if (!current() || policy?.mode === 'read-only') return undefined
  const options = { cwd, signal }
  const settings = await readProjectSettings(ctx, cwd, signal)
  if (settings.sessionState.value !== 'on') return undefined

  async function resolve(path: string) {
    const target = await ctx.fs.resolve(path, options)
    return workspaceRelativePath(cwd, ctx.fs.processPath(target)) === path ? target : undefined
  }

  async function git(args: string[]) {
    const command = ctx.subprocess.spawn({
      argv: ['git', ...args], cwd, signal, graceMs: 250,
      env: { GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined },
      stdio: { stdin: 'ignore', stdout: { maxBytes: 16_384 }, stderr: { maxBytes: 1024 } },
    })
    const { exitCode } = await command.done
    signal.throwIfAborted()
    if (exitCode !== 0) return undefined
    const output = command.collected.stdout?.readFrom(0)
    return output?.lossy ? undefined : output?.text ?? ''
  }

  async function publish(name: string, content: string) {
    const path = LOG_DIRECTORY + name
    const dest = await resolve(path)
    if (!dest || await git(['check-ignore', '--quiet', '--', path]) === undefined) return
    if (current()) await createSessionArchive(ctx, dest, content, signal, policy)
  }

  return { resolve, git, publish, settings }
}

async function archiveTurn(ctx: Context, session: Session, cwd: string, signal: AbortSignal): Promise<void> {
  const target = await workspace(ctx, session, cwd, signal)
  if (!target) return
  const active = await target.resolve(CHECKPOINT_PATH)
  const hasActive = active && (await ctx.fs.stat(active, signal))?.type === 'file'
  if (hasActive) {
    // An unreadable checkpoint should still allow a Git observation from a recognized game.
    try {
      const content = sessionStateDecoder.decode(await ctx.fs.readBytes(active, signal, MAX_STATE_BYTES))
      if (checkpointBounds(content)) await target.publish('active-' + digest(content) + '.md', content)
    } catch {
      signal.throwIfAborted()
    }
  }
  if (!hasActive && !target.settings.studioSchema && !target.settings.engine.name) return

  const [commits, changes] = await Promise.all([
    target.git(['log', '--max-count=20', '--since=8.hours.ago', '--format=%h%x09%s', '--', '.']),
    target.git(['status', '--porcelain=v1', '-z', '--untracked-files=no', '--', '.']),
  ])
  if (!commits && !changes) return
  const activity = JSON.stringify({
    version: 1, session: session.id, kind: 'git',
    commits: commits === undefined ? null : commits.trimEnd().split('\n').filter(Boolean),
    changes: changes === undefined ? null : changes.split('\0').filter(Boolean),
  }, null, 2) + '\n'
  await target.publish('git-' + digest(activity) + '.json', activity)
}

/**
 * Archive observations in the owning DSH Session worktree at lifecycle boundaries.
 * @param ctx - Session registry, tools, filesystem and Git execution services.
 */
export function registerSessionArchive(ctx: Context): void {
  const stop = new AbortController()
  const pending = new Set<Promise<void>>()
  const delegates = new Map<string, { session: Session; cwd: string; role: string }>()
  ctx.effect(() => async () => {
    stop.abort()
    delegates.clear()
    await Promise.allSettled(pending)
  })
  function schedule(run: (signal: AbortSignal) => Promise<void>): void {
    if (stop.signal.aborted) return
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(8_000)])
    const archive = run(signal).catch(() => {
      if (!signal.aborted) ctx.logger.debug('Game Studio could not archive this lifecycle observation.')
    })
    pending.add(archive)
    void archive.then(() => pending.delete(archive))
  }
  function recordDelegate(entry: { session: Session; cwd: string; role: string }, runId: string, outcome: string) {
    schedule(async (signal) => {
      const target = await workspace(ctx, entry.session, entry.cwd, signal)
      if (!target) return
      const value = JSON.stringify({ version: 1, kind: 'delegate', session: entry.session.id,
        run: runId, role: entry.role, outcome }, null, 2) + '\n'
      const key = digest(JSON.stringify([entry.session.id, runId]))
      await target.publish('delegate-' + key + '-' + outcome + '.json', value)
    })
  }
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'turn/end') return
    const cwd = ctx.workingDirectory.get(session)
    schedule(signal => archiveTurn(ctx, session, cwd, signal))
  })
  ctx.on('subagent/start', (info) => {
    if (!info.local) return
    const parent = ctx.agents.get(info.parentSessionId)
    const role = ctx.agents.get(info.id)?.session.header.agentPreset
    if (!parent || typeof role !== 'string' || !/^game-studio-[a-z0-9-]{1,80}$/u.test(role)) return
    const entry = { session: parent.session, cwd: ctx.workingDirectory.get(parent.session), role }
    delegates.set(info.runId, entry)
    recordDelegate(entry, info.runId, 'started')
  })
  ctx.on('subagent/end', (info) => {
    const entry = delegates.get(info.runId)
    if (!entry) return
    delegates.delete(info.runId)
    recordDelegate(entry, info.runId, info.stopReason)
  })
}
