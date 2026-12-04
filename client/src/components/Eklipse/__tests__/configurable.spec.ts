import type { TPlugin } from 'librechat-data-provider';
import type { AgentItem } from '~/components/SidePanel/Agents/Tools/items/types';
import { hasConfigurableSettings } from '~/components/SidePanel/Agents/Tools/items/configurable';
import { AGENT_HELPER_TOOL_ID } from '../constants';

describe('Agent Helper card', () => {
  test('has a configure button although it needs no credentials', () => {
    const item: AgentItem = {
      kind: 'tool',
      id: AGENT_HELPER_TOOL_ID,
      name: 'Agent Helper',
      description: '',
      iconKey: 'tool',
      plugin: { pluginKey: AGENT_HELPER_TOOL_ID, name: 'Agent Helper', authConfig: [] } as TPlugin,
    };
    expect(hasConfigurableSettings(item)).toBe(true);
  });
});
