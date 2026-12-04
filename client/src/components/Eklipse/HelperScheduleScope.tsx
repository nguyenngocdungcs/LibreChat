import { useCallback } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import {
  Switch,
  HoverCard,
  HoverCardPortal,
  HoverCardContent,
  HoverCardTrigger,
  CircleHelpIcon,
} from '@librechat/client';
import type { AgentToolOptions } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { AGENT_HELPER_TOOL_ID } from './constants';
import { useLocalize } from '~/hooks';
import { ESide } from '~/common';

const SWITCH_ID = 'agent-helper-manage-all-schedules';

/** Sets or clears `manage_all_schedules`; drops the tool entry when it becomes empty. */
function withManageAll(options: AgentToolOptions, value: boolean): AgentToolOptions {
  const updated: AgentToolOptions = { ...options };
  const { manage_all_schedules: _omit, ...rest } = updated[AGENT_HELPER_TOOL_ID] ?? {};
  if (value) {
    updated[AGENT_HELPER_TOOL_ID] = { ...rest, manage_all_schedules: true };
  } else if (Object.keys(rest).length > 0) {
    updated[AGENT_HELPER_TOOL_ID] = rest;
  } else {
    delete updated[AGENT_HELPER_TOOL_ID];
  }
  return updated;
}

/**
 * [eklipse] Agent Helper option: lets the scheduled chat tools see and change
 * the schedules of every agent. Off by default: the tools see only the
 * current agent's schedules.
 */
export default function HelperScheduleScope() {
  const localize = useLocalize();
  const { control, getValues, setValue } = useFormContext<AgentForm>();
  const toolOptions = useWatch({ control, name: 'tool_options' });
  const enabled = toolOptions?.[AGENT_HELPER_TOOL_ID]?.manage_all_schedules === true;

  const handleChange = useCallback(
    (value: boolean) => {
      setValue('tool_options', withManageAll(getValues('tool_options') || {}, value), {
        shouldDirty: true,
      });
    },
    [getValues, setValue],
  );

  return (
    <HoverCard openDelay={50}>
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <label htmlFor={SWITCH_ID} className="text-sm">
            {localize('com_ui_eklipse_manage_all_schedules')}
          </label>
          <HoverCardTrigger>
            <span className="text-text-tertiary">
              <CircleHelpIcon className="h-4 w-4" />
            </span>
          </HoverCardTrigger>
        </div>
        <HoverCardPortal>
          <HoverCardContent side={ESide.Top} className="w-80">
            <p className="text-text-secondary text-sm">
              {localize('com_ui_eklipse_manage_all_schedules_info')}
            </p>
          </HoverCardContent>
        </HoverCardPortal>
        <Switch
          id={SWITCH_ID}
          checked={enabled}
          onCheckedChange={handleChange}
          className="ms-4"
          data-testid={SWITCH_ID}
          aria-label={localize('com_ui_eklipse_manage_all_schedules')}
        />
      </div>
    </HoverCard>
  );
}
