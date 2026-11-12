// Loads the frozen vectors in tests/fixtures/vectors.json.
import { readFileSync } from 'node:fs';

export const vectors = JSON.parse(readFileSync(new URL('../fixtures/vectors.json', import.meta.url), 'utf8'));
