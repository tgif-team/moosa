import { detectPatterns } from "./detect";
import { makePatternService } from "./service";

export const patternService = makePatternService({ detect: detectPatterns });
