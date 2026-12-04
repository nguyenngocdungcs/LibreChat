import '@testing-library/jest-dom/extend-expect';
import { useForm, useWatch, FormProvider } from 'react-hook-form';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AgentToolOptions } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import HelperScheduleScope from '../HelperScheduleScope';
import { AGENT_HELPER_TOOL_ID } from '../constants';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const SWITCH = 'agent-helper-manage-all-schedules';

function Options() {
  const options = useWatch<AgentForm>({ name: 'tool_options' });
  return <pre data-testid="options">{JSON.stringify(options ?? {})}</pre>;
}

function renderScope(toolOptions?: AgentToolOptions) {
  function Host() {
    const methods = useForm<AgentForm>({
      defaultValues: { tool_options: toolOptions } as AgentForm,
    });
    return (
      <FormProvider {...methods}>
        <HelperScheduleScope />
        <Options />
      </FormProvider>
    );
  }
  render(<Host />);
  return () => JSON.parse(screen.getByTestId('options').textContent ?? '{}');
}

describe('HelperScheduleScope', () => {
  test('is off by default and turns the option on', () => {
    const options = renderScope();
    const toggle = screen.getByTestId(SWITCH);
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);
    expect(options()).toEqual({ [AGENT_HELPER_TOOL_ID]: { manage_all_schedules: true } });
  });

  test('keeps the other options of the toolkit when it turns the option off', () => {
    const options = renderScope({
      [AGENT_HELPER_TOOL_ID]: { manage_all_schedules: true, run_in_background: true },
    });
    const toggle = screen.getByTestId(SWITCH);
    expect(toggle).toBeChecked();

    fireEvent.click(toggle);
    expect(options()).toEqual({ [AGENT_HELPER_TOOL_ID]: { run_in_background: true } });
  });

  test('drops the toolkit entry when no option is left', () => {
    const options = renderScope({ [AGENT_HELPER_TOOL_ID]: { manage_all_schedules: true } });
    fireEvent.click(screen.getByTestId(SWITCH));
    expect(options()).toEqual({});
  });
});
