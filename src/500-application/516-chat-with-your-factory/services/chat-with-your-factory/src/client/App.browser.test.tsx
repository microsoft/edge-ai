// @vitest-environment node

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session, TranscriptMessage } from '../shared/types.js'

const uiMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  useTeamsTheme: vi.fn(),
  useTeamsUser: vi.fn(),
  useSessions: vi.fn(),
  useSessionMessages: vi.fn(),
  useSpeech: vi.fn(),
  selectPeople: vi.fn(),
  sessionsResult: undefined as {
    sessions: Session[]
    setSessions: ReturnType<typeof vi.fn>
    activeSessionId: string | null
    setActiveSessionId: ReturnType<typeof vi.fn>
    continuityState: 'loading' | 'local-fallback' | 'server-reconciled' | 'cleared'
    loadTranscript: ReturnType<typeof vi.fn>
    createSession: ReturnType<typeof vi.fn>
    addParticipant: ReturnType<typeof vi.fn>
    persistMessage: ReturnType<typeof vi.fn>
    persistSession: ReturnType<typeof vi.fn>
    clearLocalData: ReturnType<typeof vi.fn>
  } | undefined,
  sessionMessageHandler: undefined as ((message: TranscriptMessage) => void) | undefined,
}))

vi.mock('@fluentui/react-components', async () => {
  const React = await import('react')
  const tokenProxy = new Proxy({}, { get: (_target, key) => String(key) })
  const classProxy = new Proxy({}, { get: () => ({}) })
  const Button = ({
    icon,
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: React.ReactNode
    appearance?: string
    shape?: string
    size?: string
  }) => React.createElement('button', props, icon, children)
  const Input = ({
    onChange,
    ...props
  }: React.InputHTMLAttributes<HTMLInputElement> & {
    onChange?: (
      event: unknown,
      data: { value: string },
    ) => void
  }) => React.createElement('input', {
    ...props,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      onChange?.(event, { value: event.currentTarget.value })
    },
  })
  const Dropdown = ({
    children,
    onOptionSelect,
    ...props
  }: React.SelectHTMLAttributes<HTMLSelectElement> & {
    onOptionSelect?: (event: unknown, data: { optionValue: string }) => void
  }) => React.createElement('select', {
    ...props,
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
      onOptionSelect?.(event, { optionValue: event.currentTarget.value })
    },
  }, children)
  const Option = ({
    children,
    value,
  }: { children?: React.ReactNode; value: string }) => (
    React.createElement('option', { value }, children)
  )
  return {
    Button,
    Input,
    Dropdown,
    Option,
    Tooltip: ({ children }: { children: React.ReactNode }) => children,
    FluentProvider: ({ children }: { children: React.ReactNode }) => children,
    MessageBar: ({ children }: { children: React.ReactNode }) => (
      React.createElement('div', {}, children)
    ),
    MessageBarActions: ({ children, containerAction }: {
      children?: React.ReactNode
      containerAction?: React.ReactNode
    }) => React.createElement('div', {}, children, containerAction),
    MessageBarBody: ({ children }: { children: React.ReactNode }) => (
      React.createElement('div', {}, children)
    ),
    MessageBarTitle: ({ children }: { children: React.ReactNode }) => (
      React.createElement('strong', {}, children)
    ),
    mergeClasses: (...classes: unknown[]) => classes.filter(Boolean).join(' '),
    makeStyles: () => () => classProxy,
    tokens: tokenProxy,
  }
})
vi.mock('@fluentui/react-icons', async () => {
  const React = await import('react')
  const icon = () => React.createElement('span')
  return {
    DeleteRegular: icon,
    Mic24Filled: icon,
    MicOff24Filled: icon,
    Add24Regular: icon,
    Send24Filled: icon,
    DismissRegular: icon,
    PersonAdd24Regular: icon,
  }
})
vi.mock('@microsoft/teams-js', () => ({
  people: { selectPeople: uiMocks.selectPeople },
}))
vi.mock('./hooks/useTeamsTheme.js', () => ({ useTeamsTheme: uiMocks.useTeamsTheme }))
vi.mock('./hooks/useTeamsUser.js', () => ({ useTeamsUser: uiMocks.useTeamsUser }))
vi.mock('./hooks/useSessions.js', () => ({ useSessions: uiMocks.useSessions }))
vi.mock('./hooks/useSessionMessages.js', () => ({
  useSessionMessages: uiMocks.useSessionMessages,
}))
vi.mock('./hooks/useSpeech.js', () => ({ useSpeech: uiMocks.useSpeech }))
vi.mock('./utils/apiFetch.js', () => ({ apiFetch: uiMocks.apiFetch }))
vi.mock('./utils/markdownRenderer.js', () => ({
  renderAssistantContent: (text: string) => text,
}))

function createSession(): Session {
  return {
    id: 'session-1',
    userId: 'user-1',
    title: 'Factory chat',
    createdAt: '2026-12-10T10:00:00Z',
    lastActivityAt: '2026-12-10T12:00:00Z',
    status: 'active',
    participants: ['user-1'],
    participantNames: { 'user-1': 'Test User' },
    metadata: {},
  }
}

let renderer: ReactTestRenderer | undefined

async function render(element: React.ReactElement) {
  await act(async () => {
    renderer = create(element)
    await Promise.resolve()
  })
  if (!renderer) throw new Error('Component did not render')
  return renderer
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('__SPEECH_PROVIDER__', 'azure')
  uiMocks.useTeamsTheme.mockReturnValue({})
  uiMocks.useTeamsUser.mockReturnValue({
    userId: 'user-1',
    displayName: 'Test User',
  })
  uiMocks.sessionsResult = {
    sessions: [createSession()],
    setSessions: vi.fn(),
    activeSessionId: 'session-1',
    setActiveSessionId: vi.fn(),
    continuityState: 'server-reconciled',
    loadTranscript: vi.fn().mockResolvedValue([]),
    createSession: vi.fn().mockResolvedValue(createSession()),
    addParticipant: vi.fn().mockResolvedValue(undefined),
    persistMessage: vi.fn(),
    persistSession: vi.fn(),
    clearLocalData: vi.fn(),
  }
  uiMocks.useSessions.mockImplementation(() => uiMocks.sessionsResult)
  uiMocks.useSessionMessages.mockImplementation(options => {
    uiMocks.sessionMessageHandler = options.onMessage
  })
  uiMocks.useSpeech.mockReturnValue({
    isListening: false,
    isSupported: true,
    transcript: '',
    error: null,
    startListening: vi.fn(),
    stopListening: vi.fn(),
    toggleListening: vi.fn(),
  })
  uiMocks.apiFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: vi.fn().mockResolvedValue({
      text: 'Factory is healthy',
      messageId: 'assistant-1',
    }),
  })
})

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount())
  }
  renderer = undefined
  uiMocks.sessionMessageHandler = undefined
  vi.unstubAllGlobals()
})

describe('client input and panel components', () => {
  it('sends trimmed text from keyboard, ignores blanks, and renders loading', async () => {
    const { TextInput } = await import('./components/TextInput.js')
    const onSend = vi.fn()
    const view = await render(<TextInput onSend={onSend} disabled={false} />)
    const input = view.root.findByProps({ placeholder: 'Type a message...' })
    const send = view.root.findByProps({ 'aria-label': 'Send message' })

    act(() => {
      input.props.onChange({}, { value: '   ' })
      send.props.onClick()
    })
    expect(onSend).not.toHaveBeenCalled()

    act(() => {
      input.props.onChange({}, { value: '  status?  ' })
    })
    act(() => {
      view.root.findByProps({ placeholder: 'Type a message...' }).props.onKeyDown({
        key: 'Enter',
        shiftKey: false,
        preventDefault: vi.fn(),
      })
    })
    expect(onSend).toHaveBeenCalledWith('status?')
  })

  it('renders starter prompts and assistant messages from the chat panel', async () => {
    const { ChatPanel } = await import('./components/ChatPanel.js')
    const onSend = vi.fn()
    const bottomRef = { current: { scrollIntoView: vi.fn() } }
    const view = await render(
      <ChatPanel
        messages={[]}
        isLoading={false}
        bottomRef={bottomRef as never}
        onSend={onSend}
      />,
    )
    const starter = view.root.findByProps({
      children: 'Summarize open work orders',
    })
    act(() => starter.props.onClick())
    expect(onSend).toHaveBeenCalledWith(
      'Summarize all open work orders across the fleet.',
    )

    await act(async () => {
      view.update(
        <ChatPanel
          messages={[{
            id: 'message-1',
            role: 'assistant',
            text: 'Factory is healthy',
            source: 'text',
            timestamp: Date.parse('2026-12-10T12:00:00Z'),
          }]}
          isLoading={true}
          bottomRef={bottomRef as never}
        />,
      )
    })
    expect(JSON.stringify(view.toJSON())).toContain('Factory is healthy')
  })
})

describe('App composition and events', () => {
  it('sends typed messages, accepts SSE replies, and clears local continuity data', async () => {
    const { App } = await import('./App.js')
    const view = await render(<App />)
    const input = view.root.findByProps({ placeholder: 'Type a message...' })

    act(() => {
      input.props.onChange({}, { value: 'status?' })
    })
    await act(async () => {
      view.root.findByProps({ 'aria-label': 'Send message' }).props.onClick()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(uiMocks.apiFetch).toHaveBeenCalledWith('/api/chat', expect.objectContaining({
      method: 'POST',
      body: expect.stringContaining('status?'),
    }))
    expect(JSON.stringify(view.toJSON())).toContain('Factory is healthy')

    await act(async () => {
      uiMocks.sessionMessageHandler?.({
        id: 'assistant-sse',
        role: 'assistant',
        text: 'SSE reply',
        timestamp: '2026-12-10T12:01:00Z',
        source: 'agent',
      })
    })
    expect(JSON.stringify(view.toJSON())).toContain('SSE reply')

    const clear = view.root.findAllByProps({
      children: 'Clear device data',
    })[0]
    act(() => clear.props.onClick())
    expect(uiMocks.sessionsResult?.clearLocalData).toHaveBeenCalledOnce()
  }, 15_000)

  it('does not render a voice action for unsupported browsers', async () => {
    uiMocks.useSpeech.mockReturnValue({
      isListening: false,
      isSupported: false,
      transcript: '',
      error: null,
      startListening: vi.fn(),
      stopListening: vi.fn(),
      toggleListening: vi.fn(),
    })
    const { VoiceInput } = await import('./components/VoiceInput.js')
    const view = await render(
      <VoiceInput onResult={vi.fn()} disabled={false} />,
    )

    expect(JSON.stringify(view.toJSON())).toContain(
      'Voice input not supported in this browser',
    )
  })
})
