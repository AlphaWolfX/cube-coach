import './Quiz.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { usePicture } from '../../app/hooks';
import { Page } from '../../app/Pages';
import type { BorrowedPicture } from '../../app/picture';
import { SOLVING_HOLD } from '../../cube/hold';
import { type Question, type Quiz, pieceName, placeText, questionText } from '../../training';
import { CubeStage, turnText } from '../../ui';

const TURN_MS = 560;
/** To see where it ended up. */
const LOOK_MS = 1_300;

/** "After these turns, where will this piece be?" The answer is played on the cube. */
export function QuizPage({ quiz, onOver }: { quiz: Quiz; onOver: () => void }) {
  const [question, setQuestion] = useState(quiz.question);
  useEffect(() => { if (!question) onOver(); }, [question]);
  const next = () => {
    quiz.next();
    setQuestion(quiz.question);
  };
  return (
    <Page back>
      <CubeStage label="The cube to turn in your head" />
      {question && <Ask key={quiz.attempts.length} quiz={quiz} question={question} onDone={next} />}
    </Page>
  );
}

function Ask({ quiz, question, onDone }: { quiz: Quiz; question: Question; onDone: () => void }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const cube = useRef<BorrowedPicture | null>(null);
  usePicture((picture) => {
    cube.current = picture;
    picture.show(quiz.state);
    picture.setHold(SOLVING_HOLD);
    picture.highlight({ pieces: ['F', 'R', 'B', 'L', 'D', pieceName(question.piece)] });
    picture.lookAt([pieceName(question.piece)]);
  }, []);
  useEffect(() => {
    if (chosen === null) return;
    const { turns } = question;
    const timers = turns.map((turn, i) => setTimeout(() => cube.current?.turn(turn, TURN_MS * 0.6), i * TURN_MS));
    timers.push(setTimeout(onDone, turns.length * TURN_MS + LOOK_MS));
    return () => timers.forEach(clearTimeout);
  }, [chosen]);
  return (
    <div class="quiz">
      <p class="body centre">{turnText(questionText(question))}</p>
      {question.options.map((slot) => (
        <button key={slot} type="button" class="body strong" disabled={chosen !== null} data-mark={chosen === null ? undefined : slot === question.answer ? 'right' : slot === chosen ? 'wrong' : 'other'}
          onClick={() => { quiz.answer(slot); setChosen(slot); }}>
          {placeText(question.piece, slot)}
        </button>
      ))}
    </div>
  );
}
