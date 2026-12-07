import { describe, expect, it } from 'vitest'
import {
  getActivationAvailability,
  getDependencyConflicts,
  getQuestProgress,
  QUEST_LIMITS,
  validateQuestCollection,
  type Quest,
} from '../quest'

function makeQuest(overrides: Partial<Quest> = {}): Quest {
  return {
    id: 'quest-1',
    title: 'Quest',
    type: 'side',
    size: 'small',
    parentId: null,
    prerequisiteIds: [],
    status: 'planned',
    checklist: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('getQuestProgress', () => {
  it('reports direct child and checklist progress separately', () => {
    const parent = makeQuest({
      id: 'parent',
      manualProgress: 70,
      checklist: [
        { id: 'step-1', title: 'First step', completed: true },
        { id: 'step-2', title: 'Second step', completed: false },
      ],
    })
    const quests = [
      parent,
      makeQuest({ id: 'child-1', parentId: 'parent', status: 'completed' }),
      makeQuest({ id: 'child-2', parentId: 'parent', status: 'active' }),
      makeQuest({ id: 'grandchild', parentId: 'child-1', status: 'completed' }),
    ]

    expect(getQuestProgress('parent', quests)).toEqual([
      { kind: 'children', completed: 1, total: 2 },
      { kind: 'checklist', completed: 1, total: 2 },
    ])
  })

  it('uses manual progress only when the quest has no children or checklist items', () => {
    expect(getQuestProgress('quest-1', [makeQuest({ manualProgress: 35 })])).toEqual([
      { kind: 'manual', percentage: 35 },
    ])
    expect(getQuestProgress('missing', [])).toBeUndefined()
  })
})

describe('getActivationAvailability', () => {
  it('requires every prerequisite to be completed', () => {
    const quest = makeQuest({
      id: 'next',
      prerequisiteIds: ['done', 'still-active'],
    })
    const quests = [
      quest,
      makeQuest({ id: 'done', status: 'completed' }),
      makeQuest({ id: 'still-active', status: 'active' }),
    ]

    expect(getActivationAvailability('next', quests)).toEqual({
      canActivate: false,
      reason: 'prerequisites-incomplete',
      prerequisiteIds: ['still-active'],
    })
  })

  it('enforces total, Main, and Major active limits', () => {
    const totalLimitQuests = Array.from({ length: QUEST_LIMITS.activeTotal }, (_, index) =>
      makeQuest({ id: `active-${index}`, status: 'active' }),
    )
    expect(
      getActivationAvailability('new-side', [
        ...totalLimitQuests,
        makeQuest({ id: 'new-side' }),
      ]),
    ).toEqual({ canActivate: false, reason: 'active-limit' })

    const oneActiveMain = makeQuest({ id: 'active-main', type: 'main', status: 'active' })
    expect(
      getActivationAvailability('new-main', [
        oneActiveMain,
        makeQuest({ id: 'new-main', type: 'main' }),
      ]),
    ).toEqual({ canActivate: false, reason: 'main-limit' })

    const activeMajors = Array.from({ length: QUEST_LIMITS.activeMajor }, (_, index) =>
      makeQuest({ id: `major-${index}`, type: 'major', status: 'active' }),
    )
    expect(
      getActivationAvailability('new-major', [
        ...activeMajors,
        makeQuest({ id: 'new-major', type: 'major' }),
      ]),
    ).toEqual({ canActivate: false, reason: 'major-limit' })
  })
})

describe('dependency conflicts', () => {
  it('reports active quests whose prerequisites were reopened without changing their status', () => {
    const dependent = makeQuest({
      id: 'dependent',
      status: 'active',
      prerequisiteIds: ['prerequisite'],
    })
    const prerequisite = makeQuest({ id: 'prerequisite', status: 'active' })

    expect(getDependencyConflicts([dependent, prerequisite])).toEqual([
      { questId: 'dependent', prerequisiteIds: ['prerequisite'] },
    ])
    expect(dependent.status).toBe('active')
  })
})

describe('validateQuestCollection', () => {
  it('reports missing references and parent or prerequisite cycles', () => {
    const quests = [
      makeQuest({ id: 'first', parentId: 'second', prerequisiteIds: ['second', 'missing'] }),
      makeQuest({ id: 'second', parentId: 'first', prerequisiteIds: ['first'] }),
    ]

    expect(validateQuestCollection(quests)).toEqual(
      expect.arrayContaining([
        { code: 'missing-prerequisite', questId: 'first', relatedId: 'missing' },
        { code: 'parent-cycle', questId: 'first' },
        { code: 'parent-cycle', questId: 'second' },
        { code: 'prerequisite-cycle', questId: 'first' },
        { code: 'prerequisite-cycle', questId: 'second' },
      ]),
    )
  })

  it('rejects manual progress outside the 0–100 range', () => {
    expect(validateQuestCollection([makeQuest({ manualProgress: 101 })])).toContainEqual({
      code: 'invalid-quest',
      questId: 'quest-1',
    })
  })
})
