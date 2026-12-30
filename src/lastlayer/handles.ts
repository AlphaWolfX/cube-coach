import type { CaseId } from './cases';

/** Something to remember an algorithm by. */
export interface Handle {
  /** What it's like, in one breath. It may lean on another case. */
  idea: string;
  /** Pieces that the hand makes in one go, each with the one thing to think while making it. Nothing where the idea says enough. */
  parts: readonly (readonly [turns: string, idea: string])[];
  /** The one pair to follow with the eyes, where one leaves and comes back in view. */
  follow?: 'front-right' | 'back-right';
}

/** Written by hand for the first algorithm of every case, and checked against its turns in the tests. */
export const HANDLES: Readonly<Record<CaseId, Handle>> = {
  Aa: {
    idea: 'Roll the whole cube away from you. Two small rounds, D2 after each.',
    parts: [["x R' U R' D2", ''], ["R U' R' D2", 'The same, but the first two turns go the other way.'], ["R2 x'", 'R2 closes it.']],
  },
  Ab: {
    idea: 'Roll the whole cube away from you. Two doubles first, then two small rounds.',
    parts: [['x R2 D2', ''], ["R U R' D2", 'There and back, then D2 again.'], ["R U' R x'", 'R both times.']],
  },
  E: {
    idea: 'Roll the whole cube toward you. Four rounds: up, top, down, bottom.',
    parts: [["x' R U' R' D", ''], ["R U R' D'", 'Top and bottom both the other way.'], ["R U R' D", 'Only the bottom changes.'], ["R U' R' D' x", 'Both the other way again.']],
  },
  F: {
    idea: 'Three primes, then the T perm with another ending.',
    parts: [["R' U' F'", 'Three primes.'], ["R U R' U'", 'The real sexy move.'], ["R' F", 'The sledgehammer, only begun.'], ["R2 U' R' U'", 'R2, then three primes.'], ["R U R' U R", 'The first five turns of Sune.']],
  },
  Ga: {
    idea: 'Top after every right turn: left, left, right, right.',
    parts: [["R2 U R' U", ''], ["R' U' R U'", "U' after every right turn."], ['R2 D', 'R2, and the bottom opens.'], ["U' R' U R D'", "U' R', then U R. The bottom closes."]],
  },
  Gb: {
    idea: 'Sexy move the other way, bottom opens. Then the top: left, left, right, right.',
    parts: [["R' U' R U D'", ''], ["R2 U R' U", 'U after every right turn.'], ["R U' R U'", "U' after every right turn."], ['R2 D', 'R2, and the bottom closes.']],
  },
  Gc: {
    idea: 'Top after every right turn: right, right, left, left.',
    parts: [["R2 U' R U'", ''], ["R U R' U", 'U after every right turn.'], ["R2 D'", 'R2, and the bottom opens.'], ["U R U' R' D", "U R, then U' R'. The bottom closes."]],
  },
  Gd: {
    idea: 'Sexy move, open the bottom. Then the top: right, right, left, left.',
    parts: [["R U R' U' D", ''], ["R2 U' R U'", "U' after every right turn."], ["R' U R' U", 'U after every right turn.'], ["R2 D'", 'R2, and the bottom closes.']],
  },
  H: {
    idea: 'Middle twice, every time. The top goes once, twice, once.',
    parts: [['M2 U', ''], ['M2 U2', 'Twice.'], ['M2 U', 'Once.'], ['M2', 'Ends as it began.']],
  },
  Ja: {
    idea: 'Roll the whole cube away from you. U2 before and after the wide part.',
    parts: [["x R2 F R F'", ''], ['R U2', 'Right up, top twice.'], ["r' U r", 'Two layers down, and back up.'], ["U2 x'", 'Top twice again.']],
  },
  Jb: {
    idea: 'The T perm, but its ending comes first.',
    parts: [["R U R' F'", "Sexy move, but F' at the end."], ["R U R' U'", 'Now the real one.'], ["R' F", 'The sledgehammer, only begun.'], ["R2 U' R'", 'R2, then two primes.']],
  },
  Na: {
    idea: 'Pair out to the back, Jb perm, pair back in.',
    follow: 'front-right',
    parts: [["R U R' U", 'Pair out to the back.'], ["R U R' F'", "Sexy move, but F' at the end."], ["R U R' U'", 'Now the real one.'], ["R' F", 'The sledgehammer, only begun.'], ["R2 U' R'", 'R2, then two primes.'], ["U2 R U' R'", 'Top twice, and the pair goes in.']],
  },
  Nb: {
    idea: 'In the middle: front, right, front. Each goes there and back.',
    parts: [["R' U R U' R'", ''], ["F' U' F", 'Front, there and back.'], ["R U R'", 'Right, there and back.'], ["F R' F'", "Front again, with R' inside."], ["R U' R", 'R both times.']],
  },
  Ra: {
    idea: "Sexy move, but U' both times. Then the bottom opens once.",
    parts: [["R U' R' U'", ''], ['R U R D', 'No primes. The bottom opens.'], ["R' U' R D'", 'Two primes, then R. The bottom closes.'], ["R' U2 R'", "R' both times, and both right pairs drop in."]],
  },
  Rb: {
    idea: 'Top twice, and again. Then a sexy move in the middle.',
    parts: [["R' U2 R U2", ''], ["R' F", 'The sledgehammer, only begun.'], ["R U R' U'", 'The real sexy move.'], ["R' F' R2", "R' again, now with F'. R2 closes it."]],
  },
  T: {
    idea: "Starts with a sexy move. Ends with one too, but F' closes it.",
    parts: [["R U R' U'", ''], ["R' F", 'The sledgehammer, only begun.'], ["R2 U' R' U'", 'R2, then three primes.'], ["R U R' F'", "Sexy move, but F' at the end."]],
  },
  Ua: {
    idea: 'The front edge goes right, so the right side comes to you.',
    parts: [['M2 U', ''], ['M U2', 'Middle down, top twice.'], ["M' U", 'Middle back up, the first top turn again.'], ['M2', 'Ends as it began.']],
  },
  Ub: {
    idea: 'The front edge goes left, so the left side comes to you.',
    parts: [["M2 U'", ''], ['M U2', 'Middle down, top twice.'], ["M' U'", 'Middle back up, the first top turn again.'], ['M2', 'Ends as it began.']],
  },
  V: {
    idea: "Sexy move, but R' both times. Then turn the cube.",
    parts: [["R' U R' U'", ''], ["y R' F' R2", "Right side to the front, then R' F' R2."], ["U' R' U R'", "The first four again, starting from U'."], ['F R F', 'No primes: F R F.']],
  },
  Y: {
    idea: 'F first. Two sexy moves gone wrong, then the real one.',
    follow: 'front-right',
    parts: [["F R U' R' U'", ''], ["R U R' F'", "Sexy move, but F' at the end."], ["R U R' U'", 'The real one takes the pair out.'], ["R' F R F'", 'This puts it back.']],
  },
  Z: {
    idea: 'M2 U, two times. From then on the top goes twice.',
    parts: [['M2 U', ''], ['M2 U', 'The same again.'], ["M' U2", 'Middle up. From here the top goes twice.'], ['M2 U2', 'The same with M2.'], ["M'", 'Middle up once more.']],
  },
  'OLL 45': {
    idea: 'Open the front, sexy move, close the front.',
    parts: [["F R U R' U' F'", '']],
  },
  'OLL 44': {
    idea: 'Open the front with two layers, sexy move, close it.',
    parts: [["f R U R' U' f'", '']],
  },
  'OLL 2': {
    idea: 'The line’s moves, then the same with two layers.',
    parts: [["F R U R' U' F'", ''], ["f R U R' U' f'", 'The same with two layers in front.']],
  },
  'OLL 27': {
    idea: 'Front pair out to the back, then the top twice drops it in.',
    follow: 'front-right',
    parts: [["R U R' U", ''], ["R U2 R'", 'Top twice brings it over, and it drops in.']],
  },
  'OLL 26': {
    idea: 'Sune backwards: this time the top goes twice first.',
    follow: 'front-right',
    parts: [["R U2 R'", ''], ["U' R U' R'", 'Top brings it to the front, and it drops in.']],
  },
  'OLL 23': {
    idea: 'The bottom opens, top twice, it closes, top twice.',
    parts: [['R2 D', ''], ["R' U2 R D'", 'Down, top twice, up. The bottom closes.'], ["R' U2 R'", 'Down, top twice, down.']],
  },
  'OLL 24': {
    idea: 'Sexy move, sledgehammer, both starting wide.',
    follow: 'front-right',
    parts: [["r U R' U'", ''], ["r' F R F'", 'Pair back in.']],
  },
  'OLL 25': {
    idea: 'T corners, but its last turn comes first.',
    parts: [["F' r U R' U'", ''], ["r' F R", "The wide sledgehammer. Its F' is done already."]],
  },
  'OLL 22': {
    idea: 'Same from both ends. Top: twice, once, once, twice.',
    parts: [['R U2', ''], ["R2 U'", "R2 U'."], ["R2 U'", 'The same again.'], ['R2 U2', 'Top twice again.'], ['R', 'Ends as it began.']],
  },
  'OLL 21': {
    idea: 'Sune, with one more round in the middle.',
    follow: 'front-right',
    parts: [["R U R' U", ''], ["R U' R' U", 'To the front, and back there again.'], ["R U2 R'", 'Top twice brings it over, and it drops in.']],
  },
  'OLL 33': {
    idea: 'Sexy move, sledgehammer.',
    follow: 'front-right',
    parts: [["R U R' U'", ''], ["R' F R F'", 'Pair back in.']],
  },
  'OLL 37': {
    idea: 'F first, then two sexy moves gone wrong.',
    parts: [["F R U' R' U'", ''], ["R U R' F'", "Sexy move, but F' at the end."]],
  },
  'OLL 35': {
    idea: 'Right, top twice, down, at both ends. Sledgehammer between.',
    follow: 'front-right',
    parts: [["R U2 R'", ''], ["R' F R F'", 'It waits there.'], ["R U2 R'", 'The first three again, and it drops in.']],
  },
  'OLL 7': {
    idea: 'Sune, first and last turn wide.',
    follow: 'front-right',
    parts: [["r U R' U", ''], ["R U2 r'", 'Top twice brings it over, and it drops in.']],
  },
  'OLL 8': {
    idea: 'Sune from the back, first and last turn wide.',
    follow: 'back-right',
    parts: [["r' U' R U'", ''], ["R' U2 r", 'Top twice brings it over, and it drops in.']],
  },
  'OLL 6': {
    idea: 'Antisune, first and last turn wide.',
    follow: 'front-right',
    parts: [["r U2 R'", ''], ["U' R U' r'", 'Top brings it to the front, and it drops in.']],
  },
  'OLL 5': {
    idea: 'Antisune from the back, first and last turn wide.',
    follow: 'back-right',
    parts: [["r' U2 R", ''], ["U R' U r", 'Top brings it to the back, and it drops in.']],
  },
  'OLL 10': {
    idea: 'Sune with a sledgehammer in the middle.',
    follow: 'front-right',
    parts: [["R U R' U", ''], ["R' F R F'", 'It waits there.'], ["R U2 R'", 'Top twice brings it over, and it drops in.']],
  },
  'OLL 9': {
    idea: 'Two sexy moves. The front opens between them and closes last.',
    parts: [["R U R' U'", ''], ["R' F R", ''], ["R U R' U' F'", '']],
  },
  'OLL 48': {
    idea: 'Open the front, two sexy moves, close it.',
    parts: [["F R U R' U'", ''], ["R U R' U' F'", 'One more sexy move, then the front closes.']],
  },
  'OLL 51': {
    idea: 'Open the front with two layers, two sexy moves, close it.',
    parts: [["f R U R' U'", ''], ["R U R' U' f'", 'One more sexy move, then the front closes.']],
  },
  'OLL 43': {
    idea: 'Three primes, then the same three sides without.',
    parts: [["R' U' F'", ''], ['U F R', 'The same three sides, no primes.']],
  },
  'OLL 46': {
    idea: 'Down, right, sledgehammer, then undo the first two.',
    parts: [["R' U'", ''], ["R' F R F'", 'The sledgehammer.'], ['U R', 'Undo the first two.']],
  },
  'OLL 47': {
    idea: 'Down, right, two sledgehammers, then undo the first two.',
    parts: [["R' U'", ''], ["R' F R F'", ''], ["R' F R F'", ''], ['U R', '']],
  },
  'OLL 28': {
    idea: 'Wide sexy move, middle down, then the sexy move backwards.',
    follow: 'front-right',
    parts: [["r U R' U' M", ''], ["U R U' R'", '']],
  },
  'OLL 57': {
    idea: 'Sexy move, middle up, then backwards, ending wide.',
    parts: [["R U R' U' M'", ''], ["U R U' r'", '']],
  },
  'OLL 31': {
    idea: 'Inside the open front, a sexy move backwards.',
    parts: [["R' U' F", ''], ["U R U' R'", 'The sexy move backwards.'], ["F' R", 'The front closes, then the right.']],
  },
  'OLL 34': {
    idea: 'Two sexy moves, each with one R changed.',
    parts: [["R U R2 U'", ''], ["R' F", 'The sledgehammer, only begun.'], ["R U R U' F'", 'Sexy move, but R both times. The front closes.']],
  },
  'OLL 32': {
    idea: 'S first, then sexy move, sledgehammer. The last turn is wide.',
    parts: [["S R U R' U'", ''], ["R' F R f'", '']],
  },
  'OLL 41': {
    idea: 'Sune, then the line’s moves.',
    parts: [["R U R' U", ''], ["R U2 R'", ''], ["F R U R' U' F'", '']],
  },
  'OLL 42': {
    idea: 'Sune from the back, then the line’s moves.',
    parts: [["R' U' R U'", ''], ["R' U2 R", ''], ["F R U R' U' F'", '']],
  },
  'OLL 40': {
    idea: "The line’s moves, between R' and U R.",
    parts: [["R' F", ''], ["R U R' U' F'", ''], ['U R', '']],
  },
  'OLL 39': {
    idea: "Left hand: the line’s moves, between L and U' L'.",
    parts: [["L F' L'", ''], ["U' L U F", ''], ["U' L'", '']],
  },
  'OLL 38': {
    idea: 'Starts like Sune, ends with a sledgehammer.',
    parts: [["R U R' U", ''], ["R U' R' U'", ''], ["R' F R F'", '']],
  },
  'OLL 36': {
    idea: 'Left hand. Starts like Sune, ends with a sledgehammer.',
    parts: [["L' U' L U'", ''], ["L' U L U", ''], ["L F' L' F", '']],
  },
  'OLL 3': {
    idea: "Two layers, sexy move, close. U'. The same with one.",
    parts: [["f R U R' U' f'", ''], ["U' F R U R' U' F'", '']],
  },
  'OLL 4': {
    idea: 'Two layers, sexy move, close. U. The same with one.',
    parts: [["f R U R' U' f'", ''], ["U F R U R' U' F'", '']],
  },
  'OLL 1': {
    idea: 'Ends with two sledgehammers, the top twice between them.',
    parts: [["R U2 R'", ''], ["R' F R F'", ''], ["U2 R' F R F'", '']],
  },
  'OLL 17': {
    idea: 'Starts like Sune, then two sledgehammers, top twice between.',
    parts: [["R U R' U", ''], ["R' F R F'", ''], ["U2 R' F R F'", '']],
  },
  'OLL 18': {
    idea: 'Wide Sune, then the same from the back.',
    parts: [["r U R' U", ''], ["R U2 r'", ''], ["r' U' R U'", ''], ["R' U2 r", '']],
  },
  'OLL 19': {
    idea: 'Middle down, sexy move, middle back, sledgehammer.',
    parts: [["M U R U R' U'", ''], ["M' R' F R F'", '']],
  },
  'OLL 20': {
    idea: 'Wide sexy move, middle twice, then the sexy move backwards.',
    parts: [["r U R' U'", ''], ["M2 U R U' R'", ''], ["U' M'", '']],
  },
  'OLL 11': {
    idea: 'Middle down, Sune, U, middle back.',
    parts: [["M R U R' U", ''], ["R U2 R'", ''], ["U M'", '']],
  },
  'OLL 12': {
    idea: "Middle up, Sune from the back, U', middle back.",
    parts: [["M' R' U' R U'", ''], ["R' U2 R", ''], ["U' M", '']],
  },
  'OLL 13': {
    idea: 'Open the front. Two sexy moves backwards, it closes between them.',
    parts: [["F U R U' R'", ''], ["R' F' R", ''], ["U R U' R'", '']],
  },
  'OLL 14': {
    idea: 'Three turns, the top, undo those three. Then F.',
    parts: [["R' F R U", ''], ["R' F' R", ''], ["F U' F'", '']],
  },
  'OLL 15': {
    idea: 'Three wide at the start. The last three undo them.',
    parts: [["r' U' r", ''], ["R' U' R U", ''], ["r' U r", '']],
  },
  'OLL 16': {
    idea: 'Three wide at the start, a sexy move, then undo the three.',
    parts: [["r U r'", ''], ["R U R' U'", ''], ["r U' r'", '']],
  },
  'OLL 29': {
    idea: 'Sexy move first. The front pair stays out until the last three.',
    parts: [["R U R' U'", ''], ["R U' R'", ''], ["F' U' F", ''], ["R U R'", '']],
  },
  'OLL 30': {
    idea: 'The front opens in two steps and closes in one.',
    parts: [["F R' F R2", ''], ["U' R' U' R", ''], ["U R' F2", '']],
  },
  'OLL 49': {
    idea: 'Same from both ends, always wide. Top: right, left, left, right.',
    parts: [["r U'", ''], ['r2 U', ''], ['r2 U', ''], ["r2 U' r", '']],
  },
  'OLL 50': {
    idea: 'Same from both ends, always wide. Top: left, right, right, left.',
    parts: [["r' U", ''], ["r2 U'", ''], ["r2 U'", ''], ["r2 U r'", '']],
  },
  'OLL 52': {
    idea: 'Ends with the first five turns of Sune.',
    parts: [["R' F' U' F U'", ''], ["R U R' U R", '']],
  },
  'OLL 54': {
    idea: 'H corners, first and last turn wide.',
    parts: [["r U R' U", ''], ["R U' R' U", ''], ["R U2 r'", '']],
  },
  'OLL 53': {
    idea: 'H corners from the back, first and last turn wide.',
    parts: [["r' U' R U'", ''], ["R' U R U'", ''], ["R' U2 r", '']],
  },
  'OLL 55': {
    idea: 'Both right pairs come out. The front one goes back first.',
    parts: [["R U2 R2 U'", ''], ["R U' R' U2", ''], ["F R F'", '']],
  },
  'OLL 56': {
    idea: 'The line’s moves, then T corners. No stop between them.',
    parts: [["F R U R' U' F'", ''], ["r U R' U'", ''], ["r' F R F'", '']],
  },
};
