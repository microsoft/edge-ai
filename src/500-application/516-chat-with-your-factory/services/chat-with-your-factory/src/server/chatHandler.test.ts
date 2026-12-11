import type { Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '../shared/types.js'

const chatMocks = vi.hoisted(() => ({
  store: {
    getSession: vi.fn(),
    addMessage: vi.fn(),
    updateSession: vi.fn(),
  },
  broadcast: vi.fn(),
  getAuthorizedSession: vi.fn(),
  directLine: {
    sendActivity: vi.fn(),
    recordTurn: vi.fn(),
  },
  cpsSendActivity: vi.fn(),
  handleFactoryTool: vi.fn(),
  agents: {
    threads: { create: vi.fn() },
    messages: { create: vi.fn(), list: vi.fn() },
    runs: {
      create: vi.fn(),
      get: vi.fn(),
      cancel: vi.fn(),
      submitToolOutputs: vi.fn(),
    },
  },
  logging: {
    Error: vi.fn(),
    Warn: vi.fn(),
  },
}))

vi.mock('@azure/ai-agents', () => ({
  isOutputOfType: (value: { type?: string } | undefined, type: string) => value?.type === type,
}))
vi.mock('./sessionStore.js', () => ({ sessionStore: chatMocks.store }))
vi.mock('./sseRegistry.js', () => ({
  sseRegistry: { broadcast: chatMocks.broadcast },
}))
vi.mock('./aclHelper.js', () => ({ getAuthorizedSession: chatMocks.getAuthorizedSession }))
vi.mock('./directLineClient.js', () => chatMocks.directLine)
vi.mock('./copilotStudioClient.js', () => ({ sendActivity: chatMocks.cpsSendActivity }))
vi.mock('./factoryTool.js', () => ({ handleFactoryTool: chatMocks.handleFactoryTool }))
vi.mock('./agentsClient.js', () => ({
  agentsClient: chatMocks.agents,
  agentId: 'agent-1',
}))
vi.mock('../shared/logging.js', () => ({ cleanLogging: chatMocks.logging }))

const SESSION_ID = 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

function createSession(overrides: Partial<Session> = {}): Session {
  return {
    id: SESSION_ID,
    userId: 'user-1',
    threadId: 'thread-1',
    title: 'Existing conversation',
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
    body: {},
    user: {
      userId: 'user-1',
      displayName: 'Test User',
      tenantId: 'tenant-1',
    },
    ...overrides,
  } as Request
}

function createResponse(): Response {
  const response = Object.create(null) as Response
  response.status = vi.fn().mockReturnValue(response)
  response.json = vi.fn().mockReturnValue(response)
  return response
}

function completedMessage(text = 'Robot status is healthy') {
  return {
    async *[Symbol.asyncIterator]() {
      yield {
        id: 'message-1',
        role: 'assistant',
        runId: 'run-1',
        status: 'completed',
        content: [{ type: 'text', text: { value: text } }],
      }
    },
  }
}

async function loadChat(backend: 'foundry' | 'directline' | 'copilotstudio' = 'foundry') {
  vi.resetModules()
  vi.stubEnv('AGENT_BACKEND', backend)
  return import('./chatHandler.js')
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  chatMocks.store.getSession.mockReturnValue(createSession())
  chatMocks.store.updateSession.mockImplementation((
    sessionId: string,
    updates: Record<string, unknown>,
  ) => ({ ...createSession(), id: sessionId, ...updates }))
  chatMocks.getAuthorizedSession.mockReturnValue(createSession())
  chatMocks.directLine.sendActivity.mockResolvedValue('outbound-1')
  chatMocks.agents.runs.create.mockResolvedValue({ id: 'run-1', status: 'completed' })
  chatMocks.agents.messages.list.mockReturnValue(completedMessage())
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('dispatchChat', () => {
  it('sends, stores, and records Direct Line turns', async () => {
    const { dispatchChat } = await loadChat('directline')

    const result = await dispatchChat(SESSION_ID, 'status?', {
      userId: 'user-1',
      turnId: 'turn-1',
      clientMessageId: 'client-1',
    })

    expect(chatMocks.store.addMessage).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({ id: 'client-1', role: 'user', text: 'status?' }),
    )
    expect(chatMocks.directLine.sendActivity).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({ type: 'message', text: 'status?' }),
    )
    expect(chatMocks.directLine.recordTurn).toHaveBeenCalledWith(
      SESSION_ID,
      'outbound-1',
      'turn-1',
    )
    expect(result).toEqual({ text: '', messageId: '', title: undefined })
  })

  it('broadcasts Copilot Studio replies and tolerates completion callback failures', async () => {
    chatMocks.cpsSendActivity.mockImplementation(async (
      _sessionId: string,
      _text: string,
      onActivity: (activity: { text: string; id: string; timestamp: string }) => void,
    ) => {
      onActivity({
        text: 'Factory is online',
        id: 'assistant-1',
        timestamp: '2026-12-10T12:01:00Z',
      })
    })
    const callback = vi.fn(() => {
      throw new Error('callback failed')
    })
    const { dispatchChat } = await loadChat('copilotstudio')

    const result = await dispatchChat(SESSION_ID, 'status?', {
      userId: 'user-1',
      ssoToken: 'sso-token',
      onAssistantCompleted: callback,
    })

    expect(chatMocks.broadcast).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({ text: 'Factory is online' }),
    )
    expect(callback).toHaveBeenCalledWith('Factory is online')
    expect(chatMocks.logging.Warn).toHaveBeenCalled()
    expect(result).toMatchObject({
      text: 'Factory is online',
      messageId: 'assistant-1',
    })
  })

  it('requires an SSO token for Copilot Studio dispatch', async () => {
    const { dispatchChat } = await loadChat('copilotstudio')

    await expect(dispatchChat(SESSION_ID, 'status?', {
      userId: 'user-1',
    })).rejects.toThrow('SSO token required for Copilot Studio backend')
  })

  it('creates a missing Foundry thread and returns the completed assistant message', async () => {
    chatMocks.store.getSession.mockReturnValue(createSession({ threadId: undefined }))
    chatMocks.agents.threads.create.mockResolvedValue({ id: 'thread-2' })
    const { dispatchChat } = await loadChat('foundry')

    const result = await dispatchChat(SESSION_ID, 'list robots', {
      userId: 'user-1',
      turnId: 'turn-2',
    })

    expect(chatMocks.agents.threads.create).toHaveBeenCalledOnce()
    expect(chatMocks.store.updateSession).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({ threadId: 'thread-2' }),
    )
    expect(result).toMatchObject({
      text: 'Robot status is healthy',
      messageId: expect.any(String),
    })
    expect(chatMocks.broadcast).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({ role: 'assistant', turnId: 'turn-2' }),
    )
  })

  it('submits deterministic tool output before accepting a completed run', async () => {
    vi.useFakeTimers()
    const toolAction = {
      id: 'run-1',
      status: 'requires_action',
      requiredAction: {
        type: 'submit_tool_outputs',
        submitToolOutputs: {
          toolCalls: [{
            id: 'call-1',
            type: 'function',
            function: {
              name: 'query_factory_ontology',
              arguments: '{"intent":"list_robots"}',
            },
          }],
        },
      },
    }
    chatMocks.agents.runs.create.mockResolvedValue(toolAction)
    chatMocks.agents.runs.get
      .mockResolvedValueOnce(toolAction)
      .mockResolvedValueOnce({ id: 'run-1', status: 'completed' })
    chatMocks.handleFactoryTool.mockResolvedValue({ robots: ['Robot 1'] })
    const { dispatchChat } = await loadChat('foundry')

    const pending = dispatchChat(SESSION_ID, 'list robots', { userId: 'user-1' })
    await vi.runAllTimersAsync()
    await pending

    expect(chatMocks.handleFactoryTool).toHaveBeenCalledWith({ intent: 'list_robots' })
    expect(chatMocks.agents.runs.submitToolOutputs).toHaveBeenCalledWith(
      'thread-1',
      'run-1',
      [{ toolCallId: 'call-1', output: '{"robots":["Robot 1"]}' }],
    )
  })

  it('converts failed Foundry runs into actionable errors', async () => {
    chatMocks.agents.runs.create.mockResolvedValue({
      id: 'run-1',
      status: 'failed',
      lastError: { code: 'quota', message: 'capacity exhausted' },
    })
    const { dispatchChat } = await loadChat('foundry')

    await expect(dispatchChat(SESSION_ID, 'status?', {
      userId: 'user-1',
    })).rejects.toThrow('Agent run failed: quota capacity exhausted')
  })

  it('rejects missing participants before creating a backend request', async () => {
    chatMocks.store.getSession.mockReturnValue(createSession({ participants: ['user-2'] }))
    const { dispatchChat } = await loadChat('foundry')

    await expect(dispatchChat(SESSION_ID, 'status?', {
      userId: 'user-1',
    })).rejects.toThrow('not a participant')
    expect(chatMocks.agents.messages.create).not.toHaveBeenCalled()
  })
})

describe('chatHandler', () => {
  it('rejects missing text and session identifiers', async () => {
    const { chatHandler } = await loadChat()
    const missingText = createResponse()
    await chatHandler(createRequest({ body: {} }), missingText)
    expect(missingText.status).toHaveBeenCalledWith(400)

    const missingSession = createResponse()
    await chatHandler(createRequest({ body: { text: 'status?' } }), missingSession)
    expect(missingSession.status).toHaveBeenCalledWith(400)
  })

  it('returns acknowledgement responses for asynchronous backends', async () => {
    chatMocks.directLine.sendActivity.mockResolvedValue('outbound-1')
    const { chatHandler } = await loadChat('directline')
    const response = createResponse()

    await chatHandler(createRequest({
      body: {
        text: 'status?',
        sessionId: SESSION_ID,
        messageId: '  client-1  ',
        source: 'teams',
      },
    }), response)

    expect(chatMocks.store.addMessage).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({
        id: 'client-1',
        source: 'teams',
      }),
    )
    expect(response.json).toHaveBeenCalledWith({ sessionId: SESSION_ID })
  })

  it('maps SSO failures to 401 and backend failures to 500', async () => {
    const { chatHandler } = await loadChat('copilotstudio')
    const unauthorized = createResponse()

    await chatHandler(createRequest({
      body: { text: 'status?', sessionId: SESSION_ID },
    }), unauthorized)

    expect(unauthorized.status).toHaveBeenCalledWith(401)
    expect(unauthorized.json).toHaveBeenCalledWith({
      error: 'SSO token required for Copilot Studio backend',
    })

    chatMocks.cpsSendActivity.mockRejectedValue(new Error('backend unavailable'))
    const failure = createResponse()
    await chatHandler(createRequest({
      body: { text: 'status?', sessionId: SESSION_ID },
      ssoToken: 'sso-token',
    } as Partial<Request>), failure)

    expect(failure.status).toHaveBeenCalledWith(500)
    expect(failure.json).toHaveBeenCalledWith({
      error: 'Failed to generate response',
    })
  })
})
