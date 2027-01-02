import { describe, expect, it } from 'vitest'
import {
  getActivationAvailability,
  getDependencyConflicts,
  getQuestProgress,
  getUnlockedFollowUps,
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

  it('allows a Main Quest subquest to activate under an active Main Quest', () => {
    const quests = [
      makeQuest({ id: 'main', type: 'main', status: 'active' }),
      makeQuest({ id: 'child', parentId: 'main', type: 'side' }),
      makeQuest({ id: 'sub-main', type: 'main', parentId: 'main' }),
      makeQuest({ id: 'nested-main', type: 'main', parentId: 'child' }),
    ]

    expect(getActivationAvailability('sub-main', quests)).toEqual({ canActivate: true })
    expect(getActivationAvailability('nested-main', quests)).toEqual({ canActivate: true })
  })

  it('still limits Main Quest subquests without an active Main Quest ancestor', () => {
    const quests = [
      makeQuest({ id: 'active-main', type: 'main', status: 'active' }),
      makeQuest({ id: 'planned-main', type: 'main' }),
      makeQuest({ id: 'sub-main', type: 'main', parentId: 'planned-main' }),
    ]

    expect(getActivationAvailability('sub-main', quests)).toEqual({
      canActivate: false,
      reason: 'main-limit',
    })
  })

  it('enforces total, Main, and Major active limits', () => {
    const totalLimitQuests = Array.from({ length: QUEST_LIMITS.activeTotal }, (_, index) =>
      makeQuest({ id: `active-${index}`, status: 'active' }),
    )
    expect(
      getActivationAvailability('new-side', [...totalLimitQuests, makeQuest({ id: 'new-side' })]),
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

describe('getUnlockedFollowUps', () => {
  it('returns planned follow-ups whose prerequisites are all completed', () => {
    const quests = [
      makeQuest({ id: 'done', status: 'completed' }),
      makeQuest({ id: 'other-done', status: 'completed' }),
      makeQuest({ id: 'waiting', status: 'active' }),
      makeQuest({ id: 'ready', prerequisiteIds: ['done', 'other-done'] }),
      makeQuest({ id: 'not-ready', prerequisiteIds: ['done', 'waiting'] }),
      makeQuest({ id: 'unrelated' }),
      makeQuest({ id: 'already-active', status: 'active', prerequisiteIds: ['done'] }),
      makeQuest({ id: 'archived', status: 'archived', prerequisiteIds: ['done'] }),
    ]

    expect(getUnlockedFollowUps('done', quests).map((quest) => quest.id)).toEqual(['ready'])
  })
})

describe('validateQuestCollection', () => {
  it('accepts small, medium, and large quest sizes', () => {
    const quests = (['small', 'medium', 'large'] as const).map((size, index) =>
      makeQuest({ id: `quest-${index}`, size }),
    )
    expect(validateQuestCollection(quests)).toEqual([])
  })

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
