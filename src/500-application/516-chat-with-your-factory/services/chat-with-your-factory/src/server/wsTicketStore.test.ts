import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { consumeTicket, mintTicket } from './wsTicketStore.js'

const ENTRY = {
  userId: 'user-1',
  displayName: 'Test User',
  tenantId: 'tenant-1',
  sessionId: 'session-1',
  ssoToken: 'token-1',
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('WebSocket tickets', () => {
  it('returns the bound identity once for the expected session', () => {
    const ticket = mintTicket(ENTRY)

    expect(consumeTicket(ticket, ENTRY.sessionId)).toEqual(ENTRY)
    expect(consumeTicket(ticket, ENTRY.sessionId)).toBeNull()
  })

  it('consumes a ticket when session binding fails', () => {
    const ticket = mintTicket(ENTRY)

    expect(consumeTicket(ticket, 'session-2')).toBeNull()
    expect(consumeTicket(ticket, ENTRY.sessionId)).toBeNull()
  })

  it('rejects expired and empty tickets', () => {
    const ticket = mintTicket(ENTRY)
    vi.advanceTimersByTime(30_001)

    expect(consumeTicket(ticket, ENTRY.sessionId)).toBeNull()
    expect(consumeTicket('', ENTRY.sessionId)).toBeNull()
  })
})
