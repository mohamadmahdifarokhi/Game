import { Module } from '@nestjs/common';
import { ConfigModule } from '../config';
import { EngagementController } from './engagement.controller';
import { EngagementService } from './engagement.service';

/**
 * Engagement bounded context — likes, favorites, and comments on games.
 * Depends only on the globally exported repositories from DatabaseModule and
 * on ConfigModule (for the JWT guard's secret).
 */
@Module({
  imports: [ConfigModule],
  controllers: [EngagementController],
  providers: [EngagementService],
  exports: [EngagementService],
})
export class EngagementModule {}
