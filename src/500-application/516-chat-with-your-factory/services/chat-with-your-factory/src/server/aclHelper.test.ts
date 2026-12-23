import type { Response } from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Session } from '../shared/types.js'

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }))

vi.mock('./sessionStore.js', () => ({ sessionStore: { getSession } }))

import { getAuthorizedSession, getAuthorizedSessionFor } from './aclHelper.js'

const SESSION: Session = {
  id: 'session-1',
  userId: 'user-1',
  title: 'Test',
  createdAt: '2026-12-10T12:00:00Z',
  lastActivityAt: '2026-12-10T12:00:00Z',
  status: 'active',
  participants: ['user-1'],
  participantNames: { 'user-1': 'Test User' },
  metadata: {},
}

function createResponse() {
  const json = vi.fn()
  const response = Object.create(null) as Response
  response.status = vi.fn().mockReturnValue(response)
  response.json = json
  return { response, json }
}

afterEach(() => {
  getSession.mockReset()
})

describe('session authorization', () => {
  it('returns a session to an existing participant', () => {
    getSession.mockReturnValue(SESSION)
    const { response, json } = createResponse()

    expect(getAuthorizedSession(response, SESSION.id, 'user-1')).toBe(SESSION)
    expect(json).not.toHaveBeenCalled()
  })

  it('returns 404 when the session does not exist', () => {
    getSession.mockReturnValue(undefined)
    const { response, json } = createResponse()

    expect(getAuthorizedSession(response, SESSION.id, 'user-1')).toBeNull()
    expect(response.status).toHaveBeenCalledWith(404)
    expect(json).toHaveBeenCalledWith({ error: 'Session not found' })
  })

  it('returns 403 when the user is not a participant', () => {
    getSession.mockReturnValue(SESSION)
    const { response, json } = createResponse()

    expect(getAuthorizedSession(response, SESSION.id, 'user-2')).toBeNull()
    expect(response.status).toHaveBeenCalledWith(403)
    expect(json).toHaveBeenCalledWith({ error: 'Not a participant of this session' })
  })

  it('supports side-effect-free authorization for streaming paths', () => {
    getSession.mockImplementation((sessionId: string) => (
      sessionId === SESSION.id ? SESSION : undefined
    ))

    expect(getAuthorizedSessionFor(SESSION.id, 'user-1')).toBe(SESSION)
    expect(getAuthorizedSessionFor(SESSION.id, 'user-2')).toBeNull()
    expect(getAuthorizedSessionFor('missing', 'user-1')).toBeNull()
  })
})
