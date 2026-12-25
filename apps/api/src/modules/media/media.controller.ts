import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { MediaService } from './media.service';

@Controller('media')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('manager')
export class MediaController {
  constructor(private readonly media: MediaService) {}
  @Get() list() {
    return this.media.list();
  }
  /** Site-wide assets (store logo / favicon) referenced from store.profile. */
  @Post('settings/:kind/upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadSiteAsset(
    @Param('kind') kind: string,
    @UploadedFile() file: { buffer: Buffer; mimetype: string; originalname: string },
  ) {
    return this.media.uploadSiteAsset(kind, file);
  }
  /** Remove a site asset file (logo / favicon) from uploads/site. */
  @Delete('site/:name')
  removeSiteAsset(@Param('name') name: string) {
    return this.media.removeSiteAsset(name);
  }
  /** Renders a preview of the watermark on a sample photo (no DB writes). */
  @Post('watermark/preview')
  previewWatermark(@Body() body: Record<string, unknown>) {
    return this.media.previewWatermark(body);
  }
  /** Re-renders every product image with the saved watermark settings. */
  @Post('watermark/apply')
  applyWatermark() {
    return this.media.applyWatermarkToAll();
  }
  /** Shrinks existing product images to the 30 KB budget (background job). */
  @Post('compress/apply')
  startCompression() {
    return this.media.startCompression();
  }
  @Get('compress/status')
  compressStatus() {
    return this.media.getCompressStatus();
  }
  @Get('watermark/status')
  watermarkStatus() {
    return this.media.getWatermarkStatus();
  }
  @Post('products/:productId/upload') @UseInterceptors(FileInterceptor('file')) upload(
    @Param('productId') productId: string,
    @UploadedFile() file: { buffer: Buffer; mimetype: string; originalname: string },
    @Body('alt') alt?: string,
  ) {
    return this.media.upload(productId, file, alt);
  }
  @Post('products/:productId/url') fromUrl(
    @Param('productId') productId: string,
    @Body() body: { url?: string; alt?: string },
  ) {
    return this.media.addFromUrl(productId, body.url ?? '', body.alt);
  }
  @Post('products/:productId/select') select(
    @Param('productId') productId: string,
    @Body() body: { imageId?: string; alt?: string },
  ) {
    return this.media.selectExisting(productId, body.imageId ?? '', body.alt);
  }
  @Patch('products/:productId/reorder') reorder(
    @Param('productId') productId: string,
    @Body() body: { imageIds?: string[] },
  ) {
    return this.media.reorder(productId, body.imageIds ?? []);
  }
  @Patch('products/:productId/:imageId/primary') primary(
    @Param('productId') productId: string,
    @Param('imageId') imageId: string,
  ) {
    return this.media.makePrimary(productId, imageId);
  }
  @Delete('products/:productId/:imageId') remove(
    @Param('productId') productId: string,
    @Param('imageId') imageId: string,
  ) {
    return this.media.remove(productId, imageId);
  }
}
