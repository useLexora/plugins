import type { WorkspaceApi } from './lexora'

export type RepositoryFileStatus = '' | 'M' | 'A' | 'D' | '?' | 'U'
export type RepositoryAction = { kind: 'stage' | 'unstage' | 'discard', path: string } | { kind: 'stageMany' | 'unstageMany' | 'discardMany', paths: string[] } | { kind: 'commit', message: string }
export type RepositoryActionResult = 'ok' | 'stale' | 'identity' | 'in_progress' | 'policy' | 'cancelled' | 'failed' | 'denied' | 'unsaved'
export interface RepositoryCommit {
  id: string
  message: string
  files: { path: string, status: 'A' | 'M' | 'D', additions: number | null, deletions: number | null }[]
  limited: boolean
}

export interface Changes {
  branch: string
  changes: { path: string, index: RepositoryFileStatus, working: RepositoryFileStatus }[]
  limited: boolean
  stamp: string
}
export interface History {
  branch: string
  commits: { id: string, summary: string, author: string, time: number, labels: string[], parents: string[] }[]
  limited: boolean
}
export type Diff = { before: string, after: string } | 'clean' | 'identical' | 'conflict' | 'binary' | 'large'

export type GitWorkspace = Pick<WorkspaceApi, 'run' | 'stat' | 'readText'>
