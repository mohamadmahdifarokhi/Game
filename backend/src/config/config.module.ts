import { Global, Module } from '@nestjs/common';
import { ConfigService } from './config.service';

/**
 * Global module exposing the validated {@link ConfigService} across the app.
 */
@Global()
@Module({
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
