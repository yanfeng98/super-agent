/** Decorative occupant for the Workspace Memory sidebar entry. */
import { IconDatabaseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render the memory glyph at the size the sidebar asks for; the sidebar owns
 * its accessible navigation label.
 * @param props - requested square edge and active state.
 * @returns decorative memory icon.
 */
export function MemoryIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return <IconDatabaseOutlineRegular size={size} />
}
