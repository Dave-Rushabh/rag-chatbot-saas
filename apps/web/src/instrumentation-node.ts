import { findEnvProblems } from './lib/env';

const problems = findEnvProblems(process.env);
if (problems.length > 0) {
  console.error(`Refusing to start. Fix these settings:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
