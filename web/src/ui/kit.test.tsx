import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { availability } from './availability';
import { Button } from './Button';
import { CartBar } from './CartBar';
import { Input, PasswordInput } from './Input';
import { ProductCard } from './ProductCard';
import { Stepper } from './Stepper';
import { Toast } from './Toast';

describe('web UI kit', () => {
  it('availability badge follows the ≤ 5 rule', () => {
    expect(availability(null)).toBeNull();
    expect(availability(0)?.label).toBe('Vyprodáno');
    expect(availability(5)?.label).toBe('Poslední 5\u00a0ks');
    expect(availability(6)).toEqual({ type: 'neutral', label: 'Zbývá 6\u00a0ks' });
  });

  it('PasswordInput toggles visibility with an accessible button', async () => {
    render(<PasswordInput label="Heslo" />);
    const input = screen.getByLabelText('Heslo');
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Zobrazit heslo' }));
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Skrýt heslo' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Input links its error message and marks the field invalid', () => {
    render(<Input label="E-mail" error="Zadejte e-mail." />);
    const input = screen.getByLabelText('E-mail');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Zadejte e-mail.');
  });

  it('Stepper shows trash at 1 and stops at max', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Stepper value={1} max={3} onChange={onChange} label="Bageta" />);
    await userEvent.click(screen.getByRole('button', { name: 'Odebrat z košíku: Bageta' }));
    expect(onChange).toHaveBeenCalledWith(0);
    rerender(<Stepper value={3} max={3} onChange={onChange} label="Bageta" />);
    expect(screen.getByRole('button', { name: 'Přidat kus: Bageta' })).toBeDisabled();
  });

  it('ProductCard: sold out has no add button, in-cart shows the stepper capped at the server remaining', () => {
    const { rerender } = render(<ProductCard name="Vánočka" priceCzk={129} remaining={0} inCart={0} unavailableNote="Znovu v so 28. 11." onAdd={vi.fn()} onChangeQty={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Vánočka/ })).not.toBeInTheDocument();
    expect(screen.getByText('Vyprodáno')).toBeInTheDocument();
    expect(screen.getByText('Znovu v so 28. 11.')).toBeInTheDocument();
    rerender(<ProductCard name="Vánočka" priceCzk={129} remaining={2} inCart={2} onAdd={vi.fn()} onChangeQty={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Počet: Vánočka' })).toBeInTheDocument();
    expect(screen.getByText('V košíku 2 ks')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Přidat kus: Vánočka' })).toBeDisabled();
    expect(screen.getByText(/^129\sKč$/)).toBeInTheDocument();
  });

  it('loading Button is disabled and busy', () => {
    render(<Button loading>Odesíláme</Button>);
    const button = screen.getByRole('button', { name: 'Odesíláme' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('Toast closes after 6 s and runs its action', async () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Toast message="Kváskový chléb je v košíku" onClose={onClose} />);
    vi.advanceTimersByTime(5999);
    expect(onClose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();

    const onAction = vi.fn();
    render(<Toast message="x" actionLabel="Vrátit" onAction={onAction} onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    expect(onAction).toHaveBeenCalled();
  });
});

describe('CartBar', () => {
  it('is hidden with an empty cart and links to the cart with count, total and pickup day', () => {
    const { container, rerender } = render(<CartBar count={0} totalCzk={0} date={null} href="/kosik" />, { wrapper: MemoryRouter });
    expect(container).toBeEmptyDOMElement();
    rerender(<CartBar count={2} totalCzk={178} date="2026-12-01" href="/kosik" />);
    const link = screen.getByRole('link', { name: /Do košíku: 2\skusy, 178\sKč/ });
    expect(link).toHaveAttribute('href', '/kosik');
    expect(link).toHaveTextContent(/Vyzvednutí út 1\.\s12\./);
  });
});
