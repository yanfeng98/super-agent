/**
 * Git command execution for memory repositories through the subprocess seam.
 *
 * @module @deepseek-ai/dsh-memory/git
 */

import { maskCredentials } from './credentials.ts'
import { MemoryError } from './error.ts'

/** Milliseconds a git child gets to exit after termination starts. */
const TERMINATE_GRACE_MS = 2_000
/** Maximum stderr tail retained for diagnostics. */
const STDERR_TAIL_BYTES = 16 * 1024
/** Base output cap for metadata commands; blob reads set a tighter per-call cap. */
const DEFAULT_OUTPUT_BYTES = 1024 * 1024

/** Minimal subprocess spawn surface consumed by {@link GitRunner}. */
export interface GitSpawner {
  spawn(spec: {
    argv: readonly string[]
    cwd: string
    stdio: {
      stdin: 'ignore' | { readonly data: string }
      stdout: { readonly maxBytes: number }
      stderr: { readonly maxBytes: number }
    }
    graceMs: number
    signal?: AbortSignal | undefined
    env?: NodeJS.ProcessEnv | undefined
  }): {
    readonly collected: {
      readonly stdout?: { readFrom(offset: number): { text: string; lossy: boolean } }
      readonly stderr?: { readFrom(offset: number): { text: string; lossy: boolean } }
    }
    readonly done: Promise<{ exitCode: number | null; signal: NodeJS.Signals | null }>
  }
}

/** Settled git command facts; a nonzero exit is a result, not an exception. */
export interface GitResult {
  /** Process exit code, or null when terminated by a signal. */
  readonly exitCode: number | null
  /** Captured standard output; may retain only the tail when truncated. */
  readonly stdout: string
  /** Captured standard error tail. */
  readonly stderr: string
  /** Whether standard output was truncated by its byte cap. */
  readonly truncated: boolean
}

/** Options for one {@link GitRunner.run} invocation. */
export interface GitRunOptions {
  /** Working directory of the git process. */
  readonly cwd: string
  /** Explicit environment overrides layered over the scrubbed provider base. */
  readonly env?: Readonly<Record<string, string>> | undefined
  /** Text delivered on standard input. */
  readonly stdin?: string | undefined
  /** Maximum collected standard-output bytes for this call. */
  readonly maxBytes?: number | undefined
  /** Caller cancellation. */
  readonly signal: AbortSignal
}

/**
 * Run one git executable with bounded output and a deployment-configured
 * timeout. Nonzero exits return facts; timeouts, cancellation, and spawn
 * failures throw.
 */
export class GitRunner {
  private executable: Promise<string> | undefined

  /**
   * @param spawner - subprocess seam used for every command.
   * @param timeoutMs - maximum duration of one git command.
   * @param resolveExecutable - resolves the git executable in the execution world.
   */
  constructor(
    private readonly spawner: GitSpawner,
    private readonly timeoutMs: number,
    private readonly resolveExecutable: (signal: AbortSignal) => Promise<string>,
  ) {}

  private gitPath(signal: AbortSignal): Promise<string> {
    this.executable ??= this.resolveExecutable(signal).catch((error: unknown) => {
      this.executable = undefined
      throw error
    })
    return this.executable
  }

  /**
   * Run `git <args>` to completion.
   * @param args - git arguments; never shell-interpreted.
   * @param options - working directory, environment, stdin, output cap, and cancellation.
   * @returns exit facts and collected output.
   * @throws {MemoryError} `MEMORY_GIT_FAILED` for spawn, timeout, or non-command failures.
   */
  async run(args: readonly string[], options: GitRunOptions): Promise<GitResult> {
    options.signal.throwIfAborted()
    const executable = await this.gitPath(options.signal)
    options.signal.throwIfAborted()
    const timeoutController = new AbortController()
    const timer = setTimeout(() => { timeoutController.abort() }, this.timeoutMs)
    timer.unref()
    const signal = AbortSignal.any([options.signal, timeoutController.signal])
    try {
      const handle = this.spawner.spawn({
        argv: [executable, ...args],
        cwd: options.cwd,
        stdio: {
          stdin: options.stdin === undefined ? 'ignore' : { data: options.stdin },
          stdout: { maxBytes: options.maxBytes ?? DEFAULT_OUTPUT_BYTES },
          stderr: { maxBytes: STDERR_TAIL_BYTES },
        },
        graceMs: TERMINATE_GRACE_MS,
        signal,
        env: {
          GIT_CONFIG_COUNT: '0',
          GIT_TERMINAL_PROMPT: '0',
          GIT_OPTIONAL_LOCKS: '0',
          LC_ALL: 'C',
          ...options.env,
        },
      })
      let outcome: { exitCode: number | null; signal: NodeJS.Signals | null }
      try {
        outcome = await handle.done
      } catch (error) {
        if (options.signal.aborted) options.signal.throwIfAborted()
        if (timeoutController.signal.aborted) {
          throw new MemoryError(`memory git command timed out after ${this.timeoutMs}ms`, 'MEMORY_GIT_FAILED')
        }
        throw new MemoryError(
          `memory git command failed to run: ${maskCredentials(errorMessage(error))}`,
          'MEMORY_GIT_FAILED',
          { cause: error },
        )
      }
      if (options.signal.aborted) options.signal.throwIfAborted()
      if (timeoutController.signal.aborted) {
        throw new MemoryError(`memory git command timed out after ${this.timeoutMs}ms`, 'MEMORY_GIT_FAILED')
      }
      const stdout = handle.collected.stdout?.readFrom(0) ?? { text: '', lossy: false }
      const stderr = handle.collected.stderr?.readFrom(0) ?? { text: '', lossy: false }
      return {
        exitCode: outcome.exitCode,
        stdout: stdout.text,
        stderr: stderr.text,
        truncated: stdout.lossy,
      }
    } catch (error) {
      if (error instanceof MemoryError) throw error
      if (options.signal.aborted) options.signal.throwIfAborted()
      throw new MemoryError(
        `memory git command failed: ${maskCredentials(errorMessage(error))}`,
        'MEMORY_GIT_FAILED',
        { cause: error },
      )
    } finally {
      clearTimeout(timer)
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
