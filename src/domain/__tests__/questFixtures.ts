import type { Quest } from '../quest'

export function makeQuest(overrides: Partial<Quest> = {}): Quest {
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
