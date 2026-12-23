// @vitest-environment node

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseSpeechRecognitionResult } from './useSpeechRecognition.js'
import { useAzureSpeech } from './useAzureSpeech.js'
import { speechSdkMock } from '../tests/mocks/azureSpeechSdk.test.mock.js'

const speechMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}))
vi.mock('../utils/apiFetch.js', () => ({ apiFetch: speechMocks.apiFetch }))

let renderer: ReactTestRenderer | undefined
let latest: UseSpeechRecognitionResult | undefined

async function renderSpeech(onFinalResult = vi.fn()) {
  function Harness() {
    latest = useAzureSpeech({ onFinalResult })
    return null
  }

  await act(async () => {
    renderer = create(<Harness />)
    await Promise.resolve()
  })
  if (!latest) throw new Error('useAzureSpeech did not render')
  return { result: latest, onFinalResult }
}

beforeEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  speechSdkMock.reset()
  speechMocks.apiFetch.mockResolvedValue({
    ok: true,
    json: vi.fn().mockResolvedValue({ token: 'speech-token', region: 'westus3' }),
  })
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      }),
    },
  })
})

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount())
  }
  renderer = undefined
  latest = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useAzureSpeech', () => {
  it('starts recognition and streams interim and final text', async () => {
    const { result, onFinalResult } = await renderSpeech()

    await act(async () => {
      await result.startListening()
    })
    const recognizer = speechSdkMock.instances[0]

    expect(latest?.isListening).toBe(true)
    expect(recognizer.startCalls).toBe(1)
    expect(speechSdkMock.authorizationCalls).toEqual([
      ['speech-token', 'westus3'],
    ])

    await act(async () => {
      recognizer.recognizing?.(recognizer, { result: { text: 'line one' } })
      recognizer.recognized?.(recognizer, {
        result: { reason: 3, text: ' line one is idle ' },
      })
    })
    expect(onFinalResult).toHaveBeenCalledWith('line one is idle')
    expect(latest?.transcript).toBe('')

    act(() => result.stopListening())
    expect(recognizer.stopCalls).toBe(1)
    expect(recognizer.closeCalls).toBe(1)
  })

  it('surfaces microphone and server token failures without starting a recognizer', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(
      new DOMException('denied', 'NotAllowedError'),
    )
    const { result } = await renderSpeech()

    await act(async () => {
      await result.startListening()
    })
    expect(latest?.error).toBe('Microphone access denied. Check browser permissions.')
    expect(speechSdkMock.instances).toHaveLength(0)

    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValue({
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream)
    speechMocks.apiFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: vi.fn(),
    })
    await act(async () => {
      await result.startListening()
    })
    expect(latest?.error).toBe('Failed to get speech token from server.')
  })

  it('handles recognition cancellation and restarts an unexpected session stop', async () => {
    const { result } = await renderSpeech()
    await act(async () => {
      await result.startListening()
    })
    const recognizer = speechSdkMock.instances[0]

    await act(async () => {
      recognizer.sessionStopped?.()
      recognizer.canceled?.(recognizer, {
        reason: 1,
        errorDetails: 'token expired',
      })
    })

    expect(recognizer.startCalls).toBe(2)
    expect(latest?.isListening).toBe(false)
    expect(latest?.error).toBe('Speech error: token expired')
  })
})
