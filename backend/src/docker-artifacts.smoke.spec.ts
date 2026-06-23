import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * Smoke tests for Docker artifacts (Task 1.5).
 *
 * Validates that the containerization deliverables exist and that the dev and
 * prod compositions wire up all three services together.
 *   - Req 13.1: Docker container definition for the React frontend.
 *   - Req 13.2: Docker container definition for the NestJS Backend_API.
 *   - Req 13.3: Container definition / service reference for MongoDB.
 *   - Req 13.4: Development composition starts frontend, backend, and MongoDB.
 *   - Req 13.5: Production composition starts frontend, backend, and MongoDB.
 */

// repoRoot = backend/src -> ../../ = repository root.
const repoRoot = join(__dirname, '..', '..');

const REQUIRED_SERVICES = ['frontend', 'backend', 'mongo'];

describe('Docker artifacts smoke test', () => {
  describe('Dockerfiles exist', () => {
    it('provides a Dockerfile for the frontend (Req 13.1)', () => {
      expect(existsSync(join(repoRoot, 'frontend', 'Dockerfile'))).toBe(true);
    });

    it('provides a Dockerfile for the backend (Req 13.2)', () => {
      expect(existsSync(join(repoRoot, 'backend', 'Dockerfile'))).toBe(true);
    });
  });

  describe.each([
    ['docker-compose.dev.yml', 'development composition (Req 13.4)'],
    ['docker-compose.prod.yml', 'production composition (Req 13.5)'],
  ])('%s', (composeFile, label) => {
    const composePath = join(repoRoot, composeFile);

    it(`exists for the ${label}`, () => {
      expect(existsSync(composePath)).toBe(true);
    });

    it(`references all three services (frontend, backend, mongo) in the ${label}`, () => {
      const content = readFileSync(composePath, 'utf-8');
      for (const service of REQUIRED_SERVICES) {
        // Service definitions are top-level keys indented two spaces under `services:`.
        const serviceDeclaration = new RegExp(`^  ${service}:`, 'm');
        expect(serviceDeclaration.test(content)).toBe(true);
      }
    });
  });
});
