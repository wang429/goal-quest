<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  getActivationAvailability,
  getDependencyConflicts,
  getQuestProgress,
  getUnlockedFollowUps,
  QUEST_LIMITS,
  type Quest,
  type QuestProgress,
  type QuestSize,
  type QuestStatus,
  type QuestType,
} from './domain/quest'
import { parseQuestData, QuestStorageError, serializeQuestData } from './services/questStorage'
import {
  useQuests,
  type DeleteStrategy,
  type NewQuest,
  type QuestMovePosition,
} from './composables/useQuests'
import QuestSummaryNode from './components/QuestSummaryNode.vue'
import SubquestTree from './components/SubquestTree.vue'
import type { SummaryEntry } from './components/summaryTypes'

type DragHoverTarget =
  | { kind: 'card'; questId: string; position: QuestMovePosition }
  | { kind: 'status'; status: QuestStatus }
type CompletionAnimationSource = 'drag'
const COMPLETION_BUTTON_DELAY_MS = 360

const {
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
} = useQuests()

const appVersion = __APP_VERSION__
const buildLabel =
  __BUILD_NUMBER__ === 'local' ? 'Local build' : `Build #${__BUILD_NUMBER__} · ${__BUILD_COMMIT__}`
const buildChannel = __BUILD_CHANNEL__
const bugReportUrl = computed(() => {
  const url = new URL('https://github.com/wang429/goal-quest/issues/new')
  url.searchParams.set('template', 'bug_report.yml')
  url.searchParams.set('title', `[Bug]: v${appVersion} · ${buildLabel} — `)
  return url.toString()
})

const form = reactive({
  title: '',
  type: 'side' as QuestType,
  size: 'small' as QuestSize,
  parentId: '',
  prerequisiteIds: [] as string[],
  description: '',
  notes: '',
  dueDate: '',
  checklistText: '',
  manualProgress: '',
})

const editingQuestId = ref<string | null>(null)
const questDialogOpen = ref(false)
const questDialog = ref<HTMLDialogElement | null>(null)
const questTitleInput = ref<HTMLInputElement | null>(null)
const questDialogTrigger = ref<HTMLButtonElement | null>(null)
const notesDialogOpen = ref(false)
const notesDialog = ref<HTMLDialogElement | null>(null)
const notesTextarea = ref<HTMLTextAreaElement | null>(null)
const notesDialogTrigger = ref<HTMLButtonElement | null>(null)
const notesQuestId = ref<string | null>(null)
const notesText = ref('')
const backupFileInput = ref<HTMLInputElement | null>(null)
const restoreDialog = ref<HTMLDialogElement | null>(null)
const restoreCancelButton = ref<HTMLButtonElement | null>(null)
const restoreDialogTrigger = ref<HTMLButtonElement | null>(null)
const restoreDialogOpen = ref(false)
const pendingRestore = ref<{ filename: string; quests: Quest[] } | null>(null)
const deleteTargetQuestId = ref<string | null>(null)
const deleteStrategy = ref<DeleteStrategy>('promote')
const deleteTrigger = ref<HTMLButtonElement | null>(null)
const deleteCancelButton = ref<HTMLButtonElement | null>(null)
const deleteDialog = ref<HTMLElement | null>(null)
const followUpDialogOpen = ref(false)
const followUpDialog = ref<HTMLDialogElement | null>(null)
const followUpCloseButton = ref<HTMLButtonElement | null>(null)
const followUpQuestIds = ref<string[]>([])
const followUpSourceTitle = ref<string | null>(null)
let followUpDialogTrigger: HTMLElement | null = null
const NOTIFICATION_DURATION_MS = 10000
const MAX_NOTIFICATION_HISTORY = 20
interface ToastAction {
  label: string
  handler: () => void
}
interface ActionableNotification {
  id: number
  action?: ToastAction
}
interface AppToast extends ActionableNotification {
  message: string
}
interface NotificationRecord extends ActionableNotification {
  message: string
  createdAt: number
}
interface CompletionUndoState {
  questId: string
  previousStatus: QuestStatus
  activatedFollowUpId: string | null
  activatedFollowUpToastId: number | null
}
interface DeleteUndoState {
  quests: Quest[]
  resultingState: string
}
let nextNotificationId = 1
const activeToasts = ref<AppToast[]>([])
const notificationHistory = ref<NotificationRecord[]>([])
const notificationTrayOpen = ref(false)
const toastTimers = new Map<number, number>()
const expandedSubquestIds = ref<Set<string>>(new Set())
const activeQuests = computed(() => quests.value.filter((quest) => quest.status === 'active'))
const activeMainCount = computed(
  () =>
    activeQuests.value.filter((quest) => quest.type === 'main' && quest.parentId === null).length,
)
const activeMajorCount = computed(
  () => activeQuests.value.filter((quest) => quest.type === 'major').length,
)
const activeSideCount = computed(
  () => activeQuests.value.filter((quest) => quest.type === 'side').length,
)
const completedQuests = computed(() => quests.value.filter((quest) => quest.status === 'completed'))
const isCompletedStarFlashing = ref(false)
const statusOptions: QuestStatus[] = ['active', 'planned', 'completed', 'archived']
const typeOptions: QuestType[] = ['main', 'major', 'side']
const expandedStatusGroups = ref<Set<QuestStatus>>(new Set(['active']))
const typeFilters = ref<QuestType[]>([...typeOptions])
const searchFilter = ref('')
const isTypeFilterMenuOpen = ref(false)
const typeFilterMenu = ref<HTMLDivElement | null>(null)
const isEditMode = ref(false)
const sortOrder = ref<'manual' | 'title' | 'due-date' | 'created-newest' | 'created-oldest'>(
  'manual',
)
const draggedQuestId = ref<string | null>(null)
const dragHoverTarget = ref<DragHoverTarget | null>(null)
const completionAnimations = ref(new Map<string, CompletionAnimationSource>())
const pendingCompletionIds = ref(new Set<string>())
const pendingCompletionTimers = new Map<string, number>()
const highlightedQuestId = ref<string | null>(null)
let cancelPendingHighlight: (() => void) | null = null
const deleteTargetQuest = computed(() =>
  quests.value.find((quest) => quest.id === deleteTargetQuestId.value),
)
const notesQuest = computed(() => quests.value.find((quest) => quest.id === notesQuestId.value))
const deleteSubquestCount = computed(() =>
  deleteTargetQuestId.value ? descendantCount(deleteTargetQuestId.value) : 0,
)
const followUpQuests = computed(() =>
  followUpQuestIds.value
    .map((questId) => quests.value.find((quest) => quest.id === questId))
    .filter((quest): quest is Quest => quest !== undefined),
)
const dependencyConflicts = computed(
  () => new Set(getDependencyConflicts(quests.value).map((conflict) => conflict.questId)),
)
const checklistTitles = computed(() =>
  form.checklistText
    .split(/\r?\n/)
    .map((title) => title.trim())
    .filter(Boolean),
)
const editingCompletedQuest = computed(
  () => quests.value.find((quest) => quest.id === editingQuestId.value)?.status === 'completed',
)
const typeFilterSummary = computed(() => {
  if (typeFilters.value.length === 0) return 'None selected'
  if (typeFilters.value.length === typeOptions.length) return 'All types'
  if (typeFilters.value.length === 1) return displayType(typeFilters.value[0]!)
  return `${typeFilters.value.length} selected`
})

watch(deleteTargetQuestId, async (questId) => {
  if (!questId) return
  await nextTick()
  deleteCancelButton.value?.focus()
})

watch(questDialogOpen, async (isOpen) => {
  if (!isOpen) return
  await nextTick()
  if (!questDialog.value) return
  if (!questDialog.value.open) questDialog.value.showModal()
  questTitleInput.value?.focus()
})

watch(notesDialogOpen, async (isOpen) => {
  if (!isOpen) return
  await nextTick()
  if (!notesDialog.value) return
  if (!notesDialog.value.open) notesDialog.value.showModal()
  notesTextarea.value?.focus()
})

watch(restoreDialogOpen, async (isOpen) => {
  if (!isOpen) return
  await nextTick()
  if (!restoreDialog.value) return
  if (!restoreDialog.value.open) restoreDialog.value.showModal()
  restoreCancelButton.value?.focus()
})

watch(followUpDialogOpen, async (isOpen) => {
  if (!isOpen) return
  await nextTick()
  if (!followUpDialog.value) return
  if (!followUpDialog.value.open) followUpDialog.value.showModal()
  followUpCloseButton.value?.focus()
})

watch(
  () => completedQuests.value.length,
  (count, previousCount) => {
    if (count > previousCount) isCompletedStarFlashing.value = true
  },
)

onMounted(() => {
  window.addEventListener('scroll', closeTypeFilterMenu, true)
  window.addEventListener('resize', closeTypeFilterMenu)
  window.addEventListener('keydown', closePopoversOnEscape, true)
  window.addEventListener('pointerdown', closePopoversOnOutsideClick, true)
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', closeTypeFilterMenu, true)
  window.removeEventListener('resize', closeTypeFilterMenu)
  window.removeEventListener('keydown', closePopoversOnEscape, true)
  window.removeEventListener('pointerdown', closePopoversOnOutsideClick, true)
  for (const timer of pendingCompletionTimers.values()) window.clearTimeout(timer)
  pendingCompletionTimers.clear()
  for (const timer of toastTimers.values()) window.clearTimeout(timer)
  toastTimers.clear()
  cancelPendingHighlight?.()
})

const questGroups = computed(() => {
  const query = searchFilter.value.trim().toLocaleLowerCase()
  const indexById = new Map(quests.value.map((quest, index) => [quest.id, index]))

  return statusOptions.map((status) => {
    const visibleQuests = quests.value.filter(
      (quest) =>
        quest.status === status &&
        typeFilters.value.includes(quest.type) &&
        (!query || quest.title.toLocaleLowerCase().includes(query)),
    )
    const visibleIds = new Set(visibleQuests.map((quest) => quest.id))
    const rows: { quest: Quest; depth: number }[] = []

    function visibleParentId(quest: Quest): string | null {
      if (!quest.parentId) return null
      let parent = quests.value.find((candidate) => candidate.id === quest.parentId)
      while (parent) {
        if (visibleIds.has(parent.id)) return parent.id
        parent = quests.value.find((candidate) => candidate.id === parent?.parentId)
      }
      return null
    }

    function compare(left: Quest, right: Quest): number {
      switch (sortOrder.value) {
        case 'title':
          return left.title.localeCompare(right.title, undefined, { sensitivity: 'base' })
        case 'due-date':
          if (!left.dueDate && !right.dueDate) return left.title.localeCompare(right.title)
          if (!left.dueDate) return 1
          if (!right.dueDate) return -1
          return left.dueDate.localeCompare(right.dueDate)
        case 'created-newest':
          return right.createdAt.localeCompare(left.createdAt)
        case 'created-oldest':
          return left.createdAt.localeCompare(right.createdAt)
        case 'manual':
        default:
          return indexById.get(left.id)! - indexById.get(right.id)!
      }
    }

    function appendChildren(parentId: string | null, depth: number): void {
      const children = visibleQuests
        .filter((quest) => visibleParentId(quest) === parentId)
        .sort(compare)

      for (const quest of children) {
        rows.push({ quest, depth })
        appendChildren(quest.id, depth + 1)
      }
    }

    appendChildren(null, 0)
    return {
      status,
      rows,
      total: quests.value.filter((quest) => quest.status === status).length,
    }
  })
})
const questRows = computed(() => questGroups.value.flatMap((group) => group.rows))

const summaryColumns = computed(() => {
  const activeQuestList = activeQuests.value
  const activeIds = new Set(activeQuestList.map((quest) => quest.id))
  const entriesById = new Map<string, SummaryEntry>()
  for (const quest of activeQuestList) {
    entriesById.set(quest.id, { quest, progress: summaryProgress(quest.id), children: [] })
  }

  function parentIdInCollection(quest: Quest): string | null {
    if (!quest.parentId || !activeIds.has(quest.parentId)) return null
    const visited = new Set<string>([quest.id])
    let parentId: string | null = quest.parentId
    while (parentId && activeIds.has(parentId)) {
      if (visited.has(parentId)) return null
      visited.add(parentId)
      const parent = activeQuestList.find((candidate) => candidate.id === parentId)
      parentId = parent?.parentId ?? null
    }
    return quest.parentId
  }

  const roots: SummaryEntry[] = []
  for (const quest of activeQuestList) {
    const entry = entriesById.get(quest.id)
    if (!entry) continue
    const parentId = parentIdInCollection(quest)
    const parentEntry = parentId ? entriesById.get(parentId) : undefined
    if (parentEntry) parentEntry.children.push(entry)
    else roots.push(entry)
  }

  const entriesByType: Record<QuestType, SummaryEntry[]> = { main: [], major: [], side: [] }
  for (const root of roots) entriesByType[root.quest.type].push(root)

  return typeOptions.map((type) => ({
    type,
    label: displayType(type),
    countLabel:
      type === 'main'
        ? `${activeMainCount.value}/${QUEST_LIMITS.activeMain}`
        : type === 'major'
          ? `${activeMajorCount.value}/${QUEST_LIMITS.activeMajor}`
          : `${activeSideCount.value}`,
    entries: entriesByType[type],
  }))
})

function summaryProgress(questId: string): string | null {
  const labels = (getQuestProgress(questId, quests.value) ?? [])
    .map(progressText)
    .filter((label): label is string => label !== null)
  return labels.length ? labels.join(' · ') : null
}

async function toggleTypeFilterMenu(event: MouseEvent): Promise<void> {
  const menu = typeFilterMenu.value
  const trigger = event.currentTarget
  if (!menu || !(trigger instanceof HTMLElement)) return

  if (isTypeFilterMenuOpen.value) {
    closeTypeFilterMenu()
    return
  }

  closeTypeFilterMenu()
  isTypeFilterMenuOpen.value = true
  await nextTick()
  if (!isTypeFilterMenuOpen.value) return

  const triggerBounds = trigger.getBoundingClientRect()
  const menuBounds = menu.getBoundingClientRect()
  const gutter = 8
  const left = Math.max(
    gutter,
    Math.min(triggerBounds.left, window.innerWidth - menuBounds.width - gutter),
  )
  const top =
    triggerBounds.bottom + menuBounds.height + gutter <= window.innerHeight
      ? triggerBounds.bottom + 4
      : Math.max(gutter, triggerBounds.top - menuBounds.height - 4)
  menu.style.left = `${left}px`
  menu.style.top = `${top}px`
}

function closeTypeFilterMenu(): void {
  isTypeFilterMenuOpen.value = false
}

function closeNotificationTray(): void {
  notificationTrayOpen.value = false
}

function toggleNotificationTray(): void {
  notificationTrayOpen.value = !notificationTrayOpen.value
}

function closePopoversOnEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  closeTypeFilterMenu()
  closeNotificationTray()
}

function closePopoversOnOutsideClick(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Node)) return
  const targetElement = target instanceof Element ? target : target.parentElement
  const isInsideMenu = typeFilterMenu.value?.contains(target) ?? false
  const isOnTrigger = !!targetElement?.closest('.quest-filter-trigger')
  if (!isInsideMenu && !isOnTrigger) closeTypeFilterMenu()

  const isInsideTray = !!targetElement?.closest('.notification-tray-panel')
  const isOnTrayTrigger = !!targetElement?.closest('.notification-tray-toggle')
  if (!isInsideTray && !isOnTrayTrigger) closeNotificationTray()
}

function setStatusGroupExpanded(status: QuestStatus, isExpanded: boolean): void {
  const expandedStatuses = new Set(expandedStatusGroups.value)
  if (expandedStatuses.has(status) === isExpanded) return
  if (isExpanded) expandedStatuses.add(status)
  else expandedStatuses.delete(status)
  expandedStatusGroups.value = expandedStatuses
}

function syncStatusGroupExpansion(status: QuestStatus, event: Event): void {
  const details = event.currentTarget
  if (details instanceof HTMLDetailsElement) {
    setStatusGroupExpanded(status, details.open)
  }
}

function expandStatusGroup(status: QuestStatus): void {
  setStatusGroupExpanded(status, true)
}

function submitQuest(): void {
  const isCreating = editingQuestId.value === null
  const createdType = form.type
  const input: NewQuest = {
    title: form.title,
    type: form.type,
    size: form.size,
    parentId: form.parentId || null,
    prerequisiteIds: [...form.prerequisiteIds],
    description: form.description,
    notes: form.notes,
    ...(form.dueDate ? { dueDate: form.dueDate } : {}),
    checklistTitles: checklistTitles.value,
    ...(editingQuestId.value &&
    form.manualProgress !== '' &&
    checklistTitles.value.length === 0 &&
    !hasChildren(editingQuestId.value)
      ? { manualProgress: Number(form.manualProgress) }
      : {}),
  }
  const saved = editingQuestId.value ? updateQuest(editingQuestId.value, input) : createQuest(input)

  if (!saved) return

  const savedTitle = form.title.trim()
  if (isCreating) {
    expandStatusGroup('planned')
    if (!typeFilters.value.includes(createdType)) typeFilters.value.push(createdType)
  }
  closeQuestDialog()
  showToast(isCreating ? `Created quest “${savedTitle}”` : `Updated quest “${savedTitle}”`)
}

function siblingQuests(quest: Quest): Quest[] {
  return (
    questGroups.value
      .find((group) => group.status === quest.status)
      ?.rows.map(({ quest: rowQuest }) => rowQuest)
      .filter((candidate) => candidate.parentId === quest.parentId) ?? []
  )
}

function canMoveQuest(quest: Quest, direction: 'up' | 'down'): boolean {
  const siblings = siblingQuests(quest)
  const index = siblings.findIndex((candidate) => candidate.id === quest.id)
  return direction === 'up' ? index > 0 : index >= 0 && index < siblings.length - 1
}

function reorderQuest(quest: Quest, direction: 'up' | 'down'): void {
  if (!isEditMode.value) return
  const siblings = siblingQuests(quest)
  const index = siblings.findIndex((candidate) => candidate.id === quest.id)
  const targetIndex = index + (direction === 'up' ? -1 : 1)
  const target = siblings[targetIndex]
  if (!target) return

  const position: QuestMovePosition = direction === 'up' ? 'before' : 'after'
  moveQuest(quest.id, quest.status, target.id, position)
}

function startQuestDrag(quest: Quest, event: DragEvent): void {
  if (!isEditMode.value || sortOrder.value !== 'manual') {
    event.preventDefault()
    return
  }
  draggedQuestId.value = quest.id
  dragHoverTarget.value = null
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', quest.id)
  }
}

function draggedQuest(event: DragEvent): Quest | undefined {
  if (!isEditMode.value) return undefined
  const questId = draggedQuestId.value || event.dataTransfer?.getData('text/plain')
  return questId ? quests.value.find((quest) => quest.id === questId) : undefined
}

function updateDragHoverTarget(target: DragHoverTarget): void {
  const current = dragHoverTarget.value
  if (
    current?.kind === target.kind &&
    (current.kind === 'card'
      ? target.kind === 'card' &&
        current.questId === target.questId &&
        current.position === target.position
      : target.kind === 'status' && current.status === target.status)
  ) {
    return
  }
  dragHoverTarget.value = target
}

function hoverQuestCard(target: Quest, event: DragEvent): void {
  const source = draggedQuest(event)
  const bounds =
    event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null
  if (
    !source ||
    source.id === target.id ||
    sortOrder.value !== 'manual' ||
    (source.status === target.status && source.parentId !== target.parentId) ||
    !bounds
  ) {
    dragHoverTarget.value = null
    return
  }

  const position: QuestMovePosition =
    event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before'
  updateDragHoverTarget({ kind: 'card', questId: target.id, position })
}

function hoverStatusGroup(status: QuestStatus, event: DragEvent): void {
  if (!draggedQuest(event) || sortOrder.value !== 'manual') {
    dragHoverTarget.value = null
    return
  }
  updateDragHoverTarget({ kind: 'status', status })
}

function clearDragState(): void {
  draggedQuestId.value = null
  dragHoverTarget.value = null
}

function playCompletionAnimation(questId: string): void {
  const animations = new Map(completionAnimations.value)
  animations.set(questId, 'drag')
  completionAnimations.value = animations
}

function finishCompletionAnimation(questId: string, event: AnimationEvent): void {
  if (
    event.target !== event.currentTarget ||
    event.animationName !== 'quest-completion-drag' ||
    !completionAnimations.value.has(questId)
  ) {
    return
  }

  const animations = new Map(completionAnimations.value)
  animations.delete(questId)
  completionAnimations.value = animations
}

function finishQuestAnimation(questId: string, event: AnimationEvent): void {
  finishCompletionAnimation(questId, event)
  if (
    event.target === event.currentTarget &&
    event.animationName === 'quest-card-highlight' &&
    highlightedQuestId.value === questId
  ) {
    highlightedQuestId.value = null
  }
}

function flashQuestCardAfterScroll(questId: string, card: HTMLElement): void {
  cancelPendingHighlight?.()
  highlightedQuestId.value = null

  let finished = false
  const fallbackTimer = window.setTimeout(reveal, 320)

  function cardInView(): boolean {
    const bounds = card.getBoundingClientRect()
    if (bounds.width === 0 && bounds.height === 0) return false
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight
    return bounds.top < viewportHeight * 0.8 && bounds.bottom > viewportHeight * 0.2
  }

  function onScroll(): void {
    if (cardInView()) reveal()
  }

  function cleanup(): void {
    window.removeEventListener('scrollend', reveal, true)
    window.removeEventListener('scroll', onScroll, true)
    window.clearTimeout(fallbackTimer)
  }

  function reveal(): void {
    if (finished) return
    finished = true
    cleanup()
    cancelPendingHighlight = null
    highlightedQuestId.value = questId
  }

  cancelPendingHighlight = () => {
    if (finished) return
    finished = true
    cleanup()
    cancelPendingHighlight = null
  }

  window.addEventListener('scrollend', reveal, true)
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
}

function finishCompletedStarFlash(event: AnimationEvent): void {
  if (event.target === event.currentTarget && event.animationName === 'completed-star-flash') {
    isCompletedStarFlashing.value = false
  }
}

function completeQuest(questId: string): void {
  const quest = quests.value.find((candidate) => candidate.id === questId)
  if (!quest || quest.status === 'completed' || pendingCompletionIds.value.has(questId)) return

  const startingStatus = quest.status
  const pendingIds = new Set(pendingCompletionIds.value)
  pendingIds.add(questId)
  pendingCompletionIds.value = pendingIds

  const timer = window.setTimeout(() => {
    pendingCompletionTimers.delete(questId)
    const remainingIds = new Set(pendingCompletionIds.value)
    remainingIds.delete(questId)
    pendingCompletionIds.value = remainingIds

    const currentQuest = quests.value.find((candidate) => candidate.id === questId)
    if (currentQuest?.status === startingStatus && setQuestStatus(questId, 'completed')) {
      finishQuestCompletion(currentQuest, startingStatus, false)
    }
  }, COMPLETION_BUTTON_DELAY_MS)
  pendingCompletionTimers.set(questId, timer)
}

function completeQuestFromSummary(quest: Quest): void {
  completeQuest(quest.id)
}

interface FollowUpResult {
  activatedQuestId: string | null
  activatedToastId: number | null
}

function handleQuestCompleted(questId: string): FollowUpResult {
  const completedQuest = quests.value.find((quest) => quest.id === questId)
  const candidates = getUnlockedFollowUps(questId, quests.value)
  if (candidates.length === 0) {
    return { activatedQuestId: null, activatedToastId: null }
  }

  if (candidates.length === 1) {
    const candidate = candidates[0]!
    if (
      getActivationAvailability(candidate.id, quests.value).canActivate &&
      setQuestStatus(candidate.id, 'active')
    ) {
      const toastId = showFollowUpActivationToast(candidate)
      return { activatedQuestId: candidate.id, activatedToastId: toastId }
    }
  }

  openFollowUpDialog(
    candidates.map((candidate) => candidate.id),
    completedQuest?.title ?? 'this quest',
  )
  return { activatedQuestId: null, activatedToastId: null }
}

function showFollowUpActivationToast(quest: Quest): number {
  return showToast(`Activated follow-up quest: ${quest.title}`, {
    label: 'Undo',
    handler: undoStatusAction(quest.id, 'planned', 'active'),
  })
}

function finishQuestCompletion(
  quest: Quest,
  previousStatus: QuestStatus,
  animateDraggedCompletion: boolean,
): void {
  if (animateDraggedCompletion) playCompletionAnimation(quest.id)
  const followUpResult = handleQuestCompleted(quest.id)
  showCompletionToast({
    questId: quest.id,
    previousStatus,
    activatedFollowUpId: followUpResult.activatedQuestId,
    activatedFollowUpToastId: followUpResult.activatedToastId,
  })
}

function showCompletionToast(state: CompletionUndoState): void {
  const quest = quests.value.find((candidate) => candidate.id === state.questId)
  if (!quest) return
  showToast(`Quest completed: ${quest.title}`, {
    label: 'Undo',
    handler: () => undoCompletion(state),
  })
}

function undoCompletion(state: CompletionUndoState): void {
  const completedQuest = quests.value.find((quest) => quest.id === state.questId)
  if (!completedQuest || completedQuest.status !== 'completed') return

  const now = new Date().toISOString()
  const nextQuests = quests.value.map((quest) => {
    if (quest.id === state.questId) {
      return { ...quest, status: state.previousStatus, updatedAt: now }
    }
    if (
      state.activatedFollowUpId &&
      quest.id === state.activatedFollowUpId &&
      quest.status === 'active'
    ) {
      return { ...quest, status: 'planned' as const, updatedAt: now }
    }
    return quest
  })

  if (replaceQuests(nextQuests) && state.activatedFollowUpToastId !== null) {
    removeNotification(state.activatedFollowUpToastId)
  }
}

function updateQuestStatus(questId: string, status: QuestStatus): void {
  const quest = quests.value.find((candidate) => candidate.id === questId)
  if (!quest || quest.status === status) return
  const previousStatus = quest.status
  if (!setQuestStatus(questId, status)) return
  showStatusChangeToast(quest, previousStatus, status)
}

function showStatusChangeToast(
  quest: Quest,
  previousStatus: QuestStatus,
  nextStatus: QuestStatus,
): number {
  return showToast(statusChangeMessage(quest, previousStatus, nextStatus), {
    label: 'Undo',
    handler: undoStatusAction(quest.id, previousStatus, nextStatus),
  })
}

function undoStatusAction(
  questId: string,
  previousStatus: QuestStatus,
  resultingStatus: QuestStatus,
): () => void {
  return () => {
    const quest = quests.value.find((candidate) => candidate.id === questId)
    if (!quest || quest.status !== resultingStatus) return
    const now = new Date().toISOString()
    replaceQuests(
      quests.value.map((candidate) =>
        candidate.id === questId
          ? { ...candidate, status: previousStatus, updatedAt: now }
          : candidate,
      ),
    )
  }
}

function statusChangeMessage(quest: Quest, from: QuestStatus, to: QuestStatus): string {
  if (to === 'archived') return `Archived “${quest.title}”`
  if (from === 'active' && to === 'planned') return `Paused “${quest.title}”`
  if (from === 'planned' && to === 'active') return `Activated “${quest.title}”`
  if (from === 'completed' && to === 'planned') return `Reopened “${quest.title}”`
  if (from === 'archived' && to === 'planned') return `Restored “${quest.title}”`
  return `Moved “${quest.title}” to ${displayStatus(to)}`
}

function openFollowUpDialog(questIds: string[], sourceTitle: string): void {
  followUpDialogTrigger =
    document.activeElement instanceof HTMLElement ? document.activeElement : null
  followUpQuestIds.value = questIds
  followUpSourceTitle.value = sourceTitle
  followUpDialogOpen.value = true
}

function closeFollowUpDialog(): void {
  if (!followUpDialogOpen.value) return
  if (followUpDialog.value?.open) followUpDialog.value.close()
  finishFollowUpDialogClose()
}

function finishFollowUpDialogClose(): void {
  const trigger = followUpDialogTrigger
  const shouldRestoreFocus =
    followUpDialogOpen.value || followUpQuestIds.value.length > 0 || trigger !== null
  if (!shouldRestoreFocus) return

  followUpDialogOpen.value = false
  followUpQuestIds.value = []
  followUpSourceTitle.value = null
  followUpDialogTrigger = null
  void nextTick(() => {
    if (trigger?.isConnected) trigger.focus()
    else document.getElementById('quests-heading')?.focus()
  })
}

function activateFollowUp(quest: Quest): void {
  if (!setQuestStatus(quest.id, 'active')) return
  showFollowUpActivationToast(quest)
}

function showToast(message: string, action?: ToastAction): number {
  const id = nextNotificationId
  nextNotificationId += 1
  const toast: AppToast = action ? { id, message, action } : { id, message }
  const record: NotificationRecord = action
    ? { id, message, createdAt: Date.now(), action }
    : { id, message, createdAt: Date.now() }
  activeToasts.value = [toast, ...activeToasts.value]
  notificationHistory.value = [record, ...notificationHistory.value].slice(
    0,
    MAX_NOTIFICATION_HISTORY,
  )

  const timer = window.setTimeout(() => {
    toastTimers.delete(id)
    activeToasts.value = activeToasts.value.filter((item) => item.id !== id)
  }, NOTIFICATION_DURATION_MS)
  toastTimers.set(id, timer)
  return id
}

function clearToastTimer(id: number): void {
  const timer = toastTimers.get(id)
  if (timer !== undefined) {
    window.clearTimeout(timer)
    toastTimers.delete(id)
  }
}

function removeNotification(id: number): void {
  clearToastTimer(id)
  activeToasts.value = activeToasts.value.filter((toast) => toast.id !== id)
  notificationHistory.value = notificationHistory.value.filter((entry) => entry.id !== id)
}

function runNotificationAction(notification: ActionableNotification): void {
  const action = notification.action
  if (!action) return
  removeNotification(notification.id)
  action.handler()
}

function clearNotificationHistory(): void {
  notificationHistory.value = []
}

function notificationTimeLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function revealMovedQuest(quest: Quest, status: QuestStatus): void {
  expandStatusGroup(status)
  if (!typeFilters.value.includes(quest.type))
    typeFilters.value = [...typeFilters.value, quest.type]
  if (
    searchFilter.value &&
    !quest.title.toLocaleLowerCase().includes(searchFilter.value.trim().toLocaleLowerCase())
  ) {
    searchFilter.value = ''
  }
}

function goToQuest(quest: Quest): void {
  expandStatusGroup(quest.status)
  if (!typeFilters.value.includes(quest.type))
    typeFilters.value = [...typeFilters.value, quest.type]
  if (
    searchFilter.value &&
    !quest.title.toLocaleLowerCase().includes(searchFilter.value.trim().toLocaleLowerCase())
  ) {
    searchFilter.value = ''
  }
  void nextTick(() => {
    const card = document.getElementById(`quest-card-${quest.id}`)
    if (!card) return
    const target = card.querySelector<HTMLElement>('.quest-description') ?? card
    target.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    card.focus({ preventScroll: true })
    flashQuestCardAfterScroll(quest.id, card)
  })
}

function finishMovedQuestStatus(
  quest: Quest,
  previousStatus: QuestStatus,
  nextStatus: QuestStatus,
): void {
  revealMovedQuest(quest, nextStatus)
  if (nextStatus === 'completed') {
    finishQuestCompletion(quest, previousStatus, true)
  } else {
    showStatusChangeToast(quest, previousStatus, nextStatus)
  }
}

function dropQuestOnCard(target: Quest, event: DragEvent): void {
  event.stopPropagation()
  const source = draggedQuest(event)
  clearDragState()
  if (!source || source.id === target.id || sortOrder.value !== 'manual') return

  const targetElement = event.currentTarget
  const bounds = targetElement instanceof HTMLElement ? targetElement.getBoundingClientRect() : null
  const position: QuestMovePosition =
    bounds && event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before'
  if (source.status === target.status && source.parentId !== target.parentId) return

  const previousStatus = source.status
  const moved = moveQuest(
    source.id,
    target.status,
    source.parentId === target.parentId ? target.id : undefined,
    position,
  )
  if (moved && source.status !== target.status) {
    finishMovedQuestStatus(source, previousStatus, target.status)
  }
}

function dropQuestInStatus(status: QuestStatus, event: DragEvent): void {
  const source = draggedQuest(event)
  clearDragState()
  if (!source || sortOrder.value !== 'manual') return

  const previousStatus = source.status
  const moved = moveQuest(source.id, status)
  if (moved && source.status !== status) {
    finishMovedQuestStatus(source, previousStatus, status)
  }
}

function resetForm(): void {
  form.title = ''
  form.type = 'side'
  form.size = 'small'
  form.parentId = ''
  form.prerequisiteIds = []
  form.description = ''
  form.notes = ''
  form.dueDate = ''
  form.checklistText = ''
  form.manualProgress = ''
}

function openCreateDialog(event: MouseEvent): void {
  if (event.currentTarget instanceof HTMLButtonElement) {
    questDialogTrigger.value = event.currentTarget
  }
  editingQuestId.value = null
  resetForm()
  questDialogOpen.value = true
}

function openEditDialog(quest: Quest, event: MouseEvent): void {
  if (!isEditMode.value) return
  if (event.currentTarget instanceof HTMLButtonElement) {
    questDialogTrigger.value = event.currentTarget
  }
  editingQuestId.value = quest.id
  form.title = quest.title
  form.type = quest.type
  form.size = quest.size
  form.parentId = quest.parentId ?? ''
  form.prerequisiteIds = [...quest.prerequisiteIds]
  form.description = quest.description ?? ''
  form.notes = quest.notes ?? ''
  form.dueDate = quest.dueDate ?? ''
  form.checklistText = quest.checklist.map((item) => item.title).join('\n')
  form.manualProgress = quest.manualProgress === undefined ? '' : String(quest.manualProgress)
  questDialogOpen.value = true
}

function openNotesDialog(quest: Quest, event: MouseEvent): void {
  if (!isReady.value) return
  if (event.currentTarget instanceof HTMLButtonElement) {
    notesDialogTrigger.value = event.currentTarget
  }
  notesQuestId.value = quest.id
  notesText.value = quest.notes ?? ''
  notesDialogOpen.value = true
}

function finishQuestDialogClose(): void {
  const trigger = questDialogTrigger.value
  const shouldRestoreFocus =
    questDialogOpen.value || editingQuestId.value !== null || trigger !== null
  if (!shouldRestoreFocus) return

  questDialogOpen.value = false
  editingQuestId.value = null
  resetForm()
  questDialogTrigger.value = null
  void nextTick(() => {
    if (trigger?.isConnected) trigger.focus()
    else document.getElementById('quests-heading')?.focus()
  })
}

function finishNotesDialogClose(): void {
  const trigger = notesDialogTrigger.value
  const shouldRestoreFocus =
    notesDialogOpen.value || notesQuestId.value !== null || trigger !== null
  if (!shouldRestoreFocus) return

  notesDialogOpen.value = false
  notesQuestId.value = null
  notesText.value = ''
  notesDialogTrigger.value = null
  void nextTick(() => {
    if (trigger?.isConnected) trigger.focus()
    else document.getElementById('quests-heading')?.focus()
  })
}

function closeQuestDialog(): void {
  if (!questDialogOpen.value) return
  if (questDialog.value?.open) questDialog.value.close()
  finishQuestDialogClose()
}

function closeNotesDialog(): void {
  if (!notesDialogOpen.value) return
  if (notesDialog.value?.open) notesDialog.value.close()
  finishNotesDialogClose()
}

function submitNotes(): void {
  if (!notesQuestId.value) return
  const title = notesQuest.value?.title
  if (updateQuestNotes(notesQuestId.value, notesText.value)) {
    closeNotesDialog()
    if (title) showToast(`Saved notes for “${title}”`)
  }
}

function openBackupPicker(event: MouseEvent): void {
  if (event.currentTarget instanceof HTMLButtonElement) {
    restoreDialogTrigger.value = event.currentTarget
  }
  backupFileInput.value?.click()
}

function exportBackup(): void {
  let objectUrl: string | null = null
  try {
    const serialized = serializeQuestData(quests.value)
    const blob = new Blob([serialized], { type: 'application/json' })
    objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = `goal-quest-backup-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    error.value = null
    showToast('Backup exported')
  } catch {
    error.value = 'Could not create or download the quest backup.'
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

async function selectBackupFile(event: Event): Promise<void> {
  const input = event.currentTarget
  if (!(input instanceof HTMLInputElement)) return
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  try {
    const backupQuests = parseQuestData(await file.text())
    pendingRestore.value = { filename: file.name, quests: backupQuests }
    error.value = null
    restoreDialogOpen.value = true
  } catch (caught) {
    error.value =
      caught instanceof QuestStorageError
        ? caught.message
        : 'Could not read the selected quest backup file.'
  }
}

function closeRestoreDialog(): void {
  if (restoreDialog.value?.open) restoreDialog.value.close()
  finishRestoreDialogClose()
}

function finishRestoreDialogClose(): void {
  restoreDialogOpen.value = false
  pendingRestore.value = null
  const trigger = restoreDialogTrigger.value
  restoreDialogTrigger.value = null
  if (trigger?.isConnected) void nextTick(() => trigger.focus())
}

function confirmRestore(): void {
  const backup = pendingRestore.value
  if (!backup || !replaceQuests(backup.quests)) return
  const filename = backup.filename
  closeRestoreDialog()
  showToast(`Restored backup: ${filename}`)
}

function parentOptions(): Quest[] {
  return quests.value.filter((candidate) => {
    if (candidate.id === editingQuestId.value) return false
    if (candidate.status === 'archived' && candidate.id !== form.parentId) return false
    return !editingQuestId.value || !isDescendant(candidate.id, editingQuestId.value)
  })
}

function prerequisiteOptions(): Quest[] {
  return quests.value.filter((candidate) => {
    if (candidate.id === editingQuestId.value) return false
    if (candidate.status === 'archived' && !form.prerequisiteIds.includes(candidate.id))
      return false
    return !editingQuestId.value || !dependsOn(candidate.id, editingQuestId.value)
  })
}

function isDescendant(questId: string, ancestorId: string): boolean {
  let quest = quests.value.find((candidate) => candidate.id === questId)
  const visited = new Set<string>()
  while (quest?.parentId && !visited.has(quest.id)) {
    if (quest.parentId === ancestorId) return true
    visited.add(quest.id)
    quest = quests.value.find((candidate) => candidate.id === quest?.parentId)
  }
  return false
}

function dependsOn(questId: string, prerequisiteId: string, visited = new Set<string>()): boolean {
  if (visited.has(questId)) return false
  visited.add(questId)
  const quest = quests.value.find((candidate) => candidate.id === questId)
  if (!quest) return false
  if (quest.prerequisiteIds.includes(prerequisiteId)) return true
  return quest.prerequisiteIds.some((id) => dependsOn(id, prerequisiteId, visited))
}

function descendantCount(questId: string): number {
  const children = quests.value.filter((candidate) => candidate.parentId === questId)
  return children.reduce((count, child) => count + 1 + descendantCount(child.id), 0)
}

function openDeleteDialog(quest: Quest, event: MouseEvent): void {
  if (!isEditMode.value) return
  if (event.currentTarget instanceof HTMLButtonElement) {
    deleteTrigger.value = event.currentTarget
  }
  deleteTargetQuestId.value = quest.id
  deleteStrategy.value = 'promote'
}

function closeDeleteDialog(): void {
  deleteTargetQuestId.value = null
  deleteStrategy.value = 'promote'
  void nextTick(() => {
    if (deleteTrigger.value?.isConnected) deleteTrigger.value.focus()
    else document.getElementById('quests-heading')?.focus()
    deleteTrigger.value = null
  })
}

function confirmDelete(): void {
  const questId = deleteTargetQuestId.value
  if (!questId) return
  const quest = quests.value.find((candidate) => candidate.id === questId)
  if (!quest) return
  const title = quest.title
  const snapshot = cloneQuests(quests.value)
  if (!deleteQuest(questId, deleteStrategy.value)) return
  const removedCount = snapshot.length - quests.value.length
  const message =
    removedCount > 1
      ? `Deleted “${title}” and ${removedCount - 1} ${removedCount === 2 ? 'subquest' : 'subquests'}`
      : `Deleted “${title}”`
  const undoState: DeleteUndoState = {
    quests: snapshot,
    resultingState: serializeQuestData(quests.value),
  }
  if (editingQuestId.value === questId) closeQuestDialog()
  closeDeleteDialog()
  showToast(message, {
    label: 'Undo',
    handler: () => undoDeletion(undoState),
  })
}

function cloneQuests(quests: readonly Quest[]): Quest[] {
  return JSON.parse(JSON.stringify(quests)) as Quest[]
}

function undoDeletion(state: DeleteUndoState): void {
  if (serializeQuestData(quests.value) !== state.resultingState) return
  replaceQuests(cloneQuests(state.quests))
}

function handleDeleteDialogKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeDeleteDialog()
    return
  }
  if (event.key !== 'Tab' || !deleteDialog.value) return

  const focusable = deleteDialog.value.querySelectorAll<HTMLElement>(
    'input:not(:disabled), button:not(:disabled)',
  )
  const first = focusable.item(0)
  const last = focusable.item(focusable.length - 1)
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function activationMessage(quest: Quest): string | null {
  const availability = getActivationAvailability(quest.id, quests.value)
  if (availability.canActivate) return null

  switch (availability.reason) {
    case 'prerequisites-incomplete':
      return 'Locked: complete its prerequisites first.'
    case 'active-limit':
      return 'Waiting for an active slot.'
    case 'main-limit':
      return 'Another Main Quest is already active.'
    case 'major-limit':
      return 'Three Major Quests are already active.'
    default:
      return null
  }
}

function subquestProgressLabel(questId: string): string | null {
  const progress = getQuestProgress(questId, quests.value)?.find(
    (candidate) => candidate.kind === 'children',
  )
  return progress ? progressText(progress) : null
}

function checklistProgressLabel(questId: string): string | null {
  const progress = getQuestProgress(questId, quests.value)?.find(
    (candidate) => candidate.kind === 'checklist',
  )
  return progress ? progressText(progress) : null
}

function toggleSubquestList(questId: string): void {
  const nextExpanded = new Set(expandedSubquestIds.value)
  if (nextExpanded.has(questId)) nextExpanded.delete(questId)
  else nextExpanded.add(questId)
  expandedSubquestIds.value = nextExpanded
}

function progressText(progress: QuestProgress): string | null {
  switch (progress.kind) {
    case 'children':
      return `Subquests: ${progress.completed}/${progress.total}`
    case 'checklist':
      return `Checklist: ${progress.completed}/${progress.total}`
    case 'manual':
      return `Progress: ${progress.percentage}%`
    case 'empty':
      return null
  }
}

function hasChildren(questId: string): boolean {
  return quests.value.some((quest) => quest.parentId === questId)
}

function canUpdateManualProgress(quest: Quest): boolean {
  return quest.checklist.length === 0 && !hasChildren(quest.id)
}

function updateManualProgress(quest: Quest, event: Event): void {
  if (!(event.currentTarget instanceof HTMLInputElement)) return
  const input = event.currentTarget
  if (!input.value) return
  input.setCustomValidity('')
  if (!input.validity.valid) {
    input.reportValidity()
    return
  }
  const percentage = Number(input.value)
  if (!Number.isInteger(percentage) || percentage < 0 || percentage > 100) {
    input.setCustomValidity('Enter a whole number from 0 to 100.')
    input.reportValidity()
    return
  }
  setManualProgress(quest.id, percentage)
}

function finishManualProgressInput(quest: Quest, event: Event): void {
  if (!(event.currentTarget instanceof HTMLInputElement)) return
  const input = event.currentTarget
  const percentage = Number(input.value)
  if (
    !input.value ||
    !input.validity.valid ||
    !Number.isInteger(percentage) ||
    percentage < 0 ||
    percentage > 100
  ) {
    input.value = String(quest.manualProgress ?? 0)
  }
  input.setCustomValidity('')
}

function toggleEditMode(): void {
  isEditMode.value = !isEditMode.value
  if (!isEditMode.value) clearDragState()
}

function parentTitle(quest: Quest): string {
  return quests.value.find((candidate) => candidate.id === quest.parentId)?.title ?? ''
}

function displayType(type: QuestType): string {
  return type === 'main' ? 'Main Quest' : type === 'major' ? 'Major Quest' : 'Side Quest'
}

function displaySize(size: QuestSize): string {
  return size === 'large' ? 'Large' : size === 'medium' ? 'Medium' : 'Small'
}

function displayStatus(status: Quest['status']): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}
</script>

<template>
  <div class="app-shell">
    <header class="app-header" :inert="deleteTargetQuestId !== null">
      <a class="brand" href="#" aria-label="Quest Log home">
        <span class="brand-mark" aria-hidden="true">Q</span>
        <span>Quest Log</span>
      </a>
      <div class="app-header-actions">
        <p class="privacy-note">Your quests stay in this browser.</p>
        <button
          class="notification-tray-toggle"
          type="button"
          aria-label="Notifications"
          aria-controls="notification-tray"
          :aria-expanded="notificationTrayOpen"
          @click="toggleNotificationTray"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
            <path d="M10 21a2 2 0 0 0 4 0" />
          </svg>
          <span class="notification-tray-label">Notifications</span>
          <span v-if="notificationHistory.length" class="notification-tray-count">{{
            notificationHistory.length
          }}</span>
        </button>
      </div>
    </header>

    <aside
      v-if="notificationTrayOpen"
      id="notification-tray"
      class="notification-tray-panel"
      aria-label="Notification tray"
    >
      <div class="notification-tray-heading">
        <h2>Notifications</h2>
        <div class="notification-tray-heading-actions">
          <button
            v-if="notificationHistory.length"
            class="button button-quiet notification-tray-clear"
            type="button"
            @click="clearNotificationHistory"
          >
            Clear
          </button>
          <button
            class="button button-quiet notification-tray-close"
            type="button"
            aria-label="Close notifications"
            @click="closeNotificationTray"
          >
            ×
          </button>
        </div>
      </div>
      <p v-if="notificationHistory.length === 0" class="notification-tray-empty">
        No recent notifications.
      </p>
      <ul v-else class="notification-tray-list">
        <li
          v-for="notification in notificationHistory"
          :key="notification.id"
          class="notification-tray-item"
        >
          <div class="notification-tray-item-heading">
            <span class="notification-tray-message">{{ notification.message }}</span>
            <div class="notification-tray-item-actions">
              <button
                v-if="notification.action"
                class="notification-tray-action"
                type="button"
                @click="runNotificationAction(notification)"
              >
                {{ notification.action.label }}
              </button>
              <button
                class="notification-tray-item-clear"
                type="button"
                :aria-label="`Clear notification: ${notification.message}`"
                @click="removeNotification(notification.id)"
              >
                ×
              </button>
            </div>
          </div>
          <time
            class="notification-tray-time"
            :datetime="new Date(notification.createdAt).toISOString()"
          >
            {{ notificationTimeLabel(notification.createdAt) }}
          </time>
        </li>
      </ul>
    </aside>

    <main :inert="deleteTargetQuestId !== null">
      <section class="welcome">
        <p class="eyebrow">YOUR PERSONAL ADVENTURE</p>
        <h1>Make progress, one quest at a time.</h1>
        <p class="welcome-copy">
          Turn the things you want to do into clear quests, small steps, and achievable milestones.
        </p>
      </section>

      <div v-if="error" class="notice" role="alert">
        <strong>Quest data needs attention.</strong>
        <span>{{ error }}</span>
        <span v-if="!isReady">Editing is disabled so saved data won't be overwritten.</span>
      </div>
      <section class="capacity-panel" aria-label="Active quest capacity">
        <div class="capacity-header">
          <div class="capacity-active-count">
            <span class="capacity-label">ACTIVE QUESTS</span>
            <strong>{{ activeQuests.length }}<span> / 15</span></strong>
          </div>
          <div class="capacity-completed" aria-label="Completed quests">
            <span class="capacity-completed-label">COMPLETED</span>
            <div class="capacity-completed-total">
              <svg
                class="completed-star"
                :class="{ 'is-flashing': isCompletedStarFlashing }"
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="currentColor"
                @animationend="finishCompletedStarFlash"
              >
                <path
                  d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5Z"
                />
              </svg>
              <strong>{{ completedQuests.length }}</strong>
            </div>
          </div>
        </div>

        <div class="quest-summary" aria-label="Quest summary">
          <div
            v-for="column in summaryColumns"
            :key="column.type"
            class="summary-column"
            :class="`summary-column-${column.type}`"
          >
            <div class="summary-column-heading">
              <span class="summary-column-label">{{ column.label }}s</span>
              <span class="summary-column-count">{{ column.countLabel }}</span>
            </div>
            <div v-if="column.entries.length" class="summary-column-cards">
              <QuestSummaryNode
                v-for="entry in column.entries"
                :key="entry.quest.id"
                :entry="entry"
                :pending-ids="pendingCompletionIds"
                :complete-disabled="!isReady"
                @select="goToQuest"
                @complete="completeQuestFromSummary"
              />
            </div>
            <p v-else class="summary-empty">No active {{ column.label.toLowerCase() }}s.</p>
          </div>
        </div>
      </section>

      <div class="workspace">
        <section class="quest-section" aria-labelledby="quests-heading">
          <div class="section-heading">
            <div>
              <p class="eyebrow">THE ADVENTURE SO FAR</p>
              <h2 id="quests-heading" tabindex="-1">Your quests</h2>
            </div>
            <div class="section-heading-actions">
              <span class="quest-total">{{ questRows.length }} of {{ quests.length }} total</span>
              <button
                class="button button-secondary"
                type="button"
                :disabled="!isReady"
                @click="exportBackup"
              >
                Export backup
              </button>
              <button
                class="button button-secondary"
                type="button"
                :disabled="!isReady"
                @click="openBackupPicker"
              >
                Import backup
              </button>
              <input
                ref="backupFileInput"
                type="file"
                accept=".json,application/json"
                hidden
                @change="selectBackupFile"
              />
              <button
                class="button button-primary"
                type="button"
                :disabled="!isReady"
                @click="openCreateDialog"
              >
                + New quest
              </button>
              <button
                class="button button-secondary"
                type="button"
                :aria-label="isEditMode ? 'Exit edit mode' : 'Enter edit mode'"
                :aria-pressed="isEditMode"
                :disabled="!isReady || editingQuestId !== null"
                @click="toggleEditMode"
              >
                {{ isEditMode ? 'Done' : 'Edit mode' }}
              </button>
            </div>
          </div>

          <div class="quest-controls" aria-label="Quest filters and ordering">
            <div class="quest-filter-control">
              <span>Type</span>
              <button
                class="quest-filter-trigger"
                :class="{ 'is-open': isTypeFilterMenuOpen }"
                type="button"
                aria-controls="type-filter-options"
                :aria-expanded="isTypeFilterMenuOpen"
                @click="toggleTypeFilterMenu($event)"
              >
                {{ typeFilterSummary }}
              </button>
              <div
                id="type-filter-options"
                ref="typeFilterMenu"
                class="quest-filter-options"
                :class="{ 'is-open': isTypeFilterMenuOpen }"
                role="group"
                aria-label="Filter by type"
              >
                <label
                  v-for="type in typeOptions"
                  :key="type"
                  :class="{ 'is-selected': typeFilters.includes(type) }"
                >
                  <input
                    :id="`type-filter-${type}`"
                    v-model="typeFilters"
                    type="checkbox"
                    :value="type"
                  />
                  <span>{{ displayType(type) }}</span>
                </label>
              </div>
            </div>
            <label class="quest-control quest-search">
              <span>Search</span>
              <input
                id="quest-search"
                v-model="searchFilter"
                type="search"
                placeholder="Search quests"
              />
            </label>
            <label class="quest-control">
              <span>Order within status</span>
              <select id="quest-sort" v-model="sortOrder">
                <option value="manual">Manual order</option>
                <option value="title">Title A-Z</option>
                <option value="due-date">Due date</option>
                <option value="created-newest">Newest first</option>
                <option value="created-oldest">Oldest first</option>
              </select>
            </label>
          </div>
          <p v-if="isEditMode && sortOrder === 'manual'" class="quest-order-help">
            Drag quest titles to reorder them or drop them into another status group. Keyboard users
            can use the move up and down buttons.
          </p>

          <div v-if="!isReady" class="empty-state">
            <h3>Your saved quests couldn't be loaded</h3>
            <p>We haven't changed your saved data. Resolve the storage issue to continue.</p>
          </div>
          <div v-else-if="quests.length === 0" class="empty-state">
            <span class="empty-icon" aria-hidden="true">✦</span>
            <h3>Your first quest starts here</h3>
            <p>Create a Main Quest, break it into smaller steps, or start with a Side Quest.</p>
          </div>
          <div v-else-if="questRows.length === 0" class="empty-state">
            <h3>No quests match these filters</h3>
            <p>Try a different type or search.</p>
          </div>

          <div v-else class="quest-groups">
            <details
              v-for="group in questGroups"
              :key="group.status"
              :id="`status-group-${group.status}`"
              class="quest-status-group"
              :class="[
                `is-${group.status}`,
                {
                  'is-drop-target':
                    dragHoverTarget?.kind === 'status' && dragHoverTarget.status === group.status,
                },
              ]"
              :open="expandedStatusGroups.has(group.status)"
              @toggle="syncStatusGroupExpansion(group.status, $event)"
              @dragover.prevent="hoverStatusGroup(group.status, $event)"
              @drop.prevent="dropQuestInStatus(group.status, $event)"
            >
              <summary :id="`status-toggle-${group.status}`" class="quest-group-heading">
                <span class="quest-group-title" role="heading" aria-level="3">
                  {{ displayStatus(group.status) }}
                </span>
                <span class="quest-group-count">{{ group.rows.length }}</span>
                <span
                  v-if="
                    dragHoverTarget?.kind === 'status' && dragHoverTarget.status === group.status
                  "
                  class="quest-drop-hint"
                  >Drop here</span
                >
                <span class="quest-group-chevron" aria-hidden="true"></span>
              </summary>
              <p v-if="group.rows.length === 0" class="quest-group-empty">
                {{
                  group.total === 0
                    ? 'No quests in this status.'
                    : 'No quests match the selected type or search.'
                }}
              </p>
              <div v-else class="quest-list">
                <article
                  v-for="{ quest, depth } in group.rows"
                  :key="quest.id"
                  :id="`quest-card-${quest.id}`"
                  class="quest-card"
                  tabindex="-1"
                  :class="[
                    `is-${quest.status}`,
                    {
                      'is-dragging': draggedQuestId === quest.id,
                      'is-drop-before':
                        dragHoverTarget?.kind === 'card' &&
                        dragHoverTarget.questId === quest.id &&
                        dragHoverTarget.position === 'before',
                      'is-drop-after':
                        dragHoverTarget?.kind === 'card' &&
                        dragHoverTarget.questId === quest.id &&
                        dragHoverTarget.position === 'after',
                      'is-completion-pending': pendingCompletionIds.has(quest.id),
                      'is-completion-drag': completionAnimations.get(quest.id) === 'drag',
                      'is-highlighted': highlightedQuestId === quest.id,
                    },
                  ]"
                  :style="{ marginInlineStart: `${Math.min(depth, 4) * 1.1}rem` }"
                  @animationend="finishQuestAnimation(quest.id, $event)"
                  @dragover.prevent.stop="hoverQuestCard(quest, $event)"
                  @drop.prevent.stop="dropQuestOnCard(quest, $event)"
                >
                  <div class="quest-card-heading">
                    <div
                      class="quest-card-title"
                      :draggable="isEditMode && isReady && sortOrder === 'manual'"
                      @dragstart="startQuestDrag(quest, $event)"
                      @dragend="clearDragState"
                    >
                      <div class="quest-labels">
                        <span class="type-label">{{ displayType(quest.type) }}</span>
                        <span class="size-label">{{ displaySize(quest.size) }}</span>
                        <span class="status-label">{{ displayStatus(quest.status) }}</span>
                      </div>
                      <h3>
                        {{ quest.title }}
                        <svg
                          v-if="completionAnimations.has(quest.id)"
                          class="completion-flash-star"
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                        >
                          <path
                            d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5Z"
                          />
                        </svg>
                      </h3>
                      <p v-if="quest.description" class="quest-description">
                        {{ quest.description }}
                      </p>
                    </div>
                    <div class="quest-card-tools">
                      <div class="quest-card-quick-actions">
                        <button
                          v-if="isEditMode"
                          class="button button-secondary edit-quest-button"
                          type="button"
                          :aria-label="`Edit ${quest.title}`"
                          title="Edit quest"
                          :disabled="!isReady || editingQuestId !== null"
                          @click="openEditDialog(quest, $event)"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="1.8"
                          >
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
                          </svg>
                          <span>Edit</span>
                        </button>
                        <button
                          class="button button-secondary notes-button"
                          type="button"
                          :aria-label="`Notes for ${quest.title}`"
                          title="Notes"
                          :disabled="!isReady || editingQuestId !== null"
                          @click="openNotesDialog(quest, $event)"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="1.7"
                          >
                            <path
                              d="M7 4.5h12a1 1 0 0 1 1 1v14H7a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z"
                            />
                            <path d="M8 9h8M8 13h8M8 17h5M5 8h1m-1 4h1m-1 4h1" />
                          </svg>
                          <span>Notes</span>
                        </button>
                      </div>
                      <time v-if="quest.dueDate" class="due-date" :datetime="quest.dueDate">
                        Due {{ quest.dueDate }}
                      </time>
                    </div>
                  </div>

                  <p v-if="dependencyConflicts.has(quest.id)" class="conflict" role="status">
                    A prerequisite was reopened. This quest remains active; review its quest chain.
                  </p>
                  <p v-if="quest.parentId" class="parent-note">
                    Subquest of {{ parentTitle(quest) }}
                  </p>

                  <div
                    v-if="subquestProgressLabel(quest.id) || checklistProgressLabel(quest.id)"
                    class="progress-list"
                  >
                    <div v-if="subquestProgressLabel(quest.id)" class="subquest-disclosure">
                      <button
                        class="progress-label subquest-toggle"
                        type="button"
                        :aria-expanded="expandedSubquestIds.has(quest.id)"
                        :aria-controls="`subquests-${quest.id}`"
                        @click="toggleSubquestList(quest.id)"
                      >
                        {{ subquestProgressLabel(quest.id) }}
                        <span class="subquest-toggle-chevron" aria-hidden="true">▾</span>
                      </button>
                      <SubquestTree
                        v-if="expandedSubquestIds.has(quest.id)"
                        :id="`subquests-${quest.id}`"
                        :quests="quests"
                        :parent-id="quest.id"
                        @select="goToQuest"
                      />
                    </div>
                    <span v-if="checklistProgressLabel(quest.id)" class="progress-label">
                      {{ checklistProgressLabel(quest.id) }}
                    </span>
                  </div>

                  <div v-if="canUpdateManualProgress(quest)" class="quick-progress">
                    <label :for="`manual-progress-${quest.id}`">Progress</label>
                    <input
                      :id="`manual-progress-${quest.id}`"
                      class="quick-progress-slider"
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      :value="quest.manualProgress ?? 0"
                      :aria-label="`Progress for ${quest.title}`"
                      :disabled="
                        quest.status === 'archived' || quest.status === 'completed' || !isReady
                      "
                      @input="updateManualProgress(quest, $event)"
                    />
                    <div class="quick-progress-number">
                      <input
                        :id="`manual-progress-number-${quest.id}`"
                        type="text"
                        inputmode="numeric"
                        pattern="[0-9]{1,3}"
                        maxlength="3"
                        :value="quest.manualProgress ?? 0"
                        :aria-label="`Progress percentage for ${quest.title}`"
                        :disabled="
                          quest.status === 'archived' || quest.status === 'completed' || !isReady
                        "
                        @input="updateManualProgress(quest, $event)"
                        @change="finishManualProgressInput(quest, $event)"
                      />
                      <span aria-hidden="true">%</span>
                    </div>
                  </div>

                  <ul v-if="quest.checklist.length" class="checklist">
                    <li v-for="item in quest.checklist" :key="item.id">
                      <label :class="{ 'is-completed': item.completed }">
                        <input
                          type="checkbox"
                          :checked="item.completed"
                          :disabled="
                            quest.status === 'archived' || quest.status === 'completed' || !isReady
                          "
                          @change="toggleChecklistItem(quest.id, item.id)"
                        />
                        <span :class="{ 'is-checked': item.completed }">{{ item.title }}</span>
                      </label>
                    </li>
                  </ul>

                  <div class="quest-actions">
                    <div class="quest-state-actions">
                      <template v-if="quest.status === 'planned'">
                        <button
                          class="button button-primary"
                          type="button"
                          :disabled="!isReady || !!activationMessage(quest)"
                          @click="updateQuestStatus(quest.id, 'active')"
                        >
                          Activate
                        </button>
                        <span v-if="activationMessage(quest)" class="availability">
                          {{ activationMessage(quest) }}
                        </span>
                      </template>
                      <button
                        v-if="quest.status === 'active'"
                        class="button button-secondary"
                        type="button"
                        :disabled="!isReady"
                        @click="updateQuestStatus(quest.id, 'planned')"
                      >
                        Pause
                      </button>
                      <button
                        v-if="quest.status === 'active' || quest.status === 'planned'"
                        class="button completion-button"
                        :class="{ 'is-pending': pendingCompletionIds.has(quest.id) }"
                        type="button"
                        :disabled="!isReady || pendingCompletionIds.has(quest.id)"
                        @click="completeQuest(quest.id)"
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                          <path
                            d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5Z"
                          />
                        </svg>
                        <span>{{
                          pendingCompletionIds.has(quest.id) ? 'Completing' : 'Mark complete'
                        }}</span>
                      </button>
                      <button
                        v-if="quest.status === 'completed'"
                        class="button button-secondary"
                        type="button"
                        :disabled="!isReady"
                        @click="updateQuestStatus(quest.id, 'planned')"
                      >
                        Reopen
                      </button>
                    </div>
                    <div class="quest-management-actions">
                      <template v-if="isEditMode && sortOrder === 'manual'">
                        <button
                          class="button button-quiet reorder-button"
                          type="button"
                          :aria-label="`Move ${quest.title} up`"
                          title="Move up"
                          :disabled="!isReady || !canMoveQuest(quest, 'up')"
                          @click="reorderQuest(quest, 'up')"
                        >
                          ↑
                        </button>
                        <button
                          class="button button-quiet reorder-button"
                          type="button"
                          :aria-label="`Move ${quest.title} down`"
                          title="Move down"
                          :disabled="!isReady || !canMoveQuest(quest, 'down')"
                          @click="reorderQuest(quest, 'down')"
                        >
                          ↓
                        </button>
                      </template>
                      <button
                        v-if="quest.status !== 'archived'"
                        class="button button-quiet"
                        type="button"
                        :disabled="!isReady"
                        @click="updateQuestStatus(quest.id, 'archived')"
                      >
                        Archive
                      </button>
                      <button
                        v-else
                        class="button button-secondary"
                        type="button"
                        :disabled="!isReady"
                        @click="updateQuestStatus(quest.id, 'planned')"
                      >
                        Restore
                      </button>
                      <button
                        v-if="isEditMode"
                        class="button button-danger"
                        type="button"
                        :aria-label="`Delete ${quest.title}`"
                        :disabled="!isReady || editingQuestId !== null"
                        @click="openDeleteDialog(quest, $event)"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </article>
              </div>
            </details>
          </div>
        </section>
      </div>
    </main>

    <section v-if="activeToasts.length" class="toast-stack" aria-label="Active notifications">
      <div
        v-for="toast in activeToasts"
        :key="toast.id"
        class="toast"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <div class="toast-content">
          <span class="toast-message">{{ toast.message }}</span>
          <div class="toast-actions">
            <button
              v-if="toast.action"
              class="toast-action"
              type="button"
              @click="runNotificationAction(toast)"
            >
              {{ toast.action.label }}
            </button>
            <button
              class="toast-dismiss"
              type="button"
              :aria-label="`Clear notification: ${toast.message}`"
              @click="removeNotification(toast.id)"
            >
              ×
            </button>
          </div>
        </div>
        <span class="toast-timer" aria-hidden="true"></span>
      </div>
    </section>

    <dialog
      ref="questDialog"
      class="quest-dialog"
      aria-labelledby="quest-dialog-title"
      @cancel.prevent="closeQuestDialog"
      @close="finishQuestDialogClose"
    >
      <div class="quest-dialog-heading">
        <div>
          <p class="eyebrow">{{ editingQuestId ? 'UPDATE THIS QUEST' : 'START SOMETHING' }}</p>
          <h2 id="quest-dialog-title">{{ editingQuestId ? 'Edit quest' : 'Create a quest' }}</h2>
        </div>
        <button
          class="button button-secondary"
          type="button"
          aria-label="Close quest dialog"
          @click="closeQuestDialog"
        >
          ×
        </button>
      </div>
      <form class="quest-form" @submit.prevent="submitQuest">
        <label for="quest-title">Quest title</label>
        <input
          id="quest-title"
          ref="questTitleInput"
          v-model="form.title"
          type="text"
          maxlength="120"
          required
          :disabled="!isReady"
        />

        <label for="quest-description">
          Description <span class="optional">(optional)</span>
        </label>
        <textarea
          id="quest-description"
          v-model="form.description"
          rows="3"
          placeholder="Add context for this quest"
          :disabled="!isReady"
        />

        <div class="form-row">
          <div>
            <label for="quest-type">Type</label>
            <select id="quest-type" v-model="form.type" :disabled="!isReady">
              <option value="main">Main Quest</option>
              <option value="major">Major Quest</option>
              <option value="side">Side Quest</option>
            </select>
          </div>
          <div>
            <label for="quest-size">Size</label>
            <select id="quest-size" v-model="form.size" :disabled="!isReady">
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </div>
        </div>

        <label for="quest-parent">Parent quest <span class="optional">(optional)</span></label>
        <select id="quest-parent" v-model="form.parentId" :disabled="!isReady">
          <option value="">No parent</option>
          <option v-for="quest in parentOptions()" :key="quest.id" :value="quest.id">
            {{ quest.title }}
          </option>
        </select>

        <fieldset class="prerequisite-field">
          <legend>Prerequisites <span class="optional">(optional)</span></legend>
          <p class="field-help">
            All selected quests must be complete before this quest can activate.
          </p>
          <div class="prerequisite-options">
            <label
              v-for="quest in prerequisiteOptions()"
              :key="quest.id"
              class="prerequisite-option"
            >
              <input
                v-model="form.prerequisiteIds"
                type="checkbox"
                :value="quest.id"
                :disabled="!isReady"
              />
              <span>{{ quest.title }}</span>
            </label>
            <span v-if="prerequisiteOptions().length === 0" class="field-help">
              Add another quest first to create a quest chain.
            </span>
          </div>
        </fieldset>

        <label for="quest-due-date">Due date <span class="optional">(optional)</span></label>
        <input id="quest-due-date" v-model="form.dueDate" type="date" :disabled="!isReady" />

        <label for="quest-checklist"
          >Checklist <span class="optional">(one item per line)</span></label
        >
        <textarea
          id="quest-checklist"
          v-model="form.checklistText"
          rows="3"
          placeholder="Break the quest into achievable steps"
          :disabled="!isReady || editingCompletedQuest"
        />
        <p v-if="editingCompletedQuest" class="field-help">
          Reopen this quest to change its checklist or progress.
        </p>

        <label for="quest-notes">Notes <span class="optional">(optional)</span></label>
        <textarea
          id="quest-notes"
          v-model="form.notes"
          rows="3"
          placeholder="Keep notes for this quest"
          :disabled="!isReady"
        />

        <template
          v-if="editingQuestId && checklistTitles.length === 0 && !hasChildren(editingQuestId)"
        >
          <label for="quest-manual-progress">
            Manual progress <span class="optional">(optional, 0–100%)</span>
          </label>
          <input
            id="quest-manual-progress"
            v-model="form.manualProgress"
            type="number"
            min="0"
            max="100"
            step="1"
            placeholder="0"
            :disabled="!isReady || editingCompletedQuest"
          />
        </template>

        <div class="form-actions">
          <button class="button button-primary create-button" type="submit" :disabled="!isReady">
            {{ editingQuestId ? 'Save changes' : 'Add quest' }}
          </button>
          <button class="button button-secondary" type="button" @click="closeQuestDialog">
            Cancel
          </button>
        </div>
        <p class="form-footnote">
          {{
            editingQuestId
              ? "Editing keeps this quest's current status. Save or cancel before editing another quest or deleting one."
              : "New quests start planned. Activate them when you're ready."
          }}
        </p>
      </form>
    </dialog>

    <dialog
      ref="notesDialog"
      class="quest-dialog notes-dialog"
      aria-labelledby="notes-dialog-title"
      @cancel.prevent="closeNotesDialog"
      @close="finishNotesDialogClose"
    >
      <div class="quest-dialog-heading">
        <div>
          <p class="eyebrow">QUEST NOTES</p>
          <h2 id="notes-dialog-title">Notes for {{ notesQuest?.title ?? 'quest' }}</h2>
        </div>
        <button
          class="button button-secondary"
          type="button"
          aria-label="Close notes"
          @click="closeNotesDialog"
        >
          ×
        </button>
      </div>
      <form class="quest-form" @submit.prevent="submitNotes">
        <label for="quick-notes">Notes</label>
        <textarea
          id="quick-notes"
          ref="notesTextarea"
          v-model="notesText"
          rows="8"
          placeholder="Keep notes for this quest"
          :disabled="!isReady"
        />
        <div v-if="error" class="notice" role="alert">{{ error }}</div>
        <div class="form-actions">
          <button class="button button-primary" type="submit" :disabled="!isReady">
            Save notes
          </button>
          <button class="button button-secondary" type="button" @click="closeNotesDialog">
            Cancel
          </button>
        </div>
      </form>
    </dialog>

    <dialog
      ref="followUpDialog"
      class="quest-dialog follow-up-dialog"
      aria-labelledby="follow-up-dialog-title"
      @cancel.prevent="closeFollowUpDialog"
      @close="finishFollowUpDialogClose"
    >
      <div class="quest-dialog-heading">
        <div>
          <p class="eyebrow">FOLLOW-UP QUESTS</p>
          <h2 id="follow-up-dialog-title">Follow-up quests ready</h2>
        </div>
        <button
          class="button button-secondary"
          type="button"
          aria-label="Close follow-up dialog"
          @click="closeFollowUpDialog"
        >
          ×
        </button>
      </div>
      <p>
        Completing <strong>{{ followUpSourceTitle ?? 'this quest' }}</strong> unlocked these
        follow-up quests.
      </p>
      <ul class="follow-up-list">
        <li v-for="quest in followUpQuests" :key="quest.id" class="follow-up-item">
          <div class="follow-up-details">
            <strong>{{ quest.title }}</strong>
            <span>{{ displayType(quest.type) }} · {{ displaySize(quest.size) }}</span>
          </div>
          <span v-if="quest.status === 'active'" class="follow-up-activated">Activated</span>
          <button
            v-else-if="!activationMessage(quest)"
            class="button button-primary"
            type="button"
            @click="activateFollowUp(quest)"
          >
            Activate
          </button>
          <span v-else class="availability">{{ activationMessage(quest) }}</span>
        </li>
      </ul>
      <div class="dialog-actions">
        <button
          ref="followUpCloseButton"
          class="button button-secondary"
          type="button"
          @click="closeFollowUpDialog"
        >
          Done
        </button>
      </div>
    </dialog>

    <dialog
      ref="restoreDialog"
      class="quest-dialog restore-dialog"
      aria-labelledby="restore-dialog-title"
      @cancel.prevent="closeRestoreDialog"
      @close="finishRestoreDialogClose"
    >
      <div class="quest-dialog-heading">
        <div>
          <p class="eyebrow">RESTORE A BACKUP</p>
          <h2 id="restore-dialog-title">Replace your quests?</h2>
        </div>
        <button
          class="button button-secondary"
          type="button"
          aria-label="Close restore dialog"
          @click="closeRestoreDialog"
        >
          ×
        </button>
      </div>
      <p>
        <strong>{{ pendingRestore?.filename }}</strong> contains
        {{ pendingRestore?.quests.length ?? 0 }}
        {{ pendingRestore?.quests.length === 1 ? 'quest' : 'quests' }}. Restoring it will replace
        all quests currently saved in this browser.
      </p>
      <div v-if="error" class="notice" role="alert">{{ error }}</div>
      <div class="dialog-actions">
        <button
          ref="restoreCancelButton"
          class="button button-secondary"
          type="button"
          @click="closeRestoreDialog"
        >
          Cancel
        </button>
        <button class="button button-danger" type="button" @click="confirmRestore">
          Replace quests
        </button>
      </div>
    </dialog>

    <div
      v-if="deleteTargetQuest"
      class="dialog-backdrop"
      role="presentation"
      tabindex="-1"
      @click.self="closeDeleteDialog"
    >
      <section
        class="delete-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
        ref="deleteDialog"
        tabindex="-1"
        @keydown="handleDeleteDialogKeydown"
      >
        <h2 id="delete-dialog-title">Delete {{ deleteTargetQuest.title }}?</h2>
        <p>
          You can undo this from the notification. Prerequisite links to deleted quests will be
          removed from the remaining quests.
        </p>
        <form class="delete-form" @submit.prevent="confirmDelete">
          <fieldset v-if="deleteSubquestCount > 0" class="delete-options">
            <legend>
              What should happen to its subquest tree ({{ deleteSubquestCount }} total)?
            </legend>
            <label>
              <input v-model="deleteStrategy" type="radio" value="promote" />
              <span>
                <strong>Promote subquests</strong>
                <small>Move direct subquests up one level and keep deeper ones nested.</small>
              </span>
            </label>
            <label>
              <input v-model="deleteStrategy" type="radio" value="cascade" />
              <span>
                <strong>Delete subquests too</strong>
                <small>
                  Delete {{ deleteSubquestCount }}
                  {{ deleteSubquestCount === 1 ? 'subquest' : 'subquests' }}.
                </small>
              </span>
            </label>
          </fieldset>
          <p v-else>This quest has no subquests.</p>
          <div class="dialog-actions">
            <button
              ref="deleteCancelButton"
              class="button button-secondary"
              type="button"
              @click="closeDeleteDialog"
            >
              Cancel
            </button>
            <button class="button button-danger" type="submit">Delete quest</button>
          </div>
        </form>
      </section>
    </div>

    <footer
      class="app-footer"
      aria-label="Application feedback and version"
      :inert="deleteTargetQuestId !== null"
    >
      <nav class="feedback-links" aria-label="Feedback">
        <a :href="bugReportUrl" target="_blank" rel="noopener noreferrer"> Report a bug </a>
        <a
          href="https://github.com/wang429/goal-quest/issues/new?template=feature_request.yml"
          target="_blank"
          rel="noopener noreferrer"
        >
          Request a feature
        </a>
      </nav>
      <div class="build-info">v{{ appVersion }} · {{ buildChannel }}</div>
    </footer>
  </div>
</template>
