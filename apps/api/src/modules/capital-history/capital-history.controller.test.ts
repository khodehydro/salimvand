import { describe, expect, it } from 'vitest';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { CapitalHistoryController } from './capital-history.controller';

describe('CapitalHistoryController access', () => {
  it('is limited to manager and accountant like the reports', () => {
    expect(Reflect.getMetadata(ROLES_KEY, CapitalHistoryController)).toEqual([
      'manager',
      'accountant',
    ]);
  });
});
