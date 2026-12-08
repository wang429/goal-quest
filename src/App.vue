<script setup lang="ts">
import { computed, reactive } from 'vue'
import {
  getActivationAvailability,
  getDependencyConflicts,
  getQuestProgress,
  type Quest,
  type QuestProgress,
  type QuestSize,
  type QuestType,
} from './domain/quest'
import { useQuests } from './composables/useQuests'

const { quests, error, isReady, createQuest, setQuestStatus, toggleChecklistItem, setManualProgress } =
  useQuests()

const appVersion = __APP_VERSION__
const buildLabel =
  __BUILD_NUMBER__ === 'local'
    ? 'Local build'
    : `Build #${__BUILD_NUMBER__} · ${__BUILD_COMMIT__}`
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

const activeQuests = computed(() => quests.value.filter((quest) => quest.status === 'active'))
const dependencyConflicts = computed(
  () => new Set(getDependencyConflicts(quests.value).map((conflict) => conflict.questId)),
)
const checklistTitles = computed(() =>
  form.checklistText
    .split(/\r?\n/)
    .map((title) => title.trim())
    .filter(Boolean),
)

const questRows = computed(() => {
  const rows: { quest: Quest; depth: number }[] = []

  function appendChildren(parentId: string | null, depth: number): void {
    const children = quests.value
      .filter((quest) => quest.parentId === parentId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))

    for (const quest of children) {
      rows.push({ quest, depth })
      appendChildren(quest.id, depth + 1)
    }
  }

  appendChildren(null, 0)
  return rows
})

function submitQuest(): void {
  const created = createQuest({
    title: form.title,
    type: form.type,
    size: form.size,
    parentId: form.parentId || null,
    prerequisiteIds: [...form.prerequisiteIds],
    ...(form.dueDate ? { dueDate: form.dueDate } : {}),
    checklistTitles: checklistTitles.value,
    ...(form.manualProgress !== '' && checklistTitles.value.length === 0
      ? { manualProgress: Number(form.manualProgress) }
      : {}),
  })

  if (!created) return

  form.title = ''
  form.type = 'side'
  form.size = 'small'
  form.parentId = ''
  form.prerequisiteIds = []
  form.dueDate = ''
  form.checklistText = ''
  form.manualProgress = ''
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

function handleManualProgressChange(questId: string, event: Event): void {
  if (event.target instanceof HTMLInputElement) {
    setManualProgress(questId, event.target.value === '' ? undefined : Number(event.target.value))
  }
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
    <header class="app-header">
      <a class="brand" href="#" aria-label="Quest Log home">
        <span class="brand-mark" aria-hidden="true">Q</span>
        <span>Quest Log</span>
      </a>
      <p class="privacy-note">Your quests stay in this browser.</p>
    </header>

    <main>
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
              <h2 id="quests-heading">Your quests</h2>
            </div>
            <span class="quest-total">{{ quests.length }} total</span>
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

          <div v-else class="quest-list">
            <article
              v-for="{ quest, depth } in questRows"
              :key="quest.id"
              class="quest-card"
              :class="`is-${quest.status}`"
              :style="{ marginInlineStart: `${Math.min(depth, 4) * 1.1}rem` }"
            >
              <div class="quest-card-heading">
                <div>
                  <div class="quest-labels">
                    <span class="type-label">{{ displayType(quest.type) }}</span>
                    <span class="size-label">{{ quest.size === 'large' ? 'Large' : 'Small' }}</span>
                    <span class="status-label">{{ displayStatus(quest.status) }}</span>
                  </div>
                  <h3>{{ quest.title }}</h3>
                </div>
                <time v-if="quest.dueDate" class="due-date" :datetime="quest.dueDate">
                  Due {{ quest.dueDate }}
                </time>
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

              <label
                v-if="quest.checklist.length === 0 && !hasChildren(quest.id)"
                class="manual-progress"
                :for="`manual-progress-${quest.id}`"
              >
                Manual progress (%)
                <input
                  :id="`manual-progress-${quest.id}`"
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  :value="quest.manualProgress ?? ''"
                  :disabled="!isReady || quest.status === 'archived'"
                  @change="handleManualProgressChange(quest.id, $event)"
                />
              </label>

              <div class="quest-actions">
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
              </div>
            </article>
          </div>
        </section>

        <aside class="create-panel">
          <p class="eyebrow">START SOMETHING</p>
          <h2>Create a quest</h2>
          <form class="quest-form" @submit.prevent="submitQuest">
            <label for="quest-title">Quest title</label>
            <input id="quest-title" v-model="form.title" type="text" maxlength="120" required :disabled="!isReady" />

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
              <option
                v-for="quest in quests.filter((candidate) => candidate.status !== 'archived')"
                :key="quest.id"
                :value="quest.id"
              >
                {{ quest.title }}
              </option>
            </select>

            <fieldset class="prerequisite-field">
              <legend>Prerequisites <span class="optional">(optional)</span></legend>
              <p class="field-help">All selected quests must be complete before this quest can activate.</p>
              <div class="prerequisite-options">
                <label
                  v-for="quest in quests.filter((candidate) => candidate.status !== 'archived')"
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
                <span v-if="quests.filter((quest) => quest.status !== 'archived').length === 0" class="field-help">
                  Add another quest first to create a quest chain.
                </span>
              </div>
            </fieldset>

            <label for="quest-due-date">Due date <span class="optional">(optional)</span></label>
            <input id="quest-due-date" v-model="form.dueDate" type="date" :disabled="!isReady" />

            <label for="quest-checklist">Checklist <span class="optional">(one item per line)</span></label>
            <textarea
              id="quest-checklist"
              v-model="form.checklistText"
              rows="3"
              placeholder="Break the quest into achievable steps"
              :disabled="!isReady"
            />

            <template v-if="checklistTitles.length === 0">
              <label for="new-manual-progress">
                Manual progress <span class="optional">(optional, 0–100%)</span>
              </label>
              <input
                id="new-manual-progress"
                v-model="form.manualProgress"
                type="number"
                min="0"
                max="100"
                step="1"
                placeholder="0"
                :disabled="!isReady"
              />
            </template>

            <button class="button button-primary create-button" type="submit" :disabled="!isReady">
              Add quest
            </button>
            <p class="form-footnote">New quests start planned. Activate them when you're ready.</p>
          </form>
        </aside>
      </div>
    </main>

    <footer class="app-footer" aria-label="Application feedback and version">
      <nav class="feedback-links" aria-label="Feedback">
        <a
          :href="bugReportUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          Report a bug
        </a>
        <a
          href="https://github.com/wang429/goal-quest/issues/new?template=feature_request.yml"
          target="_blank"
          rel="noopener noreferrer"
        >
          Request a feature
        </a>
      </nav>
      <div class="build-info">
        <span>v{{ appVersion }}</span>
        <span aria-hidden="true">·</span>
        <span>{{ buildLabel }}</span>
      </div>
    </footer>
  </div>
</template>
