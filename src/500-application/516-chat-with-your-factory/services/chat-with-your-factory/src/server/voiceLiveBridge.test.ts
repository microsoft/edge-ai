import type { IncomingMessage, Server } from 'http'
import type { Duplex } from 'stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const voiceMocks = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void

  class MockWebSocket {
    static readonly OPEN = 1
    static instances: MockWebSocket[] = []
    readonly handlers = new Map<string, Handler>()
    readonly send = vi.fn()
    readonly close = vi.fn()
    readonly url: string
    readyState = MockWebSocket.OPEN

    constructor(url: string) {
      this.url = url
      MockWebSocket.instances.push(this)
    }

    on(event: string, handler: Handler): this {
      this.handlers.set(event, handler)
      return this
    }

    emit(event: string, ...args: unknown[]): void {
      this.handlers.get(event)?.(...args)
    }
  }

  class MockWebSocketServer {
    static instances: MockWebSocketServer[] = []
    static client: MockWebSocket
    readonly emit = vi.fn()
    readonly handleUpgrade = vi.fn((
      _request: unknown,
      _socket: unknown,
      _head: unknown,
      callback: (client: MockWebSocket) => void,
    ) => callback(MockWebSocketServer.client))

    constructor() {
      MockWebSocketServer.instances.push(this)
    }
  }

  return {
    MockWebSocket,
    MockWebSocketServer,
    getToken: vi.fn(),
    consumeTicket: vi.fn(),
    getAuthorizedSessionFor: vi.fn(),
    dispatchChat: vi.fn(),
    addMessage: vi.fn(),
    broadcast: vi.fn(),
    logging: {
      Log: vi.fn(),
      Warn: vi.fn(),
      Error: vi.fn(),
    },
  }
})

vi.mock('ws', () => ({
  WebSocket: voiceMocks.MockWebSocket,
  WebSocketServer: voiceMocks.MockWebSocketServer,
}))
vi.mock('@azure/identity', () => ({
  DefaultAzureCredential: class {
    getToken = voiceMocks.getToken
  },
}))
vi.mock('./wsTicketStore.js', () => ({ consumeTicket: voiceMocks.consumeTicket }))
vi.mock('./aclHelper.js', () => ({
  getAuthorizedSessionFor: voiceMocks.getAuthorizedSessionFor,
}))
vi.mock('./chatHandler.js', () => ({ dispatchChat: voiceMocks.dispatchChat }))
vi.mock('./sessionStore.js', () => ({
  sessionStore: { addMessage: voiceMocks.addMessage },
}))
vi.mock('./sseRegistry.js', () => ({
  sseRegistry: { broadcast: voiceMocks.broadcast },
}))
vi.mock('./voiceLiveProtocol.js', () => ({
  buildSessionUpdate: () => ({ type: 'session.update' }),
  buildResponseCreate: (text: string) => ({ type: 'response.create', text }),
}))
vi.mock('./speechText.js', () => ({
  toSpeechText: (value: string) => `speech:${value}`,
}))
vi.mock('../shared/logging.js', () => ({ cleanLogging: voiceMocks.logging }))

const SESSION_ID = 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

interface UpgradeHarness {
  handler: (request: IncomingMessage, socket: Duplex, head: Buffer) => void
  server: { on: ReturnType<typeof vi.fn> }
  wss: InstanceType<typeof voiceMocks.MockWebSocketServer>
}

async function loadBridge(): Promise<typeof import('./voiceLiveBridge.js')> {
  vi.resetModules()
  vi.stubEnv('VOICE_PROVIDER', 'voicelive')
  vi.stubEnv('AZURE_VOICELIVE_RESOURCE', 'voice-resource')
  vi.stubEnv('AZURE_VOICELIVE_MODEL', 'gpt-realtime-test')
  vi.stubEnv('AZURE_VOICELIVE_API_VERSION', '2026-test')
  vi.stubEnv('VOICELIVE_DEBUG', '')
  return import('./voiceLiveBridge.js')
}

async function createUpgradeHarness(): Promise<UpgradeHarness> {
  const module = await loadBridge()
  let handler: UpgradeHarness['handler'] | undefined
  const server = {
    on: vi.fn((event: string, listener: UpgradeHarness['handler']) => {
      if (event === 'upgrade') handler = listener
    }),
  }
  const client = new voiceMocks.MockWebSocket('ws://client')
  voiceMocks.MockWebSocketServer.client = client
  const wss = module.attachVoiceLiveBridge(server as unknown as Server)

  if (!handler) throw new Error('upgrade handler was not registered')
  return {
    handler,
    server,
    wss: wss as unknown as UpgradeHarness['wss'],
  }
}

function createUpgradeRequest(
  path = `/api/voice-live?sessionId=${SESSION_ID}&ticket=ticket-1`,
  host = 'localhost',
): IncomingMessage {
  return { url: path, headers: { host } } as IncomingMessage
}

function createDuplex() {
  return {
    write: vi.fn(),
    destroy: vi.fn(),
  } as unknown as Duplex
}

async function flushConnectionSetup(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  vi.resetAllMocks()
  voiceMocks.MockWebSocket.instances.length = 0
  voiceMocks.MockWebSocketServer.instances.length = 0
  voiceMocks.getToken.mockResolvedValue({ token: 'aad-token' })
  voiceMocks.consumeTicket.mockReturnValue({
    userId: 'user-1',
    displayName: 'Test User',
    tenantId: 'tenant-1',
    ssoToken: 'sso-token',
    sessionId: SESSION_ID,
  })
  voiceMocks.getAuthorizedSessionFor.mockReturnValue({ id: SESSION_ID })
  voiceMocks.dispatchChat.mockResolvedValue({ text: 'ignored', messageId: 'assistant-1' })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('attachVoiceLiveBridge', () => {
  it('rejects non-bridge paths and missing sessions before upgrading', async () => {
    const harness = await createUpgradeHarness()
    const wrongPath = createDuplex()
    harness.handler(
      createUpgradeRequest('/api/not-voice-live'),
      wrongPath,
      Buffer.alloc(0),
    )
    expect(wrongPath.write).toHaveBeenCalledWith(expect.stringContaining('404 Not Found'))

    const missingSession = createDuplex()
    harness.handler(
      createUpgradeRequest('/api/voice-live?ticket=ticket-1'),
      missingSession,
      Buffer.alloc(0),
    )
    expect(missingSession.write).toHaveBeenCalledWith(expect.stringContaining('400 Bad Request'))
    expect(harness.wss.handleUpgrade).not.toHaveBeenCalled()
  })

  it('rejects invalid or unauthorized one-time tickets', async () => {
    voiceMocks.consumeTicket.mockReturnValueOnce(null)
    const firstHarness = await createUpgradeHarness()
    const invalidTicket = createDuplex()

    firstHarness.handler(createUpgradeRequest(), invalidTicket, Buffer.alloc(0))

    expect(invalidTicket.write).toHaveBeenCalledWith(expect.stringContaining('401 Unauthorized'))

    const secondHarness = await createUpgradeHarness()
    voiceMocks.getAuthorizedSessionFor.mockReturnValueOnce(null)
    const unauthorized = createDuplex()
    secondHarness.handler(createUpgradeRequest(), unauthorized, Buffer.alloc(0))

    expect(unauthorized.write).toHaveBeenCalledWith(expect.stringContaining('403 Forbidden'))
  })

  it('closes when an Azure credential cannot supply an upstream token', async () => {
    voiceMocks.getToken.mockResolvedValue(null)
    const harness = await createUpgradeHarness()

    harness.handler(createUpgradeRequest(), createDuplex(), Buffer.alloc(0))
    await flushConnectionSetup()

    expect(voiceMocks.MockWebSocketServer.client.close).toHaveBeenCalledWith(
      1011,
      'Upstream auth unavailable',
    )
    expect(voiceMocks.MockWebSocket.instances).toHaveLength(1)
  })

  it('configures upstream, forwards events, and dispatches batched transcripts once', async () => {
    const harness = await createUpgradeHarness()
    harness.handler(createUpgradeRequest(), createDuplex(), Buffer.alloc(0))
    await flushConnectionSetup()

    const client = voiceMocks.MockWebSocketServer.client
    const upstream = voiceMocks.MockWebSocket.instances[1]
    expect(upstream.url).toContain(
      'wss://voice-resource.services.ai.azure.com/voice-live/realtime?api-version=2026-test&model=gpt-realtime-test',
    )
    expect(upstream.handlers.get('message')).toBeDefined()

    upstream.emit('open')
    expect(upstream.send).toHaveBeenCalledWith(JSON.stringify({ type: 'session.update' }))

    upstream.emit('message', Buffer.from(JSON.stringify({ type: 'session.updated' })))
    expect(client.send).toHaveBeenCalledWith(JSON.stringify({ type: 'session.ready' }))

    upstream.emit('message', Buffer.from(JSON.stringify({
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: 'Robot one ',
    })))
    upstream.emit('message', Buffer.from(JSON.stringify({
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: 'is idle',
    })))
    await vi.advanceTimersByTimeAsync(2_000)

    expect(voiceMocks.dispatchChat).toHaveBeenCalledTimes(1)
    expect(voiceMocks.dispatchChat).toHaveBeenCalledWith(
      SESSION_ID,
      'Robot one is idle',
      expect.objectContaining({
        userId: 'user-1',
        source: 'voice',
        skipUserMessage: true,
      }),
    )
    expect(voiceMocks.addMessage).toHaveBeenCalledTimes(2)
    expect(voiceMocks.broadcast).toHaveBeenCalledTimes(2)
  })

  it('sends binary client audio and Voice Live completion responses upstream', async () => {
    voiceMocks.dispatchChat.mockImplementation(async (
      _sessionId: string,
      _text: string,
      context: { onAssistantCompleted: (value: string) => void },
    ) => {
      context.onAssistantCompleted('**Factory status is healthy**')
      return { text: '', messageId: '' }
    })
    const harness = await createUpgradeHarness()
    harness.handler(createUpgradeRequest(), createDuplex(), Buffer.alloc(0))
    await flushConnectionSetup()
    const client = voiceMocks.MockWebSocketServer.client
    const upstream = voiceMocks.MockWebSocket.instances[1]

    client.emit('message', Buffer.from('audio'), true)
    expect(upstream.send).toHaveBeenCalledWith(JSON.stringify({
      type: 'input_audio_buffer.append',
      audio: Buffer.from('audio').toString('base64'),
    }))

    upstream.emit('message', Buffer.from(JSON.stringify({
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: 'status?',
    })))
    await vi.advanceTimersByTimeAsync(2_000)

    expect(upstream.send).toHaveBeenCalledWith(JSON.stringify({
      type: 'response.create',
      text: 'speech:**Factory status is healthy**',
    }))
  })

  it('flushes pending transcripts when the client disconnects and reports failures', async () => {
    voiceMocks.dispatchChat.mockRejectedValueOnce(new Error('dispatch failed'))
    const harness = await createUpgradeHarness()
    harness.handler(createUpgradeRequest(), createDuplex(), Buffer.alloc(0))
    await flushConnectionSetup()
    const client = voiceMocks.MockWebSocketServer.client
    const upstream = voiceMocks.MockWebSocket.instances[1]

    upstream.emit('message', Buffer.from(JSON.stringify({
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: 'check line one',
    })))
    client.emit('close')
    await flushConnectionSetup()

    expect(voiceMocks.dispatchChat).toHaveBeenCalledWith(
      SESSION_ID,
      'check line one',
      expect.objectContaining({ source: 'voice' }),
    )
    expect(client.send).toHaveBeenCalledWith(expect.stringContaining('"dispatch.failed"'))
    expect(upstream.close).toHaveBeenCalledOnce()
  })

  it('maps upstream failures to client close codes and logs setup failures', async () => {
    voiceMocks.getToken.mockRejectedValueOnce(new Error('credential failed'))
    const failedHarness = await createUpgradeHarness()
    failedHarness.handler(createUpgradeRequest(), createDuplex(), Buffer.alloc(0))
    await flushConnectionSetup()
    expect(voiceMocks.MockWebSocketServer.client.close).toHaveBeenCalledWith(
      1011,
      'Setup failed',
    )

    voiceMocks.getToken.mockResolvedValue({ token: 'aad-token' })
    const upstreamHarness = await createUpgradeHarness()
    upstreamHarness.handler(createUpgradeRequest(), createDuplex(), Buffer.alloc(0))
    await flushConnectionSetup()
    const client = voiceMocks.MockWebSocketServer.client
    const upstream = voiceMocks.MockWebSocket.instances[2]
    upstream.emit('close', 1006, Buffer.from('failed'))

    expect(client.close).toHaveBeenCalledWith(1011, 'Upstream failure (1006)')
  })
})
