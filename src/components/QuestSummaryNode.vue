<script setup lang="ts">
import type { SummaryEntry } from './summaryTypes'

withDefaults(defineProps<{ entry: SummaryEntry; nested?: boolean }>(), { nested: false })
</script>

<template>
  <div v-if="nested" class="summary-child" :class="`is-${entry.quest.status}`">
    <div class="summary-child-heading">
      <span class="summary-child-title">{{ entry.quest.title }}</span>
    </div>
    <p v-if="entry.progress" class="summary-child-progress">{{ entry.progress }}</p>
    <ul v-if="entry.children.length" class="summary-children summary-children-nested">
      <li v-for="child in entry.children" :key="child.quest.id">
        <QuestSummaryNode :entry="child" nested />
      </li>
    </ul>
  </div>

  <div v-else class="summary-card" :class="`is-${entry.quest.status}`">
    <div class="summary-card-heading">
      <span class="summary-card-title">{{ entry.quest.title }}</span>
    </div>
    <p v-if="entry.progress" class="summary-card-progress">{{ entry.progress }}</p>
    <ul v-if="entry.children.length" class="summary-children">
      <li v-for="child in entry.children" :key="child.quest.id">
        <QuestSummaryNode :entry="child" nested />
      </li>
    </ul>
  </div>
</template>
