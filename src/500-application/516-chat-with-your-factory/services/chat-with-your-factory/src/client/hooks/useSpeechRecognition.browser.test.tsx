// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseSpeechRecognitionResult } from './useSpeechRecognition.js'
import { useSpeechRecognition } from './useSpeechRecognition.js'

class MockSpeechRecognition {
  static instances: MockSpeechRecognition[] = []
  static throwOnStart = false
  continuous = false
  interimResults = false
  lang = ''
  readonly start = vi.fn(() => {
    if (MockSpeechRecognition.throwOnStart) throw new Error('start failed')
  })
  readonly stop = vi.fn()
  readonly abort = vi.fn()
  onresult: ((event: {
    resultIndex: number
    results: SpeechRecognitionResultList
  }) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null

  constructor() {
    MockSpeechRecognition.instances.push(this)
  }
}

let root: Root | undefined
let container: HTMLDivElement | undefined
let latest: UseSpeechRecognitionResult | undefined

async function renderRecognition(onFinalResult = vi.fn()) {
  function Harness() {
    latest = useSpeechRecognition({ onFinalResult })
    return null
  }

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root?.render(<Harness />))
  await act(async () => {
    await Promise.resolve()
  })
  if (!latest) throw new Error('useSpeechRecognition did not render')
  return { result: latest, onFinalResult }
}

function speechResult(text: string, isFinal: boolean): SpeechRecognitionResult {
  return {
    0: { transcript: text, confidence: 1 },
    isFinal,
    length: 1,
  } as unknown as SpeechRecognitionResult
}

beforeEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  MockSpeechRecognition.instances.length = 0
  MockSpeechRecognition.throwOnStart = false
  Object.defineProperty(window, 'SpeechRecognition', {
    configurable: true,
    value: MockSpeechRecognition,
  })
  Object.defineProperty(window, 'webkitSpeechRecognition', {
    configurable: true,
    value: undefined,
  })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      }),
    },
  })
})

afterEach(() => {
  if (root) act(() => root?.unmount())
  root = undefined
  container?.remove()
  container = undefined
  latest = undefined
  vi.unstubAllGlobals()
})

describe('useSpeechRecognition', () => {
  it('streams interim and final browser speech results and restarts after unexpected end', async () => {
    const { result, onFinalResult } = await renderRecognition()

    await act(async () => {
      await result.startListening()
    })
    const recognition = MockSpeechRecognition.instances[0]
    expect(latest?.isListening).toBe(true)
    expect(recognition.continuous).toBe(true)
    expect(recognition.interimResults).toBe(true)
    expect(recognition.lang).toBe('en-US')

    await act(async () => {
      recognition.onresult?.({
        resultIndex: 0,
        results: [speechResult('line one', false)] as unknown as SpeechRecognitionResultList,
      })
    })
    expect(latest?.transcript).toBe('line one')

    await act(async () => {
      recognition.onresult?.({
        resultIndex: 0,
        results: [speechResult(' line one is idle ', true)] as unknown as SpeechRecognitionResultList,
      })
      recognition.onend?.()
    })
    expect(onFinalResult).toHaveBeenCalledWith('line one is idle')
    expect(recognition.start).toHaveBeenCalledTimes(2)

    act(() => result.stopListening())
    expect(recognition.abort).toHaveBeenCalledOnce()
    expect(latest?.isListening).toBe(false)
  })

  it('surfaces microphone and recognition errors without leaking a session', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(
      new DOMException('denied', 'NotAllowedError'),
    )
    const { result } = await renderRecognition()
    await act(async () => {
      await result.startListening()
    })
    expect(latest?.error).toBe('Microphone access denied. Check browser permissions.')

    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValue({
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream)
    await act(async () => {
      await result.startListening()
    })
    const recognition = MockSpeechRecognition.instances[0]
    await act(async () => {
      recognition.onerror?.({ error: 'not-allowed' })
    })
    expect(latest?.error).toBe('Microphone access denied. Check browser permissions.')
    expect(latest?.isListening).toBe(false)
  })

  it('reports unsupported browsers and start failures', async () => {
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: undefined,
    })
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      configurable: true,
      value: undefined,
    })
    const unsupported = await renderRecognition()
    expect(unsupported.result.isSupported).toBe(false)
    await act(async () => {
      await unsupported.result.startListening()
    })
    expect(MockSpeechRecognition.instances).toHaveLength(0)

    if (root) act(() => root?.unmount())
    root = undefined
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: MockSpeechRecognition,
    })
    MockSpeechRecognition.throwOnStart = true
    const failing = await renderRecognition()
    await act(async () => {
      await failing.result.startListening()
    })
    expect(latest?.error).toBe('Failed to start speech recognition.')
  })
})
