import { describe, expect, it } from 'vitest';
import { vendorDirectory } from './AdminVendors';
import type { BudgetItemDoc } from '../domain/types';

const b = (o: Partial<BudgetItemDoc>) => ({ id: Math.random().toString(), eventId: 'e1', category: 'venue', description: '', agreedAmount: 100, paidAmount: 0, createdAt: '2026-01-01', ...o }) as BudgetItemDoc;

describe('vendor directory', () => {
  it('merges the same phone across events and keeps the newest details', () => {
    const rows = vendorDirectory([
      b({ vendor: 'Bloom', vendorPhone: '+255767330033', vendorLocation: 'Sinza', createdAt: '2026-01-01' }),
      b({ vendor: 'Bloom Decor', vendorPhone: '+255767330033', vendorWhatsapp: true, eventId: 'e2', category: 'decoration', createdAt: '2026-02-01' }),
      b({ vendor: 'MC Pili' }), b({ vendor: 'mc pili', eventId: 'e3' }), b({ vendor: '' }),
    ]);
    expect(rows).toHaveLength(2);
    const bloom = rows.find((r) => r.phone)!;
    expect(bloom).toMatchObject({ name: 'Bloom Decor', location: 'Sinza', whatsapp: true, eventIds: ['e1', 'e2'], categories: ['venue', 'decoration'], agreed: 200 });
    expect(rows.find((r) => !r.phone)!.eventIds).toEqual(['e1', 'e3']);
  });
});
