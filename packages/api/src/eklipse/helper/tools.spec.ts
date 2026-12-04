import { Permissions, PermissionTypes } from 'librechat-data-provider';
import type { IRole, IUser } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { HelperToolsContext, HelperToolsDeps } from './tools';
import type { SchedulesHandlers } from '~/schedules/handlers';
import type { ServerRequest } from '~/types';
import { helperToolNames, getHelperCatalogTools, helperToolDefinitions } from './toolkit';
import { canManageAllSchedules, createHelperTools } from './tools';

type Call = { params: unknown; body: unknown; user: unknown };

function fakeHandler(status: number, body: unknown, calls: Call[]) {
  return jest.fn(async (req: ServerRequest, res: Response) => {
    calls.push({ params: req.params, body: req.body, user: req.user });
    res.status(status).json(body);
  });
}

function setup({
  create = true,
  status = 200,
  body = { id: 'sched-1' } as unknown,
  domain = 'https://chat.example.com/app',
  conversationId = undefined as string | undefined,
  manager = false,
  manageAll = true,
  stored = { id: 'sched-1', agent_id: 'agent-1', configRevision: 3 } as unknown,
} = {}) {
  const calls: Call[] = [];
  const handlers = {
    listSchedules: fakeHandler(status, body, calls),
    getSchedule: fakeHandler(
      stored == null ? 404 : 200,
      stored ?? { error: 'Schedule not found' },
      calls,
    ),
    createSchedule: fakeHandler(status, body, calls),
    updateSchedule: fakeHandler(status, body, calls),
    deleteSchedule: fakeHandler(status, body, calls),
    runScheduleNow: fakeHandler(status, body, calls),
  } as unknown as SchedulesHandlers;
  const role = {
    name: 'USER',
    permissions: {
      [PermissionTypes.SCHEDULES]: { [Permissions.USE]: true, [Permissions.CREATE]: create },
    },
  } as unknown as IRole;
  const getRoleByName = jest.fn(async () => role);
  const user = { id: 'user-1', role: 'USER' } as IUser;
  const req = {
    user,
    body: { timezone: 'Asia/Ho_Chi_Minh', chatProjectId: 'project-1', conversationId },
  } as unknown as HelperToolsContext['req'];
  const agents = {
    hasCapability: jest.fn(async () => manager),
    findAccessibleResources: jest.fn(async () => ['oid-1', 'oid-2']),
    getListAgentsByAccess: jest.fn(async () => ({
      data: [
        { id: 'agent-1', name: 'Writer' },
        { id: 'agent-2', name: 'Reviewer' },
      ],
    })),
    getAgentGraphNodes: jest.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, provider: 'openAI', model: `model-${id}` })),
    ),
  } satisfies HelperToolsDeps['agents'];
  const tools = createHelperTools(
    { handlers, getRoleByName, domain, agents },
    {
      req,
      agent: {
        id: 'agent-1',
        name: 'Writer',
        provider: 'openAI',
        model: 'gpt-5',
        tool_options: manageAll
          ? { [helperToolNames.list]: { manage_all_schedules: true } }
          : undefined,
      },
    },
  );
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  return { calls, handlers, byName, user, agents };
}

describe('createHelperTools', () => {
  it('returns every tool by name', () => {
    const { byName } = setup();
    expect(Object.keys(byName).sort()).toEqual(Object.values(helperToolNames).sort());
  });

  it('returns the id and link of the current chat from the run thread', async () => {
    const { byName } = setup({ conversationId: 'from-body' });
    const result = await byName[helperToolNames.current].invoke(
      {},
      { configurable: { thread_id: 'conv-1' } },
    );
    expect(JSON.parse(result)).toEqual({
      conversationId: 'conv-1',
      url: 'https://chat.example.com/app/c/conv-1',
    });
  });

  it('falls back to the request conversation and omits the link without a domain', async () => {
    const { byName } = setup({ conversationId: 'conv-2', domain: '' });
    expect(JSON.parse(await byName[helperToolNames.current].invoke({}))).toEqual({
      conversationId: 'conv-2',
    });
  });

  it('reports a chat that has no id yet', async () => {
    const { byName } = setup({ conversationId: 'new' });
    expect(JSON.parse(await byName[helperToolNames.current].invoke({}))).toEqual({
      ok: false,
      error: 'The current chat has no id yet.',
    });
  });

  it('lists schedules through the list handler', async () => {
    const { byName, handlers, calls, user } = setup({ body: { schedules: [], limits: {} } });
    const result = await byName[helperToolNames.list].invoke({});
    expect(JSON.parse(result)).toEqual({ schedules: [], limits: {} });
    expect(handlers.listSchedules).toHaveBeenCalledTimes(1);
    expect(calls[0].user).toBe(user);
  });

  const listed = {
    schedules: [
      { id: 's1', agent_id: 'agent-1' },
      { id: 's2', agent_id: 'agent-2' },
      { id: 's3', agent_id: 'agent-gone' },
    ],
    limits: { maxPerUser: 10 },
  };

  it('names the agent of each listed schedule', async () => {
    const { byName } = setup({ body: listed });
    const result = JSON.parse(await byName[helperToolNames.list].invoke({}));
    expect(result).toEqual({
      schedules: [
        { id: 's1', agent_id: 'agent-1', agent_name: 'Writer' },
        { id: 's2', agent_id: 'agent-2', agent_name: 'Reviewer' },
        { id: 's3', agent_id: 'agent-gone' },
      ],
      limits: { maxPerUser: 10 },
    });
  });

  it('lists only the schedules of the given agent', async () => {
    const { byName } = setup({ body: listed });
    const result = JSON.parse(await byName[helperToolNames.list].invoke({ agent_id: 'agent-2' }));
    expect(result.schedules).toEqual([{ id: 's2', agent_id: 'agent-2', agent_name: 'Reviewer' }]);
  });

  it('returns the current agent', async () => {
    const { byName } = setup();
    expect(JSON.parse(await byName[helperToolNames.agent].invoke({}))).toEqual({
      id: 'agent-1',
      name: 'Writer',
      provider: 'openAI',
      model: 'gpt-5',
    });
  });

  it('lists the agents the user can view, with provider and model', async () => {
    const { byName, agents } = setup();
    const result = JSON.parse(await byName[helperToolNames.agents].invoke({}));
    expect(result).toEqual({
      agents: [
        { id: 'agent-1', name: 'Writer', provider: 'openAI', model: 'model-agent-1' },
        { id: 'agent-2', name: 'Reviewer', provider: 'openAI', model: 'model-agent-2' },
      ],
    });
    expect(agents.getListAgentsByAccess).toHaveBeenCalledWith(
      expect.objectContaining({ accessibleIds: ['oid-1', 'oid-2'], limit: null }),
    );
    expect(agents.getAgentGraphNodes).toHaveBeenCalledWith(['agent-1', 'agent-2']);
  });

  it('lists every tenant agent for a manager', async () => {
    const { byName, agents } = setup({ manager: true });
    await byName[helperToolNames.agents].invoke({});
    expect(agents.getListAgentsByAccess).toHaveBeenCalledWith(
      expect.objectContaining({ accessibleIds: null, tenantId: null }),
    );
  });

  it('fills the agent, timezone, project and request key on create', async () => {
    const { byName, calls } = setup({ status: 201 });
    const result = await byName[helperToolNames.create].invoke({
      name: 'Daily digest',
      prompt: 'Summarize the news',
      cadence: { frequency: 'daily', hour: 8, minute: 0 },
    });
    expect(JSON.parse(result)).toEqual({ id: 'sched-1' });
    expect(calls[0].body).toEqual(
      expect.objectContaining({
        name: 'Daily digest',
        agent_id: 'agent-1',
        timezone: 'Asia/Ho_Chi_Minh',
        chatProjectId: 'project-1',
        clientRequestId: expect.any(String),
      }),
    );
  });

  it('keeps an explicit null project on create', async () => {
    const { byName, calls } = setup({ status: 201 });
    await byName[helperToolNames.create].invoke({
      name: 'Daily digest',
      prompt: 'Summarize the news',
      cadence: { frequency: 'cron', expression: '0 8 * * *' },
      timezone: 'UTC',
      chatProjectId: null,
    });
    expect(calls[0].body).toEqual(
      expect.objectContaining({ timezone: 'UTC', chatProjectId: null }),
    );
  });

  it('refuses writes without the CREATE permission', async () => {
    const { byName, handlers } = setup({ create: false });
    const result = await byName[helperToolNames.remove].invoke({ id: 'sched-1' });
    expect(JSON.parse(result)).toEqual(expect.objectContaining({ ok: false, status: 403 }));
    expect(handlers.deleteSchedule).not.toHaveBeenCalled();
  });

  it('sends the id as a route param on update and delete', async () => {
    const { byName, calls } = setup();
    await byName[helperToolNames.update].invoke({ id: 'sched-1', enabled: false });
    await byName[helperToolNames.remove].invoke({ id: 'sched-1' });
    expect(calls[0]).toEqual(
      expect.objectContaining({ params: { id: 'sched-1' }, body: { enabled: false } }),
    );
    expect(calls[1]).toEqual(expect.objectContaining({ params: { id: 'sched-1' } }));
  });

  it('reports a handler failure with its status and error', async () => {
    const { byName } = setup({ status: 400, body: { error: 'Invalid cron expression' } });
    const result = await byName[helperToolNames.update].invoke({
      id: 'sched-1',
      cadence: { frequency: 'cron', expression: 'bad' },
    });
    expect(JSON.parse(result)).toEqual({
      ok: false,
      status: 400,
      error: 'Invalid cron expression',
    });
  });
});

describe('agent scope without manage_all_schedules', () => {
  const listed = {
    schedules: [
      { id: 's1', agent_id: 'agent-1' },
      { id: 's2', agent_id: 'agent-2' },
    ],
    limits: {},
  };

  it('reads the option from the toolkit entry of tool_options', () => {
    expect(canManageAllSchedules(undefined)).toBe(false);
    expect(canManageAllSchedules({ [helperToolNames.list]: { run_in_background: true } })).toBe(
      false,
    );
    expect(canManageAllSchedules({ [helperToolNames.list]: { manage_all_schedules: true } })).toBe(
      true,
    );
  });

  it('lists only the schedules of the current agent', async () => {
    const { byName } = setup({ manageAll: false, body: listed });
    const result = JSON.parse(await byName[helperToolNames.list].invoke({}));
    expect(result.schedules).toEqual([{ id: 's1', agent_id: 'agent-1', agent_name: 'Writer' }]);
  });

  it('returns no schedules for the filter of another agent', async () => {
    const { byName } = setup({ manageAll: false, body: listed });
    const result = JSON.parse(await byName[helperToolNames.list].invoke({ agent_id: 'agent-2' }));
    expect(result.schedules).toEqual([]);
  });

  it('refuses to create a schedule for another agent', async () => {
    const { byName, handlers } = setup({ manageAll: false, status: 201 });
    const result = await byName[helperToolNames.create].invoke({
      name: 'Digest',
      prompt: 'Summarize',
      cadence: { frequency: 'daily', hour: 8, minute: 0 },
      agent_id: 'agent-2',
    });
    expect(JSON.parse(result)).toEqual(expect.objectContaining({ ok: false, status: 403 }));
    expect(handlers.createSchedule).not.toHaveBeenCalled();
  });

  it('creates a schedule for the current agent', async () => {
    const { byName, calls } = setup({ manageAll: false, status: 201 });
    await byName[helperToolNames.create].invoke({
      name: 'Digest',
      prompt: 'Summarize',
      cadence: { frequency: 'daily', hour: 8, minute: 0 },
    });
    expect(calls[0].body).toEqual(expect.objectContaining({ agent_id: 'agent-1' }));
  });

  it('updates its own schedule with the revision fence', async () => {
    const { byName, handlers, calls } = setup({ manageAll: false });
    await byName[helperToolNames.update].invoke({ id: 'sched-1', enabled: false });
    expect(handlers.getSchedule).toHaveBeenCalledTimes(1);
    expect(calls[1]).toEqual(
      expect.objectContaining({
        params: { id: 'sched-1' },
        body: { enabled: false, expectedConfigRevision: 3 },
      }),
    );
  });

  it('treats the schedule of another agent as missing on update and delete', async () => {
    const { byName, handlers } = setup({
      manageAll: false,
      stored: { id: 'sched-2', agent_id: 'agent-2', configRevision: 1 },
    });
    const updated = await byName[helperToolNames.update].invoke({ id: 'sched-2', enabled: false });
    const removed = await byName[helperToolNames.remove].invoke({ id: 'sched-2' });
    for (const result of [updated, removed]) {
      expect(JSON.parse(result)).toEqual({ ok: false, status: 404, error: 'Schedule not found' });
    }
    expect(handlers.updateSchedule).not.toHaveBeenCalled();
    expect(handlers.deleteSchedule).not.toHaveBeenCalled();
  });

  it('passes on the not found reply of the read', async () => {
    const { byName, handlers } = setup({ manageAll: false, stored: null });
    const result = await byName[helperToolNames.remove].invoke({ id: 'missing' });
    expect(JSON.parse(result)).toEqual({ ok: false, status: 404, error: 'Schedule not found' });
    expect(handlers.deleteSchedule).not.toHaveBeenCalled();
  });

  it('refuses to move its own schedule to another agent', async () => {
    const { byName, handlers } = setup({ manageAll: false });
    const result = await byName[helperToolNames.update].invoke({
      id: 'sched-1',
      agent_id: 'agent-2',
    });
    expect(JSON.parse(result)).toEqual(expect.objectContaining({ ok: false, status: 403 }));
    expect(handlers.updateSchedule).not.toHaveBeenCalled();
  });

  it('deletes its own schedule', async () => {
    const { byName, handlers } = setup({ manageAll: false });
    await byName[helperToolNames.remove].invoke({ id: 'sched-1' });
    expect(handlers.deleteSchedule).toHaveBeenCalledTimes(1);
  });
});

describe('agent scope with manage_all_schedules', () => {
  it('changes the schedule of another agent without a read', async () => {
    const { byName, handlers, calls } = setup({
      stored: { id: 'sched-2', agent_id: 'agent-2' },
    });
    await byName[helperToolNames.update].invoke({ id: 'sched-2', agent_id: 'agent-1' });
    await byName[helperToolNames.remove].invoke({ id: 'sched-2' });
    expect(handlers.getSchedule).not.toHaveBeenCalled();
    expect(calls[0].body).toEqual({ agent_id: 'agent-1' });
    expect(handlers.deleteSchedule).toHaveBeenCalledTimes(1);
  });

  it('creates a schedule for another agent', async () => {
    const { byName, calls } = setup({ status: 201 });
    await byName[helperToolNames.create].invoke({
      name: 'Digest',
      prompt: 'Summarize',
      cadence: { frequency: 'daily', hour: 8, minute: 0 },
      agent_id: 'agent-2',
    });
    expect(calls[0].body).toEqual(expect.objectContaining({ agent_id: 'agent-2' }));
  });
});

describe('helper tool catalog', () => {
  it('defines JSON schemas with the required create fields', () => {
    const schema = helperToolDefinitions[helperToolNames.create].schema as {
      required?: string[];
    };
    expect(schema.required?.sort()).toEqual(['cadence', 'name', 'prompt']);
  });

  it('follows the admin include and exclude lists', () => {
    expect(getHelperCatalogTools([], [])).toHaveLength(Object.keys(helperToolNames).length);
    expect(getHelperCatalogTools([], [helperToolNames.list])).toHaveLength(0);
    expect(getHelperCatalogTools(['calculator'], [])).toHaveLength(0);
    expect(getHelperCatalogTools([helperToolNames.list], [])).toHaveLength(
      Object.keys(helperToolNames).length,
    );
  });
});
