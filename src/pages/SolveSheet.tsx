import { useApp } from '../app/context';
import type { Penalty, Solve } from '../solve/solve';
import { formatResult } from '../solve/stats';
import { Button, Segmented, Sheet, toast } from '../ui';

const PENALTIES: readonly { value: Penalty; text: string }[] = [{ value: '', text: 'OK' }, { value: '+2', text: '+2' }, { value: 'DNF', text: 'DNF' }];

/** Penalties and deleting, for one solve. */
export function SolveSheet({ solve, open, onClose, onDeleted }: { solve: Solve; open: boolean; onClose: () => void; onDeleted?: () => void }) {
  const { library } = useApp();
  return (
    <Sheet open={open} onClose={onClose} label="Change this solve">
      <div class="stack">
        <p class="result centre">{formatResult(solve)}</p>
        <Segmented label="Penalty" options={PENALTIES} value={solve.penalty} onChange={(penalty) => void library.setPenalty(solve.id, penalty)} />
        <div class="centre"><Button kind="quiet" danger onPress={() => {
          onClose();
          onDeleted?.();
          void library.remove(solve.id);
          toast('Deleted', () => void library.bringBack(solve.id));
        }}>Delete</Button></div>
      </div>
    </Sheet>
  );
}
