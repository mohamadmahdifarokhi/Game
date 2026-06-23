import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../../app.module';
import { loadConfig, MissingConfigError } from '../../config';
import { GameRepository } from '../repositories';
import { LAUNCH_GAMES } from './games.seed-data';

/**
 * Idempotent seed routine for the 20 launch games (Req 5.1).
 *
 * Upserts every launch game via {@link GameRepository.upsert} so running it
 * repeatedly converges on the same catalog without duplicating or clobbering
 * unrelated records (Req 5.5). Returns the number of games seeded.
 */
export async function seedGames(repository: GameRepository): Promise<number> {
  for (const game of LAUNCH_GAMES) {
    await repository.upsert(game);
  }
  return LAUNCH_GAMES.length;
}

/**
 * Runnable entrypoint: boots the Nest application context, seeds the catalog,
 * and exits. Fails fast on missing configuration (Req 13.7, 13.8).
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger('SeedGames');

  try {
    loadConfig();
  } catch (err) {
    if (err instanceof MissingConfigError) {
      logger.error(
        `Cannot seed catalog. Missing required configuration key(s): ${err.missingKeys.join(', ')}`,
      );
      process.exit(1);
    }
    throw err;
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  try {
    const repository = app.get(GameRepository);
    const count = await seedGames(repository);
    logger.log(`Seeded ${count} launch games into the catalog.`);
  } finally {
    await app.close();
  }
}

// Only run when executed directly (not when imported by tests).
if (require.main === module) {
  void bootstrap();
}
