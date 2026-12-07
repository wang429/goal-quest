import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getDependencyConflicts } from '../../domain/quest'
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
})
