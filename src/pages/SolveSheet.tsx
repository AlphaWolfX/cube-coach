import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../app/context';
import type { Penalty, Solve } from '../solve/solve';
import { Button, Segmented, Sheet } from '../ui';
import { FAILED, remove } from './changes';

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
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [open]);
  return (
    <Sheet open={open} onClose={onClose} label="Change this solve">
      <div class="stack">
        {children}
        <Segmented label="Penalty" options={PENALTIES} value={solve.penalty}
          onChange={(penalty) => void library.setPenalty(solve.id, penalty).then(() => setFailed(false), () => setFailed(true))} />
        {failed && <p class="body centre" role="alert">{FAILED}</p>}
        <div class="centre"><Button kind="quiet" danger onPress={() => {
          onClose();
          remove(library, solve).then(onDeleted, () => {});
        }}>Delete</Button></div>
      </div>
    </Sheet>
  );
}
