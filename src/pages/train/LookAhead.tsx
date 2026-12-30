import './LookAhead.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import { usePicture } from '../../app/hooks';
import type { BorrowedPicture } from '../../app/picture';
import { showPieces } from '../../app/player';
import { pairPieces } from '../../app/walks';
import { SOLVING_HOLD } from '../../cube/hold';
import { type Turn, applyTurns, formatTurns, invertTurns, parseTurns } from '../../cube/state';
import { type Question, type Quiz, movedTo, pieceName, pieceText, placeText } from '../../training';
import { CubeStage } from '../../ui';
import { still } from '../../view3d';
import { Line } from '../coach/parts';

const READ_MS = 1_800;
const TURN_MS = 850;
const QUICK_MS = 180;
const SEEN_MS = 1_200;
const CENTRES = ['F', 'R', 'B', 'L'];

type Stage = 'look' | 'follow' | 'choose' | 'answered';

/**
 * One piece of the next pair goes dark while the pair before it is solved. Where is it now? It's all on screen:
 * the real cube isn't needed. `over` is called after the last question.
 */
export function LookAhead({ quiz, over }: { quiz: Quiz; over?: () => void }) {
  const { ask, cues } = useApp();
  const [shown, setShown] = useState<{ stage: Stage; question: Question } | null>(null);
  const answered = useRef<(ok: boolean) => void>(() => {});

  usePicture((cube) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasLeft = false;
    const wait = (ms: number) => new Promise<void>((done) => { if (!hasLeft) timer = setTimeout(done, ms); });
    const turn = async (turns: readonly Turn[], ms: number) => {
      for (const one of turns) {
        cube.turn(one);
        await wait(ms);
      }
    };
    const play = async () => {
      if (quiz.chosen !== null) quiz.next();
      for (; quiz.question; quiz.next()) {
        const { question, state } = quiz;
        const { turns } = question;
        const now = (await ask('chooseNext', state, SOLVING_HOLD))!;
        const [pair, piece] = [pairPieces(now.slot), pieceName(question.piece)];
        await see(cube, state, [piece, ...CENTRES]);
        setShown({ stage: 'look', question });
        await wait(READ_MS);
        cube.highlight({ pieces: pair });
        setShown({ stage: 'follow', question });
        await wait(SEEN_MS / 2);
        await turn(turns, TURN_MS);
        const isRight = new Promise<boolean>((done) => { answered.current = done; });
        setShown({ stage: 'choose', question });
        const ok = await isRight;
        setShown({ stage: 'answered', question });
        cube.highlight({ pieces: [piece, ...pair] });
        await wait(SEEN_MS);
        if (!ok) {
          // The same again, with nothing hidden.
          await turn(parseTurns(invertTurns(formatTurns(turns))), QUICK_MS);
          await wait(SEEN_MS / 2);
          await turn(turns, TURN_MS);
          await wait(SEEN_MS);
        }
        await turn(parseTurns(now.way.turns).slice(turns.length), QUICK_MS);
        await wait(SEEN_MS / 2);
      }
      over?.();
    };
    void play().catch(console.error);
    return () => { hasLeft = true; clearTimeout(timer); };
  }, [quiz]);

  const stage = shown?.stage;
  const choose = (slot: number) => {
    const ok = quiz.answer(slot);
    cues.cue(ok ? 'drill-right' : 'drill-wrong');
    answered.current(ok);
  };
  return (
    <>
      <CubeStage label="An example cube" />
      <div class="coach">
        <Line>{shown ? words(shown.stage, shown.question, quiz.chosen) : ''}</Line>
        {shown && <Places key={formatTurns(shown.question.turns) + quiz.state} quiz={quiz} question={shown.question} stage={stage!} onChoose={choose} />}
      </div>
    </>
  );
}

const words = (stage: Stage, { piece, answer }: Question, chosen: number | null) => (stage === 'choose' ? 'Where is it now?'
  : stage !== 'answered' ? `Follow the ${pieceText(piece)}.` : chosen === answer ? '' : 'Here. Watch it once more.');

/** Shows a cube with these pieces in colour, seen from where they can be seen. */
async function see(cube: BorrowedPicture, state: string, pieces: readonly string[]): Promise<void> {
  cube.setHold(SOLVING_HOLD);
  cube.show(state);
  cube.highlight({ pieces });
  // Everyone knows where the centres are.
  await showPieces(cube, pieces.filter((piece) => piece.length > 1));
}

/** The places it could be, as small cubes with only that piece in colour. */
function Places({ quiz, question, stage, onChoose }: { quiz: Quiz; question: Question; stage: Stage; onChoose: (slot: number) => void }) {
  const { piece, turns, options, answer } = question;
  const [pictures, setPictures] = useState<readonly string[]>([]);
  useEffect(() => {
    const end = applyTurns(quiz.state, formatTurns(turns));
    void Promise.all(options.map((slot) => still({
      state: movedTo(end, piece, slot), hold: SOLVING_HOLD, highlight: { pieces: [pieceName(piece), ...CENTRES] }, size: 108,
    }))).then(setPictures);
  }, [question]);
  const isOpen = stage === 'choose' && pictures.length > 0;
  return (
    <div class="places" data-shown={isOpen || stage === 'answered' || undefined}>
      {options.map((slot, i) => (
        <button key={slot} type="button" aria-label={placeText(piece, slot)} disabled={!isOpen} onClick={() => onChoose(slot)}
          data-answer={stage === 'answered' ? (slot === answer ? 'right' : 'wrong') : undefined}>
          <img src={pictures[i]} alt="" />
        </button>
      ))}
    </div>
  );
}
