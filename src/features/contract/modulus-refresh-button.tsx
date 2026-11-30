'use client';
// K-4: "Read Modulus now" of the Contract screen's "Client" card — the director reads Modulus's clients (modulus.pub_clients) again
// into Keystone's mirror (the Server Function checks the role). Shown only when the clients come from Modulus.
import { useTransition } from 'react';
import { Button } from '@/components/ds/Button';
import { showToast } from '@/components/ds/Toast';
import { refreshModulusClientsAction } from './actions';

export function ModulusRefreshButton({ code, labels }: { code: string; labels: { refresh: string; refreshed: string } }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      disabled={pending}
      aria-busy={pending || undefined}
      nowrap
      onClick={() =>
        startTransition(async () => {
          try {
            const r = await refreshModulusClientsAction(code);
            showToast('error' in r ? r.error : labels.refreshed);
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err));
          }
        })
      }
    >
      {labels.refresh}
    </Button>
  );
}
