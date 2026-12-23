import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { consumeSseTicket, mintSseTicket } from './sseTicketStore.js'

const ENTRY = {
  userId: 'user-1',
  displayName: 'Test User',
  tenantId: 'tenant-1',
  ssoToken: 'token-1',
  expectedPath: '/sessions/session-1/events',
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SSE tickets', () => {
  it('returns the bound identity once for the expected path', () => {
    const ticket = mintSseTicket(ENTRY)

    expect(consumeSseTicket(ticket, ENTRY.expectedPath)).toEqual({
      userId: ENTRY.userId,
      displayName: ENTRY.displayName,
      tenantId: ENTRY.tenantId,
      ssoToken: ENTRY.ssoToken,
    })
    expect(consumeSseTicket(ticket, ENTRY.expectedPath)).toBeNull()
  })

  it('consumes a ticket even when the path binding fails', () => {
    const ticket = mintSseTicket(ENTRY)

    expect(consumeSseTicket(ticket, '/sessions/other/events')).toBeNull()
    expect(consumeSseTicket(ticket, ENTRY.expectedPath)).toBeNull()
  })

  it('rejects expired and empty tickets', () => {
    const ticket = mintSseTicket(ENTRY)
    vi.advanceTimersByTime(30_001)

    expect(consumeSseTicket(ticket, ENTRY.expectedPath)).toBeNull()
    expect(consumeSseTicket('', ENTRY.expectedPath)).toBeNull()
  })
})
