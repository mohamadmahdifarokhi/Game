import { Module } from '@nestjs/common';
import { ConfigModule } from '../config';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdController } from './ad.controller';
import { AdService } from './ad.service';
import { AdsGramProvider } from './adsgram.provider';
import { AD_CONFIG, AD_PROVIDER, DEFAULT_AD_CONFIG } from './ad.types';

/**
 * Ad bounded context (Req 11). Wires the Ad Service, its HTTP controller, the
 * pluggable {@link AdProvider} abstraction (AdsGram default), and tunable ad
 * config. The {@link AdImpressionRepository} is injected from the global
 * DatabaseModule.
 */
@Module({
  imports: [ConfigModule],
  controllers: [AdController],
  providers: [
    AdService,
    AdsGramProvider,
    JwtAuthGuard,
    { provide: AD_PROVIDER, useExisting: AdsGramProvider },
    { provide: AD_CONFIG, useValue: DEFAULT_AD_CONFIG },
  ],
  exports: [AdService],
})
export class AdModule {}
