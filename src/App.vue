<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import {
  getActivationAvailability,
  getDependencyConflicts,
  getQuestProgress,
  type Quest,
  type QuestProgress,
  type QuestSize,
  type QuestType,
} from './domain/quest'
import { useQuests, type DeleteStrategy, type NewQuest } from './composables/useQuests'

const {
  quests,
  error,
  isReady,
  createQuest,
  updateQuest,
  deleteQuest,
  setQuestStatus,
  toggleChecklistItem,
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
  dueDate: '',
  checklistText: '',
  manualProgress: '',
})

const editingQuestId = ref<string | null>(null)
const questDialogOpen = ref(false)
const questDialog = ref<HTMLDialogElement | null>(null)
const questTitleInput = ref<HTMLInputElement | null>(null)
const questDialogTrigger = ref<HTMLButtonElement | null>(null)
const deleteTargetQuestId = ref<string | null>(null)
const deleteStrategy = ref<DeleteStrategy>('promote')
const deleteTrigger = ref<HTMLButtonElement | null>(null)
const deleteCancelButton = ref<HTMLButtonElement | null>(null)
const deleteDialog = ref<HTMLElement | null>(null)
const activeQuests = computed(() => quests.value.filter((quest) => quest.status === 'active'))
const statusFilter = ref<'all' | Quest['status']>('all')
const typeFilter = ref<'all' | QuestType>('all')
const searchFilter = ref('')
const sortOrder = ref<'status' | 'title' | 'due-date' | 'created-newest' | 'created-oldest'>(
  'status',
)
const deleteTargetQuest = computed(() =>
  quests.value.find((quest) => quest.id === deleteTargetQuestId.value),
)
const deleteSubquestCount = computed(() =>
  deleteTargetQuestId.value ? descendantCount(deleteTargetQuestId.value) : 0,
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

const questRows = computed(() => {
  const rows: { quest: Quest; depth: number }[] = []
  const query = searchFilter.value.trim().toLocaleLowerCase()
  const visibleQuests = quests.value.filter((quest) => {
    if (statusFilter.value !== 'all' && quest.status !== statusFilter.value) return false
    if (typeFilter.value !== 'all' && quest.type !== typeFilter.value) return false
    return !query || quest.title.toLocaleLowerCase().includes(query)
  })
  const visibleIds = new Set(visibleQuests.map((quest) => quest.id))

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
      case 'status':
      default: {
        const rank: Record<Quest['status'], number> = {
          active: 0,
          planned: 1,
          completed: 2,
          archived: 3,
        }
        const rankDifference = rank[left.status] - rank[right.status]
        return rankDifference || right.createdAt.localeCompare(left.createdAt)
      }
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
  return rows
})

function submitQuest(): void {
  const input: NewQuest = {
    title: form.title,
    type: form.type,
    size: form.size,
    parentId: form.parentId || null,
    prerequisiteIds: [...form.prerequisiteIds],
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

  closeQuestDialog()
}

function resetForm(): void {
  form.title = ''
  form.type = 'side'
  form.size = 'small'
  form.parentId = ''
  form.prerequisiteIds = []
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
  if (event.currentTarget instanceof HTMLButtonElement) {
    questDialogTrigger.value = event.currentTarget
  }
  editingQuestId.value = quest.id
  form.title = quest.title
  form.type = quest.type
  form.size = quest.size
  form.parentId = quest.parentId ?? ''
  form.prerequisiteIds = [...quest.prerequisiteIds]
  form.dueDate = quest.dueDate ?? ''
  form.checklistText = quest.checklist.map((item) => item.title).join('\n')
  form.manualProgress = quest.manualProgress === undefined ? '' : String(quest.manualProgress)
  questDialogOpen.value = true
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

function closeQuestDialog(): void {
  if (!questDialogOpen.value) return
  if (questDialog.value?.open) questDialog.value.close()
  finishQuestDialogClose()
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
  if (!questId || !deleteQuest(questId, deleteStrategy.value)) return
  if (editingQuestId.value === questId) closeQuestDialog()
  closeDeleteDialog()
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

function progressLabels(questId: string): string[] {
  return (getQuestProgress(questId, quests.value) ?? [])
    .map(progressText)
    .filter((label): label is string => label !== null)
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

function parentTitle(quest: Quest): string {
  return quests.value.find((candidate) => candidate.id === quest.parentId)?.title ?? ''
}

function displayType(type: QuestType): string {
  return type === 'main' ? 'Main Quest' : type === 'major' ? 'Major Quest' : 'Side Quest'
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
      <p class="privacy-note">Your quests stay in this browser.</p>
    </header>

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
        <div>
          <span class="capacity-label">ACTIVE QUESTS</span>
          <strong>{{ activeQuests.length }}<span> / 15</span></strong>
        </div>
        <div class="capacity-details">
          <span>Main {{ activeQuests.filter((quest) => quest.type === 'main').length }}/1</span>
          <span>Major {{ activeQuests.filter((quest) => quest.type === 'major').length }}/3</span>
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
                class="button button-primary"
                type="button"
                :disabled="!isReady"
                @click="openCreateDialog"
              >
                + New quest
              </button>
            </div>
          </div>

          <div class="quest-controls" aria-label="Quest filters and ordering">
            <label class="quest-control">
              <span>Status</span>
              <select id="quest-status-filter" v-model="statusFilter">
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="planned">Planned</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </label>
            <label class="quest-control">
              <span>Type</span>
              <select id="quest-type-filter" v-model="typeFilter">
                <option value="all">All types</option>
                <option value="main">Main Quest</option>
                <option value="major">Major Quest</option>
                <option value="side">Side Quest</option>
              </select>
            </label>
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
              <span>Order</span>
              <select id="quest-sort" v-model="sortOrder">
                <option value="status">Active first</option>
                <option value="title">Title A-Z</option>
                <option value="due-date">Due date</option>
                <option value="created-newest">Newest first</option>
                <option value="created-oldest">Oldest first</option>
              </select>
            </label>
          </div>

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
            <p>Try a different status, type, or search.</p>
          </div>

          <div v-else class="quest-list">
            <article
              v-for="{ quest, depth } in questRows"
              :key="quest.id"
              class="quest-card"
              :class="`is-${quest.status}`"
              :style="{ marginInlineStart: `${Math.min(depth, 4) * 1.1}rem` }"
            >
              <div class="quest-card-heading">
                <div class="quest-card-title">
                  <div class="quest-labels">
                    <span class="type-label">{{ displayType(quest.type) }}</span>
                    <span class="size-label">{{ quest.size === 'large' ? 'Large' : 'Small' }}</span>
                    <span class="status-label">{{ displayStatus(quest.status) }}</span>
                  </div>
                  <h3>{{ quest.title }}</h3>
                </div>
                <div class="quest-card-tools">
                  <button
                    class="button button-secondary icon-button"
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
                  </button>
                  <time v-if="quest.dueDate" class="due-date" :datetime="quest.dueDate">
                    Due {{ quest.dueDate }}
                  </time>
                </div>
              </div>

              <p v-if="dependencyConflicts.has(quest.id)" class="conflict" role="status">
                A prerequisite was reopened. This quest remains active; review its quest chain.
              </p>
              <p v-if="quest.parentId" class="parent-note">Subquest of {{ parentTitle(quest) }}</p>

              <div v-if="progressLabels(quest.id).length" class="progress-list">
                <span
                  v-for="label in progressLabels(quest.id)"
                  :key="`${quest.id}-${label}`"
                  class="progress-label"
                >
                  {{ label }}
                </span>
              </div>

              <ul v-if="quest.checklist.length" class="checklist">
                <li v-for="item in quest.checklist" :key="item.id">
                  <label>
                    <input
                      type="checkbox"
                      :checked="item.completed"
                      :disabled="quest.status === 'archived' || !isReady"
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
                      @click="setQuestStatus(quest.id, 'active')"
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
                    @click="setQuestStatus(quest.id, 'planned')"
                  >
                    Pause
                  </button>
                  <button
                    v-if="quest.status === 'active' || quest.status === 'planned'"
                    class="button button-secondary"
                    type="button"
                    :disabled="!isReady"
                    @click="setQuestStatus(quest.id, 'completed')"
                  >
                    Mark complete
                  </button>
                  <button
                    v-if="quest.status === 'completed'"
                    class="button button-secondary"
                    type="button"
                    :disabled="!isReady"
                    @click="setQuestStatus(quest.id, 'planned')"
                  >
                    Reopen
                  </button>
                </div>
                <div class="quest-management-actions">
                  <button
                    v-if="quest.status !== 'archived'"
                    class="button button-quiet"
                    type="button"
                    :disabled="!isReady"
                    @click="setQuestStatus(quest.id, 'archived')"
                  >
                    Archive
                  </button>
                  <button
                    v-else
                    class="button button-secondary"
                    type="button"
                    :disabled="!isReady"
                    @click="setQuestStatus(quest.id, 'planned')"
                  >
                    Restore
                  </button>
                  <button
                    class="button button-danger"
                    type="button"
                    :aria-label="`Permanently delete ${quest.title}`"
                    :disabled="!isReady || editingQuestId !== null"
                    @click="openDeleteDialog(quest, $event)"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          </div>
        </section>
      </div>
    </main>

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
            :disabled="!isReady"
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
        <h2 id="delete-dialog-title">Permanently delete {{ deleteTargetQuest.title }}?</h2>
        <p>
          This cannot be undone. Prerequisite links to deleted quests will be removed from the
          remaining quests.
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
                  Permanently delete {{ deleteSubquestCount }}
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
            <button class="button button-danger" type="submit">Delete permanently</button>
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
