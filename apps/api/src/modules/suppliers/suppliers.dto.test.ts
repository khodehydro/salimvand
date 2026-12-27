import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { SupplierDto } from './suppliers.dto';

describe('SupplierDto', () => {
  it('treats blank optional fields from mobile clients as omitted', async () => {
    const dto = plainToInstance(SupplierDto, {
      name: 'تأمین‌کنندهٔ نمونه',
      mobile: '',
      phone: '  ',
      address: '',
    });
    expect(dto.mobile).toBeUndefined();
    expect(dto.phone).toBeUndefined();
    expect(dto.address).toBeUndefined();
    expect(await validate(dto)).toEqual([]);
  });

  it('still rejects a malformed mobile number', async () => {
    const dto = plainToInstance(SupplierDto, { name: 'تأمین‌کنندهٔ نمونه', mobile: '9123456789' });
    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('mobile');
  });

  it('accepts a valid Iranian mobile number', async () => {
    const dto = plainToInstance(SupplierDto, {
      name: 'تأمین‌کنندهٔ نمونه',
      mobile: '09123456789',
    });
    expect(await validate(dto)).toEqual([]);
  });
});
