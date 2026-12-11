import type { Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const indexMocks = vi.hoisted(() => {
  const httpServer = {
    close: vi.fn(),
  }
  const voiceClient = {
    close: vi.fn(),
    terminate: vi.fn(),
  }
  const voiceServer = {
    clients: new Set([voiceClient]),
    close: vi.fn(),
  }
  const app = {
    set: vi.fn(),
    use: vi.fn(),
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    listen: vi.fn((_port: number, callback?: () => void) => {
      callback?.()
      return httpServer
    }),
  }
  const middleware = vi.fn()

  return {
    app,
    httpServer,
    voiceClient,
    voiceServer,
    middleware,
    expressJson: vi.fn(() => middleware),
    expressStatic: vi.fn(() => middleware),
    expressRateLimit: vi.fn(() => middleware),
    getToken: vi.fn(),
    chatHandler: vi.fn(),
    listSessions: vi.fn(),
    createSession: vi.fn(),
    updateSession: vi.fn(),
    addParticipant: vi.fn(),
    resumeSession: vi.fn(),
    getTranscript: vi.fn(),
    requireAuth: vi.fn(),
    sseHandler: vi.fn(),
    closeDirectLine: vi.fn(),
    closeCps: vi.fn(),
    attachVoiceBridge: vi.fn(() => voiceServer),
    mintWsTicket: vi.fn(),
    mintSseTicket: vi.fn(),
    getAuthorizedSession: vi.fn(),
  }
})

vi.mock('express', () => {
  const express = vi.fn(() => indexMocks.app)
  Object.assign(express, {
    json: indexMocks.expressJson,
    static: indexMocks.expressStatic,
  })
  return { default: express }
})
vi.mock('express-rate-limit', () => ({ default: indexMocks.expressRateLimit }))
vi.mock('@azure/identity', () => ({
  DefaultAzureCredential: class {
    getToken = indexMocks.getToken
  },
}))
vi.mock('./chatHandler.js', () => ({ chatHandler: indexMocks.chatHandler }))
vi.mock('./sessionsHandler.js', () => ({
  listSessions: indexMocks.listSessions,
  createSession: indexMocks.createSession,
  updateSession: indexMocks.updateSession,
  addParticipant: indexMocks.addParticipant,
  resumeSession: indexMocks.resumeSession,
}))
vi.mock('./transcriptHandler.js', () => ({ getTranscript: indexMocks.getTranscript }))
vi.mock('./authMiddleware.js', () => ({ requireAuth: indexMocks.requireAuth }))
vi.mock('./sseHandler.js', () => ({ sseHandler: indexMocks.sseHandler }))
vi.mock('./directLineClient.js', () => ({ closeAll: indexMocks.closeDirectLine }))
vi.mock('./copilotStudioClient.js', () => ({ closeAll: indexMocks.closeCps }))
vi.mock('./voiceLiveBridge.js', () => ({
  attachVoiceLiveBridge: indexMocks.attachVoiceBridge,
}))
vi.mock('./wsTicketStore.js', () => ({ mintTicket: indexMocks.mintWsTicket }))
vi.mock('./sseTicketStore.js', () => ({ mintSseTicket: indexMocks.mintSseTicket }))
vi.mock('./aclHelper.js', () => ({ getAuthorizedSession: indexMocks.getAuthorizedSession }))

const DEFAULT_ENV = {
  PORT: '3978',
  TEAMS_APP_ID: 'teams-app',
  TEAMS_AUTH_AUDIENCES: 'api://edge-ai-client',
  SKIP_AUTH: '',
  AUTH_REQUIRED: '',
  VOICE_PROVIDER: '',
  AZURE_VOICELIVE_RESOURCE: '',
  AGENT_BACKEND: 'foundry',
  AZURE_SPEECH_REGION: '',
  AZURE_SPEECH_RESOURCE_ID: '',
}

type RouteHandler = (request: Request, response: Response) => unknown

function findRoute(method: 'get' | 'post' | 'patch', path: string): RouteHandler {
  const calls = indexMocks.app[method].mock.calls.filter(
    (call: unknown[]) => call[0] === path,
  )
  const call = calls.at(-1)
  if (!call) throw new Error(`Route ${method.toUpperCase()} ${path} was not registered`)
  return call.at(-1) as RouteHandler
}

function createRequest(overrides: Partial<Request> = {}): Request {
  return {
    params: {},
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
  response.sendFile = vi.fn().mockReturnValue(response)
  return response
}

let signalHandlers: Map<string, (signal: NodeJS.Signals) => void>

async function loadIndex(environment: Partial<typeof DEFAULT_ENV> = {}) {
  vi.resetModules()
  const values = { ...DEFAULT_ENV, ...environment }
  for (const [key, value] of Object.entries(values)) {
    vi.stubEnv(key, value)
  }
  return import('./index.js')
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  signalHandlers = new Map()
  vi.spyOn(process, 'on').mockImplementation((
    event: string | symbol,
    listener: (...args: unknown[]) => void,
  ) => {
    if (event === 'SIGTERM' || event === 'SIGINT') {
      signalHandlers.set(event, listener as (signal: NodeJS.Signals) => void)
    }
    return process
  })
  vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  indexMocks.httpServer.close.mockImplementation((callback: (error?: Error) => void) => {
    callback()
  })
  indexMocks.mintSseTicket.mockReturnValue('sse-ticket')
  indexMocks.mintWsTicket.mockReturnValue('ws-ticket')
  indexMocks.getAuthorizedSession.mockReturnValue({ id: 'session-1' })
  indexMocks.getToken.mockResolvedValue({ token: 'aad-token' })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('server entrypoint', () => {
  it('fails fast when hosted authentication configuration is incomplete', async () => {
    await expect(loadIndex({ TEAMS_APP_ID: '', TEAMS_AUTH_AUDIENCES: '' }))
      .rejects
      .toThrow('Missing required auth environment variable(s)')
  })

  it('registers health, configuration, API, static fallback, and shutdown routes', async () => {
    await loadIndex()

    expect(indexMocks.app.set).toHaveBeenCalledWith('trust proxy', 1)
    expect(indexMocks.app.listen).toHaveBeenCalledWith(3978, expect.any(Function))
    expect(indexMocks.app.post).toHaveBeenCalledWith('/api/chat', indexMocks.chatHandler)
    expect(indexMocks.app.get).toHaveBeenCalledWith('/api/sessions', indexMocks.listSessions)
    expect(indexMocks.app.patch).toHaveBeenCalledWith('/api/sessions/:id', indexMocks.updateSession)
    expect(indexMocks.app.post).toHaveBeenCalledWith(
      '/api/sessions/:id/participants',
      indexMocks.addParticipant,
    )
    expect(indexMocks.app.get).toHaveBeenCalledWith(
      '/api/transcript/:sessionId',
      indexMocks.getTranscript,
    )
    expect(indexMocks.attachVoiceBridge).not.toHaveBeenCalled()

    const health = createResponse()
    findRoute('get', '/api/healthz')(createRequest(), health)
    expect(health.status).toHaveBeenCalledWith(200)
    expect(health.json).toHaveBeenCalledWith({ status: 'ok' })

    const config = createResponse()
    findRoute('get', '/api/config')(createRequest(), config)
    expect(config.json).toHaveBeenCalledWith({ teamsAppId: 'teams-app' })
  })

  it('mints SSE tickets only for authenticated, authorized participants', async () => {
    await loadIndex()
    const route = findRoute('post', '/api/sessions/:sessionId/sse-ticket')
    const unauthenticated = createResponse()

    route(createRequest({ user: undefined } as Partial<Request>), unauthenticated)
    expect(unauthenticated.status).toHaveBeenCalledWith(401)

    const missingSession = createResponse()
    route(createRequest({ params: {} } as Partial<Request>), missingSession)
    expect(missingSession.status).toHaveBeenCalledWith(400)

    const response = createResponse()
    route(createRequest({
      params: { sessionId: 'session-1' },
      ssoToken: 'sso-token',
    } as Partial<Request>), response)

    expect(indexMocks.mintSseTicket).toHaveBeenCalledWith({
      userId: 'user-1',
      displayName: 'Test User',
      tenantId: 'tenant-1',
      ssoToken: 'sso-token',
      expectedPath: '/sessions/session-1/events',
    })
    expect(response.json).toHaveBeenCalledWith({ ticket: 'sse-ticket' })
  })

  it('enables Voice Live only when configured and enforces Copilot Studio SSO', async () => {
    await loadIndex()
    const disabled = createResponse()
    findRoute('post', '/api/voice-live/ticket')(
      createRequest({ body: { sessionId: 'session-1' } } as Partial<Request>),
      disabled,
    )
    expect(disabled.status).toHaveBeenCalledWith(503)

    await loadIndex({
      VOICE_PROVIDER: 'voicelive',
      AZURE_VOICELIVE_RESOURCE: 'voice-resource',
      AGENT_BACKEND: 'copilotstudio',
    })
    const missingSso = createResponse()
    findRoute('post', '/api/voice-live/ticket')(
      createRequest({ body: { sessionId: 'session-1' } } as Partial<Request>),
      missingSso,
    )
    expect(missingSso.status).toHaveBeenCalledWith(400)
    expect(indexMocks.attachVoiceBridge).toHaveBeenCalledWith(indexMocks.httpServer)

    const enabled = createResponse()
    findRoute('post', '/api/voice-live/ticket')(
      createRequest({
        body: { sessionId: 'session-1' },
        ssoToken: 'sso-token',
      } as Partial<Request>),
      enabled,
    )
    expect(enabled.json).toHaveBeenCalledWith({ ticket: 'ws-ticket' })
  })

  it('exchanges an Azure Speech token and reports configuration or STS failures', async () => {
    await loadIndex()
    const missingConfig = createResponse()
    await findRoute('get', '/api/speech-token')(createRequest(), missingConfig)
    expect(missingConfig.status).toHaveBeenCalledWith(500)

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: vi.fn().mockResolvedValue('speech-token'),
    } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)
    await loadIndex({
      AZURE_SPEECH_REGION: 'westus3',
      AZURE_SPEECH_RESOURCE_ID: 'speech-resource',
    })
    const response = createResponse()
    await findRoute('get', '/api/speech-token')(createRequest(), response)

    expect(fetchMock).toHaveBeenCalledWith(
      'https://speech-resource.cognitiveservices.azure.com/sts/v1.0/issueToken',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer aad-token' }),
      }),
    )
    expect(response.json).toHaveBeenCalledWith({
      token: 'speech-token',
      region: 'westus3',
    })
  })

  it('closes transports and HTTP resources during graceful shutdown', async () => {
    await loadIndex({
      VOICE_PROVIDER: 'voicelive',
      AZURE_VOICELIVE_RESOURCE: 'voice-resource',
    })
    const shutdown = signalHandlers.get('SIGTERM')
    if (!shutdown) throw new Error('SIGTERM handler was not registered')

    shutdown('SIGTERM')

    expect(indexMocks.closeDirectLine).toHaveBeenCalledOnce()
    expect(indexMocks.closeCps).toHaveBeenCalledOnce()
    expect(indexMocks.voiceClient.close).toHaveBeenCalledWith(1001, 'Server shutting down')
    expect(indexMocks.voiceServer.close).toHaveBeenCalledOnce()
    expect(indexMocks.httpServer.close).toHaveBeenCalledOnce()
    expect(process.exit).toHaveBeenCalledWith(0)

    await vi.advanceTimersByTimeAsync(2_000)
    expect(indexMocks.voiceClient.terminate).toHaveBeenCalledOnce()

    shutdown('SIGTERM')
    expect(process.exit).toHaveBeenCalledWith(1)
  })
})
