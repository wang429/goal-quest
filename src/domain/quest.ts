export const QUEST_LIMITS = {
  activeTotal: 15,
  activeMain: 1,
  activeMajor: 3,
} as const

export type QuestType = 'main' | 'major' | 'side'
export type QuestSize = 'small' | 'medium' | 'large'
export type QuestStatus = 'planned' | 'active' | 'completed' | 'archived'

export interface ChecklistItem {
  id: string
  title: string
  completed: boolean
}

export interface Quest {
  id: string
  title: string
  type: QuestType
  size: QuestSize
  parentId: string | null
  prerequisiteIds: string[]
  status: QuestStatus
  description?: string
  notes?: string
  dueDate?: string
  manualProgress?: number
  checklist: ChecklistItem[]
  createdAt: string
  updatedAt: string
}

export type QuestProgress =
  | { kind: 'children' | 'checklist'; completed: number; total: number }
  | { kind: 'manual'; percentage: number }
  | { kind: 'empty' }

export type ActivationBlockReason =
  | 'quest-not-found'
  | 'already-active'
  | 'not-planned'
  | 'prerequisites-incomplete'
  | 'active-limit'
  | 'main-limit'
  | 'major-limit'

export type ActivationAvailability =
  | { canActivate: true }
  | {
      canActivate: false
      reason: ActivationBlockReason
      prerequisiteIds?: string[]
    }

export interface DependencyConflict {
  questId: string
  prerequisiteIds: string[]
}

export interface QuestValidationIssue {
  code:
    | 'duplicate-id'
    | 'invalid-quest'
    | 'missing-parent'
    | 'parent-cycle'
    | 'missing-prerequisite'
    | 'prerequisite-cycle'
  questId: string
  relatedId?: string
}

export function getQuestProgress(
  questId: string,
  quests: readonly Quest[],
): QuestProgress[] | undefined {
  const quest = quests.find((candidate) => candidate.id === questId)
  if (!quest) return undefined

  const children = quests.filter((candidate) => candidate.parentId === questId)
  const progress: QuestProgress[] = []

  if (children.length > 0) {
    progress.push({
      kind: 'children',
      completed: children.filter((child) => child.status === 'completed').length,
      total: children.length,
    })
  }

  if (quest.checklist.length > 0) {
    progress.push({
      kind: 'checklist',
      completed: quest.checklist.filter((item) => item.completed).length,
      total: quest.checklist.length,
    })
  }

  if (progress.length > 0) return progress

  if (quest.manualProgress !== undefined) {
    return [{ kind: 'manual', percentage: quest.manualProgress }]
  }

  return [{ kind: 'empty' }]
}

export function getActivationAvailability(
  questId: string,
  quests: readonly Quest[],
): ActivationAvailability {
  const quest = quests.find((candidate) => candidate.id === questId)
  if (!quest) return { canActivate: false, reason: 'quest-not-found' }
  if (quest.status === 'active') return { canActivate: false, reason: 'already-active' }
  if (quest.status !== 'planned') return { canActivate: false, reason: 'not-planned' }

  const incompletePrerequisites = quest.prerequisiteIds.filter(
    (prerequisiteId) =>
      quests.find((candidate) => candidate.id === prerequisiteId)?.status !== 'completed',
  )
  if (incompletePrerequisites.length > 0) {
    return {
      canActivate: false,
      reason: 'prerequisites-incomplete',
      prerequisiteIds: incompletePrerequisites,
    }
  }

  const activeQuests = quests.filter((candidate) => candidate.status === 'active')
  if (activeQuests.length >= QUEST_LIMITS.activeTotal) {
    return { canActivate: false, reason: 'active-limit' }
  }

  if (
    quest.type === 'main' &&
    !hasActiveMainAncestor(quest.id, quest.parentId, quests) &&
    activeQuests.filter((candidate) => candidate.type === 'main' && candidate.parentId === null)
      .length >= QUEST_LIMITS.activeMain
  ) {
    return { canActivate: false, reason: 'main-limit' }
  }

  if (
    quest.type === 'major' &&
    activeQuests.filter((candidate) => candidate.type === 'major').length >=
      QUEST_LIMITS.activeMajor
  ) {
    return { canActivate: false, reason: 'major-limit' }
  }

  return { canActivate: true }
}

export function hasActiveMainAncestor(
  questId: string,
  parentId: string | null,
  quests: readonly Quest[],
): boolean {
  const visited = new Set<string>([questId])
  let ancestorId = parentId
  while (ancestorId) {
    if (visited.has(ancestorId)) return false
    visited.add(ancestorId)
    const ancestor = quests.find((candidate) => candidate.id === ancestorId)
    if (!ancestor) return false
    if (ancestor.status === 'active' && ancestor.type === 'main') return true
    ancestorId = ancestor.parentId
  }
  return false
}

export function getDependencyConflicts(quests: readonly Quest[]): DependencyConflict[] {
  return quests.flatMap((quest) => {
    if (quest.status !== 'active') return []

    const incompletePrerequisites = quest.prerequisiteIds.filter(
      (prerequisiteId) =>
        quests.find((candidate) => candidate.id === prerequisiteId)?.status !== 'completed',
    )

    return incompletePrerequisites.length > 0
      ? [{ questId: quest.id, prerequisiteIds: incompletePrerequisites }]
      : []
  })
}

export function getUnlockedFollowUps(completedQuestId: string, quests: readonly Quest[]): Quest[] {
  return quests.filter((quest) => {
    if (quest.status !== 'planned') return false
    if (!quest.prerequisiteIds.includes(completedQuestId)) return false
    return quest.prerequisiteIds.every(
      (prerequisiteId) =>
        quests.find((candidate) => candidate.id === prerequisiteId)?.status === 'completed',
    )
  })
}

export function validateQuestCollection(quests: readonly Quest[]): QuestValidationIssue[] {
  const issues: QuestValidationIssue[] = []
  const questsById = new Map<string, Quest>()

  for (const quest of quests) {
    if (questsById.has(quest.id)) {
      issues.push({ code: 'duplicate-id', questId: quest.id })
      continue
    }

    questsById.set(quest.id, quest)
    if (
      !quest.id.trim() ||
      !quest.title.trim() ||
      !['main', 'major', 'side'].includes(quest.type) ||
      !['small', 'medium', 'large'].includes(quest.size) ||
      !['planned', 'active', 'completed', 'archived'].includes(quest.status) ||
      !Array.isArray(quest.prerequisiteIds) ||
      !Array.isArray(quest.checklist) ||
      (quest.manualProgress !== undefined &&
        (!Number.isFinite(quest.manualProgress) ||
          quest.manualProgress < 0 ||
          quest.manualProgress > 100))
    ) {
      issues.push({ code: 'invalid-quest', questId: quest.id })
    }
  }

  for (const quest of quests) {
    if (quest.parentId && !questsById.has(quest.parentId)) {
      issues.push({ code: 'missing-parent', questId: quest.id, relatedId: quest.parentId })
    }

    for (const prerequisiteId of quest.prerequisiteIds) {
      if (!questsById.has(prerequisiteId)) {
        issues.push({
          code: 'missing-prerequisite',
          questId: quest.id,
          relatedId: prerequisiteId,
        })
      }
    }
  }

  issues.push(
    ...findCycleIssues(quests, (quest) => (quest.parentId ? [quest.parentId] : []), 'parent-cycle'),
  )
  issues.push(...findCycleIssues(quests, (quest) => quest.prerequisiteIds, 'prerequisite-cycle'))

  return issues
}

function findCycleIssues(
  quests: readonly Quest[],
  getRelatedIds: (quest: Quest) => readonly string[],
  code: 'parent-cycle' | 'prerequisite-cycle',
): QuestValidationIssue[] {
  const questsById = new Map(quests.map((quest) => [quest.id, quest]))
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const cycles = new Set<string>()

  function visit(questId: string, path: string[]): void {
    if (visiting.has(questId)) {
      const cycleStart = path.indexOf(questId)
      for (const id of path.slice(cycleStart)) cycles.add(id)
      return
    }
    if (visited.has(questId)) return

    const quest = questsById.get(questId)
    if (!quest) return

    visiting.add(questId)
    const nextPath = [...path, questId]
    for (const relatedId of getRelatedIds(quest)) visit(relatedId, nextPath)
    visiting.delete(questId)
    visited.add(questId)
  }

  for (const quest of quests) visit(quest.id, [])

  return [...cycles].map((questId) => ({ code, questId }))
}
