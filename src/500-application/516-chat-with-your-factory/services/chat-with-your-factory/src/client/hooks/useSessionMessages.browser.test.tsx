// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TranscriptMessage } from '../../shared/types.js'
import { useSessionMessages } from './useSessionMessages.js'

const hookMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}))

vi.mock('../utils/apiFetch.js', () => ({ apiFetch: hookMocks.apiFetch }))

type EventHandler = (...args: unknown[]) => void

class MockEventSource {
  static instances: MockEventSource[] = []
  readonly url: string
  readonly withCredentials: boolean
  readonly close = vi.fn()
  readonly listeners = new Map<string, EventHandler>()
  readyState = 0
  onopen: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null

  constructor(url: string | URL, options?: EventSourceInit) {
    this.url = url.toString()
    this.withCredentials = options?.withCredentials ?? false
    MockEventSource.instances.push(this)
  }

  addEventListener(type: string, listener: EventHandler): void {
    this.listeners.set(type, listener)
  }

  emit(type: string, ...args: unknown[]): void {
    this.listeners.get(type)?.(...args)
  }
}

let root: Root | undefined
let container: HTMLDivElement | undefined

async function renderSessionMessages(
  sessionId: string | null,
  onMessage: (message: TranscriptMessage) => void,
) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness() {
    useSessionMessages({ sessionId, onMessage })
    return null
  }

  act(() => {
    root?.render(<Harness />)
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('EventSource', MockEventSource)
  MockEventSource.instances.length = 0
  hookMocks.apiFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: vi.fn().mockResolvedValue({ ticket: 'ticket-1' }),
  })
})

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount())
  }
  root = undefined
  container?.remove()
  container = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useSessionMessages browser harness', () => {
  it('mints tickets, forwards valid messages, and reconnects after an EventSource error', async () => {
    const onMessage = vi.fn()
    await renderSessionMessages('session-1', onMessage)

    expect(hookMocks.apiFetch).toHaveBeenCalledWith(
      '/api/sessions/session-1/sse-ticket',
      { method: 'POST' },
    )
    expect(MockEventSource.instances).toHaveLength(1)
    const source = MockEventSource.instances[0]
    expect(source.url).toBe(
      '/api/sessions/session-1/events?sseTicket=ticket-1',
    )
    expect(source.withCredentials).toBe(true)

    await act(async () => {
      source.emit('message', {
        data: JSON.stringify({
          id: 'message-1',
          role: 'assistant',
          text: 'ready',
          timestamp: '2026-12-10T12:00:00Z',
        }),
      })
      source.emit('message', { data: '{not-json' })
    })
    expect(onMessage).toHaveBeenCalledTimes(1)

    vi.useFakeTimers()
    await act(async () => {
      source.onerror?.(new Event('error'))
      await vi.advanceTimersByTimeAsync(1_000)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(source.close).toHaveBeenCalledOnce()
    expect(hookMocks.apiFetch).toHaveBeenCalledTimes(2)
    expect(MockEventSource.instances).toHaveLength(2)
  })

  it('does not open an EventSource without a session', async () => {
    await renderSessionMessages(null, vi.fn())

    expect(hookMocks.apiFetch).not.toHaveBeenCalled()
    expect(MockEventSource.instances).toHaveLength(0)
  })
})
