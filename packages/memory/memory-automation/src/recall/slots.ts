/**
 * Machine-wide recall wake lease slots coordinated through lock files under
 * one workspace identity's runtime directory.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/slots
 */

import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

/** Lease interval for polling while waiting for a wake slot. */
const SLOT_POLL_INTERVAL_MS = 50

/** Acquired machine-wide wake lease. */
export interface RecallWakeLease {
  /** Milliseconds spent waiting before the lease was acquired. */
  readonly waitMs: number
  /**
   * Release this lease; only removes the lock file when it still holds this lease's token.
   * @returns after the lock file is removed or found already replaced.
   */
  release(): Promise<void>
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const value = (error as { code?: unknown }).code
  return typeof value === 'string' ? value : undefined
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error('recall wake slot wait aborted'))
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('recall wake slot wait aborted'))
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    timer.unref()
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Per-identity recall wake slot scheduler. Slots are lock files shared across
 * processes; a slot whose lock file is older than the wake hard cap is treated
 * as stale and reclaimed.
 */
export class RecallWakeSlots {
  private readonly directory: string

  /**
   * @param runtimePath - workspace identity runtime directory.
   * @param concurrency - number of machine-wide simultaneous wake slots.
   * @param staleAfterMs - age after which an abandoned slot lock is reclaimed.
   */
  constructor(
    runtimePath: string,
    private readonly concurrency: number,
    private readonly staleAfterMs: number,
  ) {
    this.directory = join(runtimePath, 'recall', 'slots')
  }

  private slotPath(index: number): string {
    return join(this.directory, `slot-${index}.lock`)
  }

  private async tryAcquireSlot(file: string, token: string, now: number): Promise<boolean> {
    try {
      const handle = await open(file, 'wx')
      try {
        await handle.writeFile(JSON.stringify({ token, pid: process.pid, createdAt: now }), 'utf8')
      } finally {
        await handle.close()
      }
      return true
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error
    }
    try {
      const info = await stat(file)
      if (now - info.mtimeMs > this.staleAfterMs) {
        await unlink(file).catch((_unlinkError: unknown) => {
          // Another process may have released or replaced the stale lock concurrently.
        })
        let handle
        try {
          handle = await open(file, 'wx')
        } catch (openError) {
          if (errorCode(openError) === 'EEXIST') return false
          throw openError
        }
        try {
          await handle.writeFile(JSON.stringify({ token, pid: process.pid, createdAt: now }), 'utf8')
        } finally {
          await handle.close()
        }
        return true
      }
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
    }
    return false
  }

  private leaseFor(file: string, token: string, waitMs: number): RecallWakeLease {
    let released = false
    return {
      waitMs,
      release: async () => {
        if (released) return
        released = true
        try {
          const text = await readFile(file, 'utf8')
          const parsed: unknown = JSON.parse(text)
          if (typeof parsed === 'object' && parsed !== null
            && (parsed as { token?: unknown }).token === token) {
            await unlink(file)
          }
        } catch (error) {
          if (errorCode(error) !== 'ENOENT') {
            // A concurrently replaced or malformed lock is not this lease's to remove.
            return
          }
        }
      },
    }
  }

  /**
   * Wait up to the configured bound for one machine-wide wake slot.
   * @param waitMs - maximum milliseconds to wait for a free slot.
   * @param signal - cancellation that aborts the wait.
   * @returns the acquired lease, or null when no slot became free within the wait bound.
   */
  async acquire(waitMs: number, signal: AbortSignal): Promise<RecallWakeLease | null> {
    const startedAt = Date.now()
    const deadline = startedAt + waitMs
    await mkdir(this.directory, { recursive: true })
    for (;;) {
      signal.throwIfAborted()
      const now = Date.now()
      const token = randomUUID()
      for (let index = 0; index < this.concurrency; index += 1) {
        const file = this.slotPath(index)
        if (await this.tryAcquireSlot(file, token, now)) {
          return this.leaseFor(file, token, Math.max(0, Date.now() - startedAt))
        }
      }
      if (now >= deadline) return null
      await sleep(Math.min(SLOT_POLL_INTERVAL_MS, deadline - now), signal)
    }
  }
}
