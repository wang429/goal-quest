import type { Quest } from '../domain/quest'

export interface SummaryEntry {
  quest: Quest
  progress: string | null
  children: SummaryEntry[]
}
