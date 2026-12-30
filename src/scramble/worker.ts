import { pathBetween, randomScramble } from './generate';

export type Request = { kind: 'scramble' } | { kind: 'path'; from: string; to: string };

const scope = self as unknown as { onmessage: (e: MessageEvent) => void; postMessage: (message: unknown) => void };

scope.onmessage = ({ data }: MessageEvent<{ id: number; request: Request }>) => {
  try {
    const { request } = data;
    const turns = request.kind === 'scramble' ? randomScramble() : pathBetween(request.from, request.to);
    scope.postMessage({ id: data.id, turns });
  } catch (error) {
    scope.postMessage({ id: data.id, error: String(error) });
  }
};
