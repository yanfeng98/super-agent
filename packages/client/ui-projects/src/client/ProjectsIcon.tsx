/** The sidebar's Projects entry glyph; the sidebar owns the row, label, and selected state. */

import type { ReactNode } from 'react'
import { IconFolderOpenOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render the folder glyph at the size the sidebar asks for.
 * @param props - the sidebar's icon share: the requested edge and whether the panel is selected.
 * @returns the icon element.
 */
export function ProjectsIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return <IconFolderOpenOutlineRegular size={size} />
}
