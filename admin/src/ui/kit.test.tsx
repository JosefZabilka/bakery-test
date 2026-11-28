import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Tabs } from './Tabs';
import { TOAST_MS, ToastProvider, useToast } from './Toast';
import { Toggle } from './Toggle';

function TabsHarness() {
  const [value, setValue] = useState('dnes');
  return <Tabs label="Den" idPrefix="t" value={value} onChange={setValue} tabs={[{ id: 'dnes', label: 'Dnes' }, { id: 'zitra', label: 'Zítra' }, { id: 'tyden', label: 'Týden' }]} />;
}

function ToastHarness({ onUndo }: { onUndo: () => void }) {
  const toast = useToast();
  return <button onClick={() => toast.show({ message: 'Uloženo', actionLabel: 'Vrátit', onAction: onUndo })}>Uložit</button>;
}

describe('admin UI kit', () => {
  it('Tabs move with arrow keys and mark the selected tab', async () => {
    render(<TabsHarness />);
    screen.getByRole('tab', { name: 'Dnes' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Zítra' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Zítra' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Týden' })).toHaveAttribute('aria-selected', 'true');
  });

  it('Toggle is a switch', async () => {
    const onChange = vi.fn();
    render(<Toggle label="Na webu" checked={false} onChange={onChange} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Na webu' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('Toast offers undo and disappears after 6 s', async () => {
    const onUndo = vi.fn();
    render(
      <ToastProvider>
        <ToastHarness onUndo={onUndo} />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Uložit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    expect(onUndo).toHaveBeenCalled();
    expect(screen.queryByText('Uloženo')).not.toBeInTheDocument();

    vi.useFakeTimers();
    act(() => screen.getByRole('button', { name: 'Uložit' }).click());
    expect(screen.getByText('Uloženo')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(TOAST_MS));
    expect(screen.queryByText('Uloženo')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
