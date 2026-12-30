import { serve } from '../background';
import { answers, warmUps } from './answers';

serve(answers);
for (const warmUp of warmUps) setTimeout(warmUp);
