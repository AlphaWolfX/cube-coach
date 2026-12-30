import './settings/Settings.css';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useListening } from '../app/hooks';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import type { CueSettings } from '../cues';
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
  const { settings, cues, link, backup, library, progress } = useApp();
  const router = useRouter();
  const [sheet, setSheet] = useState<'goal' | 'backup' | 'cube' | 'deleted' | null>(null);
  const close = () => setSheet(null);
  const { inspection, minutes, cues: chosen } = settings;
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
        <HelperRows />
        <List>
          <VoiceRow />
          {chosen.value.voice && <HelpRow />}
          {Capacitor.isNativePlatform() && <CueRow name="Vibration" icon="vibration" cue="touch" onOn={() => cues.feel('solved')} />}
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

/** In the installed app it also says where the natural voices are, until there's one. */
function VoiceRow() {
  const { settings, cues } = useApp();
  const [isPlain, setPlain] = useState(false);
  useEffect(() => {
    // They come back from the phone's settings with a new one.
    const look = () => { if (!document.hidden) void cues.speaksNaturally().then((natural) => setPlain(natural === false)); };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [cues]);
  return <CueRow name="Voice" icon="voice" cue="voice" onOn={() => cues.talk('Your coach sounds like this.')}
    detail={isPlain && settings.cues.value.voice ? 'More natural ones: iPhone Settings, Accessibility, Read & Speak, Voices' : 'Answers when you ask for help'} />;
}

interface CueRowProps { name: string; icon: IconName; cue: keyof CueSettings; /** An example, which also shows whether the phone lets it through. */ onOn: () => void; /** What it's good for, if that isn't clear. */ detail?: string }

function CueRow({ name, icon, cue, onOn, detail }: CueRowProps) {
  const { settings } = useApp();
  return (
    <Row before={<Icon name={icon} />} detail={detail} after={
      <Toggle label={name} on={settings.cues.value[cue]} onChange={(on) => {
        settings.cues.value = { ...settings.cues.value, [cue]: on };
        if (on) onOn();
      }} />
    }>{name}</Row>
  );
}

const WHEN = [{ value: 'next', text: 'What’s next' }, { value: 'stuck', text: 'When stuck' }] as const;
const WHAT = { next: 'Says what to look for just before a step is done', stuck: 'Says what’s next after a few seconds without a turn' };

/** Whether the app speaks first in a solve. Without it, only hint and help do anything. */
function HelperRows() {
  const { helper } = useApp().settings;
  const { on, when } = helper.value;
  return (
    <List>
      <Row before={<Icon name="hint" />} detail={on ? WHAT[when] : 'Quiet in a solve until you ask'}
        after={<Toggle label="Helper" on={on} onChange={(next) => { helper.value = { on: next, when }; }} />}>Helper</Row>
      {on && (
        <Row after={<Segmented label="When it helps" options={WHEN} value={when} onChange={(next) => { helper.value = { on, when: next }; }} />}>Tells me</Row>
      )}
    </List>
  );
}

function HelpRow() {
  const { cues } = useApp();
  const { on, problem, set } = useListening();
  if (!cues.canListen) return null;
  return (
    <Row before={<Icon name="microphone" />} detail={<span role="status">{problem || 'Help reads the turns, hint gives an idea'}</span>}
      after={<Toggle label="Listen for “help” and “hint” in a solve" on={on} onChange={(on) => void set(on)} />}>Listen for “help” and “hint”</Row>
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
