import type { Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'

function createResponse(): Response {
  return {
    write: vi.fn(),
  } as unknown as Response
}

async function loadRegistry() {
  vi.resetModules()
  return (await import('./sseRegistry.js')).sseRegistry
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

describe('sseRegistry', () => {
  it('tracks clients per session and broadcasts the event payload', async () => {
    const registry = await loadRegistry()
    const first = createResponse()
    const second = createResponse()

    registry.addClient('session-1', 'client-1', first)
    registry.addClient('session-1', 'client-2', second)
    registry.addClient('session-2', 'client-3', createResponse())
    registry.broadcast('session-1', {
      id: 'message-1',
      role: 'assistant',
      text: 'ready',
      timestamp: '2026-12-10T12:00:00Z',
    })

    const expectedPayload = 'event: message\ndata: {"id":"message-1","role":"assistant","text":"ready","timestamp":"2026-12-10T12:00:00Z"}\n\n'
    expect(first.write).toHaveBeenCalledWith(expectedPayload)
    expect(second.write).toHaveBeenCalledWith(expectedPayload)
    expect(registry.getClientCount('session-1')).toBe(2)
    expect(registry.getClientCount('session-2')).toBe(1)
  })

  it('drops failed writers and cleans up empty sessions', async () => {
    const registry = await loadRegistry()
    const failed = createResponse()
    const healthy = createResponse()
    vi.mocked(failed.write).mockImplementation(() => {
      throw new Error('closed')
    })
    registry.addClient('session-1', 'failed', failed)
    registry.addClient('session-1', 'healthy', healthy)

    registry.broadcast('session-1', {
      id: 'message-1',
      role: 'assistant',
      text: 'ready',
      timestamp: '2026-12-10T12:00:00Z',
    })

    expect(registry.getClientCount('session-1')).toBe(1)
    registry.removeClient('session-1', 'healthy')
    registry.removeClient('session-1', 'missing')
    expect(registry.getClientCount('session-1')).toBe(0)
  })

  it('no-ops when broadcasting or removing from an empty session', async () => {
    const registry = await loadRegistry()

    expect(() => registry.removeClient('missing', 'client-1')).not.toThrow()
    expect(() => registry.broadcast('missing', {
      id: 'message-1',
      role: 'assistant',
      text: 'ready',
      timestamp: '2026-12-10T12:00:00Z',
    })).not.toThrow()
    expect(registry.getClientCount('missing')).toBe(0)
  })
})
