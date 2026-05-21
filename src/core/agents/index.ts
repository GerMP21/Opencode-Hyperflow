export interface AgentProviderResponse {
  id: string;
  content: string;
  finishReason: "stop" | "length" | "tool-call";
  usage: unknown;
}

export interface AgentProvider {
  id: string;
  complete(prompt: string): Promise<AgentProviderResponse>;
}

export interface DefaultAgentOrchestratorOptions {
  rootDir: string;
  provider: AgentProvider;
  defaultModel: string;
}

export class DefaultAgentOrchestrator {
  readonly rootDir: string;
  readonly provider: AgentProvider;
  readonly defaultModel: string;

  constructor(options: DefaultAgentOrchestratorOptions) {
    this.rootDir = options.rootDir;
    this.provider = options.provider;
    this.defaultModel = options.defaultModel;
  }

  async complete(prompt: string): Promise<AgentProviderResponse> {
    return this.provider.complete(prompt);
  }
}
