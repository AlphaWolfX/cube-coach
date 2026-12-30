import { useEffect, useState } from 'preact/hooks';
import { normaliseAddress } from '../bluetooth/transport';
import { Button, Field, Sheet } from '../ui';
import { useApp } from './context';

/** Asks for the cube's Bluetooth address, for browsers that keep it to themselves. */
export function AddressSheet() {
  const { asking } = useApp().link;
  const open = asking.value !== null;
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => { if (open) { setText(''); setProblem(''); } }, [open]);
  const save = () => {
    if (normaliseAddress(text)) asking.value?.answer(text);
    else setProblem('It’s 12 letters and digits, like AB:12:34:56:78:9A.');
  };
  return (
    <Sheet open={open} onClose={() => asking.value?.answer(null)} label="Your cube’s address">
      <div class="stack">
        <p class="body">Copy your cube’s MAC address from its settings in the GAN app.</p>
        <Field value={text} onInput={setText} label="MAC address" hint="AB:12:34:56:78:9A" problem={problem} capitals onEnter={save} />
        <Button onPress={save}>Continue</Button>
      </div>
    </Sheet>
  );
}
