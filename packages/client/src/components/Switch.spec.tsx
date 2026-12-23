import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { Switch, SwitchMark } from './Switch';

describe('Switch', () => {
  it('toggles via pointer click and keyboard while preserving reduced-motion and RTL classes', async () => {
    const user = userEvent.setup();
    const onCheckedChange = jest.fn();

    const { rerender } = render(
      <Switch
        aria-label="Enable notifications"
        checked={false}
        onCheckedChange={onCheckedChange}
      />,
    );

    const control = screen.getByRole('switch', { name: 'Enable notifications' });
    const thumb = control.firstElementChild as HTMLElement;

    expect(control).toHaveAttribute('data-state', 'unchecked');
    expect(control).toHaveClass('transition-colors', 'motion-reduce:transition-none');
    expect(thumb).toHaveClass(
      'transition-transform',
      'data-[state=checked]:translate-x-theme-switch-travel',
      'dir-rtl:data-[state=checked]:-translate-x-theme-switch-travel',
      'motion-reduce:transition-none',
    );

    await user.click(control);
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);

    rerender(
      <Switch aria-label="Enable notifications" checked={true} onCheckedChange={onCheckedChange} />,
    );
    expect(control).toHaveAttribute('data-state', 'checked');

    control.focus();
    expect(control).toHaveFocus();
    await user.keyboard(' ');
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
  });

  it('shrinks the whole control through the theme lengths, and leaves the default to the theme', () => {
    const { rerender } = render(<Switch aria-label="Auto" size="sm" />);
    const control = screen.getByRole('switch', { name: 'Auto' });
    const small = ['[--theme-switch-height:1rem]', '[--theme-switch-width:1.75rem]'];

    expect(control).toHaveClass('h-theme-switch', 'w-theme-switch', ...small);
    expect(control).not.toHaveAttribute('size');

    rerender(<Switch aria-label="Auto" />);
    small.forEach((name) => expect(control).not.toHaveClass(name));
  });

  it('draws the same track and thumb for a control that is itself the switch', () => {
    const { container, rerender } = render(<SwitchMark checked size="sm" />);
    const mark = container.firstElementChild as HTMLElement;

    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveAttribute('data-state', 'checked');
    expect(mark).toHaveClass('h-theme-switch', '[--theme-switch-height:1rem]');
    expect(mark.firstElementChild).toHaveAttribute('data-state', 'checked');

    rerender(<SwitchMark checked={false} />);
    expect(mark).toHaveAttribute('data-state', 'unchecked');
    expect(mark).not.toHaveClass('[--theme-switch-height:1rem]');
  });

  it('does not toggle while disabled', async () => {
    const user = userEvent.setup();
    const onCheckedChange = jest.fn();

    render(
      <Switch
        aria-label="Locked toggle"
        checked={false}
        disabled
        onCheckedChange={onCheckedChange}
      />,
    );

    const control = screen.getByRole('switch', { name: 'Locked toggle' });
    expect(control).toBeDisabled();
    await user.click(control);
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});
