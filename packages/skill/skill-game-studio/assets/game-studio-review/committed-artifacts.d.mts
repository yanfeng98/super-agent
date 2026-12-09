import type { ArtifactReader } from './artifact-scan.mjs'

export function committedArtifacts(revision: string, cwd?: string): ArtifactReader & { readonly head: string }
