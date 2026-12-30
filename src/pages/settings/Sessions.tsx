import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import type { FileSession } from '../../app/reading';
import { plural } from '../../app/words';
import { Button, List, Row, Sheet, Toggle } from '../../ui';

/** Asks which csTimer sessions to bring in, when some don't look like ordinary solves. */
export function SessionChoice() {
  const { files } = useApp();
  const asked = files.choosing.value;
  /** Kept while the sheet slides away. */
  const [sessions, setSessions] = useState<readonly FileSession[]>([]);
  const [chosen, setChosen] = useState<ReadonlySet<FileSession>>(new Set());
  useEffect(() => {
    if (!asked) return;
    setSessions(asked);
    setChosen(new Set(asked.filter(({ ordinary }) => ordinary)));
  }, [asked]);
  const count = [...chosen].reduce((sum, { solves }) => sum + solves, 0);
  return (
    <Sheet open={asked !== null} onClose={() => void files.choose([])} label="Which sessions?">
      <div class="stack">
        <p class="body">Leave out other puzzles and drills.</p>
        <List>
          {sessions.map((session) => {
            const name = /^\d+$/.test(session.name) ? `Session ${session.name}` : session.name;
            return (
              <Row key={session.name} detail={plural(session.solves, 'solve')} after={
                <Toggle label={name} on={chosen.has(session)} onChange={(on) => {
                  const next = new Set(chosen);
                  if (on) next.add(session); else next.delete(session);
                  setChosen(next);
                }} />
              }>{name}</Row>
            );
          })}
        </List>
        <Button disabled={!count} onPress={() => void files.choose([...chosen])}>{`Import ${plural(count, 'solve')}`}</Button>
      </div>
    </Sheet>
  );
}
