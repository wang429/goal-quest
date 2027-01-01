<script setup lang="ts">
import type { Quest } from '../domain/quest'
import type { SummaryEntry } from './summaryTypes'

const props = withDefaults(defineProps<{ entry: SummaryEntry; nested?: boolean }>(), {
  nested: false,
})
const emit = defineEmits<{ select: [quest: Quest] }>()

function select(): void {
  emit('select', props.entry.quest)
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
    </div>
    <p v-if="entry.progress" class="summary-child-progress">{{ entry.progress }}</p>
    <ul v-if="entry.children.length" class="summary-children summary-children-nested">
      <li v-for="child in entry.children" :key="child.quest.id">
        <QuestSummaryNode :entry="child" nested @select="emit('select', $event)" />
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
    </div>
    <p v-if="entry.progress" class="summary-card-progress">{{ entry.progress }}</p>
    <ul v-if="entry.children.length" class="summary-children">
      <li v-for="child in entry.children" :key="child.quest.id">
        <QuestSummaryNode :entry="child" nested @select="emit('select', $event)" />
      </li>
    </ul>
  </div>
</template>
