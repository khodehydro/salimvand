import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { guardBulkPrice } from './inventory.controller';

describe('guardBulkPrice', () => {
  it('passes HTTP exceptions through unchanged', async () => {
    const error = new BadRequestException('ورودی نامعتبر');
    await expect(guardBulkPrice(async () => { throw error; })).rejects.toBe(error);
  });

  it('turns an unexpected failure into a 500 that names the cause', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = Object.assign(new TypeError('Cannot mix BigInt and other types'), {});
    const promise = guardBulkPrice(async () => { throw failure; });
    await expect(promise).rejects.toBeInstanceOf(InternalServerErrorException);
    await expect(promise).rejects.toThrow('TypeError');
    await expect(promise).rejects.toThrow('Cannot mix BigInt');
  });
});
