import { useId } from 'react';
import { Label, Switch } from '@librechat/client';
import { useBadgeRowContext } from '~/Providers';
import { useLocalize } from '~/hooks';

/**
 * The spec's `mcpAuto`, switched from the MCP Servers dialog: the same preference
 * as the switch on the palette's MCP header, with room to say what it does. Absent
 * under a spec without it.
 */
export default function Auto() {
  const localize = useLocalize();
  const id = useId();
  const auto = useBadgeRowContext()?.autoServers;
  if (auto == null) {
    return null;
  }
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <Label id={`${id}-label`} htmlFor={id}>
          {localize('com_ui_mcp_auto_mode')}
        </Label>
        <p id={`${id}-description`} className="text-text-secondary text-xs">
          {localize(
            auto.enabled ? 'com_ui_mcp_auto_description' : 'com_ui_mcp_auto_description_off',
          )}
        </p>
      </div>
      <Switch
        id={id}
        checked={auto.enabled}
        onCheckedChange={auto.setEnabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
      />
    </div>
  );
}
