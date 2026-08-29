// The content model: what the world is made of, as rows.
//
// Deliberately does NOT re-export `from-constants.ts`. That file imports the
// engine, and the engine imports this one; keeping the migration out of the
// barrel is what keeps the dependency running in a single direction. A caller
// that wants the migration asks for it by name:
//
//   import { seedContentFromConstants } from '../content/from-constants.ts';

export * from './schema.ts';
export * from './store.ts';
export * from './validate.ts';
