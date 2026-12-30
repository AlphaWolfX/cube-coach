import './settings/Settings.css';
import { Capacitor } from '@capacitor/core';
import { useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import type { Cue, CueSettings } from '../cues';
import { formatSeconds } from '../progress';
import { Button, Icon, type IconName, List, Row, Segmented, Sheet, Toggle } from '../ui';
import { bringBack } from './changes';
import { GoalSheet } from './GoalSheet';
import { resultSpoken, resultText, when } from './numbers';
import { BackupSheet } from './settings/Backup';
import { CubeChoices } from './settings/Cube';
import { SessionChoice } from './settings/Sessions';

/** Everything that can be chosen, one line each. */
export function SettingsPage() {
  const { settings, link, backup, library, progress } = useApp();
  const router = useRouter();
  const [sheet, setSheet] = useState<'goal' | 'backup' | 'cube' | 'deleted' | null>(null);
  const close = () => setSheet(null);
  const { inspection, minutes, cues } = settings;
  const deleted = library.deleted.value;
  // The last one brought back leaves nothing to show.
  const showsDeleted = sheet === 'deleted' && deleted.length > 0;
  return (
    <Page back scroll>
      <div class="settings">
        <List>
          <Row before={<Icon name="goal" />} chevron onPress={() => setSheet('goal')} after={`Under ${formatSeconds(progress.goal.time.value)}`}>Goal</Row>
          <Row before={<Icon name="time" />} after={<Toggle label="Inspection countdown" on={inspection.value} onChange={(on) => { inspection.value = on; }} />}>Inspection</Row>
          <Row before={<Icon name="train" />} after={
            <Segmented label="Training minutes" value={String(minutes.value)} onChange={(value) => { minutes.value = Number(value); }}
              options={['5', '10', '20'].map((value) => ({ value, text: value }))} />}>Training minutes</Row>
        </List>
        <List>
          <CueRow name="Sounds" icon="sound" cue="sound" example="drill-right" />
          {Capacitor.isNativePlatform() && <CueRow name="Vibration" icon="vibration" cue="touch" example="solved" />}
          <CueRow name="Voice" icon="voice" cue="voice" example="explain" words="Your coach sounds like this." detail="Names an OLL or PLL you’re stuck on" />
          {cues.value.voice && <HelpRow />}
        </List>
        <List>
          <Row before={<Icon name="cube" />} chevron onPress={() => setSheet('cube')} after={link.status.value === 'on' ? link.name.value : 'Not connected'}>Cube</Row>
          {backup && (
            <Row before={<Icon name="backup" />} chevron onPress={() => setSheet('backup')}
              after={backup.problem.value ? 'Not working' : { starting: '', off: 'Off', on: 'On' }[backup.state.value]}>Backup</Row>
          )}
          <FileRows />
          {deleted.length > 0 && <Row before={<Icon name="delete" />} chevron onPress={() => setSheet('deleted')} after={deleted.length.toLocaleString()}>Deleted solves</Row>}
        </List>
      </div>
      <GoalSheet open={sheet === 'goal'} onClose={close} />
      {backup && <BackupSheet open={sheet === 'backup'} onClose={close} />}
      <Sheet open={sheet === 'cube'} onClose={close} label="Cube"><CubeChoices /></Sheet>
      <Sheet open={showsDeleted} onClose={close} label="Deleted solves"><DeletedSolves /></Sheet>
      <SessionChoice />
    </Page>
  );
}

interface CueRowProps { name: string; icon: IconName; cue: keyof CueSettings; example: Cue; words?: string; /** What it's good for, if that isn't clear. */ detail?: string }

/** Switching it on gives an example, which also shows whether the phone lets it through. */
function CueRow({ name, icon, cue, example, words, detail }: CueRowProps) {
  const { settings, cues } = useApp();
  return (
    <Row before={<Icon name={icon} />} detail={detail} after={
      <Toggle label={name} on={settings.cues.value[cue]} onChange={(on) => {
        settings.cues.value = { ...settings.cues.value, [cue]: on };
        if (on) cues.cue(example, words);
      }} />
    }>{name}</Row>
  );
}

/** The microphone is only asked for here, never in the middle of a solve. */
function HelpRow() {
  const { settings, cues } = useApp();
  const [problem, setProblem] = useState('');
  if (!cues.canListen) return null;
  const set = async (on: boolean) => {
    setProblem('');
    // Everything else may be changed while they're being asked.
    const may = on && await cues.askToListen();
    settings.cues.value = { ...settings.cues.peek(), listen: may };
    if (on && !may) setProblem('No microphone here. The Help button does the same.');
  };
  return (
    <Row before={<Icon name="microphone" />} detail={<span role="status">{problem || 'Then it tells you every turn'}</span>}
      after={<Toggle label="Listen for “help” in a solve" on={settings.cues.value.listen} onChange={(on) => void set(on)} />}>Listen for “help”</Row>
  );
}

/** Import and export. What came of it is said in the row itself. */
function FileRows() {
  const { files } = useApp();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, outcome] = [files.busy.value, files.outcome.value];
  const row = (asked: 'import' | 'export', name: string, icon: IconName, onPress: () => void) => (
    <Row before={<Icon name={icon} />} onPress={onPress}
      detail={busy === asked ? <span role="status">Working on it…</span> : outcome?.asked === asked && <span role="status">{outcome.text}</span>}>{name}</Row>
  );
  return (
    <>
      {row('import', 'Import', 'import', () => picker.current!.click())}
      {row('export', 'Export', 'share', () => void files.export())}
      <input ref={picker} type="file" hidden onChange={(event) => {
        const input = event.currentTarget;
        if (input.files?.[0]) void files.import(input.files[0]).then(() => { input.value = ''; });
      }} />
    </>
  );
}

function DeletedSolves() {
  const { library } = useApp();
  return (
    <div class="stack">
      <List>
        {library.deleted.value.map((solve) => (
          <Row key={solve.id} detail={when(solve.at)} after={
            <Button kind="quiet" label={`Bring back ${resultSpoken(solve)}, ${when(solve.at)}`} onPress={() => void bringBack(library, solve.id)}>Bring back</Button>
          }>{resultText(solve)}</Row>
        ))}
      </List>
      <p class="small second centre">Kept for 30 days</p>
    </div>
  );
}
