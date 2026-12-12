import { adminTools } from './admin';
import { billingTools } from './billing';
import { budgetTools } from './budget';
import { cardTools } from './cards';
import { committeeTools } from './committee';
import { contactTools } from './contacts';
import { eventDayTools } from './eventday';
import { eventTools } from './events';
import { meetingTools } from './meetings';
import { messageTools } from './messages';
import { moneyTools } from './money';
import { paymentTools } from './payments';
import { pledgeTools } from './pledges';
import { reportTools } from './reports';
import type { ToolDef } from './types';

export const ALL_TOOLS: ToolDef[] = [
  ...eventTools, ...contactTools, ...pledgeTools, ...paymentTools, ...budgetTools,
  ...moneyTools, ...cardTools, ...committeeTools, ...meetingTools, ...eventDayTools, ...messageTools, ...billingTools,
  ...reportTools, ...adminTools,
];
