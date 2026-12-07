import { ref } from 'vue'
import {
  getActivationAvailability,
  type Quest,
  type QuestSize,
  type QuestType,
  type QuestStatus,
} from '../domain/quest'
import { getBrowserStorage, loadQuests, QuestStorageError, saveQuests } from '../services/questStorage'

export interface NewQuest {
  title: string
  type: QuestType
  size: QuestSize
  parentId: string | null
  prerequisiteIds: string[]
  dueDate?: string
  checklistTitles: string[]
  manualProgress?: number
}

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
    const quest: Quest = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      type: input.type,
      size: input.size,
      parentId: input.parentId,
      prerequisiteIds: [...input.prerequisiteIds],
      status: 'planned',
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

  function setQuestStatus(questId: string, status: QuestStatus): boolean {
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest) return false

    if (status === 'active') {
      const availability = getActivationAvailability(questId, quests.value)
      if (!availability.canActivate) {
        error.value = activationError(availability.reason)
        return false
      }
    }

    return persist(
      quests.value.map((candidate) =>
        candidate.id === questId
          ? { ...candidate, status, updatedAt: new Date().toISOString() }
          : candidate,
      ),
    )
  }

  function toggleChecklistItem(questId: string, itemId: string): boolean {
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
    if (quest.checklist.length > 0 || quests.value.some((candidate) => candidate.parentId === questId)) {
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

    return persist(quests.value.map((candidate) => (candidate.id === questId ? updatedQuest : candidate)))
  }

  return {
    quests,
    error,
    isReady,
    createQuest,
    setQuestStatus,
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
