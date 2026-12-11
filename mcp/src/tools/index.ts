import { adminTools } from './admin';
import { budgetTools } from './budget';
import { cardTools } from './cards';
import { committeeTools } from './committee';
import { contactTools } from './contacts';
import { eventTools } from './events';
import { messageTools } from './messages';
import { paymentTools } from './payments';
import { pledgeTools } from './pledges';
import { reportTools } from './reports';
import type { ToolDef } from './types';

export const ALL_TOOLS: ToolDef[] = [
  ...eventTools, ...contactTools, ...pledgeTools, ...paymentTools, ...budgetTools,
  ...cardTools, ...committeeTools, ...messageTools, ...reportTools, ...adminTools,
];
