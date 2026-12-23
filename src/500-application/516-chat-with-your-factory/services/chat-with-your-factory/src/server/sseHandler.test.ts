import { EventEmitter } from 'events'
import type { Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const transportMocks = vi.hoisted(() => ({
  randomUUID: vi.fn(),
  getAuthorizedSession: vi.fn(),
  addClient: vi.fn(),
  removeClient: vi.fn(),
  getMessages: vi.fn(),
}))

vi.mock('crypto', () => ({ randomUUID: transportMocks.randomUUID }))
vi.mock('./aclHelper.js', () => ({ getAuthorizedSession: transportMocks.getAuthorizedSession }))
vi.mock('./sseRegistry.js', () => ({
  sseRegistry: {
    addClient: transportMocks.addClient,
    removeClient: transportMocks.removeClient,
  },
}))
vi.mock('./sessionStore.js', () => ({
  sessionStore: { getMessages: transportMocks.getMessages },
}))

function createRequest(
  overrides: Partial<Request> = {},
): Request & EventEmitter {
  const request = new EventEmitter() as Request & EventEmitter
  Object.assign(request, {
    params: { sessionId: 'session-1' },
    user: { userId: 'user-1', displayName: 'Test User' },
    ...overrides,
  })
  return request
}

function createResponse(): Response {
  const response = Object.create(null) as Response
  response.status = vi.fn().mockReturnValue(response)
  response.json = vi.fn().mockReturnValue(response)
  response.writeHead = vi.fn().mockReturnValue(response)
  response.write = vi.fn().mockReturnValue(true)
  return response
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  transportMocks.randomUUID.mockReturnValue('client-1')
  transportMocks.getAuthorizedSession.mockReturnValue({ id: 'session-1' })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('sseHandler', () => {
  it('requires authenticated and authorized participants', async () => {
    const { sseHandler } = await import('./sseHandler.js')
    const unauthenticated = createResponse()
    await sseHandler(
      createRequest({ user: undefined } as Partial<Request>),
      unauthenticated,
    )
    expect(unauthenticated.status).toHaveBeenCalledWith(401)

    transportMocks.getAuthorizedSession.mockReturnValue(null)
    const unauthorized = createResponse()
    await sseHandler(createRequest(), unauthorized)
    expect(transportMocks.addClient).not.toHaveBeenCalled()
  })

  it('registers a stream, writes heartbeats, and removes it on close', async () => {
    const { sseHandler } = await import('./sseHandler.js')
    const request = createRequest()
    const response = createResponse()

    sseHandler(request, response)
    expect(response.writeHead).toHaveBeenCalledWith(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    })
    expect(response.write).toHaveBeenCalledWith('retry: 3000\n:ok\n\n')
    expect(transportMocks.addClient).toHaveBeenCalledWith('session-1', 'client-1', response)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(response.write).toHaveBeenCalledWith(':\n\n')

    request.emit('close')
    expect(transportMocks.removeClient).toHaveBeenCalledWith('session-1', 'client-1')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears a heartbeat whose response is no longer writable', async () => {
    const { sseHandler } = await import('./sseHandler.js')
    const response = createResponse()
    sseHandler(createRequest(), response)
    vi.mocked(response.write).mockImplementation(() => {
      throw new Error('closed')
    })

    await vi.advanceTimersByTimeAsync(15_000)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('getTranscript', () => {
  it('returns stored messages and reports retrieval failures', async () => {
    const { getTranscript } = await import('./transcriptHandler.js')
    const messages = [{
      id: 'message-1',
      role: 'user',
      text: 'status?',
      timestamp: '2026-12-10T12:00:00Z',
    }]
    transportMocks.getMessages.mockReturnValueOnce(messages)
    const response = createResponse()

    await getTranscript(createRequest(), response)
    expect(response.json).toHaveBeenCalledWith(messages)

    transportMocks.getMessages.mockImplementationOnce(() => {
      throw new Error('store unavailable')
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failure = createResponse()
    await getTranscript(createRequest(), failure)
    expect(failure.status).toHaveBeenCalledWith(500)
    expect(failure.json).toHaveBeenCalledWith({ error: 'Failed to retrieve transcript' })
  })
})
