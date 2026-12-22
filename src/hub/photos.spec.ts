import { BadRequestException } from '@nestjs/common';
import {
  PHOTO_RULES,
  cleanCaption,
  cleanDays,
  decodePhoto,
  sniffImage,
} from './photos.service';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const webp = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
]);

describe('«صور الفجر»', () => {
  it('knows a picture by its bytes, not its name', () => {
    expect(sniffImage(jpeg)).toBe('image/jpeg');
    expect(sniffImage(png)).toBe('image/png');
    expect(sniffImage(webp)).toBe('image/webp');
    expect(sniffImage(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
    expect(sniffImage(Buffer.from('GIF89a......'))).toBeNull();
  });

  it('decodes base64 and data: URLs', () => {
    expect(decodePhoto(jpeg.toString('base64')).mime).toBe('image/jpeg');
    expect(
      decodePhoto(`data:image/png;base64,${png.toString('base64')}`).mime,
    ).toBe('image/png');
  });

  it('refuses what is not a picture, or too big', () => {
    expect(() => decodePhoto('')).toThrow(BadRequestException);
    expect(() => decodePhoto('not base64!')).toThrow(BadRequestException);
    expect(() =>
      decodePhoto(Buffer.from('<html></html>').toString('base64')),
    ).toThrow(BadRequestException);
    const big = Buffer.alloc(PHOTO_RULES.maxBytes + 1);
    jpeg.copy(big);
    expect(() => decodePhoto(big.toString('base64'))).toThrow(
      BadRequestException,
    );
  });

  it('tidies captions and bounds them', () => {
    expect(cleanCaption('  فجر   الجمعة ')).toBe('فجر الجمعة');
    expect(cleanCaption('   ')).toBeNull();
    expect(cleanCaption(null)).toBeNull();
    expect(() => cleanCaption('ي'.repeat(121))).toThrow(BadRequestException);
    expect(() => cleanCaption(5)).toThrow(BadRequestException);
  });

  it('keeps the display time between 1 and 60 days', () => {
    expect(cleanDays(undefined)).toBe(PHOTO_RULES.defaultDays);
    expect(cleanDays(7)).toBe(7);
    expect(cleanDays('30')).toBe(30);
    expect(() => cleanDays(0)).toThrow(BadRequestException);
    expect(() => cleanDays(61)).toThrow(BadRequestException);
    expect(() => cleanDays(2.5)).toThrow(BadRequestException);
  });
});
