// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseSpeechRecognitionResult } from './useSpeechRecognition.js'
import { useVoiceLive } from './useVoiceLive.js'

const voiceMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  decode: vi.fn(),
  calculateSchedule: vi.fn(),
  clearSources: vi.fn(),
}))

vi.mock('../utils/apiFetch.js', () => ({ apiFetch: voiceMocks.apiFetch }))
vi.mock('../audio/pcmPlayback.js', () => ({
  decodeBase64Pcm16: voiceMocks.decode,
  calculatePlaybackSchedule: voiceMocks.calculateSchedule,
  clearPlaybackSources: voiceMocks.clearSources,
}))

class MockWebSocket {
  static readonly OPEN = 1
  static readonly CONNECTING = 0
  static instances: MockWebSocket[] = []
  readonly url: string
  readonly send = vi.fn()
  readonly close = vi.fn()
  readyState = MockWebSocket.CONNECTING
  binaryType = ''
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null

  constructor(url: string | URL) {
    this.url = url.toString()
    MockWebSocket.instances.push(this)
  }

  open(): void {
    this.readyState = MockWebSocket.OPEN
    this.onopen?.(new Event('open'))
  }
}

class MockWorkletNode {
  static instances: MockWorkletNode[] = []
  port: { onmessage: ((event: MessageEvent<ArrayBuffer>) => void) | null } = {
    onmessage: null,
  }
  readonly disconnect = vi.fn()

  constructor(
    _context: AudioContext,
    _name: string,
  ) {
    void _context
    void _name
    MockWorkletNode.instances.push(this)
  }
}

class MockBufferSource {
  buffer: AudioBuffer | null = null
  readonly connect = vi.fn()
  readonly disconnect = vi.fn()
  readonly start = vi.fn()
  private ended: (() => void) | null = null

  addEventListener(event: string, listener: () => void): void {
    if (event === 'ended') this.ended = listener
  }

  finish(): void {
    this.ended?.()
  }
}

class MockAudioContext {
  static instances: MockAudioContext[] = []
  state: AudioContextState = 'running'
  currentTime = 1
  readonly destination = {} as AudioDestinationNode
  readonly audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) }
  readonly resume = vi.fn().mockResolvedValue(undefined)
  readonly close = vi.fn(async () => {
    this.state = 'closed'
  })
  readonly sources: MockBufferSource[] = []

  constructor() {
    MockAudioContext.instances.push(this)
  }

  createMediaStreamSource() {
    return { connect: vi.fn() }
  }

  createBuffer(): AudioBuffer {
    return {
      copyToChannel: vi.fn(),
    } as unknown as AudioBuffer
  }

  createBufferSource(): AudioBufferSourceNode {
    const source = new MockBufferSource()
    this.sources.push(source)
    return source as unknown as AudioBufferSourceNode
  }
}

let root: Root | undefined
let container: HTMLDivElement | undefined
let latest: UseSpeechRecognitionResult | undefined

async function renderVoice(options: Parameters<typeof useVoiceLive>[0]) {
  function Harness() {
    latest = useVoiceLive(options)
    return null
  }

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root?.render(<Harness />))
  await act(async () => {
    await Promise.resolve()
  })
  if (!latest) throw new Error('useVoiceLive did not render')
  return latest
}

beforeEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('WebSocket', MockWebSocket)
  vi.stubGlobal('AudioWorkletNode', MockWorkletNode)
  vi.stubGlobal('AudioContext', MockAudioContext)
  MockWebSocket.instances.length = 0
  MockAudioContext.instances.length = 0
  MockWorkletNode.instances.length = 0
  voiceMocks.apiFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: vi.fn().mockResolvedValue({ ticket: 'ticket-1' }),
  })
  voiceMocks.decode.mockReturnValue(new Float32Array([0.25, -0.25]))
  voiceMocks.calculateSchedule.mockReturnValue({ startTime: 1, endTime: 2 })
  voiceMocks.clearSources.mockImplementation((sources: Set<AudioBufferSourceNode>) => {
    sources.clear()
  })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: vi.fn().mockResolvedValue([
        { kind: 'audioinput', label: 'Virtual mic', deviceId: 'virtual' },
        { kind: 'audioinput', label: 'Factory mic', deviceId: 'device-1' },
      ]),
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

describe('useVoiceLive', () => {
  it('connects mic, ticket, WebSocket, audio, transcripts, and dispatch callbacks', async () => {
    const onFinalResult = vi.fn()
    const onDispatch = vi.fn()
    const onDispatchError = vi.fn()
    const result = await renderVoice({
      onFinalResult,
      sessionId: 'session-1',
      onDispatch,
      onDispatchError,
    })

    await act(async () => {
      await result.startListening()
    })

    const socket = MockWebSocket.instances[0]
    const audioContext = MockAudioContext.instances[0]
    expect(socket.url).toBe(
      'ws://localhost/api/voice-live?sessionId=session-1&ticket=ticket-1',
    )
    expect(audioContext.audioWorklet.addModule).toHaveBeenCalledWith(
      '/voice-live-worklet.js',
    )
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      audio: expect.objectContaining({
        channelCount: 1,
        deviceId: { exact: 'device-1' },
      }),
    })

    await act(async () => {
      socket.open()
      socket.onmessage?.({
        data: JSON.stringify({ type: 'session.ready' }),
      } as MessageEvent)
    })
    expect(latest?.isListening).toBe(true)

    const audioFrame = new Uint8Array([1, 2]).buffer
    const workletNode = audioContext.audioWorklet as unknown as {
      addModule: ReturnType<typeof vi.fn>
    }
    expect(workletNode.addModule).toHaveBeenCalled()

    await act(async () => {
      MockWorkletNode.instances[0].port.onmessage?.({
        data: audioFrame,
      } as MessageEvent<ArrayBuffer>)
      socket.onmessage?.({
        data: JSON.stringify({
          type: 'conversation.item.input_audio_transcription.completed',
          transcript: 'Line one is idle',
        }),
      } as MessageEvent)
      socket.onmessage?.({
        data: JSON.stringify({ type: 'dispatching', turnId: 'turn-1' }),
      } as MessageEvent)
      socket.onmessage?.({
        data: JSON.stringify({
          type: 'dispatch.failed',
          turnId: 'turn-1',
          error: 'dispatch failed',
        }),
      } as MessageEvent)
      socket.onmessage?.({
        data: JSON.stringify({
          type: 'response.audio.delta',
          delta: 'AQID',
        }),
      } as MessageEvent)
    })

    expect(socket.send).toHaveBeenCalledWith(audioFrame)
    expect(onFinalResult).toHaveBeenCalledWith('Line one is idle')
    expect(onDispatch).toHaveBeenCalledWith('turn-1')
    expect(onDispatchError).toHaveBeenCalledWith('turn-1', 'dispatch failed')
    expect(audioContext.sources[0].start).toHaveBeenCalledWith(1)
    expect(latest?.error).toBe('dispatch failed')
    expect(audioFrame.byteLength).toBe(2)
  })

  it('surfaces ticket failures and unsupported browser state', async () => {
    voiceMocks.apiFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: vi.fn().mockResolvedValue({ error: 'Voice Live disabled' }),
    })
    const result = await renderVoice({
      onFinalResult: vi.fn(),
      sessionId: 'session-1',
    })

    await act(async () => {
      await result.startListening()
    })
    expect(latest?.error).toBe('Voice Live disabled')
    expect(MockWebSocket.instances).toHaveLength(0)

    if (root) act(() => root?.unmount())
    root = undefined
    vi.stubGlobal('AudioWorkletNode', undefined)
    const unsupported = await renderVoice({
      onFinalResult: vi.fn(),
      sessionId: 'session-1',
    })
    expect(unsupported.isSupported).toBe(false)
  })

  it('closes media and reports abnormal WebSocket shutdown', async () => {
    const result = await renderVoice({
      onFinalResult: vi.fn(),
      sessionId: 'session-1',
    })
    await act(async () => {
      await result.startListening()
    })
    const socket = MockWebSocket.instances[0]
    const context = MockAudioContext.instances[0]

    await act(async () => {
      socket.onclose?.({
        code: 1011,
        reason: '',
      } as CloseEvent)
    })

    expect(latest?.isListening).toBe(false)
    expect(latest?.error).toBe('Voice service unavailable')
    expect(context.close).toHaveBeenCalledOnce()
    expect(socket.close).toHaveBeenCalled()
  })
})
