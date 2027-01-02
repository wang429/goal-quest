import { ref } from 'vue'
import {
  getActivationAvailability,
  hasActiveMainAncestor,
  QUEST_LIMITS,
  type ChecklistItem,
  type Quest,
  type QuestSize,
  type QuestType,
  type QuestStatus,
} from '../domain/quest'
import {
  getBrowserStorage,
  loadQuests,
  QuestStorageError,
  saveQuests,
} from '../services/questStorage'

export interface NewQuest {
  title: string
  type: QuestType
  size: QuestSize
  parentId: string | null
  prerequisiteIds: string[]
  description?: string
  notes?: string
  dueDate?: string
  checklistTitles: string[]
  manualProgress?: number
}

export type DeleteStrategy = 'promote' | 'cascade'
export type QuestMovePosition = 'before' | 'after'

export function useQuests() {
  const quests = ref<Quest[]>([])
  const error = ref<string | null>(null)
  const isReady = ref(false)
  let storage: Storage | undefined

  try {
    storage = getBrowserStorage()
    quests.value = loadQuests(storage)
    isReady.value = true
  } catch (caught) {
    error.value = errorMessage(caught)
  }

  function persist(nextQuests: Quest[]): boolean {
    if (!isReady.value || !storage) return false

    try {
      saveQuests(storage, nextQuests)
      quests.value = nextQuests
      error.value = null
      return true
    } catch (caught) {
      error.value = errorMessage(caught)
      return false
    }
  }

  function createQuest(input: NewQuest): boolean {
    if (!isReady.value) return false
    if (!input.title.trim()) {
      error.value = 'Enter a quest title.'
      return false
    }

    const now = new Date().toISOString()
    const description = input.description?.trim()
    const notes = input.notes?.trim()
    const quest: Quest = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      type: input.type,
      size: input.size,
      parentId: input.parentId,
      prerequisiteIds: [...input.prerequisiteIds],
      status: 'planned',
      ...(description ? { description } : {}),
      ...(notes ? { notes } : {}),
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
      ...(input.manualProgress !== undefined ? { manualProgress: input.manualProgress } : {}),
      checklist: input.checklistTitles
        .map((title) => title.trim())
        .filter(Boolean)
        .map((title) => ({ id: crypto.randomUUID(), title, completed: false })),
      createdAt: now,
      updatedAt: now,
    }

    return persist([...quests.value, quest])
  }

  function updateQuest(questId: string, input: NewQuest): boolean {
    if (!isReady.value) return false
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest) return false
    if (!input.title.trim()) {
      error.value = 'Enter a quest title.'
      return false
    }

    if (quest.status === 'active' && input.type !== quest.type) {
      const activeQuests = quests.value.filter(
        (candidate) =>
          candidate.id !== questId &&
          candidate.status === 'active' &&
          candidate.type === input.type,
      )
      if (
        input.type === 'main' &&
        !hasActiveMainAncestor(questId, input.parentId, quests.value) &&
        activeQuests.filter((candidate) => candidate.parentId === null).length >=
          QUEST_LIMITS.activeMain
      ) {
        error.value = 'Only one Main Quest can be active at a time.'
        return false
      }
      if (input.type === 'major' && activeQuests.length >= QUEST_LIMITS.activeMajor) {
        error.value = 'Only three Major Quests can be active at a time.'
        return false
      }
    }

    const checklistTitles = input.checklistTitles.map((title) => title.trim()).filter(Boolean)
    const description = input.description?.trim()
    const notes = input.notes?.trim()
    const hasChildren = quests.value.some((candidate) => candidate.parentId === questId)
    if (
      quest.status !== 'completed' &&
      checklistTitles.length === 0 &&
      !hasChildren &&
      input.manualProgress !== undefined &&
      (!Number.isFinite(input.manualProgress) ||
        input.manualProgress < 0 ||
        input.manualProgress > 100)
    ) {
      error.value = 'Manual progress must be between 0 and 100.'
      return false
    }

    const reusableItems = new Map<string, ChecklistItem[]>()
    for (const item of quest.checklist) {
      const items = reusableItems.get(item.title) ?? []
      items.push(item)
      reusableItems.set(item.title, items)
    }
    const checklist =
      quest.status === 'completed'
        ? quest.checklist
        : checklistTitles.map((title) => {
            const matchingItems = reusableItems.get(title)
            const matchingItem = matchingItems?.shift()
            return matchingItem ?? { id: crypto.randomUUID(), title, completed: false }
          })

    const updatedQuest: Quest = {
      ...quest,
      title: input.title.trim(),
      type: input.type,
      size: input.size,
      parentId: input.parentId,
      prerequisiteIds: [...input.prerequisiteIds],
      ...(input.description === undefined || !description ? {} : { description }),
      ...(input.notes === undefined || !notes ? {} : { notes }),
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
      checklist,
      updatedAt: new Date().toISOString(),
    }
    if (input.description !== undefined && !description) delete updatedQuest.description
    if (input.notes !== undefined && !notes) delete updatedQuest.notes
    if (!input.dueDate) delete updatedQuest.dueDate
    if (quest.status === 'completed') {
      if (quest.manualProgress === undefined) delete updatedQuest.manualProgress
      else updatedQuest.manualProgress = quest.manualProgress
    } else if (checklist.length > 0) {
      delete updatedQuest.manualProgress
    } else if (hasChildren) {
      if (quest.manualProgress === undefined) delete updatedQuest.manualProgress
      else updatedQuest.manualProgress = quest.manualProgress
    } else if (input.manualProgress === undefined) {
      delete updatedQuest.manualProgress
    } else {
      updatedQuest.manualProgress = input.manualProgress
    }

    return persist(
      quests.value.map((candidate) => (candidate.id === questId ? updatedQuest : candidate)),
    )
  }

  function updateQuestNotes(questId: string, notes: string): boolean {
    if (!isReady.value) return false
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest) {
      error.value = 'This quest could not be found.'
      return false
    }

    const updatedQuest = { ...quest, updatedAt: new Date().toISOString() }
    const trimmedNotes = notes.trim()
    if (trimmedNotes) updatedQuest.notes = trimmedNotes
    else delete updatedQuest.notes

    return persist(
      quests.value.map((candidate) => (candidate.id === questId ? updatedQuest : candidate)),
    )
  }

  function deleteQuest(questId: string, strategy: DeleteStrategy): boolean {
    if (!isReady.value) return false
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest) return false

    const deletedIds = new Set([questId])
    if (strategy === 'cascade') {
      function collectDescendants(parentId: string): void {
        for (const child of quests.value.filter((candidate) => candidate.parentId === parentId)) {
          deletedIds.add(child.id)
          collectDescendants(child.id)
        }
      }

      collectDescendants(questId)
    }

    const now = new Date().toISOString()
    const nextQuests = quests.value.flatMap((candidate) => {
      if (deletedIds.has(candidate.id)) return []

      const parentId =
        strategy === 'promote' && candidate.parentId === questId
          ? quest.parentId
          : candidate.parentId
      const prerequisiteIds = candidate.prerequisiteIds.filter((id) => !deletedIds.has(id))
      if (
        parentId === candidate.parentId &&
        prerequisiteIds.length === candidate.prerequisiteIds.length
      ) {
        return [candidate]
      }

      return [{ ...candidate, parentId, prerequisiteIds, updatedAt: now }]
    })

    return persist(nextQuests)
  }

  function setQuestStatus(questId: string, status: QuestStatus): boolean {
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest) return false

    if (status === 'active' && !canActivateQuest(questId)) return false

    return persist(
      quests.value.map((candidate) =>
        candidate.id === questId
          ? { ...candidate, status, updatedAt: new Date().toISOString() }
          : candidate,
      ),
    )
  }

  function moveQuest(
    questId: string,
    status: QuestStatus,
    targetQuestId?: string,
    position: QuestMovePosition = 'before',
  ): boolean {
    if (!isReady.value) return false
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest || targetQuestId === questId) return false
    if (quest.status !== status && status === 'active' && !canActivateQuest(questId)) return false

    const movedQuest =
      quest.status === status ? quest : { ...quest, status, updatedAt: new Date().toISOString() }
    const nextQuests = quests.value.filter((candidate) => candidate.id !== questId)
    const target = targetQuestId
      ? nextQuests.find((candidate) => candidate.id === targetQuestId)
      : undefined
    if (targetQuestId && !target) return false
    if (quest.status === status && target && target.parentId !== quest.parentId) return false
    if (target && target.status !== status) return false

    let insertAt = -1
    if (target?.parentId === quest.parentId) {
      const targetIndex = nextQuests.indexOf(target)
      insertAt = targetIndex + (position === 'after' ? 1 : 0)
    } else {
      for (let index = 0; index < nextQuests.length; index += 1) {
        const candidate = nextQuests[index]
        if (candidate?.status === status && candidate.parentId === quest.parentId) {
          insertAt = index + 1
        }
      }
    }

    if (insertAt < 0) insertAt = nextQuests.length
    nextQuests.splice(insertAt, 0, movedQuest)
    return persist(nextQuests)
  }

  function replaceQuests(nextQuests: Quest[]): boolean {
    if (!isReady.value) return false
    return persist(nextQuests)
  }

  function canActivateQuest(questId: string): boolean {
    const availability = getActivationAvailability(questId, quests.value)
    if (!availability.canActivate) {
      error.value = activationError(availability.reason)
      return false
    }
    return true
  }

  function toggleChecklistItem(questId: string, itemId: string): boolean {
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest) return false
    if (quest.status === 'completed') {
      error.value = 'Reopen this quest before updating its checklist or progress.'
      return false
    }

    return persist(
      quests.value.map((quest) =>
        quest.id === questId
          ? {
              ...quest,
              updatedAt: new Date().toISOString(),
              checklist: quest.checklist.map((item) =>
                item.id === itemId ? { ...item, completed: !item.completed } : item,
              ),
            }
          : quest,
      ),
    )
  }

  function setManualProgress(questId: string, percentage: number | undefined): boolean {
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest) return false
    if (quest.status === 'completed') {
      error.value = 'Reopen this quest before updating its checklist or progress.'
      return false
    }
    if (
      quest.checklist.length > 0 ||
      quests.value.some((candidate) => candidate.parentId === questId)
    ) {
      error.value = 'Manual progress is only available when a quest has no checklist or subquests.'
      return false
    }
    if (
      percentage !== undefined &&
      (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)
    ) {
      error.value = 'Manual progress must be between 0 and 100.'
      return false
    }

    const updatedQuest = { ...quest, updatedAt: new Date().toISOString() }
    if (percentage === undefined) {
      delete updatedQuest.manualProgress
    } else {
      updatedQuest.manualProgress = percentage
    }

    return persist(
      quests.value.map((candidate) => (candidate.id === questId ? updatedQuest : candidate)),
    )
  }

  return {
    quests,
    error,
    isReady,
    createQuest,
    updateQuest,
    updateQuestNotes,
    deleteQuest,
    setQuestStatus,
    moveQuest,
    replaceQuests,
    toggleChecklistItem,
    setManualProgress,
  }
}

function activationError(reason: string): string {
  switch (reason) {
    case 'prerequisites-incomplete':
      return 'Complete all prerequisites before activating this quest.'
    case 'active-limit':
      return 'The active quest limit has been reached.'
    case 'main-limit':
      return 'Only one Main Quest can be active at a time.'
    case 'major-limit':
      return 'Only three Major Quests can be active at a time.'
    case 'already-active':
      return 'This quest is already active.'
    default:
      return 'This quest cannot be activated in its current state.'
  }
}

function errorMessage(error: unknown): string {
  return error instanceof QuestStorageError
    ? error.message
    : 'An unexpected error prevented quest data from loading or saving.'
}
