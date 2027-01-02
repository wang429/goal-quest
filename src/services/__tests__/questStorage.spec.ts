import { describe, expect, it } from 'vitest'
import { makeQuest } from '../../domain/__tests__/questFixtures'
import {
  QuestStorageError,
  loadQuests,
  parseQuestData,
  saveQuests,
  serializeQuestData,
} from '../questStorage'

class MemoryStorage {
  private readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

describe('questStorage', () => {
  it('returns an empty collection when no saved data exists', () => {
    expect(loadQuests(new MemoryStorage())).toEqual([])
  })

  it('round-trips quests in a versioned document', () => {
    const storage = new MemoryStorage()
    const quests = [makeQuest({ id: 'quest-1', size: 'medium' })]

    saveQuests(storage, quests)

    expect(loadQuests(storage)).toEqual(quests)
    expect(parseQuestData(serializeQuestData(quests))).toEqual(quests)
    expect(JSON.parse(serializeQuestData(quests))).toMatchObject({ version: 1, quests })
  })

  it('rejects unknown quest sizes', () => {
    const storage = new MemoryStorage()
    storage.setItem(
      'goal-quest:data',
      JSON.stringify({ version: 1, quests: [{ ...makeQuest(), size: 'huge' }] }),
    )

    expect(() => loadQuests(storage)).toThrowError(
      expect.objectContaining({ code: 'invalid-data' }),
    )
  })

  it('accepts optional text fields and rejects non-string values', () => {
    const storage = new MemoryStorage()
    const quest = makeQuest({ description: 'Quest context', notes: 'A progress note' })
    saveQuests(storage, [quest])
    expect(loadQuests(storage)).toEqual([quest])

    for (const field of ['description', 'notes'] as const) {
      storage.setItem(
        'goal-quest:data',
        JSON.stringify({ version: 1, quests: [{ ...makeQuest(), [field]: 42 }] }),
      )
      expect(() => loadQuests(storage)).toThrowError(
        expect.objectContaining({ code: 'invalid-data' }),
      )
    }
  })

  it('reports corrupt JSON without replacing it with empty data', () => {
    const storage = new MemoryStorage()
    storage.setItem('goal-quest:data', '{')

    expect(() => loadQuests(storage)).toThrowError(
      expect.objectContaining({ code: 'invalid-json' }),
    )
  })

  it('rejects unsupported storage versions', () => {
    const storage = new MemoryStorage()
    storage.setItem('goal-quest:data', JSON.stringify({ version: 2, quests: [] }))

    expect(() => loadQuests(storage)).toThrowError(
      expect.objectContaining({ code: 'unsupported-version' }),
    )
  })

  it('rejects malformed or inconsistent backup documents', () => {
    expect(() => parseQuestData('{')).toThrowError(
      expect.objectContaining({ code: 'invalid-json' }),
    )
    expect(() => parseQuestData(JSON.stringify({ version: 2, quests: [] }))).toThrowError(
      expect.objectContaining({ code: 'unsupported-version' }),
    )
    expect(() =>
      parseQuestData(
        JSON.stringify({
          version: 1,
          quests: [makeQuest({ id: 'child', parentId: 'missing-parent' })],
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: 'invalid-data' }))
  })

  it('rejects structurally valid but inconsistent quest graphs', () => {
    const storage = new MemoryStorage()
    const quest = makeQuest({ id: 'child', parentId: 'missing-parent' })
    storage.setItem('goal-quest:data', JSON.stringify({ version: 1, quests: [quest] }))

    expect(() => loadQuests(storage)).toThrowError(
      expect.objectContaining({ code: 'invalid-data' }),
    )
  })

  it('surfaces storage read and write failures', () => {
    const failingStorage = {
      getItem() {
        throw new Error('read failure')
      },
      setItem() {
        throw new Error('write failure')
      },
    }

    expect(() => loadQuests(failingStorage)).toThrowError(
      expect.objectContaining({ code: 'read-failed' }),
    )
    expect(() => saveQuests(failingStorage, [makeQuest()])).toThrowError(
      expect.objectContaining({ code: 'write-failed' }),
    )
  })

  it('rejects invalid data before saving', () => {
    expect(() =>
      saveQuests(new MemoryStorage(), [makeQuest({ manualProgress: 120 })]),
    ).toThrowError(QuestStorageError)
  })
})
