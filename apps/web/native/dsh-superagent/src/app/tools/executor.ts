/** Executor Session tools for reading ticket context, acknowledging requests, managing threads, handing back out-of-scope triggers, and reporting status. */
import { z } from 'zod'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { liveTicket, type DesignHandoff, type DesignSkillPhase, type EngineForExecutor, type Ticket, type TicketReview } from '../../core/index.ts'
import { IM_WORDS } from '../../infra/text.ts'
import { readResource, type ResourceHost } from '../resources.ts'
import type { DesignRepoCheckout, DesignRepoRequest } from '../design-repos.ts'
import type { DesignSubmission } from '../design-artifacts.ts'
import { requireDesignSkills } from '../design-skills.ts'
import type { Store } from '../store.ts'
import { receiptNotice, reportRelay, threadFollowedNotice } from '../notices.ts'
import { checkPrBody, derivedPrBody, PR_BODY_LIMIT } from '../pr.ts'
import type { Sessions } from '../sessions.ts'
import { AcknowledgementSchema, readTool, tool, type Tool } from './tool.ts'

export interface ExecutorToolsHost {
  readonly engine: Pick<EngineForExecutor, 'report' | 'reply' | 'markUnrelated' | 'handback' | 'followForContext'>
  readonly store: Pick<Store, 'tickets' | 'replyStatus' | 'atomic'>
  readonly sessions: Pick<Sessions, 'relay' | 'notify'>
  readonly resources: ResourceHost
  /** Writes one structured design submission on the Ticket branch and returns what it recorded. */
  designSubmit(ticketId: string, input: DesignSubmission): Promise<Record<string, unknown>>
  /** Loads one design phase's engineering skills from the Session's catalog and records what resolved. */
  designSkill(ticketId: string, phase: DesignSkillPhase, agent: Agent, signal: AbortSignal): Promise<Record<string, unknown>>
  /** Clones a repository read-only into the host's cache and returns the checkout the session may read. */
  designClone(ticketId: string, input: DesignRepoRequest, signal: AbortSignal): Promise<DesignRepoCheckout>
  /** Reads the handoff the host's manifest produced, which a ready design report must carry. */
  designHandoff(ticketId: string): Promise<DesignHandoff>
  /** Captures the ending implementation Ticket's workspace review, whose changes its result relay carries.
   * @param ticketId - The implementation Ticket whose workspace review is captured.
   * @returns The captured review, or undefined when the workspace is unreadable or the capture fails.
   */
  implementationReview(ticketId: string): Promise<TicketReview | undefined>
  sendReplies(): Promise<void>
}

/** One spec section, as the session submits it; the host renders the eng-to-spec headings and refuses an empty section. */
const DesignSpecSchema = z.object({
  problem_statement: z.string().trim().min(1), solution: z.string().trim().min(1), user_stories: z.string().trim().min(1),
  implementation_decisions: z.string().trim().min(1), testing_decisions: z.string().trim().min(1), out_of_scope: z.string().trim().min(1),
  further_notes: z.string().trim().min(1),
}).strict()
/** One first-seen glossary term in the file's English/Chinese/`_Avoid_` format. */
const DesignGlossaryEntrySchema = z.object({
  term: z.string().trim().min(1), term_zh: z.string().trim().min(1), definition: z.string().trim().min(1),
  definition_zh: z.string().trim().min(1), avoid: z.string().trim().min(1).optional(),
}).strict()
/** One ADR draft, with both language versions' titles and sections. */
const DesignAdrSchema = z.object({
  title: z.string().trim().min(1), title_zh: z.string().trim().min(1), problem: z.string().trim().min(1),
  problem_zh: z.string().trim().min(1), decision: z.string().trim().min(1), decision_zh: z.string().trim().min(1),
  alternatives: z.string().trim().min(1), alternatives_zh: z.string().trim().min(1), consequences: z.string().trim().min(1),
  consequences_zh: z.string().trim().min(1),
}).strict()
/** One handoff manifest entry, exactly the fields the import contract carries. */
const DesignManifestTicketSchema = z.object({
  key: z.string().trim().min(1), title: z.string().trim().min(1), worktree_name: z.string().trim().min(1),
  depends_on: z.array(z.string().trim().min(1)), acceptance: z.array(z.string().trim().min(1)).min(1),
}).strict()
/** The structured design submission tool: content only, with the host choosing and committing every path. */
function designSubmitTool(host: ExecutorToolsHost, ticketId: string): Tool {
  return tool({
    name: 'orchestrator_design_submit',
    description: 'Submit one complete design artifact for the host to validate, write at its fixed path and commit on this '
      + 'Ticket\'s branch. You cannot write files or run git. Kinds: spec (feature and all seven sections), glossary (first-seen '
      + 'terms), adr (English and Chinese versions), manifest (feature and the slices the person confirmed). An incomplete or '
      + 'invalid submission is refused and writes nothing.',
    schema: z.object({
      kind: z.enum(['spec', 'glossary', 'adr', 'manifest']),
      feature: z.string().trim().min(1).optional().describe('The kebab-case feature slug; required for spec and manifest.'),
      title: z.string().trim().min(1).optional().describe('The spec title, when the confirmed spec has one.'),
      sections: DesignSpecSchema.optional().describe('With kind=spec: all seven eng-to-spec sections.'),
      entries: z.array(DesignGlossaryEntrySchema).min(1).optional().describe('With kind=glossary: the first-seen terms.'),
      adr: DesignAdrSchema.optional().describe('With kind=adr: one ADR draft in both languages.'),
      tickets: z.array(DesignManifestTicketSchema).min(1).optional()
        .describe('With kind=manifest: the slices, blockers first; depends_on names manifest keys.'),
    }).strict(),
    execute: async args => {
      if (args.kind === 'spec') {
        if (!args.feature || !args.sections) throw new Error('kind=spec needs feature and all seven sections')
        return await host.designSubmit(ticketId, { kind: 'spec', feature: args.feature, sections: args.sections,
          ...args.title ? { title: args.title } : {} })
      }
      if (args.kind === 'glossary') {
        if (!args.entries) throw new Error('kind=glossary needs at least one entry')
        return await host.designSubmit(ticketId, { kind: 'glossary', entries: args.entries })
      }
      if (args.kind === 'adr') {
        if (!args.adr) throw new Error('kind=adr needs the ADR draft')
        return await host.designSubmit(ticketId, { kind: 'adr', adr: args.adr })
      }
      if (!args.feature || !args.tickets) throw new Error('kind=manifest needs feature and the confirmed tickets')
      return await host.designSubmit(ticketId, { kind: 'manifest', feature: args.feature, tickets: args.tickets })
    },
  })
}

/** The read-only repository clone: the host runs one shallow git clone and the session reads the returned checkout. */
function designCloneTool(host: ExecutorToolsHost, ticketId: string): Tool {
  return tool({
    name: 'orchestrator_design_clone',
    description: 'Clone a repository read-only for this design session and return the absolute checkout path; read that path with '
      + 'read, glob and grep. The host runs the clone, so you still run no git command. It clones the remote HEAD or ref at depth 1 '
      + 'on one branch and reuses the cached checkout of the same repository and ref unless refresh is true. A private repository '
      + 'works through the operator\'s git credentials; never put a token in the URL. The checkout is a copy, not this Ticket\'s '
      + 'repository, and the session cannot modify it.',
    schema: z.object({
      repository: z.string().trim().min(1)
        .describe('The repository: an https://, http://, ssh:// or file:// URL, git@host:path, or an absolute local path; no embedded credentials.'),
      ref: z.string().trim().min(1).optional().describe('The branch or tag to clone; the remote HEAD by default.'),
      refresh: z.boolean().optional().describe('Clone again instead of reusing the cached checkout of this repository and ref.'),
    }).strict(),
    execute: async (args, signal) => await host.designClone(ticketId, args, signal),
  })
}

/** The tool that loads one design phase's engineering workflow skills, the session's authority for how to work that phase. */
function designSkillTool(host: ExecutorToolsHost, ticketId: string, agent: Agent): Tool {
  return tool({
    name: 'orchestrator_design_skill',
    description: 'Load one design phase\'s engineering skills before doing it: the interview loads eng-grilling and '
      + 'eng-domain-modeling, spec loads eng-to-spec, slicing loads eng-to-tickets. The loaded text governs how you ask, '
      + 'write and slice; the host keeps the stop points, submission fields, paths and commit. A missing skill, a '
      + 'shadowing personal copy or a failed load is reported; never continue the phase without its skill. A shadowing '
      + 'copy stays refused until the design requester answers the host\'s exact question; call this tool again after '
      + 'their answer, without deciding for them.',
    schema: z.object({
      phase: z.enum(['interview', 'spec', 'slicing']).describe('The design phase whose skills to load.'),
    }).strict(),
    execute: async (args, signal) => await host.designSkill(ticketId, args.phase, agent, signal),
  })
}

export function executorTools(host: ExecutorToolsHost, ticket: Ticket, agent: Agent): Tool[] {
  const ticketId = ticket.id
  return [
    readTool('Read one page of a resource of this ticket that the resource parameter lists. Follow next_offset, and next_resource where a page names one.',
      true, (resource, offset, limit, signal) => readResource(host.resources, resource, offset, limit, ticketId, signal)),
    ...ticket.design ? [designCloneTool(host, ticketId), designSubmitTool(host, ticketId), designSkillTool(host, ticketId, agent)] : [],
    tool({
      name: 'orchestrator_ack',
      description: 'Acknowledge one original human request before substantial work, as the replies section says; it posts as a reply to that message.',
      schema: z.object({
        trigger_id: z.string(),
        text: AcknowledgementSchema.describe(`At most ${IM_WORDS} words; Markdown is supported.`),
      }).strict(),
      execute: async args => {
        const reply = host.engine.reply({ purpose: 'acknowledgement', ticketId, triggerId: args.trigger_id, text: args.text })
        if (reply.status !== 'sent') await host.sendReplies()
        return { trigger_id: args.trigger_id, acknowledgement: host.store.replyStatus(reply.id)!, reused: reply.reused }
      },
    }),
    tool({
      name: 'orchestrator_thread_unrelated',
      description: 'Stop following an attached thread that is not about this ticket, as the work section says; its own threads cannot be dropped.',
      schema: z.object({
        thread: z.string().min(1).describe('The thread key, which trigger/<id> of one of its messages shows as thread, such as feishu:<chat>:<root>.'),
        reason: z.string().trim().min(1).max(300).describe('One sentence on why the thread is not about this ticket.'),
      }).strict(),
      execute: async args => { host.engine.markUnrelated(ticketId, args.thread, args.reason); return { removed: true, thread: args.thread } },
    }),
    tool({
      name: 'orchestrator_thread_follow',
      description: 'Follow a related thread for context only.',
      schema: z.object({
        thread: z.string().describe('Thread key, such as feishu:<chat>:<root>.'),
        reason: z.string().trim().min(1).max(300).describe('How it relates, in one sentence.'),
      }).strict(),
      execute: async args => host.store.atomic(() => {
        const at = args.thread.indexOf(':')
        if (at < 1 || at === args.thread.length - 1) throw new Error('A thread key is <source>:<id>, such as feishu:<chat>:<root>')
        const followed = host.engine.followForContext(ticketId, { source: args.thread.slice(0, at), id: args.thread.slice(at + 1) })
        if (followed) host.sessions.notify(...threadFollowedNotice(ticketId, args.thread, args.reason))
        return { followed, thread: args.thread }
      }),
    }),
    tool({
      name: 'orchestrator_trigger_handback',
      description: 'Hand back a message that asks for work beyond this ticket or for another one, for a fresh assessment; once per message. queued is false while another ticket still decides it, and for a message that was never this ticket\'s to decide, such as a bot\'s, which is assessed without it.',
      schema: z.object({
        trigger_id: z.string().min(1),
        reason: z.string().trim().min(1).max(300).describe('One sentence on what it asks for beyond this ticket.'),
      }).strict(),
      execute: async args => ({ trigger_id: args.trigger_id, queued: host.engine.handback(ticketId, args.trigger_id, args.reason) }),
    }),
    tool({
      name: 'orchestrator_report',
      description: 'Report progress, ready, blocked, failed or dropped, as the work and handoff sections say. A ready report also carries the PR body, which the host commits on the Ticket branch and keeps in the Ticket report.',
      schema: z.object({
        state: z.enum(['progress', 'ready', 'blocked', 'failed', 'dropped']),
        summary: z.string().min(1),
        pr: z.object({
          body: z.string().trim().min(1).max(PR_BODY_LIMIT)
            .describe('The complete eng-pr Markdown body: Summary with a Smallest view, Evidence, and Merge Danger with Door and Blast Radius.'),
          ui: z.boolean().describe('Whether the Ticket changed UI; false requires evidence that the comparison does not apply.'),
        }).strict().optional().describe('A ready report\'s PR body; omitted, the host derives one that names what is missing.'),
        human_action: z.string().trim().min(1).max(1000).nullish().describe('One concrete question for a person, also with state=progress; omit to keep the pending one, null to clear it.'),
        question_for_trigger_id: z.string().optional().describe('With human_action: the human message that raised the question, which is asked where that person wrote.'),
        reply_to_trigger_id: z.string().optional().describe('The explicit human question this report answers; never for ordinary progress.'),
      }).strict(),
      execute: async args => {
        const current = host.store.tickets.get(ticketId)
        if (!current || !liveTicket(current)) throw new Error('Ticket ended; do not resume it')
        if (args.pr && args.state !== 'ready') {
          throw new Error('A PR body belongs to a ready report, not to progress, blocked, failed or dropped')
        }
        if (args.pr) checkPrBody(args.pr.body, args.pr.ui)
        // A design step that depends on a skill phase cannot run before that phase loaded. A blocked or failed report
        // stays possible, so a missing skill can be reported to the person instead of silently skipped.
        if (current.design && args.state === 'ready') requireDesignSkills(current, ['interview', 'spec', 'slicing'])
        if (current.design && args.state === 'progress' && args.human_action != null) requireDesignSkills(current, ['interview'])
        const pr = args.pr ? { body: args.pr.body, ui: args.pr.ui }
          : args.state === 'ready' ? { ...derivedPrBody(args.summary), derived: true as const } : undefined
        // A completed design states the manifest's own slice count and frontier, so a ready report needs the confirmed
        // manifest the host wrote; an incomplete design stays open for the session to submit it.
        const handoff = args.state === 'ready' && current.design ? await host.designHandoff(ticketId) : undefined
        // A report that ends the Ticket carries the host's workspace capture; an open Ticket keeps it out of its relay.
        let review: TicketReview | undefined
        if ((args.state === 'ready' || args.state === 'dropped') && !current.design) {
          review = await host.implementationReview(ticketId)
        }
        // Record the report and queue the relay atomically, so an invalid report leaves no partial state and a recorded report always reaches the main Session.
        return host.store.atomic(() => {
          const report = { state: args.state, summary: args.summary, ...pr ? { pr } : {},
            ...(args.human_action !== undefined ? { question: args.human_action } : {}),
            ...(args.question_for_trigger_id ? { askedBy: args.question_for_trigger_id } : {}),
            ...(args.reply_to_trigger_id ? { answers: args.reply_to_trigger_id } : {}) }
          const updated = host.engine.report(ticketId, report)
          // The facts come from the manifest, not the report, and travel with the ending the relay announces.
          if (handoff && updated.design) {
            updated.design = { ...updated.design, handoff }
            host.store.tickets.save(updated)
          }
          const relayed = review && !updated.design ? { ...updated, review } : updated
          const relay = reportRelay(relayed, report)
          if (relay) host.sessions.relay(relay.id, relay.text, relay.display)
          // The person sees the exact line even when the main Session only acknowledges the result.
          if (handoff) host.sessions.notify(...receiptNotice({ design_handoff: { ticket_id: ticketId, conclusion: handoff.conclusion } },
            handoff.conclusion))
          const notification = relay ? 'orchestrator' : 'internal_only'
          return { reported: true, notification, ...(updated.attention ? { attention: updated.attention } : {}),
            ...(handoff ? { design_handoff: handoff } : {}) }
        })
      },
    }),
  ]
}
