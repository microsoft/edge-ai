import type { NextFunction, Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authMocks = vi.hoisted(() => ({
  createRemoteJWKSet: vi.fn(() => ({})),
  jwtVerify: vi.fn(),
  consumeSseTicket: vi.fn(),
}))

vi.mock('jose', () => ({
  createRemoteJWKSet: authMocks.createRemoteJWKSet,
  jwtVerify: authMocks.jwtVerify,
}))

vi.mock('./sseTicketStore.js', () => ({
  consumeSseTicket: authMocks.consumeSseTicket,
}))

vi.mock('./sessionsHandler.js', () => ({
  sanitizeDisplayName: (value: string | undefined, fallback = 'Unknown') => (
    value?.trim() || fallback
  ),
}))

const DEFAULT_ENV = {
  TEAMS_AUTH_AUDIENCES: 'api://edge-ai-client',
  SKIP_AUTH: '',
  AUTH_REQUIRED: '',
  WEBSITE_SITE_NAME: '',
  WEBSITE_INSTANCE_ID: '',
  APP_HOSTNAME: '',
}

function createRequest(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    query: {},
    path: '/sessions/session-1/events',
    hostname: 'localhost',
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  } as Request
}

function createResponse() {
  const response = Object.create(null) as Response
  response.status = vi.fn().mockReturnValue(response)
  response.json = vi.fn()
  return response
}

async function loadMiddleware(environment: Partial<typeof DEFAULT_ENV> = {}) {
  vi.resetModules()
  const values = { ...DEFAULT_ENV, ...environment }
  for (const [key, value] of Object.entries(values)) {
    vi.stubEnv(key, value)
  }
  return import('./authMiddleware.js')
}

beforeEach(() => {
  authMocks.jwtVerify.mockReset()
  authMocks.consumeSseTicket.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('requireAuth', () => {
  it('accepts a verified Teams bearer token and records user context', async () => {
    authMocks.jwtVerify.mockResolvedValue({
      payload: {
        iss: 'https://login.microsoftonline.com/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/v2.0',
        oid: 'user-1',
        tid: 'tenant-1',
        name: 'Teams User',
      },
    })
    const { requireAuth } = await loadMiddleware()
    const request = createRequest({
      headers: { authorization: 'Bearer token-1' },
    })
    const response = createResponse()
    const next = vi.fn() as NextFunction

    await requireAuth(request, response, next)

    expect(authMocks.jwtVerify).toHaveBeenCalledWith(
      'token-1',
      expect.anything(),
      expect.objectContaining({
        audience: ['api://edge-ai-client'],
        clockTolerance: 30,
      }),
    )
    expect(request.user).toEqual({
      userId: 'user-1',
      displayName: 'Teams User',
      tenantId: 'tenant-1',
    })
    expect(request.ssoToken).toBe('token-1')
    expect(next).toHaveBeenCalledOnce()
  })

  it('rejects invalid or unexpectedly issued bearer tokens', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    authMocks.jwtVerify.mockResolvedValue({
      payload: {
        iss: 'https://attacker.example/issuer',
        oid: 'user-1',
        tid: 'tenant-1',
      },
    })
    const { requireAuth } = await loadMiddleware()
    const request = createRequest({
      headers: { authorization: 'Bearer token-1' },
    })
    const response = createResponse()
    const next = vi.fn() as NextFunction

    await requireAuth(request, response, next)

    expect(response.status).toHaveBeenCalledWith(401)
    expect(response.json).toHaveBeenCalledWith({ error: 'Invalid or expired token' })
    expect(next).not.toHaveBeenCalled()
  })

  it('exchanges a one-time SSE ticket for user context only once', async () => {
    authMocks.consumeSseTicket.mockReturnValue({
      userId: 'user-1',
      displayName: 'Ticket User',
      tenantId: 'tenant-1',
      ssoToken: 'token-1',
    })
    const { requireAuth } = await loadMiddleware()
    const request = createRequest({
      query: { sseTicket: 'ticket-1' },
    })
    const response = createResponse()
    const next = vi.fn() as NextFunction

    await requireAuth(request, response, next)

    expect(authMocks.consumeSseTicket).toHaveBeenCalledWith(
      'ticket-1',
      '/sessions/session-1/events',
    )
    expect(request.user?.userId).toBe('user-1')
    expect(request.ssoToken).toBe('token-1')
    expect(next).toHaveBeenCalledOnce()
  })

  it('rejects an invalid or expired SSE ticket', async () => {
    authMocks.consumeSseTicket.mockReturnValue(null)
    const { requireAuth } = await loadMiddleware()
    const response = createResponse()
    const next = vi.fn() as NextFunction

    await requireAuth(
      createRequest({ query: { sseTicket: 'ticket-1' } }),
      response,
      next,
    )

    expect(response.status).toHaveBeenCalledWith(401)
    expect(response.json).toHaveBeenCalledWith({ error: 'Invalid or expired SSE ticket' })
    expect(next).not.toHaveBeenCalled()
  })

  it('supports explicit standalone mode with a sanitized development identity', async () => {
    const { requireAuth } = await loadMiddleware({ AUTH_REQUIRED: 'false' })
    const response = createResponse()
    const request = createRequest({
      headers: { 'x-user-id': 'dev-1', 'x-user-name': '  Dev User  ' },
    })
    const next = vi.fn() as NextFunction

    await requireAuth(request, response, next)

    expect(request.user).toEqual({ userId: 'dev-1', displayName: 'Dev User' })
    expect(next).toHaveBeenCalledOnce()
  })

  it('allows SKIP_AUTH only from a true loopback client', async () => {
    const { requireAuth } = await loadMiddleware({ SKIP_AUTH: 'true' })
    const next = vi.fn() as NextFunction

    await requireAuth(
      createRequest({ hostname: '127.0.0.1' }),
      createResponse(),
      next,
    )

    expect(next).toHaveBeenCalledOnce()
  })

  it('fails closed when SKIP_AUTH is configured on a hosted runtime', async () => {
    const { requireAuth } = await loadMiddleware({
      SKIP_AUTH: 'true',
      WEBSITE_SITE_NAME: 'edge-ai-app',
    })
    const response = createResponse()
    const next = vi.fn() as NextFunction

    await requireAuth(createRequest(), response, next)

    expect(response.status).toHaveBeenCalledWith(401)
    expect(response.json).toHaveBeenCalledWith({
      error: 'Authentication required: SKIP_AUTH is only allowed for true loopback (localhost) traffic.',
    })
    expect(next).not.toHaveBeenCalled()
  })

  it('requires authentication by default', async () => {
    const { requireAuth } = await loadMiddleware()
    const response = createResponse()
    const next = vi.fn() as NextFunction

    await requireAuth(
      createRequest({ hostname: 'app.example.com', socket: { remoteAddress: '10.0.0.10' } as never }),
      response,
      next,
    )

    expect(response.status).toHaveBeenCalledWith(401)
    expect(response.json).toHaveBeenCalledWith({ error: 'Authentication required' })
    expect(next).not.toHaveBeenCalled()
  })
})
