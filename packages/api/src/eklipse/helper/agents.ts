import { PermissionBits } from 'librechat-data-provider';
import type { IUser } from '@librechat/data-schemas';
import { getAgentListAccess } from '~/agents/listing';

/** What the Agent Helper tools tell an agent about an agent. */
export interface AgentSummary {
  id: string;
  name?: string;
  provider?: string;
  model?: string;
}

export type AgentDirectoryDeps = Parameters<typeof getAgentListAccess>[2] & {
  /** The agents list query of `GET /api/agents`: ACL ids, or the tenant for a manager. */
  getListAgentsByAccess: (params: {
    accessibleIds: string[] | null;
    tenantId: string | null;
    limit: null;
  }) => Promise<{ data: Array<{ id?: unknown; name?: unknown }> }>;
  /** Provider and model of agents the caller already may view. */
  getAgentGraphNodes: (
    ids: string[],
  ) => Promise<Array<{ id: string; provider?: string; model?: string }>>;
};

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Every agent the user can view, with the same access rules as the agents list
 * in the UI: ACL grants, or every agent of the tenant for a manager.
 */
export async function listAgents(user: IUser, deps: AgentDirectoryDeps): Promise<AgentSummary[]> {
  const { accessibleIds } = await getAgentListAccess(user, PermissionBits.VIEW, deps);
  const page = await deps.getListAgentsByAccess({
    accessibleIds,
    tenantId: user.tenantId ?? null,
    limit: null,
  });
  const agents = page.data.flatMap((agent) => {
    const id = text(agent.id);
    return id ? [{ id, name: text(agent.name) }] : [];
  });
  if (agents.length === 0) {
    return [];
  }
  const nodes = await deps.getAgentGraphNodes(agents.map(({ id }) => id));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return agents.map(({ id, name }) => {
    const node = byId.get(id);
    return { id, name, provider: text(node?.provider), model: text(node?.model) };
  });
}
