import { z } from 'zod';
import type { Ctx } from '../context';

export type Tier = 'committee' | 'admin';

export interface ToolDef<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  tier: Tier;
  description: string;
  input: S;
  /** Only reads data. */
  readOnly?: boolean;
  /** Deletes data. */
  destructive?: boolean;
  run: (ctx: Ctx, args: z.infer<z.ZodObject<S>>) => Promise<unknown>;
}

export const tool = <S extends z.ZodRawShape>(t: ToolDef<S>) => t as unknown as ToolDef;

export const eventId = z.string().min(1).describe('Event id (from list_events).');
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use YYYY-MM-DD');
export const money = z.number().int().positive().describe('Amount in Tanzanian shillings (TZS), whole numbers.');
