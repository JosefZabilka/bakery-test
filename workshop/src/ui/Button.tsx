import { Button as AdminButton, type ButtonProps } from '@admin/ui/Button';

/**
 * Preloaf Button 165:165 for the Dílna: the admin Button (behaviour, icons, loading) with the Preloaf skin
 * from styles.css (M 48 px, r 12). Variants: primary, secondary, text = Ghost.
 */
export function Button({ className, variant = 'primary', size = 'lg', ...rest }: ButtonProps) {
  return <AdminButton {...rest} variant={variant} size={size} className={['wk-button', `wk-${variant}`, className ?? ''].join(' ').trim()} />;
}
