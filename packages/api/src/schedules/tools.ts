import { randomUUID } from 'node:crypto';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { IUser } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { AgentDirectoryDeps, AgentSummary } from './agents';
import type { CheckAccessParams } from '~/middleware/access';
import type { ServerRequest, RequestBody } from '~/types';
import type { SchedulesHandlers } from './handlers';
import { checkAccessWithRequestCache } from '~/middleware/access';
import { buildScheduleTools } from './toolkit';
import { listAgents } from './agents';

/**
 * The Agent Helper tools. The scheduled chat tools go through the same
 * handlers as the REST routes, so they enforce the same validation, limits,
 * agent access and MCP consent rules. The tools never grant MCP consent:
 * where consent is on, a schedule an agent creates waits for the owner to
 * authorize it in the UI. The agent tools show only the agents the user can
 * view.
 */

export interface ScheduleToolsDeps {
  handlers: SchedulesHandlers;
  getRoleByName: CheckAccessParams['getRoleByName'];
  /** Public URL of the app (`DOMAIN_CLIENT`); the base of conversation links. */
  domain?: string;
  agents: AgentDirectoryDeps;
}

export interface ScheduleToolsContext {
  req: Request & { user?: IUser };
  /** The agent the tools run under; the default agent of a new schedule. */
  agent?: { id: string; name?: string | null; provider?: string; model?: string };
}

type Handler = SchedulesHandlers['listSchedules'];

interface Reply {
  status: number;
  body: unknown;
}

/**
 * Runs a REST handler in memory and captures its reply. The handlers read only
 * `user`, `params` and `body` from the request and write only `status`, `set`
 * and `json` to the response; the abort listeners they attach are optional.
 */
async function invoke(
  handler: Handler,
  user: IUser | undefined,
  input: { params?: { id: string }; body?: object },
): Promise<Reply> {
  const reply: Reply = { status: 200, body: undefined };
  const res = {
    status(code: number) {
      reply.status = code;
      return res;
    },
    set() {
      return res;
    },
    json(body: unknown) {
      reply.body = body;
      return res;
    },
  };
  const req = { user, params: input.params ?? {}, body: input.body ?? {} };
  await handler(req as unknown as ServerRequest, res as unknown as Response);
  return reply;
}

function format(reply: Reply): string {
  if (reply.status >= 400) {
    return JSON.stringify({ ok: false, status: reply.status, ...(reply.body as object) });
  }
  return JSON.stringify(reply.body ?? { ok: true });
}

/** `<domain>/c/<id>`; keeps a base path in the domain. Undefined without a domain. */
function link(domain: string | undefined, conversationId: string): string | undefined {
  if (!domain) {
    return undefined;
  }
  const base = domain.endsWith('/') ? domain : `${domain}/`;
  return new URL(`c/${encodeURIComponent(conversationId)}`, base).toString();
}

const denied = JSON.stringify({
  ok: false,
  status: 403,
  error: 'You do not have permission to manage scheduled chats.',
});

const noUser = JSON.stringify({ ok: false, error: 'No user is signed in.' });

export function createScheduleTools(
  deps: ScheduleToolsDeps,
  { req, agent }: ScheduleToolsContext,
): DynamicStructuredTool[] {
  const { handlers, getRoleByName, domain } = deps;
  const user = req.user;
  const agentId = agent?.id;
  /** The current chat's timezone and project: the defaults of a new schedule. */
  const chat: Pick<RequestBody, 'timezone' | 'chatProjectId' | 'conversationId'> = req.body ?? {};

  async function allowed(permissions: Permissions[]): Promise<boolean> {
    if (user == null) {
      return false;
    }
    return checkAccessWithRequestCache({
      req,
      user,
      permissionType: PermissionTypes.SCHEDULES,
      permissions,
      getRoleByName,
    });
  }

  const read = [Permissions.USE];
  const write = [Permissions.USE, Permissions.CREATE];

  return buildScheduleTools({
    async list({ agent_id }) {
      if (!(await allowed(read))) return denied;
      const [reply, agents] = await Promise.all([
        invoke(handlers.listSchedules, user, {}),
        user ? listAgents(user, deps.agents) : [],
      ]);
      if (reply.status >= 400) {
        return format(reply);
      }
      const names = new Map(agents.map(({ id, name }) => [id, name]));
      const body = reply.body as { schedules?: Array<{ agent_id?: string }> };
      const schedules = (body.schedules ?? [])
        .filter((schedule) => agent_id == null || schedule.agent_id === agent_id)
        .map((schedule) => ({
          ...schedule,
          agent_name: schedule.agent_id ? names.get(schedule.agent_id) : undefined,
        }));
      return JSON.stringify({ ...body, schedules });
    },
    async create(input) {
      if (!(await allowed(write))) return denied;
      const body = {
        ...input,
        agent_id: input.agent_id ?? agentId,
        timezone: input.timezone ?? chat.timezone,
        chatProjectId: input.chatProjectId !== undefined ? input.chatProjectId : chat.chatProjectId,
        clientRequestId: randomUUID(),
      };
      return format(await invoke(handlers.createSchedule, user, { body }));
    },
    async update({ id, ...body }) {
      if (!(await allowed(write))) return denied;
      return format(await invoke(handlers.updateSchedule, user, { params: { id }, body }));
    },
    async remove({ id }) {
      if (!(await allowed(write))) return denied;
      return format(await invoke(handlers.deleteSchedule, user, { params: { id } }));
    },
    async current(threadId) {
      const conversationId =
        threadId ?? (chat.conversationId !== 'new' ? chat.conversationId : undefined);
      if (!conversationId) {
        return JSON.stringify({ ok: false, error: 'The current chat has no id yet.' });
      }
      return JSON.stringify({ conversationId, url: link(domain, conversationId) });
    },
    async agent() {
      if (!agent) {
        return JSON.stringify({ ok: false, error: 'No agent runs this chat.' });
      }
      const summary: AgentSummary = {
        id: agent.id,
        name: agent.name ?? undefined,
        provider: agent.provider,
        model: agent.model,
      };
      return JSON.stringify(summary);
    },
    async agents() {
      if (!user) return noUser;
      return JSON.stringify({ agents: await listAgents(user, deps.agents) });
    },
  });
}
