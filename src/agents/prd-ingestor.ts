import { type DefaultAgentOrchestrator } from "../core/agents/index.js";
import { ArtifactRepository } from "../core/artifacts/index.js";
import { type RouterPlugin } from "../core/workflow/plugins/router.js";
import { runLoadPrdCommand } from "../workflows/commands/load-prd.js";

export interface PrdIngestorOptions { rootDir: string; orchestrator: DefaultAgentOrchestrator; router: RouterPlugin }

export class PrdIngestor {
  readonly agentId = "prd-ingestor";

  constructor(private readonly options: PrdIngestorOptions) {}

  async ingest(path: string) {
    try {
      const result = await runLoadPrdCommand({ target: this.options.rootDir, path });
      if (result.ok === false) {
        return { ok: false, agentId: this.agentId, sourcePath: path, specs: [], questions: [], decisions: [], warnings: [result.message] };
      }
      return { ok: true, agentId: this.agentId, sourcePath: result.ingestion.sourcePath, specs: result.atomization.specs, questions: result.atomization.questions, decisions: result.atomization.decisions, warnings: [] as string[] };
    } catch (error) {
      return { ok: false, agentId: this.agentId, sourcePath: path, specs: [], questions: [], decisions: [], warnings: [error instanceof Error ? error.message : String(error)] };
    }
  }

  async ingestWithAgent(path: string) {
    return this.ingest(path);
  }
}

export async function ensurePrdIngestorState(rootDir: string): Promise<boolean> {
  return (await new ArtifactRepository(rootDir).readState()) !== null;
}
