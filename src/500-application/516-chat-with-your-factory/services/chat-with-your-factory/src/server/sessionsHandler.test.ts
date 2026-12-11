import type { Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '../shared/types.js'

const handlerMocks = vi.hoisted(() => ({
  store: {
    listByUser: vi.fn(),
    findByChatId: vi.fn(),
    addParticipant: vi.fn(),
    createSession: vi.fn(),
    updateSession: vi.fn(),
    linkChatId: vi.fn(),
    getSession: vi.fn(),
    addMessage: vi.fn(),
    adoptSession: vi.fn(),
  },
  directLine: {
    startConversation: vi.fn(),
    consumeTurn: vi.fn(),
  },
  sseBroadcast: vi.fn(),
  getAuthorizedSession: vi.fn(),
  issueResumeToken: vi.fn(),
  verifyResumeToken: vi.fn(),
  threadsCreate: vi.fn(),
  cpsStartConversation: vi.fn(),
  logging: {
    Log: vi.fn(),
    Error: vi.fn(),
  },
}))

vi.mock('./sessionStore.js', () => ({ sessionStore: handlerMocks.store }))
vi.mock('./directLineClient.js', () => (handlerMocks.directLine))
vi.mock('./sseRegistry.js', () => ({
  sseRegistry: { broadcast: handlerMocks.sseBroadcast },
}))
vi.mock('./aclHelper.js', () => ({ getAuthorizedSession: handlerMocks.getAuthorizedSession }))
vi.mock('./resumeToken.js', () => ({
  issueResumeToken: handlerMocks.issueResumeToken,
  verifyResumeToken: handlerMocks.verifyResumeToken,
}))
vi.mock('./agentsClient.js', () => ({
  agentsClient: { threads: { create: handlerMocks.threadsCreate } },
}))
vi.mock('./copilotStudioClient.js', () => ({
  startConversation: handlerMocks.cpsStartConversation,
}))
vi.mock('../shared/logging.js', () => ({ cleanLogging: handlerMocks.logging }))

const SESSION_ID = 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

function createSession(overrides: Partial<Session> = {}): Session {
  return {
    id: SESSION_ID,
    userId: 'user-1',
    threadId: 'thread-1',
    title: 'New conversation',
    createdAt: '2026-12-10T12:00:00.000Z',
    lastActivityAt: '2026-12-10T12:00:00.000Z',
    status: 'active',
    participants: ['user-1'],
    participantNames: { 'user-1': 'Test User' },
    metadata: {},
    ...overrides,
  }
}

function createRequest(overrides: Partial<Request> = {}): Request {
  return {
    user: {
      userId: 'user-1',
      displayName: 'Test User',
      tenantId: 'tenant-1',
    },
    query: {},
    params: {},
    body: {},
    ...overrides,
  } as Request
}

function createResponse(): Response {
  const response = Object.create(null) as Response
  response.status = vi.fn().mockReturnValue(response)
  response.json = vi.fn().mockReturnValue(response)
  return response
}

async function loadHandler(backend: 'foundry' | 'directline' | 'copilotstudio' = 'foundry') {
  vi.resetModules()
  vi.stubEnv('AGENT_BACKEND', backend)
  return import('./sessionsHandler.js')
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  handlerMocks.store.listByUser.mockReturnValue([])
  handlerMocks.store.getSession.mockReturnValue(createSession())
  handlerMocks.store.createSession.mockReturnValue(createSession())
  handlerMocks.store.updateSession.mockReturnValue(createSession())
  handlerMocks.store.addParticipant.mockReturnValue(createSession({
    participants: ['user-1', 'user-2'],
    participantNames: { 'user-1': 'Test User', 'user-2': 'Second User' },
  }))
  handlerMocks.getAuthorizedSession.mockReturnValue(createSession())
  handlerMocks.issueResumeToken.mockReturnValue('resume-token')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('sessionsHandler', () => {
  it('sanitizes control characters and bounds display names', async () => {
    const { sanitizeDisplayName } = await loadHandler()

    expect(sanitizeDisplayName('  \u0000Factory\u007f Cell  ')).toBe('Factory Cell')
    expect(sanitizeDisplayName(undefined)).toBe('Unknown')
    expect(sanitizeDisplayName('x'.repeat(120))).toHaveLength(100)
  })

  it('lists sessions and links a chat-backed session to the current participant', async () => {
    const session = createSession({
      participants: ['user-2'],
      participantNames: { 'user-2': 'Second User' },
    })
    handlerMocks.store.findByChatId.mockReturnValue(session)
    handlerMocks.store.listByUser
      .mockReturnValueOnce([])
      .mockReturnValueOnce([session])
    const { listSessions } = await loadHandler()
    const response = createResponse()

    await listSessions(
      createRequest({ query: { chatId: 'chat-1' } } as Partial<Request>),
      response,
    )

    expect(handlerMocks.store.addParticipant).toHaveBeenCalledWith(
      SESSION_ID,
      'user-1',
      'Test User',
    )
    expect(response.json).toHaveBeenCalledWith([
      expect.objectContaining({ id: SESSION_ID, resumeToken: 'resume-token' }),
    ])
  })

  it('creates a Foundry session from a thread and adds a resume token', async () => {
    handlerMocks.threadsCreate.mockResolvedValue({ id: 'thread-1' })
    handlerMocks.store.createSession.mockReturnValue(createSession({ threadId: 'thread-1' }))
    const { createSession: createHandler } = await loadHandler('foundry')
    const response = createResponse()

    await createHandler(createRequest({
      body: { title: 'Factory cell', metadata: { machineId: 'machine-1' }, chatId: 'chat-1' },
    } as Partial<Request>), response)

    expect(handlerMocks.threadsCreate).toHaveBeenCalledOnce()
    expect(handlerMocks.store.createSession).toHaveBeenCalledWith(
      'user-1',
      'Test User',
      'thread-1',
      { title: 'Factory cell', metadata: { machineId: 'machine-1' } },
    )
    expect(handlerMocks.store.linkChatId).toHaveBeenCalledWith(SESSION_ID, 'chat-1')
    expect(response.status).toHaveBeenCalledWith(201)
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      threadId: 'thread-1',
      resumeToken: 'resume-token',
    }))
  })

  it('creates a Direct Line conversation and broadcasts bot replies', async () => {
    const directLineSession = createSession({ conversationId: 'conversation-1' })
    handlerMocks.store.createSession.mockReturnValue(createSession())
    handlerMocks.store.getSession.mockReturnValue(directLineSession)
    handlerMocks.directLine.consumeTurn.mockReturnValue('turn-1')
    handlerMocks.directLine.startConversation.mockImplementation(async (
      _sessionId: string,
      onActivity: (activity: {
        id?: string
        text?: string
        timestamp?: string
        replyToId?: string
      }) => void,
    ) => {
      onActivity({
        id: 'activity-1',
        text: 'Robot is ready',
        timestamp: '2026-12-10T12:01:00Z',
        replyToId: 'outbound-1',
      })
      onActivity({ text: undefined })
      return 'conversation-1'
    })
    const { createSession: createHandler } = await loadHandler('directline')
    const response = createResponse()

    await createHandler(createRequest(), response)

    expect(handlerMocks.store.updateSession).toHaveBeenCalledWith(SESSION_ID, {
      conversationId: 'conversation-1',
    })
    expect(handlerMocks.store.addMessage).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({
        id: 'activity-1',
        role: 'assistant',
        text: 'Robot is ready',
        turnId: 'turn-1',
      }),
    )
    expect(handlerMocks.sseBroadcast).toHaveBeenCalledOnce()
    expect(response.status).toHaveBeenCalledWith(201)
  })

  it('requires SSO identity before creating a Copilot Studio session', async () => {
    const { createSession: createHandler } = await loadHandler('copilotstudio')
    const response = createResponse()

    await createHandler(createRequest({
      user: { userId: 'user-1', displayName: 'Test User' },
    } as Partial<Request>), response)

    expect(response.status).toHaveBeenCalledWith(401)
    expect(response.json).toHaveBeenCalledWith({
      error: 'SSO token required for Copilot Studio backend',
    })
    expect(handlerMocks.cpsStartConversation).not.toHaveBeenCalled()
  })

  it('archives a Copilot Studio session when conversation startup fails', async () => {
    handlerMocks.cpsStartConversation.mockRejectedValue(new Error('startup failed'))
    const { createSession: createHandler } = await loadHandler('copilotstudio')
    const response = createResponse()

    await createHandler(createRequest({ ssoToken: 'sso-token' } as Partial<Request>), response)

    expect(handlerMocks.store.updateSession).toHaveBeenCalledWith(SESSION_ID, {
      status: 'archived',
    })
    expect(response.status).toHaveBeenCalledWith(500)
    expect(response.json).toHaveBeenCalledWith({ error: 'Failed to create session' })
  })

  it('rejects invalid session status updates and returns authorized updates', async () => {
    const { updateSession } = await loadHandler()
    const invalidResponse = createResponse()

    await updateSession(createRequest({
      params: { id: SESSION_ID },
      body: { status: 'deleted' },
    } as Partial<Request>), invalidResponse)

    expect(invalidResponse.status).toHaveBeenCalledWith(400)

    const validResponse = createResponse()
    await updateSession(createRequest({
      params: { id: SESSION_ID },
      body: { status: 'archived' },
    } as Partial<Request>), validResponse)

    expect(handlerMocks.store.updateSession).toHaveBeenCalledWith(SESSION_ID, {
      status: 'archived',
    })
    expect(validResponse.json).toHaveBeenCalledWith(expect.objectContaining({
      resumeToken: 'resume-token',
    }))
  })

  it('sanitizes participant names and rejects invalid user identifiers', async () => {
    const { addParticipant } = await loadHandler()
    const invalidResponse = createResponse()

    await addParticipant(createRequest({
      params: { id: SESSION_ID },
      body: { userId: '' },
    } as Partial<Request>), invalidResponse)

    expect(invalidResponse.status).toHaveBeenCalledWith(400)

    const validResponse = createResponse()
    await addParticipant(createRequest({
      params: { id: SESSION_ID },
      body: { userId: 'user-2', displayName: '  Other\u0000 User  ' },
    } as Partial<Request>), validResponse)

    expect(handlerMocks.store.addParticipant).toHaveBeenCalledWith(
      SESSION_ID,
      'user-2',
      'Other User',
    )
  })

  it('adopts a valid Foundry restart session from a one-time resume token', async () => {
    const adopted = createSession({ title: 'Recovered' })
    handlerMocks.store.getSession.mockReturnValue(undefined)
    handlerMocks.verifyResumeToken.mockReturnValue({ threadId: 'thread-1' })
    handlerMocks.store.adoptSession.mockReturnValue(adopted)
    const { resumeSession } = await loadHandler('foundry')
    const response = createResponse()

    await resumeSession(createRequest({
      params: { id: SESSION_ID },
      body: {
        session: {
          id: SESSION_ID,
          resumeToken: 'resume-token',
          title: 'Recovered',
        },
      },
    } as Partial<Request>), response)

    expect(handlerMocks.store.adoptSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: SESSION_ID, title: 'Recovered' }),
      { userId: 'user-1', displayName: 'Test User' },
      { threadId: 'thread-1' },
    )
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      id: SESSION_ID,
      resumeToken: 'resume-token',
    }))
  })

  it('rejects malformed resume input and unauthorized cached sessions', async () => {
    const { resumeSession } = await loadHandler()
    const malformedResponse = createResponse()

    await resumeSession(createRequest({
      params: { id: 'not-a-session' },
      body: { session: {} },
    } as Partial<Request>), malformedResponse)

    expect(malformedResponse.status).toHaveBeenCalledWith(400)

    handlerMocks.store.getSession.mockReturnValue(createSession({
      participants: ['user-2'],
      participantNames: { 'user-2': 'Second User' },
    }))
    const unauthorizedResponse = createResponse()
    await resumeSession(createRequest({
      params: { id: SESSION_ID },
      body: { session: { id: SESSION_ID } },
    } as Partial<Request>), unauthorizedResponse)

    expect(unauthorizedResponse.status).toHaveBeenCalledWith(403)
  })
})
