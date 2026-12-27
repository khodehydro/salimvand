import { describe, expect, it } from 'vitest';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { ReferenceController } from './reference.controller';

describe('ReferenceController category access', () => {
  it('allows Android sync roles to create categories', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.createCategory)).toEqual([
      'manager',
      'warehouse',
      'accountant',
      'seller',
    ]);
  });

  it('allows Android sync roles to create brands', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.createBrand)).toEqual([
      'manager',
      'warehouse',
      'accountant',
      'seller',
    ]);
  });

  it('keeps brand update, disable and restore manager-only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.updateBrand)).toEqual([
      'manager',
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.disableBrand)).toEqual([
      'manager',
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.restoreBrand)).toEqual([
      'manager',
    ]);
  });

  it('keeps category update, disable and restore manager-only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.updateCategory)).toEqual([
      'manager',
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.disableCategory)).toEqual([
      'manager',
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, ReferenceController.prototype.restoreCategory)).toEqual([
      'manager',
    ]);
  });
});
