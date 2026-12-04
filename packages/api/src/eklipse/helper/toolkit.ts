import { z } from 'zod';
import { tool } from '@librechat/agents/langchain/tools';
import { createSchedulePayloadSchema, updateSchedulePayloadSchema } from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { TScheduleCadence } from 'librechat-data-provider';
import type { ExtendedJsonSchema } from '~/tools/registry/schema';

/**
 * Names, input schemas and catalog entries of the Agent Helper tools: the
 * scheduled chat tools and the tools that tell an agent about itself, the
 * other agents and the current chat. Kept apart from the handler wiring
 * (`./tools`) so the tool registry can import it without loading the schedule
 * handlers.
 */

export const helperToolNames = {
  list: 'list_scheduled_chats',
  create: 'create_scheduled_chat',
  update: 'update_scheduled_chat',
  remove: 'delete_scheduled_chat',
  current: 'get_current_chat',
  agent: 'get_current_agent',
  agents: 'list_agents',
} as const;

/** The library entry is the list tool; picking it gives the agent the whole set. */
export const helperToolkitExpansion: {
  readonly list_scheduled_chats: readonly [
    'create_scheduled_chat',
    'update_scheduled_chat',
    'delete_scheduled_chat',
    'get_current_chat',
    'get_current_agent',
    'list_agents',
  ];
} = {
  list_scheduled_chats: [
    'create_scheduled_chat',
    'update_scheduled_chat',
    'delete_scheduled_chat',
    'get_current_chat',
    'get_current_agent',
    'list_agents',
  ],
};

const cadenceHelp =
  'When to run. Structured: { frequency: "hourly" | "daily" | "weekdays" | "weekly", hour: 0-23, ' +
  'minute: 0-59, daysOfWeek?: [0-6, 0 = Sunday] (weekly only) }. ' +
  'Cron: { frequency: "cron", expression: "<5-field cron>" }.';
const timezoneHelp =
  'IANA timezone, for example "Asia/Ho_Chi_Minh". Defaults to the timezone of the current chat.';
const projectHelp =
  'Chat project that receives each run. Defaults to the project of the current chat. Use null for no project.';

const create = createSchedulePayloadSchema.shape;
const update = updateSchedulePayloadSchema.shape;

/**
 * Long string limits stay out of tool schemas (some providers reject them,
 * see `MAX_TOOL_SCHEMA_STRING_LENGTH`); the schedule handlers still enforce
 * the prompt's maximum length.
 */
const prompt = z.string().trim().min(1);

const listSchema = z.object({
  agent_id: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('List only the scheduled chats of this agent. Omit to list all you can see.'),
});

const emptySchema = z.object({});

const createSchema = z.object({
  name: create.name.describe('Short name of the scheduled chat.'),
  prompt: prompt.describe('Message sent to the agent at each run.'),
  cadence: create.cadence.describe(cadenceHelp),
  timezone: create.timezone.optional().describe(timezoneHelp),
  agent_id: create.agent_id
    .optional()
    .describe('Agent that runs the chat. Defaults to this agent.'),
  chatProjectId: create.chatProjectId.describe(projectHelp),
  enabled: z.boolean().optional().describe('Whether the schedule runs. Defaults to true.'),
});

const updateSchema = z.object({
  id: z.string().trim().min(1).describe('Id of the scheduled chat, from list_scheduled_chats.'),
  name: update.name,
  prompt: prompt.optional(),
  cadence: update.cadence.describe(cadenceHelp),
  timezone: update.timezone.describe('IANA timezone, for example "Asia/Ho_Chi_Minh".'),
  agent_id: update.agent_id,
  chatProjectId: update.chatProjectId.describe('Chat project that receives each run, or null.'),
  enabled: update.enabled.describe('Set false to pause the schedule, true to resume it.'),
});

const removeSchema = z.object({
  id: z.string().trim().min(1).describe('Id of the scheduled chat, from list_scheduled_chats.'),
});

/** Told to the agent on every scheduled chat tool: the agent scope of `manage_all_schedules`. */
const scopeHelp =
  ' You see and change only your own scheduled chats, unless this agent may manage ' +
  'the scheduled chats of all agents.';

const descriptions = {
  list:
    "List the user's scheduled chats with their agent (agent_id and agent_name), cadence, " +
    'next run, last run and status, and the limits that apply to new schedules.' +
    scopeHelp,
  create:
    'Create a scheduled chat: the agent runs the prompt in a new chat on the given cadence. ' +
    'Confirm the details with the user before you call this tool.' +
    scopeHelp,
  update:
    'Change a scheduled chat. Send only the fields to change. Set enabled to pause or resume it.' +
    scopeHelp,
  remove: 'Delete a scheduled chat. Confirm with the user before you call this tool.' + scopeHelp,
  current:
    'Get the id and link of the current chat. Put the link in a message (for example on Slack) ' +
    'so the user can open this chat and reply here.',
  agent: 'Get your own agent id, name, provider and model.',
  agents: 'List the agents the user can use, with their id, name, provider and model.',
};

function toJSONSchema(schema: z.ZodObject): ExtendedJsonSchema {
  return z.toJSONSchema(schema, {
    target: 'draft-7',
    io: 'input',
    unrepresentable: 'any',
  }) as ExtendedJsonSchema;
}

/** Same shape as `ToolRegistryDefinition`, declared here to keep the registry out of this module. */
export interface HelperToolDefinition {
  name: string;
  description: string;
  schema: ExtendedJsonSchema;
  toolType: 'builtin';
}

function definition(name: string, description: string, schema: z.ZodObject): HelperToolDefinition {
  return { name, description, schema: toJSONSchema(schema), toolType: 'builtin' };
}

export const helperToolDefinitions: Record<string, HelperToolDefinition> = {
  [helperToolNames.list]: definition(helperToolNames.list, descriptions.list, listSchema),
  [helperToolNames.create]: definition(helperToolNames.create, descriptions.create, createSchema),
  [helperToolNames.update]: definition(helperToolNames.update, descriptions.update, updateSchema),
  [helperToolNames.remove]: definition(helperToolNames.remove, descriptions.remove, removeSchema),
  [helperToolNames.current]: definition(helperToolNames.current, descriptions.current, emptySchema),
  [helperToolNames.agent]: definition(helperToolNames.agent, descriptions.agent, emptySchema),
  [helperToolNames.agents]: definition(helperToolNames.agents, descriptions.agents, emptySchema),
};

/** Catalog entries for the tool library; the admin include/exclude lists match the library key. */
export function getHelperCatalogTools(
  included: string[],
  filtered: string[],
): Array<{
  type: 'function';
  function: { name: string; description: string; parameters: ExtendedJsonSchema };
}> {
  const key = helperToolNames.list;
  if (included.length > 0 ? !included.includes(key) : filtered.includes(key)) {
    return [];
  }
  return Object.values(helperToolDefinitions).map(({ name, description, schema }) => ({
    type: 'function' as const,
    function: { name, description, parameters: schema },
  }));
}

/** Input of list_scheduled_chats; matches `listSchema`. */
export interface ScheduleListInput {
  agent_id?: string;
}

/** Input of create_scheduled_chat; matches `createSchema`. */
export interface ScheduleCreateInput {
  name: string;
  prompt: string;
  cadence: TScheduleCadence;
  timezone?: string;
  agent_id?: string;
  chatProjectId?: string | null;
  enabled?: boolean;
}

/** Input of update_scheduled_chat; matches `updateSchema`. */
export type ScheduleUpdateInput = { id: string } & Partial<ScheduleCreateInput>;

/** Input of delete_scheduled_chat; matches `removeSchema`. */
export interface ScheduleRemoveInput {
  id: string;
}

/** What each tool does when called; every method returns the tool's text result. */
export interface HelperToolRunner {
  list: (input: ScheduleListInput) => Promise<string>;
  create: (input: ScheduleCreateInput) => Promise<string>;
  update: (input: ScheduleUpdateInput) => Promise<string>;
  remove: (input: ScheduleRemoveInput) => Promise<string>;
  /** Receives the run's thread id, which is the current conversation id. */
  current: (threadId: string | undefined) => Promise<string>;
  agent: () => Promise<string>;
  agents: () => Promise<string>;
}

export function buildHelperTools(run: HelperToolRunner): DynamicStructuredTool[] {
  return [
    tool((input: ScheduleListInput) => run.list(input), {
      name: helperToolNames.list,
      description: descriptions.list,
      schema: listSchema,
    }),
    tool((input: ScheduleCreateInput) => run.create(input), {
      name: helperToolNames.create,
      description: descriptions.create,
      schema: createSchema,
    }),
    tool((input: ScheduleUpdateInput) => run.update(input), {
      name: helperToolNames.update,
      description: descriptions.update,
      schema: updateSchema,
    }),
    tool((input: ScheduleRemoveInput) => run.remove(input), {
      name: helperToolNames.remove,
      description: descriptions.remove,
      schema: removeSchema,
    }),
    tool(
      (_input, config) => {
        const threadId: unknown = config?.configurable?.thread_id;
        return run.current(typeof threadId === 'string' ? threadId : undefined);
      },
      {
        name: helperToolNames.current,
        description: descriptions.current,
        schema: emptySchema,
      },
    ),
    tool(() => run.agent(), {
      name: helperToolNames.agent,
      description: descriptions.agent,
      schema: emptySchema,
    }),
    tool(() => run.agents(), {
      name: helperToolNames.agents,
      description: descriptions.agents,
      schema: emptySchema,
    }),
  ];
}
