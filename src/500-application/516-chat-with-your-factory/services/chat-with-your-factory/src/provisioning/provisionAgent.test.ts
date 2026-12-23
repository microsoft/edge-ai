import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const provisionMocks = vi.hoisted(() => {
  const clients = {
    listAgents: vi.fn(),
    updateAgent: vi.fn(),
    createAgent: vi.fn(),
  }
  return {
    clients,
    DefaultAzureCredential: vi.fn(function DefaultAzureCredential() {
      return { type: 'credential' }
    }),
    AgentsClient: vi.fn(function AgentsClient() {
      return clients
    }),
    factoryTool: { name: 'query_factory_ontology' },
  }
})

vi.mock('@azure/identity', () => ({
  DefaultAzureCredential: provisionMocks.DefaultAzureCredential,
}))
vi.mock('@azure/ai-agents', () => ({
  AgentsClient: provisionMocks.AgentsClient,
}))
vi.mock('../server/factoryTool.js', () => ({
  factoryTool: provisionMocks.factoryTool,
}))

async function* agents(values: Array<{ id: string; name: string }>) {
  for (const agent of values) yield agent
}

async function loadProvisioner(environment: Record<string, string> = {}) {
  vi.resetModules()
  vi.stubEnv('FOUNDRY_ENDPOINT', 'https://foundry.example.test')
  vi.stubEnv('FOUNDRY_MODEL_DEPLOYMENT', 'model-1')
  vi.stubEnv('FOUNDRY_AGENT_NAME', 'factory-agent')
  vi.stubEnv('FOUNDRY_AGENT_INSTRUCTIONS', 'Controlled instructions')
  vi.stubEnv('AZURE_TENANT_ID', 'tenant-1')
  for (const [key, value] of Object.entries(environment)) {
    vi.stubEnv(key, value)
  }
  await import('./provisionAgent.js')
}

beforeEach(() => {
  vi.resetAllMocks()
  process.exitCode = undefined
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  process.exitCode = undefined
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('provisionAgent', () => {
  it('updates an existing agent by name and prints only its id to stdout', async () => {
    provisionMocks.clients.listAgents.mockReturnValue(agents([
      { id: 'agent-1', name: 'factory-agent' },
      { id: 'agent-2', name: 'other-agent' },
    ]))
    provisionMocks.clients.updateAgent.mockResolvedValue({ id: 'agent-1' })

    await loadProvisioner()
    await vi.waitFor(() => {
      expect(provisionMocks.clients.updateAgent).toHaveBeenCalledOnce()
    })

    expect(provisionMocks.DefaultAzureCredential).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
    })
    expect(provisionMocks.AgentsClient).toHaveBeenCalledWith(
      'https://foundry.example.test',
      { type: 'credential' },
    )
    expect(provisionMocks.clients.updateAgent).toHaveBeenCalledWith(
      'agent-1',
      {
        model: 'model-1',
        name: 'factory-agent',
        instructions: 'Controlled instructions',
        tools: [provisionMocks.factoryTool],
      },
    )
    expect(console.log).toHaveBeenCalledWith('agent-1')
    expect(provisionMocks.clients.createAgent).not.toHaveBeenCalled()
  })

  it('creates a missing agent and records provisioning failure without live Azure calls', async () => {
    provisionMocks.clients.listAgents.mockReturnValue(agents([]))
    provisionMocks.clients.createAgent.mockResolvedValue({ id: 'agent-new' })

    await loadProvisioner()
    await vi.waitFor(() => {
      expect(provisionMocks.clients.createAgent).toHaveBeenCalledOnce()
    })
    expect(console.log).toHaveBeenCalledWith('agent-new')

    await loadProvisioner({ FOUNDRY_ENDPOINT: '' })
    await vi.waitFor(() => {
      expect(process.exitCode).toBe(1)
    })
    expect(console.error).toHaveBeenCalledWith(
      'Failed to provision Foundry agent:',
      'FOUNDRY_ENDPOINT is required',
    )
  })
})
