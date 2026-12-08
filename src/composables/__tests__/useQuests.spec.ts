import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getDependencyConflicts, QUEST_LIMITS } from '../../domain/quest'
import { makeQuest } from '../../domain/__tests__/questFixtures'
import { useQuests } from '../useQuests'

class MemoryStorage {
  private readonly values = new Map<string, string>()

  clear(): void {
    this.values.clear()
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

describe('useQuests', () => {
  let browserStorage: MemoryStorage

  beforeEach(() => {
    browserStorage = new MemoryStorage()
    Object.defineProperty(window, 'localStorage', { value: browserStorage, configurable: true })
    vi.stubGlobal(
      'crypto',
      {
        randomUUID: vi.fn().mockReturnValueOnce('quest-1').mockReturnValueOnce('item-1'),
      },
    )
  })

  it('creates and persists quests with checklist items', () => {
    const store = useQuests()

    expect(
      store.createQuest({
        title: 'Read more',
        type: 'main',
        size: 'large',
        parentId: null,
        prerequisiteIds: [],
        checklistTitles: ['Choose a book'],
      }),
    ).toBe(true)
    expect(store.quests.value[0]).toMatchObject({
      id: 'quest-1',
      title: 'Read more',
      status: 'planned',
      checklist: [{ id: 'item-1', title: 'Choose a book', completed: false }],
    })
    expect(useQuests().quests.value).toEqual(store.quests.value)
  })

  it('preserves active dependent quests and reports reopened prerequisites', () => {
    const store = useQuests()
    store.createQuest({
      title: 'Prepare',
      type: 'side',
      size: 'small',
      parentId: null,
      prerequisiteIds: [],
      checklistTitles: [],
    })
    const prerequisiteId = store.quests.value[0]!.id
    store.createQuest({
      title: 'Begin',
      type: 'side',
      size: 'small',
      parentId: null,
      prerequisiteIds: [prerequisiteId],
      checklistTitles: [],
    })
    const dependentId = store.quests.value[1]!.id

    store.setQuestStatus(prerequisiteId, 'active')
    store.setQuestStatus(prerequisiteId, 'completed')
    expect(store.setQuestStatus(dependentId, 'active')).toBe(true)
    expect(store.setQuestStatus(prerequisiteId, 'planned')).toBe(true)

    expect(store.quests.value.find((quest) => quest.id === dependentId)?.status).toBe('active')
    expect(getDependencyConflicts(store.quests.value)).toEqual([
      { questId: dependentId, prerequisiteIds: [prerequisiteId] },
    ])
  })

  it('does not overwrite malformed saved data or allow edits when loading fails', () => {
    browserStorage.setItem('goal-quest:data', '{')
    const store = useQuests()

    expect(store.isReady.value).toBe(false)
    expect(store.createQuest({
      title: 'Keep my data',
      type: 'side',
      size: 'small',
      parentId: null,
      prerequisiteIds: [],
      checklistTitles: [],
    })).toBe(false)
    expect(browserStorage.getItem('goal-quest:data')).toBe('{')
  })

  it('updates quest details without changing its identity, status, or completed checklist items', () => {
    const originalQuest = makeQuest({
      id: 'quest-1',
      title: 'Read',
      type: 'side',
      status: 'active',
      dueDate: '2026-01-15',
      manualProgress: 20,
      checklist: [{ id: 'item-1', title: 'Choose a book', completed: true }],
    })
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [originalQuest] }),
    )
    const store = useQuests()

    expect(store.updateQuest('quest-1', {
      title: 'Read more',
      type: 'main',
      size: 'large',
      parentId: null,
      prerequisiteIds: [],
      dueDate: '2026-02-01',
      checklistTitles: ['Choose a book'],
    })).toBe(true)

    expect(store.quests.value[0]).toMatchObject({
      id: 'quest-1',
      title: 'Read more',
      type: 'main',
      size: 'large',
      status: 'active',
      dueDate: '2026-02-01',
      checklist: [{ id: 'item-1', title: 'Choose a book', completed: true }],
    })
    expect(store.quests.value[0]?.manualProgress).toBeUndefined()
    expect(useQuests().quests.value).toEqual(store.quests.value)
  })

  it('does not save an edit with a blank title', () => {
    const originalQuest = makeQuest({ id: 'quest-1', title: 'Keep this title' })
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [originalQuest] }),
    )
    const store = useQuests()

    expect(store.updateQuest('quest-1', {
      title: '   ',
      type: 'side',
      size: 'small',
      parentId: null,
      prerequisiteIds: [],
      checklistTitles: [],
    })).toBe(false)
    expect(store.quests.value[0]?.title).toBe('Keep this title')
    expect(store.error.value).toBe('Enter a quest title.')
  })

  it('updates parent and prerequisite links while rejecting a hierarchy cycle', () => {
    const quests = [
      makeQuest({ id: 'parent', title: 'Parent' }),
      makeQuest({ id: 'prerequisite', title: 'Prerequisite', status: 'completed' }),
      makeQuest({ id: 'edited', title: 'Edited' }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.updateQuest('edited', {
      title: 'Edited',
      type: 'side',
      size: 'small',
      parentId: 'parent',
      prerequisiteIds: ['prerequisite'],
      checklistTitles: [],
    })).toBe(true)
    expect(store.quests.value.find((quest) => quest.id === 'edited')).toMatchObject({
      parentId: 'parent',
      prerequisiteIds: ['prerequisite'],
    })

    expect(store.updateQuest('parent', {
      title: 'Parent',
      type: 'side',
      size: 'small',
      parentId: 'edited',
      prerequisiteIds: [],
      checklistTitles: [],
    })).toBe(false)
    expect(store.quests.value.find((quest) => quest.id === 'parent')?.parentId).toBeNull()
  })

  it('keeps active Main and Major quest limits when editing a quest type', () => {
    const quests = [
      makeQuest({ id: 'active-main', type: 'main', status: 'active' }),
      makeQuest({ id: 'active-side', type: 'side', status: 'active' }),
      ...Array.from({ length: QUEST_LIMITS.activeMajor }, (_, index) =>
        makeQuest({ id: `active-major-${index}`, type: 'major', status: 'active' }),
      ),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.updateQuest('active-side', {
      title: 'Quest',
      type: 'main',
      size: 'small',
      parentId: null,
      prerequisiteIds: [],
      checklistTitles: [],
    })).toBe(false)
    expect(store.error.value).toBe('Only one Main Quest can be active at a time.')

    expect(store.updateQuest('active-side', {
      title: 'Quest',
      type: 'major',
      size: 'small',
      parentId: null,
      prerequisiteIds: [],
      checklistTitles: [],
    })).toBe(false)
    expect(store.error.value).toBe('Only three Major Quests can be active at a time.')
    expect(store.quests.value.find((quest) => quest.id === 'active-side')?.type).toBe('side')
  })

  it('promotes subquests and removes prerequisite links when permanently deleting an archived quest', () => {
    const quests = [
      makeQuest({ id: 'root', title: 'Root' }),
      makeQuest({ id: 'archived', title: 'Archived', status: 'archived', parentId: 'root' }),
      makeQuest({
        id: 'child',
        title: 'Child',
        parentId: 'archived',
        prerequisiteIds: ['archived'],
      }),
      makeQuest({ id: 'grandchild', parentId: 'child' }),
      makeQuest({ id: 'dependent', prerequisiteIds: ['archived'] }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.deleteQuest('archived', 'promote')).toBe(true)
    expect(store.quests.value.find((quest) => quest.id === 'archived')).toBeUndefined()
    expect(store.quests.value.find((quest) => quest.id === 'child')).toMatchObject({
      parentId: 'root',
      prerequisiteIds: [],
    })
    expect(store.quests.value.find((quest) => quest.id === 'grandchild')?.parentId).toBe('child')
    expect(store.quests.value.find((quest) => quest.id === 'dependent')?.prerequisiteIds).toEqual([])
    expect(useQuests().quests.value).toEqual(store.quests.value)
  })

  it('deletes all subquests and removes prerequisite links when cascading an archived quest', () => {
    const quests = [
      makeQuest({ id: 'archived', status: 'archived' }),
      makeQuest({ id: 'child', parentId: 'archived' }),
      makeQuest({ id: 'grandchild', parentId: 'child' }),
      makeQuest({ id: 'dependent', prerequisiteIds: ['archived', 'child'] }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.deleteQuest('archived', 'cascade')).toBe(true)
    expect(store.quests.value.map((quest) => quest.id)).toEqual(['dependent'])
    expect(store.quests.value[0]?.prerequisiteIds).toEqual([])
    expect(useQuests().quests.value).toEqual(store.quests.value)
  })

  it('requires a quest to be archived before permanently deleting it', () => {
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [makeQuest({ id: 'planned' })] }),
    )
    const store = useQuests()

    expect(store.deleteQuest('planned', 'promote')).toBe(false)
    expect(store.quests.value.map((quest) => quest.id)).toEqual(['planned'])
    expect(store.error.value).toBe('Archive this quest before permanently deleting it.')
  })
})
