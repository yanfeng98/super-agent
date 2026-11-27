/** The short English worktree name a Ticket's checkout uses, shared by the assessment tools, the handoff parser and the executor. */
import { z } from 'zod'

/** A worktree name: 1–4 lowercase kebab-case words, the first a word, the rest optionally numbered, at most 32 characters. */
const WORKTREE_NAME = /^[a-z]+(?:-[a-z0-9]+){0,3}$/u

/** The longest worktree name, matching the short name DSH shows in the Workspace sidebar. */
const WORKTREE_NAME_MAX = 32

/** Schema for a short lowercase kebab-case English ticket worktree name (1–4 words, at most 32 characters). */
export const WorktreeNameSchema = z.string().max(WORKTREE_NAME_MAX).regex(WORKTREE_NAME, 'Use 1–4 short English words in lowercase kebab-case, at most 32 characters').describe('Meaningful short English ticket name, e.g. fix-plan-color. Translate Chinese titles into English; no Chinese, pinyin or generic ticket names. 1–4 lowercase words in kebab-case, at most 32 characters.')
