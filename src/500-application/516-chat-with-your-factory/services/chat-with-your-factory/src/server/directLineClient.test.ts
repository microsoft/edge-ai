import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const socketMocks = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void

  class MockWebSocket {
    static instances: MockWebSocket[] = []
    readonly handlers = new Map<string, Handler>()
    readonly close = vi.fn()
    readonly url: string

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

  return { MockWebSocket }
})

vi.mock('ws', () => ({ default: socketMocks.MockWebSocket }))

function response(
  body: unknown,
  overrides: Partial<Response> = {},
): Response {
  return {
    ok: true,
    status: 200,
    json: vi.fn().mockResolvedValue(body),
    text: vi.fn().mockResolvedValue(JSON.stringify(body)),
    ...overrides,
  } as Response
}

async function loadClient() {
  vi.resetModules()
  vi.stubEnv('DIRECT_LINE_SECRET', 'direct-line-secret')
  vi.stubEnv('DIRECT_LINE_ENDPOINT', 'https://directline.example.test')
  return import('./directLineClient.js')
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  socketMocks.MockWebSocket.instances.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('directLineClient', () => {
  it('starts a conversation, subscribes to the stream, and forwards bot activities only', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({
        conversationId: 'conversation-1',
        streamUrl: 'wss://stream.example.test/one',
      }))
      .mockResolvedValueOnce(response({ id: 'start-event-1' }))
    vi.stubGlobal('fetch', fetchMock)
    const onActivity = vi.fn()
    const client = await loadClient()

    await expect(client.startConversation(SESSION_ID, onActivity)).resolves.toBe('conversation-1')

    const socket = socketMocks.MockWebSocket.instances[0]
    expect(socket.url).toBe('wss://stream.example.test/one')
    socket.emit('open')
    socket.emit('message', Buffer.from(JSON.stringify({
      watermark: '4',
      activities: [
        { id: 'own-1', type: 'message', from: { id: `dl_${SESSION_ID}` }, text: 'mine' },
        { id: 'bot-1', type: 'message', from: { id: 'bot' }, text: 'ready' },
      ],
    })))

    expect(onActivity).toHaveBeenCalledWith(expect.objectContaining({
      id: 'bot-1',
      text: 'ready',
    }))
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores empty, malformed, and empty-activity WebSocket frames', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({
        conversationId: 'conversation-1',
        streamUrl: 'wss://stream.example.test/one',
      }))
      .mockResolvedValueOnce(response({ id: 'start-event-1' }))
    vi.stubGlobal('fetch', fetchMock)
    const onActivity = vi.fn()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const client = await loadClient()
    await client.startConversation(SESSION_ID, onActivity)

    const socket = socketMocks.MockWebSocket.instances[0]
    socket.emit('message', Buffer.from(''))
    socket.emit('message', Buffer.from('{not-json'))
    socket.emit('message', Buffer.from(JSON.stringify({ activities: [] })))

    expect(onActivity).not.toHaveBeenCalled()
    expect(consoleError).toHaveBeenCalled()
  })

  it('requires a secret and rejects sends for unknown sessions', async () => {
    vi.stubEnv('DIRECT_LINE_SECRET', '')
    vi.resetModules()
    const client = await import('./directLineClient.js')

    await expect(client.startConversation(SESSION_ID, vi.fn())).rejects.toThrow(
      'DIRECT_LINE_SECRET is required',
    )
    await expect(client.sendActivity(SESSION_ID, {
      type: 'message',
      from: { id: 'user-1' },
      text: 'hello',
    })).rejects.toThrow('DIRECT_LINE_SECRET is required')
  })

  it('closes the stream and session when the bootstrap activity fails', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({
        conversationId: 'conversation-1',
        streamUrl: 'wss://stream.example.test/one',
      }))
      .mockResolvedValueOnce(response('forbidden', {
        ok: false,
        status: 403,
        text: vi.fn().mockResolvedValue('forbidden'),
      }))
    vi.stubGlobal('fetch', fetchMock)
    const client = await loadClient()

    await expect(client.startConversation(SESSION_ID, vi.fn())).rejects.toThrow(
      'Failed to send activity: 403 forbidden',
    )
    expect(socketMocks.MockWebSocket.instances[0].close).toHaveBeenCalledOnce()
    await expect(client.sendActivity(SESSION_ID, {
      type: 'message',
      from: { id: 'user-1' },
      text: 'hello',
    })).rejects.toThrow('No Direct Line conversation found')
  })

  it('records, consumes, and expires pending Voice Live turns', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({
        conversationId: 'conversation-1',
        streamUrl: 'wss://stream.example.test/one',
      }))
      .mockResolvedValueOnce(response({ id: 'start-event-1' }))
    vi.stubGlobal('fetch', fetchMock)
    const client = await loadClient()
    await client.startConversation(SESSION_ID, vi.fn())

    client.recordTurn(SESSION_ID, 'activity-1', 'turn-1')
    expect(client.consumeTurn(SESSION_ID, 'activity-1')).toBe('turn-1')
    expect(client.consumeTurn(SESSION_ID, 'activity-1')).toBeUndefined()

    client.recordTurn(SESSION_ID, 'activity-2', 'turn-2')
    vi.advanceTimersByTime(5 * 60_000 + 1)
    expect(client.consumeTurn(SESSION_ID, 'activity-2')).toBeUndefined()
    expect(client.consumeTurn('missing-session', 'activity-2')).toBeUndefined()
  })

  it('reconnects a closed stream with the latest watermark', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({
        conversationId: 'conversation-1',
        streamUrl: 'wss://stream.example.test/one',
      }))
      .mockResolvedValueOnce(response({ id: 'start-event-1' }))
      .mockResolvedValueOnce(response({ streamUrl: 'wss://stream.example.test/two' }))
    vi.stubGlobal('fetch', fetchMock)
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const client = await loadClient()
    await client.startConversation(SESSION_ID, vi.fn())

    const socket = socketMocks.MockWebSocket.instances[0]
    socket.emit('message', Buffer.from(JSON.stringify({
      watermark: '9',
      activities: [{ id: 'bot-1', type: 'message', from: { id: 'bot' }, text: 'ready' }],
    })))
    socket.emit('close')
    await vi.runAllTimersAsync()

    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'https://directline.example.test/v3/directline/conversations/conversation-1?watermark=9',
      expect.objectContaining({
        headers: { Authorization: 'Bearer direct-line-secret' },
      }),
    )
    expect(socketMocks.MockWebSocket.instances[1].url).toBe('wss://stream.example.test/two')
    expect(consoleLog).toHaveBeenCalled()
  })

  it('propagates socket errors through close and closes all tracked sessions', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({
        conversationId: 'conversation-1',
        streamUrl: 'wss://stream.example.test/one',
      }))
      .mockResolvedValueOnce(response({ id: 'start-event-1' }))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const client = await loadClient()
    await client.startConversation(SESSION_ID, vi.fn())

    const socket = socketMocks.MockWebSocket.instances[0]
    socket.emit('error', new Error('socket failed'))
    expect(socket.close).toHaveBeenCalledOnce()

    client.closeAll()
    expect(socket.close).toHaveBeenCalledTimes(2)
  })
})

const SESSION_ID = 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
