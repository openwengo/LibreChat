import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import ElicitationForm from '../ElicitationForm';

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

const request = {
  message: 'Choose a city',
  requestedSchema: {
    type: 'object' as const,
    properties: {
      city: {
        type: 'string' as const,
        title: 'City',
        default: 'Paris',
        description: 'Where to go',
      },
      nights: { type: 'integer' as const, title: 'Nights', minimum: 1 },
    },
    required: ['city'],
  },
};

const noop = async () => {};

it('keeps the form disabled until the answer is acknowledged', async () => {
  let finish: () => void = () => {};
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const accept = jest.fn(() => pending);
  render(
    <ElicitationForm
      request={request}
      serverName="forms"
      onAccept={accept}
      onDecline={noop}
      onCancel={noop}
    />,
  );
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Nights' }), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_submit' }));
  await waitFor(() => expect(accept).toHaveBeenCalledWith({ city: 'Paris', nights: 2 }));
  expect(screen.getByRole('button', { name: 'com_ui_submit' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'com_ui_elicitation_decline' })).toBeDisabled();
  await act(async () => {
    finish();
  });
  expect(screen.getByRole('button', { name: 'com_ui_submit' })).toBeEnabled();
});

it('keeps the answer available for retry when submission fails', async () => {
  render(
    <ElicitationForm
      request={request}
      serverName="forms"
      onAccept={async () => {
        throw new Error('offline');
      }}
      onDecline={noop}
      onCancel={noop}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_submit' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_approval_error');
  expect(screen.getByRole('textbox', { name: /City/ })).toHaveValue('Paris');
  expect(screen.getByRole('button', { name: 'com_ui_submit' })).toBeEnabled();
});

it('reports a failed decline instead of dropping it', async () => {
  render(
    <ElicitationForm
      request={request}
      serverName="forms"
      onAccept={noop}
      onDecline={async () => {
        throw new Error('offline');
      }}
      onCancel={noop}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_elicitation_decline' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_approval_error');
});

it('describes each field and replaces the hint with its validation message', async () => {
  const accept = jest.fn(noop);
  render(
    <ElicitationForm
      request={request}
      serverName="forms"
      onAccept={accept}
      onDecline={noop}
      onCancel={noop}
    />,
  );
  const city = screen.getByRole('textbox', { name: /City/ });
  expect(city).toHaveAccessibleDescription('Where to go');
  fireEvent.change(city, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_submit' }));
  await waitFor(() => expect(city).toHaveAccessibleDescription('com_ui_field_required'));
  expect(city).toHaveAttribute('aria-invalid', 'true');
  expect(accept).not.toHaveBeenCalled();
});

it('answers a boolean field through the shared checkbox, unchecked meaning false', async () => {
  const accept = jest.fn(noop);
  render(
    <ElicitationForm
      request={{
        message: 'Confirm?',
        requestedSchema: {
          type: 'object',
          properties: {
            confirm: { type: 'boolean', title: 'Confirm' },
            notify: { type: 'boolean', title: 'Notify' },
          },
        },
      }}
      serverName="forms"
      onAccept={accept}
      onDecline={noop}
      onCancel={noop}
    />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Confirm' }));
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_submit' }));
  await waitFor(() => expect(accept).toHaveBeenCalledWith({ confirm: true, notify: false }));
});
