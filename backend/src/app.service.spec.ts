import fc from 'fast-check';
import { AppService } from './app.service';

describe('AppService', () => {
  const service = new AppService();

  it('reports ok health status', () => {
    expect(service.getHealth()).toEqual({ status: 'ok' });
  });

  // Sanity check that fast-check is wired into the backend test setup.
  it('fast-check is available and runs property iterations', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => a + b === b + a),
      { numRuns: 100 },
    );
  });
});
