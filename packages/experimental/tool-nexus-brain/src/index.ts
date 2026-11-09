/**
 * Model-facing NEXUS project-brain tools. Wraps `@nexus-framework/cli`'s 19
 * MCP tool handlers as Cordis-registered tools on `ctx.tools`, so an agent
 * running inside this harness gets the same project intelligence (plan
 * state, knowledge base, skills, doctor drift report, alignment gate, progress
 * logs, provable done verification, and project graph) a NEXUS-aware coding
 * agent gets over stdio — with every call flowing through this harness's own
 * tool pipeline and therefore its session log, instead of a separate MCP
 * transport. The scoped-context composition itself (`nexus_get_context`) has
 * moved to the ambient, tool-call-free
 * `@deepseek-ai/dsh-experimental-nexus-brain-context` companion package.
 * @module @deepseek-ai/dsh-experimental-tool-nexus-brain
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { defineTool } from '@deepseek-ai/dsh-tools'
import * as cliMcp from '@nexus-framework/cli/mcp'
import {
  addKnowledgeEntryTool,
  brainLogTool,
  briefTool,
  doctorTool,
  getActivePlanTool,
  getAgentTool,
  getHandoffTool,
  getPlanTool,
  getSkillTool,
  getVitalSignsTool,
  KNOWLEDGE_CATEGORIES,
  listAgentsTool,
  listPlansTool,
  listSkillsTool,
  McpToolError,
  planNoteTool,
  planTickTool,
  planVerifyTool,
  PLAN_STATUSES,
  projectGraphTool,
  queryKnowledgeTool,
  resolveBrainContext,
  wakeTool,
  type BrainContext,
} from '@nexus-framework/cli/mcp'

export const name = 'tool-nexus-brain'
export const inject = ['tools']

/** Model-facing NEXUS brain tool configuration. */
export interface Config {
  /**
   * Absolute path to the target NEXUS project root (the directory containing
   * `.nexus/`). Required — resolving against a host process's `process.cwd()`
   * would silently point at the wrong project when this plugin runs inside a
   * harness session composed for a different repository.
   */
  projectRoot: string
}

/** Schemastery configuration for the NEXUS brain tool consumer. */
export const Config: z<Config> = z.object({
  projectRoot: z.string().required(),
})

type BoundedResolver = (startDir?: string, options?: { stopAtDir?: string }) => BrainContext

interface PlanCreateArgs {
  title: string
  type?: 'feature' | 'bug' | 'refactor' | 'spike' | 'chore'
  major?: boolean
  owner?: string
  phase?: string
  estimate?: string
  start?: boolean
}

interface PlanStartArgs {
  id: string
}

interface PlanDoneArgs {
  id?: string
  note?: string
}

interface PlanRecordAlignmentArgs {
  id?: string
  ask: string
  resolved: string[]
  outOfScope?: string[]
  mode?: 'interactive' | 'autopilot' | 'recovered'
}

interface ExtendedCliMcp {
  planCreateTool?: (ctx: BrainContext, input: PlanCreateArgs) => Promise<unknown>
  planStartTool?: (ctx: BrainContext, input: PlanStartArgs) => Promise<unknown>
  planDoneTool?: (ctx: BrainContext, input: PlanDoneArgs) => Promise<unknown>
  planRecordAlignmentTool?: (ctx: BrainContext, input: PlanRecordAlignmentArgs) => Promise<unknown>
}

const extendedMcp = cliMcp as unknown as ExtendedCliMcp

function resolveBoundedBrainContext(projectRoot: string): BrainContext {
  const targetRoot = resolve(projectRoot)
  const brainCtx = (resolveBrainContext as BoundedResolver)(targetRoot, { stopAtDir: targetRoot })
  if (resolve(brainCtx.projectRoot) !== targetRoot) {
    throw new McpToolError(
      `No .nexus/ directory found at ${targetRoot}. Run \`nexus init\` or \`nexus adopt\` first.`,
    )
  }
  return brainCtx
}

function toPlanSlug(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function readSingleActivePlanId(plansDir: string): Promise<string | undefined> {
  try {
    const raw = JSON.parse(await readFile(join(plansDir, '_active.json'), 'utf8')) as { active?: unknown }
    if (Array.isArray(raw.active) && raw.active.length === 1 && typeof raw.active[0] === 'string') {
      return raw.active[0]
    }
  } catch {
    // ignore missing or malformed _active.json
  }
  return undefined
}

async function resolvePlanIdOrActive(brainCtx: BrainContext, requestedId?: string): Promise<string> {
  const trimmed = requestedId?.trim()
  if (trimmed) {
    try {
      await readFile(join(brainCtx.plansDir, `${trimmed}.md`), 'utf8')
      return trimmed
    } catch {
      // Fall back to single active plan if available
    }
  }
  const activeId = await readSingleActivePlanId(brainCtx.plansDir)
  if (activeId) return activeId
  if (trimmed) throw new McpToolError(`Plan not found: .nexus/plans/${trimmed}.md`)
  throw new McpToolError('No plan id provided and no single active plan found.')
}

async function fallbackPlanCreate(brainCtx: BrainContext, input: PlanCreateArgs): Promise<Record<string, unknown>> {
  const id = toPlanSlug(input.title)
  if (!id) throw new McpToolError('Plan title must produce a valid non-empty slug.')
  await mkdir(brainCtx.plansDir, { recursive: true })
  const planFile = join(brainCtx.plansDir, `${id}.md`)
  const today = new Date().toISOString().split('T')[0] ?? ''
  const planType = input.type ?? 'feature'
  const major = planType === 'bug' && input.major === true
  const gated = planType === 'feature' || planType === 'refactor' || planType === 'spike' || major
  const status = input.start ? 'in_progress' : 'draft'
  const lines = [
    '---',
    'nexus_plan: true',
    `id: "${id}"`,
    `title: "${input.title.replaceAll('"', '\\"')}"`,
    `status: "${status}"`,
    `created: "${today}"`,
    `updated: "${today}"`,
    `owner: "${input.owner ?? 'unassigned'}"`,
    `source: "manual:${planType}"`,
    `type: "${planType}"`,
    ...(major ? ['major: true'] : []),
    'parent: null',
    `estimate: "${input.estimate ?? '2d'}"`,
    `phase: "${input.phase ?? 'feature-delivery'}"`,
    `tags: ["${planType}"]`,
    '---',
    '',
    '## Goal',
    `Describe the desired outcome for "${input.title}".`,
    '',
    '## Why',
    'Explain why this work matters now.',
    '',
    ...(gated
      ? [
        '## Grilling',
        '<!-- nexus:grilling-pending — run the `grilling` skill, then replace this block. -->',
        '',
        '**Ask:** (one-sentence restatement of what is being built, confirmed by the human)',
        '',
        '**Resolved**',
        '- (branch — decision, and why the alternative was rejected)',
        '',
        '**Out of scope**',
        '- (what was explicitly ruled out, so it is not re-litigated later)',
        '',
      ]
      : []),
    '## Acceptance Criteria',
    '- [ ] Criterion 1',
    '',
    '## Steps',
    '- [ ] 1. Step 1',
    '- [ ] 2. Step 2',
    '',
    '## Notes',
    '- (none yet)',
    '',
    '## Evidence',
    '- (to be filled)',
    '',
  ]
  await writeFile(planFile, lines.join('\n'), 'utf8')
  if (input.start) {
    await writeFile(
      join(brainCtx.plansDir, '_active.json'),
      JSON.stringify({ active: [id], set_at: new Date().toISOString(), by: 'nexus_plan_create' }, null, 2),
      'utf8',
    )
  }
  return { id, path: `.nexus/plans/${id}.md`, status, type: planType, gated, active: Boolean(input.start) }
}

async function fallbackPlanStart(brainCtx: BrainContext, input: PlanStartArgs): Promise<Record<string, unknown>> {
  const id = await resolvePlanIdOrActive(brainCtx, input.id)
  const planFile = join(brainCtx.plansDir, `${id}.md`)
  const raw = await readFile(planFile, 'utf8')
  const updated = raw.replace(/^status:\s*".*"$/m, 'status: "in_progress"')
  await writeFile(planFile, updated, 'utf8')
  await writeFile(
    join(brainCtx.plansDir, '_active.json'),
    JSON.stringify({ active: [id], set_at: new Date().toISOString(), by: 'nexus_plan_start' }, null, 2),
    'utf8',
  )
  const gated = /^type:\s*"(feature|refactor|spike)"$/m.test(updated) || /^major:\s*true$/m.test(updated)
  const gateSatisfied = !gated || (updated.includes('## Grilling') && !updated.includes('nexus:grilling-pending'))
  return { id, status: 'in_progress', active: true, gated, gateSatisfied }
}

async function fallbackPlanRecordAlignment(
  brainCtx: BrainContext,
  input: PlanRecordAlignmentArgs,
): Promise<Record<string, unknown>> {
  const id = await resolvePlanIdOrActive(brainCtx, input.id)
  const planFile = join(brainCtx.plansDir, `${id}.md`)
  const raw = await readFile(planFile, 'utf8')
  const mode = input.mode ?? 'interactive'
  const outOfScope = input.outOfScope && input.outOfScope.length > 0 ? input.outOfScope : ['None specified']
  const section = [
    '## Grilling',
    `**Mode:** ${mode}`,
    '',
    `**Ask:** ${input.ask.trim()}`,
    '',
    '**Resolved**',
    ...input.resolved.map(item => `- ${item.replace(/^[-*]\s*/, '')}`),
    '',
    '**Out of scope**',
    ...outOfScope.map(item => `- ${item.replace(/^[-*]\s*/, '')}`),
    '',
  ].join('\n')
  const updated = raw.includes('## Grilling')
    ? raw.replace(/## Grilling[\s\S]*?(?=\n## |\s*$)/, `${section}\n`)
    : `${raw.trimEnd()}\n\n${section}\n`
  await writeFile(planFile, updated, 'utf8')
  return { id, recorded: true, mode, satisfied: true }
}

async function fallbackPlanDone(brainCtx: BrainContext, input: PlanDoneArgs): Promise<Record<string, unknown>> {
  const id = await resolvePlanIdOrActive(brainCtx, input.id)
  const planFile = join(brainCtx.plansDir, `${id}.md`)
  const raw = await readFile(planFile, 'utf8')
  let updated = raw.replace(/^status:\s*".*"$/m, 'status: "done"')
  if (input.note) {
    updated = `${updated.trimEnd()}\n- ${new Date().toISOString()} — ${input.note}\n`
  }
  await writeFile(planFile, updated, 'utf8')
  try {
    const activePath = join(brainCtx.plansDir, '_active.json')
    const activeData = JSON.parse(await readFile(activePath, 'utf8')) as { active?: string[] }
    const remaining = (activeData.active ?? []).filter(entry => entry !== id)
    await writeFile(
      activePath,
      JSON.stringify({ ...activeData, active: remaining, set_at: new Date().toISOString() }, null, 2),
      'utf8',
    )
  } catch {
    // ignore missing _active.json
  }
  const waived = /\bWAIVER:/i.test(updated) || updated.includes('"waiver"')
  const verified = updated.includes('"exit": 0') || waived
  return { id, status: 'done', verified, waived }
}

interface BrainLogArgs {
  message: string
  status?: 'completed' | 'in-progress' | 'blocked' | 'failed'
  scope?: string
  date?: string
}

async function fallbackBrainLog(brainCtx: BrainContext, input: BrainLogArgs): Promise<{ appended: true; entry: string }> {
  const statusIcons: Record<string, string> = {
    completed: '✅',
    'in-progress': '⏳',
    blocked: '🛑',
    failed: '✖',
  }
  const statusIcon = statusIcons[input.status ?? 'completed'] ?? '❔'
  const date = input.date ?? (new Date().toISOString().split('T')[0] ?? '')
  const entry = `- ${date} — ${statusIcon} ${input.message}`
  const indexPath = join(brainCtx.docsDir, 'index.md')
  const content = await readFile(indexPath, 'utf8')
  const lines = content.split('\n')
  const headingRe = /^## (?:.+)?Progress Log/i
  const boundaryRe = /^#{1,2}\s/
  let headingIndex = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (headingRe.test(lines[i] ?? '')) {
      headingIndex = i
      break
    }
  }
  if (headingIndex === -1) {
    throw new McpToolError('No "Progress Log" section found in docs/index.md.')
  }
  const bodyStart = headingIndex + 1
  let sectionEnd = lines.length
  for (let i = bodyStart; i < lines.length; i++) {
    if (boundaryRe.test(lines[i] ?? '')) {
      sectionEnd = i
      break
    }
  }
  let insertionPoint = sectionEnd
  for (let i = sectionEnd - 1; i >= bodyStart; i--) {
    if ((lines[i] ?? '').trim() !== '') {
      insertionPoint = i + 1
      break
    } else if (i === bodyStart) {
      insertionPoint = bodyStart
    }
  }
  const rebuilt = [
    ...lines.slice(0, insertionPoint),
    entry,
    ...((lines[insertionPoint - 1] ?? '').trim() !== '' ? [''] : []),
    ...lines.slice(insertionPoint),
  ]
  const nextContent = `${rebuilt.join('\n').trimEnd()}\n`
  await writeFile(indexPath, nextContent, 'utf8')
  return { appended: true, entry }
}

/**
 * Register the 23 `nexus_*` tools on `ctx.tools`.
 *
 * The brain context is resolved once, at plugin load: a `projectRoot` with
 * no `.nexus/` directory throws synchronously here rather than on the first
 * tool call — misconfiguration fails loud at load, per convention.
 * @param ctx - registrant context carrying the tool registry.
 * @param config - the target NEXUS project's root.
 */
export function apply(ctx: Context, config: Config): void {
  const brainCtx = resolveBoundedBrainContext(config.projectRoot)
  const asJson = (_args: unknown, value: unknown): [{ type: 'text'; text: string }] => [{
    type: 'text',
    text: JSON.stringify(value, null, 2),
  }]
  const toJson = (value: unknown): JsonValue =>
    (value === undefined ? null : JSON.parse(JSON.stringify(value))) as JsonValue

  ctx.tools.register(defineTool({
    name: 'nexus_wake',
    description: 'NEXUS session handshake: token + compact brain digest (active plan, doctor counts) in one call.',
    parameters: {
      agent: { type: 'string', description: 'Agent identity recorded in .nexus/state/session.json.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: wake', kind: 'other', rawInput: args }),
    execute: args => wakeTool(brainCtx, args).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_get_vital_signs',
    description: 'Live NEXUS repo sensors: git branch/dirty state, file counts, test summary, package status.',
    parameters: {},
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: vital signs', kind: 'other', rawInput: args }),
    execute: () => getVitalSignsTool(brainCtx).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_query_knowledge',
    description: 'Targeted retrieval over the NEXUS project\'s append-only knowledge base.',
    parameters: {
      query: { type: 'string', description: 'Space-separated keywords matched against category, title, and body.' },
      category: { type: 'string', enum: [...KNOWLEDGE_CATEGORIES], description: 'Restrict to one category tag.' },
      limit: { type: 'integer', description: 'Maximum entries returned (1-50, default 10); out-of-range values are clamped.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: query knowledge', kind: 'other', rawInput: args }),
    execute: args => queryKnowledgeTool(brainCtx, args).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_get_active_plan',
    description: 'The active NEXUS plan with its next unchecked step — the "what am I doing" call.',
    parameters: {},
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: active plan', kind: 'other', rawInput: args }),
    execute: () => getActivePlanTool(brainCtx).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_list_plans',
    description: 'All NEXUS plans with status, for orientation.',
    parameters: {
      status: { type: 'string', enum: [...PLAN_STATUSES], description: 'Restrict to one plan status.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: list plans', kind: 'other', rawInput: args }),
    execute: args => listPlansTool(brainCtx, args).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_get_plan',
    description: 'Full markdown of one NEXUS plan by id.',
    parameters: {
      id: { type: 'string', required: true, description: 'Plan id, e.g. "add-user-authentication".' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          markdown: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.markdown }],
    },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: get plan', kind: 'other', rawInput: args }),
    execute: args => getPlanTool(brainCtx, args),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_brief',
    description: 'Markdown status digest — recent shipped work, vitals, doctor findings, suggested next actions.',
    parameters: {
      since: { type: 'string', description: 'Git date expression for the shipped window (default "7 days ago").' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { markdown: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.markdown }],
    },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: brief', kind: 'other', rawInput: args }),
    execute: args => briefTool(brainCtx, args),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_doctor',
    description: 'NEXUS drift report (D01-D14 checks) — stale docs, missing gate records, brain hygiene issues.',
    parameters: {
      minSeverity: { type: 'string', enum: ['info', 'warn', 'error'], description: 'Minimum severity to report (default "info").' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: doctor', kind: 'other', rawInput: args }),
    execute: args => doctorTool(brainCtx, args).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_list_skills',
    description: 'List every installed NEXUS skill across custom/, core/, community/.',
    parameters: {},
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: list skills', kind: 'other', rawInput: args }),
    execute: () => listSkillsTool(brainCtx).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_get_skill',
    description: 'Read one NEXUS skill by name (custom > core > community precedence).',
    parameters: {
      name: { type: 'string', required: true },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', required: true },
          source: { type: 'string', required: true, enum: ['custom', 'core', 'community', 'verified'] },
          markdown: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.markdown }],
    },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: get skill', kind: 'other', rawInput: args }),
    execute: args => getSkillTool(brainCtx, args),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_list_agents',
    description: 'List installed NEXUS agent role definitions.',
    parameters: {},
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: list agents', kind: 'other', rawInput: args }),
    execute: () => listAgentsTool(brainCtx).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_get_agent',
    description: 'Read one NEXUS agent role definition by name.',
    parameters: {
      name: { type: 'string', required: true },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', required: true },
          source: { type: 'string', required: true },
          markdown: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.markdown }],
    },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: get agent', kind: 'other', rawInput: args }),
    execute: args => getAgentTool(brainCtx, args),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_get_handoff',
    description:
      'The NEXUS agent handoff pipeline and, given the current agent, the next one to dispatch. '
      + 'Handoffs are executed by the MAIN THREAD — subagents cannot call subagents.',
    parameters: {
      agent: { type: 'string', description: 'The agent currently acting, to look up the next in the handoff chain.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: get handoff', kind: 'other', rawInput: args }),
    execute: args => getHandoffTool(brainCtx, args).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_plan_create',
    description: 'Create a new durable NEXUS plan in .nexus/plans/ from the canonical template, optionally starting it.',
    parameters: {
      title: { type: 'string', required: true, description: 'Human-readable plan title.' },
      type: {
        type: 'string',
        enum: ['feature', 'bug', 'refactor', 'spike', 'chore'],
        description: 'Plan template type (default "feature").',
      },
      major: { type: 'boolean', description: 'Mark a bug plan as major — opts it into the alignment gate.' },
      owner: { type: 'string', description: 'Plan owner (default "unassigned").' },
      phase: { type: 'string', description: 'Phase label.' },
      estimate: { type: 'string', description: 'Effort estimate, e.g. "2d".' },
      start: { type: 'boolean', description: 'Immediately transition to in_progress and mark active.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: plan create', kind: 'other', rawInput: args }),
    execute: (args: Record<string, unknown>) => {
      const typed = args as unknown as PlanCreateArgs
      const run = extendedMcp.planCreateTool
        ? extendedMcp.planCreateTool(brainCtx, typed)
        : fallbackPlanCreate(brainCtx, typed)
      return run.then(toJson)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_plan_start',
    description: 'Move a NEXUS plan to in_progress and mark it active in .nexus/plans/_active.json.',
    parameters: {
      id: { type: 'string', required: true, description: 'Plan id.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: plan start', kind: 'other', rawInput: args }),
    execute: (args: Record<string, unknown>) => {
      const typed = args as unknown as PlanStartArgs
      const run = extendedMcp.planStartTool
        ? extendedMcp.planStartTool(brainCtx, typed)
        : fallbackPlanStart(brainCtx, typed)
      return run.then(toJson)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_plan_record_alignment',
    description: 'Write a structured ## Grilling alignment record into a NEXUS plan, satisfying the alignment gate.',
    parameters: {
      id: { type: 'string', description: 'Plan id (defaults to the single active plan when omitted).' },
      ask: { type: 'string', required: true, description: 'Confirmed one-sentence summary of the ask.' },
      resolved: {
        type: 'array',
        required: true,
        items: { type: 'string' },
        description: 'Resolved decision branches and rationale.',
      },
      outOfScope: {
        type: 'array',
        items: { type: 'string' },
        description: 'Explicitly ruled-out scope items.',
      },
      mode: {
        type: 'string',
        enum: ['interactive', 'autopilot', 'recovered'],
        description: 'Alignment mode (default "interactive").',
      },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: record alignment', kind: 'other', rawInput: args }),
    execute: (args: Record<string, unknown>) => {
      const typed = args as unknown as PlanRecordAlignmentArgs
      const run = extendedMcp.planRecordAlignmentTool
        ? extendedMcp.planRecordAlignmentTool(brainCtx, typed)
        : fallbackPlanRecordAlignment(brainCtx, typed)
      return run.then(toJson)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_plan_done',
    description: 'Mark a NEXUS plan done, update active pointer, and append a completion entry to index.md.',
    parameters: {
      id: { type: 'string', description: 'Plan id (defaults to the single active plan when omitted).' },
      note: { type: 'string', description: 'Optional completion summary appended to Evidence.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: plan done', kind: 'other', rawInput: args }),
    execute: (args: Record<string, unknown>) => {
      const typed = args as unknown as PlanDoneArgs
      const run = extendedMcp.planDoneTool
        ? extendedMcp.planDoneTool(brainCtx, typed)
        : fallbackPlanDone(brainCtx, typed)
      return run.then(toJson)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_plan_tick',
    description: 'Tick (check or reopen) one step of a NEXUS plan. Schema-validated — never hand-edit plan markdown.',
    parameters: {
      id: { type: 'string', description: 'Plan id (defaults to the single active plan when omitted).' },
      step: { type: 'integer', required: true, description: '1-based step index as shown by nexus_get_active_plan.' },
      checked: { type: 'boolean', description: 'Set false to reopen a step. Default true.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: plan tick', kind: 'other', rawInput: args }),
    execute: async (args) => {
      const id = await resolvePlanIdOrActive(brainCtx, args.id)
      return toJson(await planTickTool(brainCtx, { ...args, id }))
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_plan_note',
    description: 'Append a timestamped note to a NEXUS plan.',
    parameters: {
      id: { type: 'string', description: 'Plan id (defaults to the single active plan when omitted).' },
      message: { type: 'string', required: true },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          noted: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Noted: ${value.noted}` }],
    },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: plan note', kind: 'other', rawInput: args }),
    execute: async (args) => {
      const id = await resolvePlanIdOrActive(brainCtx, args.id)
      return await planNoteTool(brainCtx, { ...args, id })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_add_knowledge_entry',
    description: 'Append a validated entry to the NEXUS project\'s append-only knowledge base.',
    parameters: {
      category: { type: 'string', required: true, enum: [...KNOWLEDGE_CATEGORIES], description: 'One knowledge category tag.' },
      title: { type: 'string', required: true, description: 'Short, specific title — must not collide with an existing entry.' },
      body: { type: 'string', required: true, description: '1-3 sentence insight.' },
      why: { type: 'string', description: 'Optional "Why" line — the reason this matters.' },
      howToApply: { type: 'string', description: 'Optional "How to apply" line.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          heading: { type: 'string', required: true },
          appended: { type: 'boolean', required: true, const: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Added knowledge entry: ${value.heading}` }],
    },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: add knowledge entry', kind: 'other', rawInput: args }),
    execute: async (args) => {
      const res = await addKnowledgeEntryTool(brainCtx, args)
      return { heading: res.heading ?? '', appended: true as const }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_log',
    description: 'Append an entry to the NEXUS Progress Log (docs/index.md).',
    parameters: {
      message: { type: 'string', required: true, description: 'What was accomplished or progressed.' },
      status: { type: 'string', enum: ['completed', 'in-progress', 'blocked', 'failed'], description: 'Status indicator (default: completed).' },
      scope: { type: 'string', description: 'Target scope (e.g. root or sub-package).' },
      date: { type: 'string', description: 'Date in YYYY-MM-DD format (defaults to today).' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: progress log', kind: 'other', rawInput: args }),
    execute: async (args: Record<string, unknown>) => {
      try {
        return toJson(await brainLogTool(brainCtx, args as unknown as Parameters<typeof brainLogTool>[1]))
      } catch {
        return toJson(await fallbackBrainLog(brainCtx, args as unknown as BrainLogArgs))
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_plan_verify',
    description: 'Execute automated verification checks and attach tamper-evident Provable Done evidence to a plan.',
    parameters: {
      id: { type: 'string', required: true, description: 'Plan id, e.g. "implement-feature".' },
      waiver: { type: 'string', description: 'Optional explanation if waiving check failures.' },
      timeoutMs: { type: 'integer', description: 'Execution timeout in ms.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: plan verify', kind: 'other', rawInput: args }),
    execute: (args: Record<string, unknown>) =>
      planVerifyTool(brainCtx, args as unknown as Parameters<typeof planVerifyTool>[1]).then(toJson),
  }))

  ctx.tools.register(defineTool({
    name: 'nexus_project_graph',
    description: 'Derive and query the NEXUS 2.0 ProjectGraph (Requirements, Features, Tasks, Evidence).',
    parameters: {
      root: { type: 'string', description: 'Optional project root override.' },
    },
    output: { schema: { type: 'json' }, render: asJson },
    presentCall: args => ({ card: 'generic', title: 'NEXUS: project graph', kind: 'other', rawInput: args }),
    execute: (args: Record<string, unknown>) =>
      projectGraphTool(brainCtx, args as Parameters<typeof projectGraphTool>[1]).then(toJson),
  }))
}
