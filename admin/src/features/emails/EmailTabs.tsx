import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Tabs } from '../../ui/Tabs';

const TABS = [
  { id: 'sablony', label: 'Šablony', to: '/emaily' },
  { id: 'odesilani', label: 'Odesílání', to: '/emaily/odesilani' },
];

/** T-985: the E-maily page has tabs Šablony (N01) | Odesílání (NS09), each its own URL. */
export function EmailTabs({ value, children }: { value: 'sablony' | 'odesilani'; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <>
      <Tabs label="E-maily" idPrefix="emaily" tabs={TABS} value={value} onChange={(id) => void navigate(TABS.find((t) => t.id === id)?.to ?? '/emaily')} />
      <div role="tabpanel" id="emaily-panel" aria-labelledby={`emaily-tab-${value}`} style={{ display: 'contents' }}>
        {children}
      </div>
    </>
  );
}
