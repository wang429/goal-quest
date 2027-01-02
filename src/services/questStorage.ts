import { validateQuestCollection, type Quest } from '../domain/quest'

const STORAGE_KEY = 'goal-quest:data'
const STORAGE_VERSION = 1

type QuestStorageErrorCode =
  | 'unavailable'
  | 'read-failed'
  | 'write-failed'
  | 'invalid-json'
  | 'invalid-data'
  | 'unsupported-version'

export class QuestStorageError extends Error {
  constructor(
    readonly code: QuestStorageErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'QuestStorageError'
  }
}

export function getBrowserStorage(): Storage {
  if (typeof window === 'undefined') {
    throw new QuestStorageError('unavailable', 'Browser storage is not available.')
  }

  try {
    return window.localStorage
  } catch {
    throw new QuestStorageError('unavailable', 'Browser storage is not available.')
  }
}

export function loadQuests(storage: Pick<Storage, 'getItem'>): Quest[] {
  let serialized: string | null
  try {
    serialized = storage.getItem(STORAGE_KEY)
  } catch {
    throw new QuestStorageError('read-failed', 'Could not read saved quests from this browser.')
  }

  if (serialized === null) return []

  return parseQuestData(serialized)
}

export function parseQuestData(serialized: string): Quest[] {
  let value: unknown
  try {
    value = JSON.parse(serialized)
  } catch {
    throw new QuestStorageError('invalid-json', 'Saved quest data is not valid JSON.')
  }

  if (!isRecord(value) || !Number.isInteger(value.version) || !Array.isArray(value.quests)) {
    throw new QuestStorageError('invalid-data', 'Saved quest data has an invalid format.')
  }
  if (value.version !== STORAGE_VERSION) {
    throw new QuestStorageError(
      'unsupported-version',
      `Saved quest data version ${String(value.version)} is not supported.`,
    )
  }
  if (!value.quests.every(isQuest)) {
    throw new QuestStorageError('invalid-data', 'Saved quest data contains an invalid quest.')
  }

  const quests = value.quests
  const issues = validateQuestCollection(quests)
  if (issues.length > 0) {
    throw new QuestStorageError(
      'invalid-data',
      `Saved quest data is inconsistent (${issues.map((issue) => issue.code).join(', ')}).`,
    )
  }

  return quests
}

export function serializeQuestData(quests: readonly Quest[]): string {
  return serializeQuests(quests, 'Quest data is invalid and could not be exported.')
}

function serializeQuests(quests: readonly Quest[], invalidDataMessage: string): string {
  const issues = validateQuestCollection(quests)
  if (issues.length > 0 || !quests.every(isQuest)) {
    throw new QuestStorageError('invalid-data', invalidDataMessage)
  }

  try {
    return JSON.stringify({ version: STORAGE_VERSION, quests }, null, 2)
  } catch {
    throw new QuestStorageError('invalid-data', 'Quest data could not be serialized.')
  }
}

export function saveQuests(storage: Pick<Storage, 'setItem'>, quests: readonly Quest[]): void {
  const serialized = serializeQuests(quests, 'Quest data is invalid and was not saved.')

  try {
    storage.setItem(STORAGE_KEY, serialized)
  } catch {
    throw new QuestStorageError(
      'write-failed',
      'Could not save quests. Browser storage may be full or unavailable.',
    )
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isQuest(value: unknown): value is Quest {
  if (!isRecord(value)) return false

  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    (value.type === 'main' || value.type === 'major' || value.type === 'side') &&
    (value.size === 'small' || value.size === 'medium' || value.size === 'large') &&
    (value.parentId === null || typeof value.parentId === 'string') &&
    Array.isArray(value.prerequisiteIds) &&
    value.prerequisiteIds.every((id) => typeof id === 'string') &&
    (value.status === 'planned' ||
      value.status === 'active' ||
      value.status === 'completed' ||
      value.status === 'archived') &&
    (value.description === undefined || typeof value.description === 'string') &&
    (value.notes === undefined || typeof value.notes === 'string') &&
    (value.dueDate === undefined || typeof value.dueDate === 'string') &&
    (value.manualProgress === undefined || typeof value.manualProgress === 'number') &&
    Array.isArray(value.checklist) &&
    value.checklist.every(isChecklistItem) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  )
}

function isChecklistItem(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.completed === 'boolean'
  )
}
