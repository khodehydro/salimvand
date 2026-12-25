import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({ imports: [AuthModule, MediaModule], controllers: [SettingsController], providers: [SettingsService] })
export class SettingsModule {}
