import React, { useRef, useState } from 'react';
import { RecoilRoot } from 'recoil';
import { dataService } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TStartupConfig } from 'librechat-data-provider';
import type { PaletteEntry } from '~/hooks/Input/usePaletteEntries';
import { ServersChip, ServersCatalog, useServersEntry } from '../Servers';

/**
 * The MCP Servers chip: whether the MCP pin (seeded by `defaultPinnedTools`, see
 * `useMCPSelect`) and the server list put it on the bar, and that it opens every
 * server rather than the palette's first five.
 */

/* A copy, so the HTTP calls below can be spied on. */
jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

let mockIsPinned = true;
let mockAutoServers: { enabled: boolean; setEnabled: jest.Mock } | undefined;
const mockSetIsPinned = jest.fn();
jest.mock('~/Providers', () => ({
  useBadgeRowContext: () => ({
    autoServers: mockAutoServers,
    mcpServerManager: { isPinned: mockIsPinned, setIsPinned: mockSetIsPinned },
  }),
}));

jest.mock('~/hooks/Input/useToolFavorites', () => ({
  __esModule: true,
  default: () => ({ keys: new Set<string>(), toggleFavorite: jest.fn(), isFavorite: () => false }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string | number>) =>
    options ? `${key}:${options['0']}` : key,
  useAuthContext: () => ({ user: { id: 'user-1' } }),
  useToolFavorites: () => ({ favoriteKeys: new Set<string>(), toggle: jest.fn() }),
}));

const OPEN_LABEL = 'com_ui_mcp_servers';

const server = (name: string): PaletteEntry => ({
  key: `mcp:${name}`,
  itemType: 'mcp',
  itemId: name,
  label: name,
  icon: null,
  section: 'mcp',
  active: false,
  pinned: false,
  onSelect: jest.fn(),
});

const tool = (name: string): PaletteEntry => ({
  ...server(name),
  key: `builtin:${name}`,
  itemType: 'builtin',
  section: 'tool',
});

const SERVERS = Array.from({ length: 8 }, (_, i) => server(`server${i}`));

/** Composes the three pieces the way `Bar` does. */
function Harness({ entries }: { entries: PaletteEntry[] }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const entry = useServersEntry(entries, open, () => setOpen(true));
  return (
    <>
      {entry != null && <ServersChip entry={entry} triggerRef={triggerRef} />}
      <ServersCatalog
        open={open}
        onClose={() => setOpen(false)}
        entries={entries}
        returnFocusRef={triggerRef}
      />
    </>
  );
}

/** Polls fast enough to observe a second status read within a test. */
const STATUS_INTERVAL = 50;

let client: QueryClient;

const tree = (entries: PaletteEntry[]) => (
  <RecoilRoot>
    <QueryClientProvider client={client}>
      <Harness entries={entries} />
    </QueryClientProvider>
  </RecoilRoot>
);

function renderHarness(entries: PaletteEntry[]) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(tree(entries));
}

const chip = () => screen.queryByTestId('composer-mcp-servers');

describe('MCP Servers chip', () => {
  beforeEach(() => {
    mockIsPinned = true;
    mockAutoServers = undefined;
    mockSetIsPinned.mockClear();
    jest.restoreAllMocks();
    jest.spyOn(dataService, 'getStartupConfig').mockResolvedValue({
      interface: { mcpServers: { statusRefreshInterval: STATUS_INTERVAL } },
    } as unknown as TStartupConfig);
    jest
      .spyOn(dataService, 'getMCPConnectionStatus')
      .mockResolvedValue({ success: true, connectionStatus: {} } as Awaited<
        ReturnType<typeof dataService.getMCPConnectionStatus>
      >);
  });

  it('appears while the MCP pin is on', () => {
    renderHarness(SERVERS);
    expect(chip()).toHaveTextContent('com_ui_mcp_servers');
  });

  it('stays off while the MCP pin is off', () => {
    mockIsPinned = false;
    renderHarness(SERVERS);
    expect(chip()).toBeNull();
  });

  it('stays off when there is no server to list', () => {
    renderHarness([tool('web_search')]);
    expect(chip()).toBeNull();
  });

  it('opens every server in the MCP Servers dialog, whose cards switch them', async () => {
    renderHarness(SERVERS);

    fireEvent.click(screen.getByRole('button', { name: OPEN_LABEL }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('com_ui_mcp_servers');
    expect(screen.getAllByRole('switch', { name: /server\d/ })).toHaveLength(SERVERS.length);

    fireEvent.click(screen.getByRole('switch', { name: /server7/ }));
    expect(SERVERS[7].onSelect).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  describe('under a spec with mcpAuto', () => {
    const automatic = (name: string): PaletteEntry => ({
      ...server(name),
      active: true,
      automatic: true,
    });

    beforeEach(() => {
      mockIsPinned = false;
      mockAutoServers = { enabled: true, setEnabled: jest.fn() };
    });

    it('stays on the bar without a pin, counting the servers used automatically', () => {
      renderHarness([automatic('a'), automatic('b'), { ...server('c'), active: true }]);
      expect(chip()).toHaveTextContent('com_ui_mcp_auto_count:2');
      /* It opens the list, so being on is drawn but not announced as a pressed toggle. */
      const button = screen.getByRole('button', { name: 'com_ui_mcp_auto_count:2' });
      expect(button).toHaveAttribute('data-lit');
      expect(button).not.toHaveAttribute('aria-pressed');
    });

    it('says the mode is on while no server is connected yet', () => {
      renderHarness(SERVERS);
      expect(chip()).toHaveTextContent('com_ui_mcp_auto_on');
    });

    it('switches the mode from the dialog it opens', async () => {
      renderHarness([automatic('a')]);
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_mcp_auto_count:1' }));
      await screen.findByRole('dialog');
      const toggle = screen.getByRole('switch', { name: 'com_ui_mcp_auto_mode' });
      expect(toggle).toBeChecked();
      expect(toggle).toHaveAccessibleDescription('com_ui_mcp_auto_description');
      expect(screen.getByRole('switch', { name: /^a / })).toBeChecked();
      fireEvent.click(toggle);
      expect(mockAutoServers?.setEnabled).toHaveBeenCalledWith(false);
    });

    it('keeps the dialog open when the mode is switched off in it, then leaves the bar', async () => {
      const setEnabled = jest.fn((enabled: boolean) => {
        mockAutoServers = { enabled, setEnabled };
      });
      mockAutoServers = { enabled: true, setEnabled };
      const entries = [automatic('a')];
      const { rerender } = renderHarness(entries);
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_mcp_auto_count:1' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(screen.getByRole('switch', { name: 'com_ui_mcp_auto_mode' }));
      rerender(tree([server('a')]));

      expect(dialog).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'com_ui_mcp_auto_mode' })).not.toBeChecked();
      fireEvent.keyDown(dialog, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(chip()).toBeNull();
    });

    it('leaves the bar to the pin once the mode is off', () => {
      mockAutoServers = { enabled: false, setEnabled: jest.fn() };
      const { unmount } = renderHarness(SERVERS);
      expect(chip()).toBeNull();
      unmount();
      mockIsPinned = true;
      renderHarness(SERVERS);
      expect(chip()).toHaveTextContent('com_ui_mcp_servers');
    });
  });

  it('polls server statuses only while the dialog is open', async () => {
    const status = jest.mocked(dataService.getMCPConnectionStatus);
    renderHarness(SERVERS);
    await waitFor(() => expect(dataService.getStartupConfig).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, STATUS_INTERVAL * 3));
    expect(status).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: OPEN_LABEL }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(status.mock.calls.length).toBeGreaterThanOrEqual(2));

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const settled = status.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, STATUS_INTERVAL * 4));
    expect(status).toHaveBeenCalledTimes(settled);
  });
});
