import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

async function loadStore() {
  vi.resetModules()
  return (await import('./sessionStore.js')).sessionStore
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('sessionStore', () => {
  it('creates, updates, links, and enumerates participant sessions', async () => {
    const sessionStore = await loadStore()
    const session = sessionStore.createSession('user-1', 'First User', undefined, {
      title: 'Factory chat',
      metadata: { machineId: 'machine-1' },
    })

    expect(sessionStore.getSession(session.id)).toBe(session)
    expect(sessionStore.listByUser('user-2')).toEqual([])

    sessionStore.addParticipant(session.id, 'user-2', 'Second User')
    sessionStore.linkChatId(session.id, 'chat-1')
    sessionStore.addMessage(session.id, {
      id: 'message-1',
      role: 'user',
      text: 'status',
      timestamp: new Date().toISOString(),
    })
    sessionStore.updateSession(session.id, { status: 'archived', title: 'Archived chat' })

    expect(sessionStore.findByChatId('chat-1')).toBe(session)
    expect(sessionStore.listByUser('user-2')).toEqual([session])
    expect(sessionStore.getMessages(session.id)).toHaveLength(1)
    expect(session.status).toBe('archived')
    expect(session.title).toBe('Archived chat')
  })

  it('adopts a valid identity while sanitizing untrusted session metadata', async () => {
    const sessionStore = await loadStore()
    const session = sessionStore.adoptSession(
      {
        id: 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        title: '  \u0000Factory\u0007 chat  ',
        createdAt: '2026-12-10T11:00:00Z',
        lastActivityAt: '2026-12-09T11:00:00Z',
        status: 'archived',
        metadata: {
          machineId: '  machine\u0000-1  ',
          machineName: 'Factory Cell',
          ignored: 'value',
        },
      },
      { userId: 'user-1', displayName: 'Test User' },
      { conversationId: 'conversation-1', threadId: 'thread-1' },
    )

    expect(session).toMatchObject({
      id: 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      title: 'Factory chat',
      status: 'archived',
      participants: ['user-1'],
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      metadata: {
        machineId: 'machine-1',
        machineName: 'Factory Cell',
      },
    })
    expect(session?.lastActivityAt).toBe(session?.createdAt)
    expect(sessionStore.adoptSession(
      {
        id: 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      },
      { userId: 'user-2', displayName: 'Other User' },
      {},
    )).toBe(session)
  })

  it('rejects invalid identifiers and replaces unsafe timestamps with bounded fallbacks', async () => {
    const sessionStore = await loadStore()

    expect(sessionStore.adoptSession(
      { id: '../session-1' },
      { userId: 'user-1', displayName: 'Test User' },
      {},
    )).toBeUndefined()

    const session = sessionStore.adoptSession(
      {
        id: 'session-aaaaaaaa-bbbb-cccc-dddd-ffffffffffff',
        title: Array.from({ length: 250 }, () => 'x').join(''),
        createdAt: 'not-a-date',
        lastActivityAt: '2099-01-01T00:00:00Z',
      },
      { userId: 'user-1', displayName: 'Test User' },
      {},
    )

    expect(session?.title).toHaveLength(200)
    expect(session?.createdAt).toBe('2026-12-10T12:00:00.000Z')
    expect(session?.lastActivityAt).toBe(session?.createdAt)
  })
})
