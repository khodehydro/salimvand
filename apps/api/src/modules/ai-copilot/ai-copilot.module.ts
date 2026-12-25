import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma.module';
import { AuthModule } from '../auth/auth.module';
import { AiCopilotController, PublicAiController } from './ai-copilot.controller';
import { AiCopilotService } from './ai-copilot.service';
import { AiProviderService } from './ai-provider.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [AiCopilotController, PublicAiController],
  providers: [AiCopilotService, AiProviderService],
  exports: [AiCopilotService, AiProviderService],
})
export class AiCopilotModule {}
