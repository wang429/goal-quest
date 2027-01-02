<script setup lang="ts">
import { computed } from 'vue'
import type { Quest } from '../domain/quest'

const props = defineProps<{
  quests: readonly Quest[]
  parentId: string
}>()
const emit = defineEmits<{ select: [quest: Quest] }>()

const children = computed(() => props.quests.filter((quest) => quest.parentId === props.parentId))

function hasChildren(quest: Quest): boolean {
  return props.quests.some((candidate) => candidate.parentId === quest.id)
}

function displayStatus(status: Quest['status']): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}
</script>

<template>
  <ul class="subquest-tree">
    <li v-for="quest in children" :key="quest.id">
      <button
        class="subquest-link"
        type="button"
        :class="`is-${quest.status}`"
        @click.stop="emit('select', quest)"
      >
        <span class="subquest-link-title">{{ quest.title }}</span>
        <span class="subquest-status" :class="`is-${quest.status}`">{{
          displayStatus(quest.status)
        }}</span>
      </button>
      <SubquestTree
        v-if="hasChildren(quest)"
        :quests="quests"
        :parent-id="quest.id"
        @select="emit('select', $event)"
      />
    </li>
  </ul>
</template>
