<script setup lang="ts">
import type { Quest } from '../domain/quest'
import type { SummaryEntry } from './summaryTypes'

const props = withDefaults(
  defineProps<{
    entry: SummaryEntry
    nested?: boolean
    pendingIds?: ReadonlySet<string>
    completeDisabled?: boolean
  }>(),
  {
    nested: false,
    pendingIds: () => new Set<string>(),
    completeDisabled: false,
  },
)
const emit = defineEmits<{
  select: [quest: Quest]
  complete: [quest: Quest]
}>()

function select(): void {
  emit('select', props.entry.quest)
}

function complete(): void {
  emit('complete', props.entry.quest)
}
</script>

<template>
  <div
    v-if="nested"
    class="summary-child"
    :class="`is-${entry.quest.status}`"
    role="button"
    tabindex="0"
    @click.stop="select"
    @keydown.enter.prevent.stop="select"
    @keydown.space.prevent.stop="select"
  >
    <div class="summary-child-heading">
      <span class="summary-child-title">{{ entry.quest.title }}</span>
      <span class="summary-card-actions">
        <button
          v-if="entry.quest.status === 'active'"
          class="summary-complete-button"
          :class="{ 'is-pending': pendingIds.has(entry.quest.id) }"
          type="button"
          :aria-label="`Mark ${entry.quest.title} complete`"
          :title="`Mark ${entry.quest.title} complete`"
          :disabled="completeDisabled || pendingIds.has(entry.quest.id)"
          @click.stop="complete"
          @keydown.stop
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <path
              d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5Z"
            />
          </svg>
        </button>
      </span>
    </div>
    <p v-if="entry.progress" class="summary-child-progress">{{ entry.progress }}</p>
    <ul v-if="entry.children.length" class="summary-children summary-children-nested">
      <li v-for="child in entry.children" :key="child.quest.id">
        <QuestSummaryNode
          :entry="child"
          nested
          :pending-ids="pendingIds"
          :complete-disabled="completeDisabled"
          @select="emit('select', $event)"
          @complete="emit('complete', $event)"
        />
      </li>
    </ul>
  </div>

  <div
    v-else
    class="summary-card"
    :class="`is-${entry.quest.status}`"
    role="button"
    tabindex="0"
    @click="select"
    @keydown.enter.prevent="select"
    @keydown.space.prevent="select"
  >
    <div class="summary-card-heading">
      <span class="summary-card-title">{{ entry.quest.title }}</span>
      <span class="summary-card-actions">
        <button
          v-if="entry.quest.status === 'active'"
          class="summary-complete-button"
          :class="{ 'is-pending': pendingIds.has(entry.quest.id) }"
          type="button"
          :aria-label="`Mark ${entry.quest.title} complete`"
          :title="`Mark ${entry.quest.title} complete`"
          :disabled="completeDisabled || pendingIds.has(entry.quest.id)"
          @click.stop="complete"
          @keydown.stop
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <path
              d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5Z"
            />
          </svg>
        </button>
      </span>
    </div>
    <p v-if="entry.progress" class="summary-card-progress">{{ entry.progress }}</p>
    <ul v-if="entry.children.length" class="summary-children">
      <li v-for="child in entry.children" :key="child.quest.id">
        <QuestSummaryNode
          :entry="child"
          nested
          :pending-ids="pendingIds"
          :complete-disabled="completeDisabled"
          @select="emit('select', $event)"
          @complete="emit('complete', $event)"
        />
      </li>
    </ul>
  </div>
</template>
