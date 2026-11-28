import { useEffect } from 'react';
import { useMe } from '../auth/auth';
import { ButtonLink } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { homePath } from './nav';

/** Shown when a role opens an area it has no permission for (the API refuses it with 403 anyway). */
export function NoAccess({ area }: { area: string }) {
  const me = useMe();
  useEffect(() => {
    document.title = `${area} · Pekárna U Lípy`;
  }, [area]);
  return (
    <section aria-labelledby="no-access-title">
      <h1 id="no-access-title" className="visually-hidden">
        {area}
      </h1>
      <EmptyState icon="lock" title="Sem nemáte přístup" action={<ButtonLink to={homePath(me.data?.permissions ?? [])} variant="secondary">Zpět do administrace</ButtonLink>}>
        {`${area} vidí jen majitel nebo vedoucí prodejny. Když je potřebujete, požádejte majitele o jinou roli.`}
      </EmptyState>
    </section>
  );
}

/** Route guard: renders the page only with the permission, otherwise the NoAccess notice. */
export function RequirePermission({ permission, area, children }: { permission: string; area: string; children: React.ReactNode }) {
  const me = useMe();
  if (!me.data?.permissions.includes(permission)) return <NoAccess area={area} />;
  return <>{children}</>;
}
