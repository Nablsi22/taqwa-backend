import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AddPhotoDto, UpdatePhotoDto } from './hub.dto';
import { PhotosService } from './photos.service';

type Req = { user: { id: string; role: string } };

/** «صور الفجر» — the carousel on the students' Fajr tab. */
@Controller('api/v1/hub/photos')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  // GET /api/v1/hub/photos — what the carousel shows now.
  @Get()
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  shown() {
    return this.photos.shown();
  }

  // GET /api/v1/hub/photos/manage — admin: every picture kept.
  @Get('manage')
  @Roles('ADMIN')
  manage() {
    return this.photos.manage();
  }

  // POST /api/v1/hub/photos  { data (base64), caption?, days? }
  @Post()
  @Roles('ADMIN')
  add(@Body() dto: AddPhotoDto, @Request() req: Req) {
    return this.photos.add(dto, req.user.id);
  }

  // PATCH /api/v1/hub/photos/:id  { caption?, enabled?, days? }
  @Patch(':id')
  @Roles('ADMIN')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePhotoDto) {
    return this.photos.update(id, dto);
  }

  // DELETE /api/v1/hub/photos/:id
  @Delete(':id')
  @Roles('ADMIN')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.photos.remove(id);
  }

  // GET /api/v1/hub/photos/:id/image?v=… — the picture's bytes. A whole
  // class on the mosque's Wi-Fi shares one address, so the limit is roomy.
  @Get(':id/image')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  @Throttle({ default: { limit: 1200, ttl: 60_000 } })
  async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: Req,
    @Res() res: Response,
  ): Promise<void> {
    const { bytes, mime } = await this.photos.image(
      id,
      req.user.role === 'ADMIN',
    );
    // A picture never changes under its id: the browser may keep it, for
    // this signed-in user only.
    res.removeHeader('Pragma');
    res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(bytes.length));
    res.status(200).end(bytes);
  }
}
