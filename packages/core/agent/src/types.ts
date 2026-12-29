/**
 * Durable agent session-event vocabulary shared with type-only consumers.
 *
 * @module @deepseek-ai/dsh-agent/types
 */

import type { FallbackChainChoice, FallbackChainId, LlmFailure, MessageId, ReasoningEffortId, UserMessage } from '@deepseek-ai/dsh-llm/types'
// Type-only: the Workspace registry's archive-admission family map this registry merges `turn` into.
import type {} from '@deepseek-ai/dsh-workspace/types'
import type { OptionalSessionSeq, SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'
import type { TypertContext, TypertLookup } from '@deepseek-ai/dsh-typert-protocol'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'

/** Public live-agent handle; the runtime face augments its live capabilities. */
export interface Agent {
  /** Session-backed Agent identity. */
  readonly id: SessionId
}

declare module '@deepseek-ai/dsh-workspace/types' {
  interface SessionActivityKindMap {
    /** The session's own Agent is inside a turn, including one waiting for an approval or an answer. */
    turn: true
  }
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertLookupMap {
    agent: TypertLookup<Agent, SessionId>
  }

  interface TypertContextMap {
    /** Agent Context identity shared by Host and Client adapters. */
    agent: TypertContext<SessionId>
  }
}

/** One of the two ordered pending-message lists owned by an agent. */
export type InboxTarget = 'next-turn' | 'next-step'

/** One recent message that left the Inbox (committed as `user/message` or canceled). */
export interface InboxSettlement {
  readonly id: MessageId
  /** Client prompt correlation id when the message originated from a browser prompt RPC. */
  readonly rpcId?: string
  readonly outcome: 'committed' | 'canceled'
  readonly seq: SessionSeq
}

/** Complete pending Inbox value reconstructed from durable inbox splices. */
export interface InboxState {
  readonly 'next-turn': readonly UserMessage[]
  readonly 'next-step': readonly UserMessage[]
}

/**
 * Wire-JSON pending Inbox value. Each message round-trips the session log
 * losslessly, but the fold state's full `UserMessage` type cannot cross a
 * typert Remote boundary (its source union carries an `unknown` replay
 * field), so the typed projection table keeps this JSON-safe form.
 */
export interface InboxWireState {
  readonly 'next-turn': readonly JsonValue[]
  readonly 'next-step': readonly JsonValue[]
}

/** Step-admitting messages awaiting durable `user/message` commits and recent Inbox settlements. */
export interface AdmittingState {
  /** Messages admitted for an active step before their durable `user/message` lands. */
  readonly admitting: readonly UserMessage[]
  /** Recent messages that left the Inbox (committed or canceled), oldest first. */
  readonly settled: readonly InboxSettlement[]
}

/** JSON-safe wire view of {@link AdmittingState} carried on `session/control`. */
export interface AdmittingWireState {
  readonly admitting: readonly JsonValue[]
  readonly settled: readonly InboxSettlement[]
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Pending agent input reconstructed from durable inbox splices. */
    inbox: InboxWireState
    /** Step-admitting messages and recent settlements, excluded from Session summaries. */
    admitting: SessionProjectionSummaryExcluded<AdmittingWireState>
  }
}

/** Turn and step positions recorded in a Session. */
export interface TurnBoundaryProjection {
  /** Seq of the open turn's `turn/start`, or null between turns. */
  readonly openTurnStartSeq: OptionalSessionSeq
  /** Seq of the latest `step/start` event, or null before the first step. */
  readonly lastStepStartSeq: OptionalSessionSeq
  /** The latest step boundary (`step/start` or `step/end`) and its seq, or null before the first step boundary. */
  readonly lastStepBoundary: { readonly kind: 'start' | 'end'; readonly seq: SessionSeq } | null
  /** Turn number of the latest `turn/start`; 0 before the first turn. */
  readonly lastTurn: number
}

/** Complete provider, model, and optional reasoning effort chosen for one Session's model steps. */
export interface ModelSelection {
  /** Registered provider route. */
  provider: string
  /** Provider-owned model id. */
  model: string
  /** Adapter-owned reasoning effort, or provider/default behavior when absent. */
  reasoningEffort?: ReasoningEffortId
}

/** Complete durable model choice: an ordinary selection or a named fallback chain. */
export type ModelChoice = ModelSelection | FallbackChainChoice

/** One fallback-chain entry position together with its concrete model selection. */
export interface FallbackChainEntryPosition {
  /** Zero-based entry position in the chain snapshot. */
  readonly index: number
  /** Concrete provider, model, and optional effort selected for that entry. */
  readonly selection: ModelSelection
}

/** Durable structured facts for one successful fallback-chain switch. */
export interface FallbackSwitchEventData {
  /** Stable identifier of the fallback chain that served the failed step. */
  readonly chainId: FallbackChainId
  /** Turn containing the failed step and its retry. */
  readonly turn: number
  /** Step containing the failed request attempt and its retry. */
  readonly step: number
  /** Entry that failed and its concrete selection. */
  readonly from: FallbackChainEntryPosition
  /** Destination entry taking over the step and its concrete selection. */
  readonly to: FallbackChainEntryPosition
  /** Normalized failure facts that exhausted the previous entry. */
  readonly failure: LlmFailure
}

/** Active fallback entry selected for the current turn, when a fallback switch occurred. */
export interface FallbackChainActiveEntry {
  /** Stable identifier of the selected fallback chain. */
  readonly chainId: FallbackChainId
  /** Zero-based entry position taking over the current turn. */
  readonly index: number
  /** Concrete provider, model, and optional effort of that entry. */
  readonly selection: ModelSelection
}

/** Client view of the durable model-selection fold. */
export interface ModelSelectionProjection {
  /**
   * Concrete selection used by the latest recorded model request. While the
   * selected choice is a fallback chain, this is the active entry that last
   * served a request.
   */
  readonly lastUsed: ModelSelection | null
  /**
   * Choice the next model step uses: an ordinary selection or a fallback chain;
   * null while the Agent's initial options supply the route.
   */
  readonly next: ModelChoice | null
  /**
   * Entry that took over by fallback in the current turn, or null before a
   * switch, after a new turn starts, or after a manual selection change.
   */
  readonly activeEntry: FallbackChainActiveEntry | null
  /** Latest durable fallback switch recorded in the session, or null before one. */
  readonly latestSwitch: FallbackSwitchEventData | null
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Recorded model selection for the next model step and the latest request. */
    modelSelection: ModelSelectionProjection
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * One normalized mutation of an agent's durable pending-message lists.
     * The session-projection registry applies the committed event before
     * `Session.append()` returns; Inbox live notifications follow that commit.
     */
    'agent/inbox/spliced': {
      target: InboxTarget
      start: number
      removedCount?: number
      inserted: UserMessage[]
      outcome?: 'canceled'
    }
    /**
     * Complete ordinary model selection that applies from the next model step
     * until a later selection. Log-only: it never enters derived model history.
     */
    'model/selection': ModelSelection
    /**
     * Complete fallback-chain choice that applies from the next model step until
     * an ordinary model selection or another chain replaces it. Log-only: it
     * never enters derived model history.
     */
    'model/chain-selection': {
      /** Stable identifier of the selected fallback chain. */
      chainId: FallbackChainId
    }
    /**
     * Durable structured record of one successful fallback switch: the chain,
     * failed and destination entry positions with their concrete selections,
     * the failure facts, and the turn and step position. Log-only:
     * the paired model-visible notice is the context the model reads.
     */
    'model/fallback-switch': FallbackSwitchEventData
  }
}
