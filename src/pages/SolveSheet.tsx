import type { ComponentChildren } from 'preact';
import { useApp } from '../app/context';
import type { Penalty, Solve } from '../solve/solve';
import { Button, Segmented, Sheet, toast } from '../ui';

const PENALTIES: readonly { value: Penalty; text: string }[] = [{ value: '', text: 'OK' }, { value: '+2', text: '+2' }, { value: 'DNF', text: 'DNF' }];

export interface SolveSheetProps {
  solve: Solve;
  open: boolean;
  onClose: () => void;
  onDeleted?: () => void;
  /** What's worth knowing about it that isn't on the page. */
  children?: ComponentChildren;
}

/** Penalties and deleting, for one solve. */
export function SolveSheet({ solve, open, onClose, onDeleted, children }: SolveSheetProps) {
  const { library } = useApp();
  return (
    <Sheet open={open} onClose={onClose} label="Change this solve">
      <div class="stack">
        {children}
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
