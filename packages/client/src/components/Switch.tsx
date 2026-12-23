import * as React from 'react';
import * as SwitchPrimitives from '@radix-ui/react-switch';
import { cn, disabledFillClasses } from '~/utils';

type BaseSwitchProps = Omit<
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>,
  'aria-label' | 'aria-labelledby'
> & {
  /** `sm` sits beside small text, such as a list's section header. */
  size?: 'default' | 'sm';
};

type SwitchProps =
  | (BaseSwitchProps & {
      'aria-label': string;
      'aria-labelledby'?: never;
    })
  | (BaseSwitchProps & {
      'aria-labelledby': string;
      'aria-label'?: never;
    });

/** The track, thumb and travel all derive from these two lengths, so a size only sets them. */
const SMALL_TRACK = '[--theme-switch-height:1rem] [--theme-switch-width:1.75rem]';

const trackClasses = (size: BaseSwitchProps['size']) =>
  cn(
    'data-[state=checked]:bg-surface-inverted data-[state=unchecked]:bg-switch-unchecked h-theme-switch w-theme-switch inline-flex shrink-0 items-center rounded-full border-2 border-transparent transition-colors motion-reduce:transition-none',
    size === 'sm' && SMALL_TRACK,
  );

const THUMB =
  'bg-switch-thumb size-theme-switch-thumb data-[state=checked]:translate-x-theme-switch-travel dir-rtl:data-[state=checked]:-translate-x-theme-switch-travel pointer-events-none block rounded-full shadow-lg ring-0 transition-transform data-[state=unchecked]:translate-x-0 motion-reduce:transition-none';

const Switch: React.ForwardRefExoticComponent<
  SwitchProps & React.RefAttributes<HTMLButtonElement>
> = React.forwardRef<React.ElementRef<typeof SwitchPrimitives.Root>, SwitchProps>(
  ({ className, size = 'default', ...props }, ref) => (
    <SwitchPrimitives.Root
      className={cn(
        /** A compact theme track can be smaller than a usable target, so an invisible layer
         *  centered on it keeps the hit area at least 24px tall, and 44px each way on a coarse
         *  pointer; a track larger than that still takes taps on its own box. */
        'touch:before:h-theme-control-touch touch:before:w-theme-control-touch before:h-theme-target before:min-w-theme-target relative before:absolute before:top-1/2 before:left-1/2 before:w-full before:-translate-x-1/2 before:-translate-y-1/2',
        trackClasses(size),
        'peer focus-visible:ring-focus-control focus-visible:ring-offset-surface-primary cursor-pointer focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50',
        disabledFillClasses,
        className,
      )}
      {...props}
      ref={ref}
    >
      <SwitchPrimitives.Thumb className={THUMB} />
    </SwitchPrimitives.Root>
  ),
);
Switch.displayName = SwitchPrimitives.Root.displayName;

interface SwitchMarkProps extends Pick<BaseSwitchProps, 'size' | 'className'> {
  checked: boolean;
}

/** The switch as a drawing, for a larger control that is itself the switch, such as a card with
 *  `role="switch"`: that control takes the clicks and announces the state. */
function SwitchMark({ checked, size = 'default', className }: SwitchMarkProps): React.JSX.Element {
  const state = checked ? 'checked' : 'unchecked';
  return (
    <span aria-hidden="true" data-state={state} className={cn(trackClasses(size), className)}>
      <span data-state={state} className={THUMB} />
    </span>
  );
}

export { Switch, SwitchMark };
