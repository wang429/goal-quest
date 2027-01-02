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
    vi.stubGlobal('crypto', {
      randomUUID: vi
        .fn<() => string>()
        .mockReturnValueOnce('quest-1')
        .mockReturnValueOnce('item-1'),
    })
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
        description: '  A goal worth pursuing  ',
        notes: '  First note  ',
        checklistTitles: ['Choose a book'],
      }),
    ).toBe(true)
    expect(store.quests.value[0]).toMatchObject({
      id: 'quest-1',
      title: 'Read more',
      status: 'planned',
      description: 'A goal worth pursuing',
      notes: 'First note',
      checklist: [{ id: 'item-1', title: 'Choose a book', completed: false }],
    })
    expect(useQuests().quests.value).toEqual(store.quests.value)
  })

  it('replaces quests from a validated backup without changing saved data on failure', () => {
    const originalQuest = makeQuest({ id: 'existing', title: 'Existing quest' })
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [originalQuest] }),
    )
    const store = useQuests()
    const restoredQuest = makeQuest({ id: 'restored', title: 'Restored quest' })

    expect(store.replaceQuests([restoredQuest])).toBe(true)
    expect(store.quests.value).toEqual([restoredQuest])
    expect(useQuests().quests.value).toEqual([restoredQuest])

    expect(store.replaceQuests([{ ...restoredQuest, manualProgress: 120 }])).toBe(false)
    expect(store.quests.value).toEqual([restoredQuest])
    expect(useQuests().quests.value).toEqual([restoredQuest])
    expect(store.error.value).toBe('Quest data is invalid and was not saved.')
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

  it('reorders quests within a status and persists the new order', () => {
    const quests = [
      makeQuest({ id: 'first', title: 'First', status: 'active' }),
      makeQuest({ id: 'second', title: 'Second', status: 'active' }),
      makeQuest({ id: 'third', title: 'Third', status: 'active' }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.moveQuest('third', 'active', 'first', 'before')).toBe(true)
    expect(store.quests.value.map((quest) => quest.id)).toEqual(['third', 'first', 'second'])
    expect(useQuests().quests.value.map((quest) => quest.id)).toEqual(['third', 'first', 'second'])
  })

  it('changes status and order together when moving into a status group', () => {
    const quests = [
      makeQuest({ id: 'planned', title: 'Planned' }),
      makeQuest({ id: 'active', title: 'Active', status: 'active' }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.moveQuest('planned', 'active', 'active', 'before')).toBe(true)
    expect(store.quests.value.map((quest) => [quest.id, quest.status])).toEqual([
      ['planned', 'active'],
      ['active', 'active'],
    ])
    expect(useQuests().quests.value).toEqual(store.quests.value)
  })

  it('allows a Main Quest subquest to activate under the active Main Quest', () => {
    const quests = [
      makeQuest({ id: 'main', title: 'Main', type: 'main', status: 'active' }),
      makeQuest({ id: 'sub-main', title: 'Sub main', type: 'main', parentId: 'main' }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.setQuestStatus('sub-main', 'active')).toBe(true)
    expect(store.quests.value.find((quest) => quest.id === 'sub-main')?.status).toBe('active')
  })

  it('allows changing an active Main Quest subquest to Main Quest', () => {
    const quests = [
      makeQuest({ id: 'main', title: 'Main', type: 'main', status: 'active' }),
      makeQuest({
        id: 'child',
        title: 'Child',
        type: 'side',
        status: 'active',
        parentId: 'main',
      }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(
      store.updateQuest('child', {
        title: 'Child',
        type: 'main',
        size: 'small',
        parentId: 'main',
        prerequisiteIds: [],
        checklistTitles: [],
      }),
    ).toBe(true)
    expect(store.quests.value.find((quest) => quest.id === 'child')?.type).toBe('main')
  })

  it('rejects a drag into active when activation requirements are not met', () => {
    const quests = [
      makeQuest({ id: 'active-main', type: 'main', status: 'active' }),
      makeQuest({ id: 'planned-main', type: 'main' }),
    ]
    browserStorage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests }))
    const store = useQuests()

    expect(store.moveQuest('planned-main', 'active')).toBe(false)
    expect(store.quests.value.find((quest) => quest.id === 'planned-main')?.status).toBe('planned')
    expect(store.error.value).toBe('Only one Main Quest can be active at a time.')
  })

  it('does not overwrite malformed saved data or allow edits when loading fails', () => {
    browserStorage.setItem('goal-quest:data', '{')
    const store = useQuests()

    expect(store.isReady.value).toBe(false)
    expect(
      store.createQuest({
        title: 'Keep my data',
        type: 'side',
        size: 'small',
        parentId: null,
        prerequisiteIds: [],
        checklistTitles: [],
      }),
    ).toBe(false)
    expect(browserStorage.getItem('goal-quest:data')).toBe('{')
  })

  it('updates quest details without changing its identity, status, or completed checklist items', () => {
    const originalQuest = makeQuest({
      id: 'quest-1',
      title: 'Read',
      type: 'side',
      status: 'active',
      description: 'Old description',
      notes: 'Old notes',
      dueDate: '2026-01-15',
      manualProgress: 20,
      checklist: [{ id: 'item-1', title: 'Choose a book', completed: true }],
    })
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [originalQuest] }),
    )
    const store = useQuests()

    expect(
      store.updateQuest('quest-1', {
        title: 'Read more',
        type: 'main',
        size: 'large',
        parentId: null,
        prerequisiteIds: [],
        description: '  A more helpful description  ',
        notes: '  Progress note  ',
        dueDate: '2026-02-01',
        checklistTitles: ['Choose a book'],
      }),
    ).toBe(true)

    expect(store.quests.value[0]).toMatchObject({
      id: 'quest-1',
      title: 'Read more',
      type: 'main',
      size: 'large',
      status: 'active',
      description: 'A more helpful description',
      notes: 'Progress note',
      dueDate: '2026-02-01',
      checklist: [{ id: 'item-1', title: 'Choose a book', completed: true }],
    })
    expect(store.quests.value[0]?.manualProgress).toBeUndefined()
    expect(useQuests().quests.value).toEqual(store.quests.value)
  })

  it('prevents checklist and progress changes on completed quests', () => {
    const checklistQuest = makeQuest({
      id: 'completed-checklist',
      status: 'completed',
      checklist: [{ id: 'item-1', title: 'First step', completed: false }],
    })
    const progressQuest = makeQuest({
      id: 'completed-progress',
      status: 'completed',
      manualProgress: 35,
    })
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [checklistQuest, progressQuest] }),
    )
    const store = useQuests()

    expect(store.toggleChecklistItem('completed-checklist', 'item-1')).toBe(false)
    expect(store.setManualProgress('completed-progress', 80)).toBe(false)
    expect(store.error.value).toBe('Reopen this quest before updating its checklist or progress.')

    expect(
      store.updateQuest('completed-checklist', {
        title: 'Checklist quest',
        type: 'side',
        size: 'small',
        parentId: null,
        prerequisiteIds: [],
        checklistTitles: ['Changed step'],
      }),
    ).toBe(true)
    expect(
      store.updateQuest('completed-progress', {
        title: 'Progress quest',
        type: 'side',
        size: 'small',
        parentId: null,
        prerequisiteIds: [],
        checklistTitles: [],
        manualProgress: 80,
      }),
    ).toBe(true)

    expect(
      store.quests.value.find((quest) => quest.id === 'completed-checklist')?.checklist,
    ).toEqual(checklistQuest.checklist)
    expect(
      store.quests.value.find((quest) => quest.id === 'completed-progress')?.manualProgress,
    ).toBe(35)
  })

  it('updates notes separately without changing other quest fields', () => {
    const originalQuest = makeQuest({
      id: 'quest-1',
      title: 'Keep this quest',
      status: 'active',
      description: 'Quest context',
      notes: 'Previous note',
      dueDate: '2026-02-01',
    })
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [originalQuest] }),
    )
    const store = useQuests()

    expect(store.updateQuestNotes('quest-1', '  A new note  ')).toBe(true)
    expect(store.quests.value[0]).toMatchObject({
      title: 'Keep this quest',
      status: 'active',
      description: 'Quest context',
      notes: 'A new note',
      dueDate: '2026-02-01',
    })

    expect(store.updateQuestNotes('quest-1', '   ')).toBe(true)
    expect(store.quests.value[0]?.notes).toBeUndefined()
    expect(store.quests.value[0]?.description).toBe('Quest context')
    expect(useQuests().quests.value[0]?.notes).toBeUndefined()
    expect(store.updateQuestNotes('missing-quest', 'A note')).toBe(false)
    expect(store.error.value).toBe('This quest could not be found.')
  })

  it('does not save an edit with a blank title', () => {
    const originalQuest = makeQuest({ id: 'quest-1', title: 'Keep this title' })
    browserStorage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [originalQuest] }),
    )
    const store = useQuests()

    expect(
      store.updateQuest('quest-1', {
        title: '   ',
        type: 'side',
        size: 'small',
        parentId: null,
        prerequisiteIds: [],
        checklistTitles: [],
      }),
    ).toBe(false)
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

    expect(
      store.updateQuest('edited', {
        title: 'Edited',
        type: 'side',
        size: 'small',
        parentId: 'parent',
        prerequisiteIds: ['prerequisite'],
        checklistTitles: [],
      }),
    ).toBe(true)
    expect(store.quests.value.find((quest) => quest.id === 'edited')).toMatchObject({
      parentId: 'parent',
      prerequisiteIds: ['prerequisite'],
    })

    expect(
      store.updateQuest('parent', {
        title: 'Parent',
        type: 'side',
        size: 'small',
        parentId: 'edited',
        prerequisiteIds: [],
        checklistTitles: [],
      }),
    ).toBe(false)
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

    expect(
      store.updateQuest('active-side', {
        title: 'Quest',
        type: 'main',
        size: 'small',
        parentId: null,
        prerequisiteIds: [],
        checklistTitles: [],
      }),
    ).toBe(false)
    expect(store.error.value).toBe('Only one Main Quest can be active at a time.')

    expect(
      store.updateQuest('active-side', {
        title: 'Quest',
        type: 'major',
        size: 'small',
        parentId: null,
        prerequisiteIds: [],
        checklistTitles: [],
      }),
    ).toBe(false)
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
    expect(store.quests.value.find((quest) => quest.id === 'dependent')?.prerequisiteIds).toEqual(
      [],
    )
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

  it.each(['planned', 'active', 'completed', 'archived'] as const)(
    'permanently deletes a %s quest',
    (status) => {
      browserStorage.setItem(
        'goal-quest:data',
        JSON.stringify({ version: 1, quests: [makeQuest({ id: 'target', status })] }),
      )
      const store = useQuests()

      expect(store.deleteQuest('target', 'promote')).toBe(true)
      expect(store.quests.value).toEqual([])
    },
  )
})
