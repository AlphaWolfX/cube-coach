import './settings/Settings.css';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useListening } from '../app/hooks';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import { type OfferedVoice, voiceInUse, watchVoices } from '../cues';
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
  const [sheet, setSheet] = useState<'goal' | 'voice' | 'backup' | 'cube' | 'deleted' | null>(null);
  const close = () => setSheet(null);
  const { inspection, minutes } = settings;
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
          <VoiceRows onChoose={() => setSheet('voice')} />
          {Capacitor.isNativePlatform() && <VibrationRow />}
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
        <Version />
      </div>
      <GoalSheet open={sheet === 'goal'} onClose={close} />
      {backup && <BackupSheet open={sheet === 'backup'} onClose={close} />}
      <Sheet open={sheet === 'voice'} onClose={close} label="Voices"><VoiceChoice /></Sheet>
      <Sheet open={sheet === 'cube'} onClose={close} label="Cube"><CubeChoices /></Sheet>
      <Sheet open={showsDeleted} onClose={close} label="Deleted solves"><DeletedSolves /></Sheet>
      <SessionChoice />
    </Page>
  );
}

const SAMPLE = 'Your coach sounds like this.';

/** It speaks and listens. The microphone is asked for in the tap that turns it on. */
function VoiceRows({ onChoose }: { onChoose: () => void }) {
  const { settings, cues } = useApp();
  const { voice: isOn, speaksWith } = settings.cues.value;
  const { on: listens, problem, set } = useListening();
  const inUse = voiceInUse(useVoices(), speaksWith);
  return (
    <>
      <Row before={<Icon name="voice" />} detail={isOn && listens ? 'Say “help” or “hint” in a solve' : 'Answers when you ask for help'}
        after={<Toggle label="Voice" on={isOn} onChange={(on) => void set(on).then(() => { if (on) cues.talk(SAMPLE); })} />}>Voice</Row>
      {isOn && !listens && cues.canListen && (
        <Row before={<Icon name="microphone" />} onPress={() => void set(true)}
          detail={<span role="status">{problem || 'Allow the microphone'}</span>}>Say “help” or “hint”</Row>
      )}
      {isOn && inUse && (
        <Row before={<Icon name="sound" />} chevron onPress={onChoose} after={inUse.name}
          detail={Capacitor.isNativePlatform() && inUse.isPlain && MORE}>Sounds like</Row>
      )}
    </>
  );
}

const MORE = 'More natural ones: iPhone Settings, Accessibility, Read & Speak, Voices';

/** The voices there are, as soon as that's known and whenever it changes. */
function useVoices(): readonly OfferedVoice[] {
  const [voices, setVoices] = useState<readonly OfferedVoice[]>([]);
  useEffect(() => watchVoices(setVoices), []);
  return voices;
}

/** Tapping one lets it speak, and keeps it. */
function VoiceChoice() {
  const { settings, cues } = useApp();
  const voices = useVoices();
  const inUse = voiceInUse(voices, settings.cues.value.speaksWith);
  return (
    <div class="stack">
      <List>
        {voices.map((voice) => (
          <Row key={voice.id} detail={voice.about} after={voice === inUse && <><Icon name="check" size={20} /><span class="sr">In use</span></>}
            onPress={() => {
              settings.cues.value = { ...settings.cues.value, speaksWith: voice.id };
              cues.interrupt(SAMPLE);
            }}>{voice.name}</Row>
        ))}
      </List>
      {Capacitor.isNativePlatform() && <p class="small second centre">{MORE}. Apps can’t use Siri’s voices.</p>}
    </div>
  );
}

function VibrationRow() {
  const { settings, cues } = useApp();
  return (
    <Row before={<Icon name="vibration" />} after={
      <Toggle label="Vibration" on={settings.cues.value.touch} onChange={(touch) => {
        settings.cues.value = { ...settings.cues.value, touch };
        if (touch) cues.feel('solved');
      }} />
    }>Vibration</Row>
  );
}

/** Which version this is: when its last change was made. The installed app also says whether that's the newest, because it fetches newer ones itself. */
function Version() {
  const { version, updates, health } = useApp();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const state = updates?.state.value;
  const about = !state ? '' : state.is === 'failed' ? state.why : state.is === 'current' ? 'Up to date' : state.is === 'ready' ? 'A newer one begins at the next start' : '';
  // For looking into trouble: tap the version, and it's all there as text to copy. Nothing of a solve is in it.
  const text = open ? health.text({ waiting: state?.is === 'ready' ? state.made : 0, updates: state?.is === 'failed' ? state.why : '' }) : '';
  return (
    <>
      <button type="button" class="small second centre settings-version" aria-expanded={open} onClick={() => { setOpen(!open); setCopied(false); }}>
        {`Version ${versionText(version)}`}{about && ` · ${about}`}
      </button>
      {open && (
        <>
          <pre class="small second settings-health">{text}</pre>
          <Button kind="quiet" onPress={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy'}</Button>
        </>
      )}
    </>
  );
}
export const versionText = (made: number): string => new Date(made).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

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
