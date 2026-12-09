/** Relative paths within the current Session's filesystem execution world. */
import { posix, win32 } from 'node:path'

/**
 * Return a slash-separated descendant path for an absolute target inside a Session directory.
 * @param cwd - Current absolute directory in the target's path syntax.
 * @param target - Absolute path returned by the filesystem provider.
 * @returns A descendant path, or undefined when the paths have different roots or escape the directory.
 */
export function workspaceRelativePath(cwd: string, target: string): string | undefined {
  const platform = posix.isAbsolute(cwd) ? posix : win32
  if (!platform.isAbsolute(cwd) || !platform.isAbsolute(target)) return undefined
  const relative = platform.relative(cwd, target).split(platform.sep).join('/')
  return !relative || relative === '..' || relative.startsWith('../') || platform.isAbsolute(relative)
    ? undefined : relative
}
