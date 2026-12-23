import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const teamsMocks = vi.hoisted(() => ({
  initialize: vi.fn(),
  getContext: vi.fn(),
  getAuthToken: vi.fn(),
}))

vi.mock('@microsoft/teams-js', () => ({
  app: {
    initialize: teamsMocks.initialize,
    getContext: teamsMocks.getContext,
  },
  authentication: {
    getAuthToken: teamsMocks.getAuthToken,
  },
}))

function tokenWithExpiry(expirySeconds: number): string {
  const payload = Buffer.from(JSON.stringify({ exp: expirySeconds })).toString('base64url')
  return `header.${payload}.signature`
}

async function loadApiFetch(hostname = 'app.example.com') {
  vi.resetModules()
  vi.stubGlobal('window', { location: { hostname } })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })))
  return import('./apiFetch.js')
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  teamsMocks.initialize.mockReset().mockResolvedValue(undefined)
  teamsMocks.getContext.mockReset().mockResolvedValue({
    user: { id: 'user-1', displayName: 'Teams User', userPrincipalName: 'user@example.com' },
  })
  teamsMocks.getAuthToken.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('apiFetch', () => {
  it('attaches a valid cached bearer token to requests', async () => {
    const token = tokenWithExpiry(Date.now() / 1000 + 600)
    teamsMocks.getAuthToken.mockResolvedValue(token)
    const { apiFetch } = await loadApiFetch()
    const init = { headers: { 'X-Custom': 'value' } }

    await apiFetch('/api/one', init)
    await apiFetch('/api/two')

    const fetchMock = vi.mocked(fetch)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('X-Custom')).toBe('value')
    expect(teamsMocks.getAuthToken).toHaveBeenCalledOnce()
  })

  it('does not attach an expired bearer token to remote requests', async () => {
    teamsMocks.getAuthToken.mockResolvedValue(tokenWithExpiry(Date.now() / 1000 - 1))
    const { apiFetch } = await loadApiFetch()

    await apiFetch('/api/protected')

    const headers = new Headers(vi.mocked(fetch).mock.calls[0][1]?.headers)
    expect(headers.has('Authorization')).toBe(false)
    expect(headers.has('x-user-id')).toBe(false)
  })

  it.each(['localhost', '127.0.0.1', 'edge.use.devtunnels.ms'])(
    'uses identity headers only on local fallback host %s',
    async (hostname) => {
      teamsMocks.getAuthToken.mockResolvedValue(null)
      const { apiFetch } = await loadApiFetch(hostname)

      await apiFetch('/api/protected')

      const headers = new Headers(vi.mocked(fetch).mock.calls[0][1]?.headers)
      expect(headers.get('x-user-id')).toBe('user-1')
      expect(headers.get('x-user-name')).toBe('Teams User')
    },
  )

  it('returns no SSO token outside Teams context', async () => {
    teamsMocks.initialize.mockRejectedValue(new Error('not in Teams'))
    const { getSsoToken } = await loadApiFetch()

    await expect(getSsoToken()).resolves.toBeNull()
    expect(teamsMocks.getAuthToken).not.toHaveBeenCalled()
  })
})
