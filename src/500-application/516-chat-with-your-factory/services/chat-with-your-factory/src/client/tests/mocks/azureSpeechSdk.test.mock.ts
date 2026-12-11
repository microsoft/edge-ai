type RecognizingHandler = (
  sender: unknown,
  event: { result: { text?: string } },
) => void
type RecognizedHandler = (
  sender: unknown,
  event: { result: { reason: number; text?: string } },
) => void
type CanceledHandler = (
  sender: unknown,
  event: { reason: number; errorDetails: string },
) => void

export const ResultReason = {
  RecognizedSpeech: 3,
}

export const CancellationReason = {
  Error: 1,
}

export class SpeechRecognizer {
  recognizing: RecognizingHandler | null = null
  recognized: RecognizedHandler | null = null
  canceled: CanceledHandler | null = null
  sessionStopped: (() => void) | null = null
  authorizationToken = ''
  closeCalls = 0
  startCalls = 0
  stopCalls = 0
  readonly close = () => {
    this.closeCalls += 1
  }
  readonly stopContinuousRecognitionAsync = (
    success: () => void,
    failure?: (error: unknown) => void,
  ) => {
    void failure
    this.stopCalls += 1
    success()
  }
  readonly startContinuousRecognitionAsync = (
    success?: () => void,
    failure?: (error: unknown) => void,
  ) => {
    void failure
    this.startCalls += 1
    success?.()
  }

  constructor(
    readonly config: Record<string, unknown>,
    readonly audio: Record<string, unknown>,
  ) {
    speechSdkMock.instances.push(this)
  }
}

export const speechSdkMock = {
  instances: [] as SpeechRecognizer[],
  authorizationCalls: [] as Array<[string, string]>,
  microphoneConfigCalls: 0,
  reset() {
    this.instances.length = 0
    this.authorizationCalls.length = 0
    this.microphoneConfigCalls = 0
  },
  fromAuthorizationToken: (token: string, region: string) => {
    speechSdkMock.authorizationCalls.push([token, region])
    return {
      speechRecognitionLanguage: '',
    }
  },
  fromDefaultMicrophoneInput: () => {
    speechSdkMock.microphoneConfigCalls += 1
    return {}
  },
}

export const SpeechConfig = {
  fromAuthorizationToken: speechSdkMock.fromAuthorizationToken,
}

export const AudioConfig = {
  fromDefaultMicrophoneInput: speechSdkMock.fromDefaultMicrophoneInput,
}
