// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session, TranscriptMessage } from '../../shared/types.js'
import { IndexedDbSessionStore } from './indexedDbSessionStore.js'

type RequestHandler<T> = ((event: Event & { target: IDBRequest<T> }) => void) | null

class FakeRequest<T> {
  result: T
  error: DOMException | null = null
  onsuccess: RequestHandler<T> = null
  onerror: RequestHandler<T> = null

  constructor(result: T) {
    this.result = result
    queueMicrotask(() => {
      this.onsuccess?.({ target: this } as unknown as Event & { target: IDBRequest<T> })
    })
  }
}

class FakeKeyRange {
  constructor(
    readonly lower: unknown,
    readonly upper: unknown,
  ) {}

  static bound(lower: unknown, upper: unknown): IDBKeyRange {
    return new FakeKeyRange(lower, upper) as unknown as IDBKeyRange
  }
}

class FakeIndex {
  constructor(
    private readonly store: FakeObjectStore,
    private readonly keyPath: string,
  ) {}

  getAll(query?: unknown): IDBRequest<unknown[]> {
    const values = this.store.values().filter(value => {
      if (query === undefined) return true
      const indexed = (value as Record<string, unknown>)[this.keyPath]
      return Array.isArray(indexed) ? indexed.includes(query) : indexed === query
    })
    return new FakeRequest(values) as unknown as IDBRequest<unknown[]>
  }
}

class FakeObjectStore {
  readonly indexNames = {
    contains: (name: string) => this.indexes.has(name),
  }
  private readonly records = new Map<string, unknown>()
  private readonly indexes = new Map<string, FakeIndex>()

  constructor(private readonly keyPath: string | string[]) {}

  values(): unknown[] {
    return [...this.records.values()]
  }

  private keyFor(value: unknown): string {
    if (Array.isArray(this.keyPath)) {
      return JSON.stringify(this.keyPath.map(key => (value as Record<string, unknown>)[key]))
    }
    return String((value as Record<string, unknown>)[this.keyPath])
  }

  put(value: unknown): IDBRequest<unknown> {
    this.records.set(this.keyFor(value), structuredClone(value))
    return new FakeRequest(this.keyFor(value)) as unknown as IDBRequest<unknown>
  }

  get(key: unknown): IDBRequest<unknown> {
    return new FakeRequest(this.records.get(String(key))) as unknown as IDBRequest<unknown>
  }

  getAll(): IDBRequest<unknown[]> {
    return new FakeRequest([...this.records.values()]) as unknown as IDBRequest<unknown[]>
  }

  delete(key: unknown): IDBRequest<undefined> {
    if (key instanceof FakeKeyRange && Array.isArray(key.lower)) {
      const sessionId = key.lower[0]
      for (const [recordKey, value] of this.records) {
        if ((value as Record<string, unknown>).sessionId === sessionId) {
          this.records.delete(recordKey)
        }
      }
    } else {
      this.records.delete(String(key))
    }
    return new FakeRequest(undefined) as unknown as IDBRequest<undefined>
  }

  clear(): IDBRequest<undefined> {
    this.records.clear()
    return new FakeRequest(undefined) as unknown as IDBRequest<undefined>
  }

  index(name: string): IDBIndex {
    const index = this.indexes.get(name)
    if (!index) throw new DOMException(`Index ${name} not found`)
    return index as unknown as IDBIndex
  }

  createIndex(name: string, keyPath: string): IDBIndex {
    const index = new FakeIndex(this, keyPath)
    this.indexes.set(name, index)
    return index as unknown as IDBIndex
  }

  deleteIndex(name: string): void {
    this.indexes.delete(name)
  }

  openCursor(): IDBRequest<IDBCursorWithValue | null> {
    return new FakeRequest(null) as unknown as IDBRequest<IDBCursorWithValue | null>
  }
}

class FakeTransaction {
  constructor(private readonly database: FakeDatabase) {}

  objectStore(name: string): IDBObjectStore {
    return this.database.store(name) as unknown as IDBObjectStore
  }

  set oncomplete(value: ((event: Event) => void) | null) {
    if (value) queueMicrotask(() => value(new Event('complete')))
  }

  set onerror(_value: ((event: Event) => void) | null) {}
  set onabort(_value: ((event: Event) => void) | null) {}
}

class FakeDatabase {
  readonly stores = new Map<string, FakeObjectStore>()
  readonly objectStoreNames = {
    contains: (name: string) => this.stores.has(name),
  }

  store(name: string): FakeObjectStore {
    const store = this.stores.get(name)
    if (!store) throw new DOMException(`Store ${name} not found`)
    return store
  }

  createObjectStore(name: string, options: { keyPath: string | string[] }): IDBObjectStore {
    const store = new FakeObjectStore(options.keyPath)
    this.stores.set(name, store)
    return store as unknown as IDBObjectStore
  }

  transaction(): IDBTransaction {
    return new FakeTransaction(this) as unknown as IDBTransaction
  }

  close(): void {}
}

class FakeOpenRequest {
  result = new FakeDatabase()
  error: DOMException | null = null
  transaction = new FakeTransaction(this.result)
  onsuccess: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onblocked: ((event: Event) => void) | null = null
  onupgradeneeded: ((event: Event) => void) | null = null

  constructor() {
    queueMicrotask(() => {
      this.onupgradeneeded?.(new Event('upgradeneeded'))
      queueMicrotask(() => this.onsuccess?.(new Event('success')))
    })
  }
}

function createIndexedDbFactory(): Pick<IDBFactory, 'open'> {
  return {
    open: vi.fn(() => new FakeOpenRequest() as unknown as IDBOpenDBRequest),
  }
}

function createSession(
  id: string,
  lastActivityAt = '2026-12-10T12:00:00.000Z',
  overrides: Partial<Session> = {},
): Session {
  return {
    id,
    userId: 'user-1',
    title: id,
    createdAt: '2026-12-10T11:00:00.000Z',
    lastActivityAt,
    status: 'active',
    participants: ['user-1'],
    participantNames: { 'user-1': 'Test User' },
    metadata: {},
    ...overrides,
  }
}

function createMessage(id: string, timestamp: string): TranscriptMessage {
  return {
    id,
    role: 'user',
    text: id,
    timestamp,
    userId: 'user-1',
  }
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-10T12:00:00Z').getTime())
  vi.stubGlobal('indexedDB', createIndexedDbFactory())
  vi.stubGlobal('IDBKeyRange', FakeKeyRange)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('IndexedDbSessionStore', () => {
  it('maintains a single local owner and clears another owner’s continuity data', async () => {
    const store = new IndexedDbSessionStore()
    await store.saveSession(createSession('session-1'))

    await expect(store.assertOwner('user-1')).resolves.toBe(false)
    await expect(store.assertOwner('user-1')).resolves.toBe(false)
    await expect(store.assertOwner('user-2')).resolves.toBe(true)
    await expect(store.list('user-1')).resolves.toEqual([])
  })

  it('persists, orders, deletes, and clears sessions and messages', async () => {
    const store = new IndexedDbSessionStore()
    const older = createSession('session-old', '2026-12-10T10:00:00Z')
    const newer = createSession('session-new', '2026-12-10T11:59:00Z', {
      participants: ['user-1', 'user-2'],
    })
    const first = createMessage('message-1', '2026-12-10T10:00:00Z')
    const second = createMessage('message-2', '2026-12-10T11:00:00Z')

    await store.saveSession(older)
    await store.saveSession(newer)
    await store.saveMessage(older.id, first)
    await store.saveMessage(older.id, second)

    await expect(store.list('user-1')).resolves.toEqual([newer, older])
    await expect(store.list('missing-user')).resolves.toEqual([])
    await expect(store.getMessages(older.id)).resolves.toEqual([first, second])

    await store.deleteSession(older.id)
    await expect(store.list('user-1')).resolves.toEqual([newer])
    await expect(store.getMessages(older.id)).resolves.toEqual([])

    await store.clearAll()
    await expect(store.list('user-1')).resolves.toEqual([])
  })

  it('purges invalid, expired, and future-skewed sessions with bounded retention', async () => {
    const store = new IndexedDbSessionStore()
    await store.saveSession(createSession('expired', '2026-11-01T00:00:00Z'))
    await store.saveSession(createSession('future', '2027-01-01T00:00:00Z'))
    await store.saveSession(createSession('invalid', 'not-a-date'))
    await store.saveSession(createSession('current'))

    await store.purgeExpired(30 * 24 * 60 * 60 * 1000)

    await expect(store.list('user-1')).resolves.toEqual([createSession('current')])
  })

  it('rejects invalid retention values and surfaces a blocked database upgrade', async () => {
    const store = new IndexedDbSessionStore()
    await expect(store.purgeExpired(Number.POSITIVE_INFINITY)).rejects.toThrow(
      'Retention duration must be finite and non-negative',
    )
    await expect(store.purgeExpired(-1)).rejects.toThrow(
      'Retention duration must be finite and non-negative',
    )

    const blockedOpen = vi.fn(() => {
      const request = {
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      } as unknown as IDBOpenDBRequest
      queueMicrotask(() => {
        request.onblocked?.(new Event('blocked') as IDBVersionChangeEvent)
      })
      return request
    })
    vi.stubGlobal('indexedDB', { open: blockedOpen })
    const blockedStore = new IndexedDbSessionStore()

    await expect(blockedStore.list('user-1')).rejects.toThrow(
      'Device-local continuity database upgrade is blocked',
    )
  })
})
