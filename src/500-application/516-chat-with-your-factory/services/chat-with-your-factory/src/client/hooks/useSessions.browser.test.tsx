// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session, UserContext } from '../../shared/types.js'
import { useSessions, type UseSessionsResult } from './useSessions.js'

const continuityMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  assertOwner: vi.fn(),
  purgeExpired: vi.fn(),
  list: vi.fn(),
  saveSession: vi.fn(),
  deleteSession: vi.fn(),
  getMessages: vi.fn(),
  saveMessage: vi.fn(),
  clearAll: vi.fn(),
  logging: {
    Warn: vi.fn(),
    Error: vi.fn(),
  },
}))

vi.mock('../utils/apiFetch.js', () => ({ apiFetch: continuityMocks.apiFetch }))
vi.mock('../storage/indexedDbSessionStore.js', () => ({
  IndexedDbSessionStore: class {
    assertOwner = continuityMocks.assertOwner
    purgeExpired = continuityMocks.purgeExpired
    list = continuityMocks.list
    saveSession = continuityMocks.saveSession
    deleteSession = continuityMocks.deleteSession
    getMessages = continuityMocks.getMessages
    saveMessage = continuityMocks.saveMessage
    clearAll = continuityMocks.clearAll
  },
}))
vi.mock('../../shared/logging.js', () => ({ cleanLogging: continuityMocks.logging }))

const USER: UserContext = {
  userId: 'user-1',
  displayName: 'Test User',
}

function createSession(
  id: string,
  overrides: Partial<Session> = {},
): Session {
  return {
    id,
    userId: 'user-1',
    threadId: `thread-${id}`,
    title: id,
    createdAt: '2026-12-10T10:00:00Z',
    lastActivityAt: '2026-12-10T10:00:00Z',
    status: 'active',
    participants: ['user-1'],
    participantNames: { 'user-1': 'Test User' },
    metadata: {},
    ...overrides,
  }
}

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response
}

let root: Root | undefined
let container: HTMLDivElement | undefined
let latest: UseSessionsResult | undefined

async function flushEffects() {
  await act(async () => {
    for (let index = 0; index < 8; index += 1) {
      await Promise.resolve()
    }
  })
}

async function renderSessions(user: UserContext | null = USER) {
  function Harness({ currentUser }: { currentUser: UserContext | null }) {
    latest = useSessions(currentUser)
    return null
  }

  if (!container) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  }
  act(() => {
    root?.render(<Harness currentUser={user} />)
  })
  await flushEffects()
  if (!latest) throw new Error('useSessions did not render')
  return latest
}

beforeEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  continuityMocks.assertOwner.mockResolvedValue(false)
  continuityMocks.purgeExpired.mockResolvedValue(undefined)
  continuityMocks.list.mockResolvedValue([])
  continuityMocks.getMessages.mockResolvedValue([])
  continuityMocks.saveSession.mockResolvedValue(undefined)
  continuityMocks.saveMessage.mockResolvedValue(undefined)
  continuityMocks.deleteSession.mockResolvedValue(undefined)
  continuityMocks.clearAll.mockResolvedValue(undefined)
})

afterEach(() => {
  if (root) {
    act(() => root?.unmount())
  }
  root = undefined
  container?.remove()
  container = undefined
  latest = undefined
  vi.unstubAllGlobals()
})

describe('useSessions continuity hook', () => {
  it('hydrates local state, resumes cached sessions, and reconciles server state', async () => {
    const resumable = createSession('session-local', {
      resumeToken: 'resume-token',
      title: 'Cached',
    })
    const adopted = createSession('session-local', { title: 'Adopted' })
    const server = createSession('session-server', {
      lastActivityAt: '2026-12-10T11:59:00Z',
    })
    continuityMocks.list.mockResolvedValue([resumable])
    continuityMocks.apiFetch
      .mockResolvedValueOnce(response([server]))
      .mockResolvedValueOnce(response(adopted))

    const result = await renderSessions()

    expect(continuityMocks.assertOwner).toHaveBeenCalledWith('user-1')
    expect(continuityMocks.purgeExpired).toHaveBeenCalledOnce()
    expect(continuityMocks.apiFetch).toHaveBeenNthCalledWith(
      2,
      '/api/sessions/session-local/resume',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(result.sessions.map(session => session.id)).toEqual([
      'session-server',
      'session-local',
    ])
    expect(result.activeSessionId).toBe('session-server')
    expect(result.continuityState).toBe('server-reconciled')
    expect(continuityMocks.saveSession).toHaveBeenCalledWith(adopted)
    expect(continuityMocks.saveSession).toHaveBeenCalledWith(server)
  })

  it('merges transcripts, persists server messages, and falls back locally', async () => {
    continuityMocks.apiFetch
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([
        {
          id: 'message-server',
          role: 'assistant',
          text: 'server',
          timestamp: '2026-12-10T11:00:00Z',
        },
      ]))
      .mockRejectedValueOnce(new Error('offline'))
    continuityMocks.getMessages.mockResolvedValue([
      {
        id: 'message-local',
        role: 'user',
        text: 'local',
        timestamp: '2026-12-10T10:00:00Z',
      },
    ])
    const result = await renderSessions()
    const firstLocal = vi.fn()
    let merged: Awaited<ReturnType<typeof result.loadTranscript>> = []
    await act(async () => {
      merged = await result.loadTranscript('session-1', firstLocal)
    })

    expect(firstLocal).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'message-local' }),
    ])
    expect(merged.map(message => message.id)).toEqual(['message-local', 'message-server'])
    expect(continuityMocks.saveMessage).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({ id: 'message-server' }),
    )

    const fallbackLocal = vi.fn()
    let fallback: Awaited<ReturnType<typeof result.loadTranscript>> = []
    await act(async () => {
      fallback = await result.loadTranscript('session-1', fallbackLocal)
    })
    expect(fallback.map(message => message.id)).toEqual(['message-local'])
    expect(latest?.continuityState).toBe('local-fallback')
  })

  it('creates sessions and surfaces typed participant errors', async () => {
    continuityMocks.apiFetch.mockResolvedValueOnce(response([]))
    const result = await renderSessions()
    const created = createSession('session-created')
    continuityMocks.apiFetch
      .mockResolvedValueOnce(response(created, 201))
      .mockResolvedValueOnce(response({ error: 'Session access denied' }, 403))

    let createdResult: Session | null = null
    await act(async () => {
      createdResult = await result.createSession('chat-1')
    })
    expect(createdResult).toEqual(created)
    expect(latest?.sessions[0]).toEqual(created)
    expect(latest?.activeSessionId).toBe(created.id)

    await act(async () => {
      await expect(result.addParticipant(
        'session-created',
        'user-2',
        'Second User',
      )).rejects.toMatchObject({
        code: 'FORBIDDEN',
        status: 403,
        message: 'Session access denied',
      })
    })
  })

  it('keeps a local fallback after maintenance/server failures and exposes cleanup actions', async () => {
    continuityMocks.assertOwner.mockRejectedValue(new Error('indexeddb blocked'))
    continuityMocks.list.mockRejectedValue(new Error('index unavailable'))
    continuityMocks.apiFetch.mockRejectedValue(new Error('offline'))
    const result = await renderSessions()

    expect(result.sessions).toEqual([])
    expect(result.continuityState).toBe('local-fallback')
    result.persistSession(createSession('not-ready'))
    expect(continuityMocks.saveSession).not.toHaveBeenCalled()

    await act(async () => {
      await result.deleteLocalSession('session-1')
      await result.clearLocalData()
    })
    expect(continuityMocks.deleteSession).toHaveBeenCalledWith('session-1')
    expect(continuityMocks.clearAll).toHaveBeenCalledOnce()
    expect(latest?.continuityState).toBe('cleared')
  })
})
